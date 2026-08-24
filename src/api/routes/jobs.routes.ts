import { Router } from 'express';
import { z } from 'zod';
import { validatePayload } from '../middlewares/validation.middleware';
import { authMiddleware } from '../middlewares/auth.middleware';
import { enqueueJob, getJobStatus, retryJob } from '../controllers/jobs.controller';

const router = Router();

// Zod Schemas
const emailSchema = z.object({
  to: z.string().email(),
  subject: z.string().min(1),
  body: z.string().min(1),
  isHtml: z.boolean().optional().default(false),
  attachments: z.array(z.any()).optional(),
  jobOptions: z.any().optional(),
});

const pdfSchema = z.object({
  htmlTemplate: z.string().min(1),
  filename: z.string().min(1),
  jobOptions: z.any().optional(),
});

const notificationSchema = z.object({
  tokens: z.array(z.string()).min(1),
  title: z.string().min(1),
  body: z.string().min(1),
  data: z.record(z.string()).optional(),
  jobOptions: z.any().optional(),
});

const imageSchema = z.object({
  sourceKey: z.string().min(1),
  variants: z.array(
    z.object({
      suffix: z.string(),
      width: z.number().int().positive(),
      height: z.number().int().positive().optional(),
      format: z.enum(['jpeg', 'webp']).optional(),
    })
  ).min(1),
  jobOptions: z.any().optional(),
});

router.use(authMiddleware);

router.post('/email', validatePayload(emailSchema), enqueueJob('email'));
router.post('/pdf', validatePayload(pdfSchema), enqueueJob('pdf'));
router.post('/notification', validatePayload(notificationSchema), enqueueJob('notification'));
router.post('/image', validatePayload(imageSchema), enqueueJob('image'));

router.get('/:queueName/:jobId', getJobStatus);
router.post('/:queueName/:jobId/retry', retryJob);

export default router;
