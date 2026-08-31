import { Router } from 'express';
import { z } from 'zod';
import { validatePayload } from '../middlewares/validation.middleware';
import { authMiddleware } from '../middlewares/auth.middleware';
import { enqueueJob, getJobStatus, retryJob } from '../controllers/jobs.controller';
import { listJobs, cancelJob, getQueueHealth } from '../controllers/queues.controller';

const router = Router();

// ─── Zod Schemas ───────────────────────────────────────────────

const emailSchema = z.object({
  to: z.string().email(),
  subject: z.string().min(1),
  templateId: z.string().optional(),      // Named template (e.g. "welcome", "password-reset")
  variables: z.record(z.string(), z.any()).optional(), // Dynamic template variables
  body: z.string().optional(),            // Raw body fallback (used if no templateId)
  isHtml: z.boolean().optional().default(false),
  attachments: z.array(z.any()).optional(),
  priority: z.number().int().min(1).max(10).optional(),
  idempotencyKey: z.string().optional(),
  jobOptions: z.any().optional(),
}).refine(
  (data) => data.templateId || data.body,
  { message: 'Either templateId or body must be provided' }
);

const pdfSchema = z.object({
  template: z.string().optional(),         // Named template (e.g. "invoice", "report", "certificate")
  data: z.record(z.string(), z.any()).optional(),      // JSON data for named template
  htmlTemplate: z.string().optional(),     // Raw HTML fallback
  filename: z.string().min(1),
  priority: z.number().int().min(1).max(10).optional(),
  idempotencyKey: z.string().optional(),
  jobOptions: z.any().optional(),
}).refine(
  (data) => data.template || data.htmlTemplate,
  { message: 'Either template (named) or htmlTemplate (raw HTML) must be provided' }
);

const notificationSchema = z.object({
  channel: z.enum(['push', 'in-app']).optional().default('push'),
  tokens: z.array(z.string()).optional(),       // For push channel
  recipients: z.array(z.string()).optional(),   // Generic recipient IDs
  title: z.string().min(1),
  body: z.string().min(1),
  data: z.record(z.string(), z.any()).optional(),
  scheduleAt: z.string().datetime().optional(), // ISO 8601 for delayed notifications
  priority: z.number().int().min(1).max(10).optional(),
  idempotencyKey: z.string().optional(),
  jobOptions: z.any().optional(),
}).refine(
  (data) => (data.tokens && data.tokens.length > 0) || (data.recipients && data.recipients.length > 0),
  { message: 'Either tokens or recipients must be provided with at least one entry' }
);

const imageSchema = z.object({
  sourceKey: z.string().min(1),
  variants: z.array(
    z.object({
      suffix: z.string(),
      width: z.number().int().positive(),
      height: z.number().int().positive().optional(),
      format: z.enum(['jpeg', 'webp', 'png']).optional(),
      quality: z.number().int().min(1).max(100).optional(),
    })
  ).min(1),
  priority: z.number().int().min(1).max(10).optional(),
  idempotencyKey: z.string().optional(),
  jobOptions: z.any().optional(),
});

// ─── Routes ────────────────────────────────────────────────────

router.use(authMiddleware);

// Queue health (must be before parameterized routes)
router.get('/health', getQueueHealth);

// Job submission
router.post('/email', validatePayload(emailSchema), enqueueJob('email'));
router.post('/pdf', validatePayload(pdfSchema), enqueueJob('pdf'));
router.post('/notification', validatePayload(notificationSchema), enqueueJob('notification'));
router.post('/image', validatePayload(imageSchema), enqueueJob('image'));

// Job listing per queue
router.get('/:queueName', listJobs);

// Job status, retry, cancel
router.get('/:queueName/:jobId', getJobStatus);
router.post('/:queueName/:jobId/retry', retryJob);
router.delete('/:queueName/:jobId', cancelJob);

export default router;
