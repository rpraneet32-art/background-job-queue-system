import { Request, Response } from 'express';
import { emailQueue, pdfQueue, notificationQueue, imageQueue } from '../../queues';
import { Queue } from 'bullmq';
import { logger } from '../../config/logger';

const queuesMap: Record<string, Queue> = {
  emailQueue: emailQueue,
  pdfQueue: pdfQueue,
  notificationQueue: notificationQueue,
  imageQueue: imageQueue,
};

/**
 * GET /api/v1/jobs/:queueName
 * List jobs in a queue, filterable by state.
 * Query params: ?state=waiting|active|completed|failed|delayed&start=0&end=24
 */
export const listJobs = async (req: Request, res: Response) => {
  try {
    const queueName = req.params.queueName as string;
    const state = (req.query.state as string) || 'waiting';
    const start = parseInt(req.query.start as string, 10) || 0;
    const end = parseInt(req.query.end as string, 10) || 24;

    const queue = queuesMap[queueName];
    if (!queue) {
      res.status(404).json({ error: `Queue "${queueName}" not found` });
      return;
    }

    const validStates = ['waiting', 'active', 'completed', 'failed', 'delayed'];
    if (!validStates.includes(state)) {
      res.status(400).json({
        error: `Invalid state "${state}". Must be one of: ${validStates.join(', ')}`,
      });
      return;
    }

    const jobs = await queue.getJobs([state as any], start, end);

    const jobSummaries = await Promise.all(
      jobs.map(async (job: any) => ({
        id: job.id,
        name: job.name,
        data: job.data,
        status: await job.getState(),
        attempts: job.attemptsMade,
        timestamp: job.timestamp,
        processedOn: job.processedOn,
        finishedOn: job.finishedOn,
        failedReason: job.failedReason,
      }))
    );

    res.json({
      queue: queueName,
      state,
      total: jobSummaries.length,
      jobs: jobSummaries,
    });
  } catch (err: any) {
    logger.error({ err }, 'Failed to list jobs');
    res.status(500).json({ error: 'Failed to list jobs', message: err.message });
  }
};

/**
 * DELETE /api/v1/jobs/:queueName/:jobId
 * Cancel a waiting job or remove a completed/failed job record.
 */
export const cancelJob = async (req: Request, res: Response) => {
  try {
    const queueName = req.params.queueName as string;
    const jobId = req.params.jobId as string;

    const queue = queuesMap[queueName];
    if (!queue) {
      res.status(404).json({ error: `Queue "${queueName}" not found` });
      return;
    }

    const job = await queue.getJob(jobId);
    if (!job) {
      res.status(404).json({ error: 'Job not found' });
      return;
    }

    const state = await job.getState();

    if (state === 'waiting' || state === 'delayed') {
      await job.remove();
      // Update audit record
      const { AuditService } = await import('../../services/audit.service');
      await AuditService.updateJobStatus(jobId, 'cancelled');
      res.json({ message: `Job ${jobId} cancelled successfully`, previousState: state });
      return;
    }

    if (state === 'completed' || state === 'failed') {
      await job.remove();
      res.json({ message: `Job ${jobId} record removed`, previousState: state });
      return;
    }

    res.status(400).json({
      error: `Cannot cancel job in "${state}" state. Only waiting, delayed, completed, or failed jobs can be cancelled/removed.`,
    });
  } catch (err: any) {
    logger.error({ err }, 'Failed to cancel job');
    res.status(500).json({ error: 'Failed to cancel job', message: err.message });
  }
};

/**
 * GET /api/v1/queues/health
 * Return queue depth, active worker count, and failure rate per queue.
 */
export const getQueueHealth = async (_req: Request, res: Response) => {
  try {
    const healthData: Record<string, any> = {};

    for (const [name, queue] of Object.entries(queuesMap)) {
      const [waiting, active, completed, failed, delayed] = await Promise.all([
        queue.getWaitingCount(),
        queue.getActiveCount(),
        queue.getCompletedCount(),
        queue.getFailedCount(),
        queue.getDelayedCount(),
      ]);

      const total = completed + failed;
      const failureRate = total > 0 ? ((failed / total) * 100).toFixed(2) + '%' : '0%';

      healthData[name] = {
        waiting,
        active,
        completed,
        failed,
        delayed,
        failureRate,
      };
    }

    res.json({
      status: 'ok',
      timestamp: new Date().toISOString(),
      queues: healthData,
    });
  } catch (err: any) {
    logger.error({ err }, 'Failed to get queue health');
    res.status(500).json({ error: 'Failed to get queue health', message: err.message });
  }
};
