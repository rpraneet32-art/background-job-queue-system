import { Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { emailQueue, pdfQueue, notificationQueue, imageQueue } from '../../queues';
import { AuditService } from '../../services/audit.service';
import { prisma } from '../../services/audit.service';
import { Job, Queue } from 'bullmq';

const queuesMap: Record<string, Queue> = {
  email: emailQueue,
  pdf: pdfQueue,
  notification: notificationQueue,
  image: imageQueue,
};

export const enqueueJob = (type: 'email' | 'pdf' | 'notification' | 'image') => {
  return async (req: Request, res: Response) => {
    try {
      const jobId = uuidv4();
      const payload = req.body;
      const requestedBy = (req as any).user || 'unknown';
      const queue = queuesMap[type];
      
      const jobOptions = {
        jobId,
        ...req.body.jobOptions // Allow overriding priority/delay if needed
      };

      // 1. Add to BullMQ
      await queue.add(type, payload, jobOptions);
      
      // 2. Add to Audit DB
      const maxAttempts = queue.opts.defaultJobOptions?.attempts || 1;
      await AuditService.logJobCreated(jobId, queue.name, type, payload, maxAttempts, requestedBy);

      // 3. Return 202 Accepted
      res.status(202).json({
        jobId,
        queue: queue.name,
        status: 'waiting',
        statusUrl: `/api/v1/jobs/${queue.name}/${jobId}`
      });
    } catch (err: any) {
      res.status(500).json({ error: 'Failed to enqueue job', message: err.message });
    }
  };
};

export const getJobStatus = async (req: Request, res: Response) => {
  try {
    const { queueName, jobId } = req.params;
    
    // Check DB first for historical record
    const dbRecord = await prisma.jobRecord.findUnique({
      where: { id: jobId }
    });

    if (dbRecord) {
       res.json(dbRecord);
       return;
    }

    // fallback to check redis if somehow not in DB
    const queue = Object.values(queuesMap).find(q => q.name === queueName);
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
      errorMessage: job.failedReason
    });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch job', message: err.message });
  }
};

export const retryJob = async (req: Request, res: Response) => {
  try {
    const { queueName, jobId } = req.params;
    const queue = Object.values(queuesMap).find(q => q.name === queueName);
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
    res.status(500).json({ error: 'Failed to retry job', message: err.message });
  }
};
