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
import { emailQueue, pdfQueue, notificationQueue, imageQueue } from '../queues';
import { startWorkers } from '../workers';

const app = express();

app.use(helmet());
app.use(cors());
app.use(express.json());

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100,
  message: 'Too many requests, please try again later.',
});
app.use('/api/', apiLimiter);

// Bull Board setup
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

// Admin dashboard route
app.use('/admin/queues', serverAdapter.getRouter());

// API Routes
app.use('/api/v1/jobs', jobsRouter);

app.get('/api/v1/health', (req, res) => {
  res.json({ status: 'ok', uptime: process.uptime() });
});

// Start server and workers
const startServer = () => {
  app.listen(config.port, () => {
    logger.info(`Server running on port ${config.port}`);
    logger.info(`Bull Board available at http://localhost:${config.port}/admin/queues`);
    startWorkers();
  });
};

startServer();
