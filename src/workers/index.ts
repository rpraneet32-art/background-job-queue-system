import { Worker } from 'bullmq';
import { emailWorker } from './email.worker';
import { pdfWorker } from './pdf.worker';
import { notificationWorker } from './notification.worker';
import { imageWorker } from './image.worker';
import { AuditService } from '../services/audit.service';
import { logger } from '../config/logger';

export const workers = [emailWorker, pdfWorker, notificationWorker, imageWorker];

workers.forEach((worker: Worker) => {
  worker.on('active', (job) => {
    logger.debug({ jobId: job.id, worker: worker.name }, 'Job transitioned to active');
    AuditService.updateJobStatus(job.id as string, 'active');
  });

  worker.on('completed', (job, result) => {
    logger.info({ jobId: job.id, worker: worker.name }, 'Job completed successfully');
    AuditService.updateJobStatus(job.id as string, 'completed', {
      attempts: job.attemptsMade,
      result,
    });
  });

  worker.on('failed', (job, err) => {
    if (job) {
      const willRetry = job.attemptsMade < (job.opts.attempts || 1);
      logger.warn(
        { jobId: job.id, worker: worker.name, attemptsMade: job.attemptsMade, willRetry, err: err.message },
        'Job execution failed'
      );
      AuditService.updateJobStatus(job.id as string, 'failed', {
        attempts: job.attemptsMade,
        errorMessage: err.message,
      });
    }
  });

  worker.on('error', (err) => {
    logger.error({ err, workerName: worker.name }, 'Worker internal error');
  });
});

export const startWorkers = () => {
  logger.info('All background workers initialized and listening for jobs');
};

export const stopWorkers = async () => {
  logger.info('Shutting down background workers gracefully...');
  await Promise.all(workers.map((worker) => worker.close()));
  logger.info('All workers closed');
};
