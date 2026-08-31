import { Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { emailQueue, pdfQueue, notificationQueue, imageQueue } from '../../queues';
import { AuditService } from '../../services/audit.service';
import { prisma } from '../../services/audit.service';
import { IdempotencyService } from '../../services/idempotency.service';
import { Job, Queue } from 'bullmq';
import { logger } from '../../config/logger';

const queuesMap: Record<string, Queue> = {
  email: emailQueue,
  pdf: pdfQueue,
  notification: notificationQueue,
  image: imageQueue,
};

export const enqueueJob = (type: 'email' | 'pdf' | 'notification' | 'image') => {
  return async (req: Request, res: Response) => {
    try {
      const payload = req.body;
      const requestedBy = (req as any).user || 'unknown';
      const queue = queuesMap[type];

      // ── Idempotency check ──
      const idempotencyKey = payload.idempotencyKey;
      if (idempotencyKey) {
        const existing = await IdempotencyService.check(idempotencyKey);
        if (existing) {
          logger.info({ idempotencyKey }, 'Duplicate job request detected — returning cached response');
          res.status(202).json(JSON.parse(existing));
          return;
        }
      }

      const jobId = uuidv4();

      // ── Build BullMQ job options ──
      const jobOptions: any = {
        jobId,
        ...payload.jobOptions,
      };

      // Priority support (lower number = higher priority in BullMQ)
      if (payload.priority) {
        jobOptions.priority = payload.priority;
      }

      // Scheduled / delayed job support
      if (payload.scheduleAt) {
        const delayMs = new Date(payload.scheduleAt).getTime() - Date.now();
        if (delayMs > 0) {
          jobOptions.delay = delayMs;
        }
      }

      // 1. Add to BullMQ
      await queue.add(type, payload, jobOptions);

      // 2. Add to Audit DB
      const maxAttempts = queue.opts.defaultJobOptions?.attempts || 1;
      const initialStatus = jobOptions.delay ? 'delayed' : 'waiting';
      await AuditService.logJobCreated(jobId, queue.name, type, payload, maxAttempts, requestedBy);

      // 3. Build response
      const response = {
        jobId,
        queue: queue.name,
        status: initialStatus,
        statusUrl: `/api/v1/jobs/${queue.name}/${jobId}`,
      };

      // 4. Store idempotency key
      if (idempotencyKey) {
        await IdempotencyService.store(idempotencyKey, JSON.stringify(response));
      }

      // 5. Return 202 Accepted
      res.status(202).json(response);
    } catch (err: any) {
      logger.error({ err, type }, 'Failed to enqueue job');
      res.status(500).json({ error: 'Failed to enqueue job', message: err.message });
    }
  };
};

export const getJobStatus = async (req: Request, res: Response) => {
  try {
    const queueName = req.params.queueName as string;
    const jobId = req.params.jobId as string;

    // Check DB first for historical record
    const dbRecord = await prisma.jobRecord.findUnique({
      where: { id: jobId },
    });

    if (dbRecord) {
      res.json(dbRecord);
      return;
    }

    // Fallback to check Redis if somehow not in DB
    const queue = Object.values(queuesMap).find((q) => q.name === queueName);
    if (!queue) {
      res.status(404).json({ error: 'Queue not found' });
      return;
    }

    const job = await queue.getJob(jobId);
    if (!job) {
      res.status(404).json({ error: 'Job not found' });
      return;
    }

    const state = await job.getState();
    res.json({
      id: job.id,
      queueName: queue.name,
      status: state,
      attempts: job.attemptsMade,
      result: job.returnvalue,
      errorMessage: job.failedReason,
    });
  } catch (err: any) {
    logger.error({ err }, 'Failed to fetch job');
    res.status(500).json({ error: 'Failed to fetch job', message: err.message });
  }
};

export const retryJob = async (req: Request, res: Response) => {
  try {
    const queueName = req.params.queueName as string;
    const jobId = req.params.jobId as string;
    const queue = Object.values(queuesMap).find((q) => q.name === queueName);
    if (!queue) {
      res.status(404).json({ error: 'Queue not found' });
      return;
    }

    const job = await queue.getJob(jobId);
    if (!job) {
      res.status(404).json({ error: 'Job not found' });
      return;
    }

    const state = await job.getState();
    if (state !== 'failed') {
      res.status(400).json({ error: 'Only failed jobs can be retried' });
      return;
    }

    await job.retry();
    await AuditService.updateJobStatus(jobId, 'waiting', { errorMessage: 'Retried manually' });

    res.json({ message: 'Job queued for retry', jobId });
  } catch (err: any) {
    logger.error({ err }, 'Failed to retry job');
    res.status(500).json({ error: 'Failed to retry job', message: err.message });
  }
};
