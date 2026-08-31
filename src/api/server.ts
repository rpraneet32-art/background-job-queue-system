import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { createBullBoard } from '@bull-board/api';
import { BullMQAdapter } from '@bull-board/api/bullMQAdapter';
import { ExpressAdapter } from '@bull-board/express';

import { config } from '../config';
import { logger } from '../config/logger';
import jobsRouter from './routes/jobs.routes';
import { getQueueHealth } from './controllers/queues.controller';
import { authMiddleware } from './middlewares/auth.middleware';
import { emailQueue, pdfQueue, notificationQueue, imageQueue, redisConnection } from '../queues';
import { startWorkers, stopWorkers } from '../workers';
import { prisma } from '../services/audit.service';

const app = express();

app.use(helmet());
app.use(cors());
app.use(express.json({ limit: '10mb' }));

// Rate limiter on /api/
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100,
  message: { error: 'Too many requests, please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
});
app.use('/api/', apiLimiter);

// ── Bull Board Setup ───────────────────────────────────────────
const serverAdapter = new ExpressAdapter();
serverAdapter.setBasePath('/admin/queues');
createBullBoard({
  queues: [
    new BullMQAdapter(emailQueue),
    new BullMQAdapter(pdfQueue),
    new BullMQAdapter(notificationQueue),
    new BullMQAdapter(imageQueue),
  ],
  serverAdapter,
});

// Admin dashboard route (UI)
app.use('/admin/queues', serverAdapter.getRouter());

// ── API Routes ─────────────────────────────────────────────────
app.use('/api/v1/jobs', jobsRouter);

// Direct queue health endpoint (PRD §9.2: GET /api/v1/queues/health)
app.get('/api/v1/queues/health', authMiddleware, getQueueHealth);

// General liveness probe (no auth required for load balancers)
app.get('/api/v1/health', (_req, res) => {
  res.json({
    status: 'ok',
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

// ── Server & Worker Lifecycle ──────────────────────────────────
let server: any;

const startServer = () => {
  server = app.listen(config.port, () => {
    logger.info(`Server running on port ${config.port}`);
    logger.info(`Bull Board available at http://localhost:${config.port}/admin/queues`);
    logger.info(`API endpoints live at http://localhost:${config.port}/api/v1/jobs`);
    startWorkers();
  });
};

// ── Graceful Shutdown Handler ──────────────────────────────────
const gracefulShutdown = async (signal: string) => {
  logger.info(`Received ${signal}. Commencing graceful shutdown...`);

  if (server) {
    server.close(() => {
      logger.info('HTTP server closed');
    });
  }

  try {
    await stopWorkers();
    await redisConnection.quit();
    logger.info('Redis connection closed');
    await prisma.$disconnect();
    logger.info('Database connection closed');
    process.exit(0);
  } catch (err) {
    logger.error({ err }, 'Error during graceful shutdown');
    process.exit(1);
  }
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

startServer();

export default app;
