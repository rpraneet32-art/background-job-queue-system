import { Worker } from 'bullmq';
import { emailWorker } from './email.worker';
import { pdfWorker } from './pdf.worker';
import { notificationWorker } from './notification.worker';
import { imageWorker } from './image.worker';
import { AuditService } from '../services/audit.service';
import { logger } from '../config/logger';

const workers = [emailWorker, pdfWorker, notificationWorker, imageWorker];

workers.forEach((worker: Worker) => {
  worker.on('active', (job) => {
    AuditService.updateJobStatus(job.id as string, 'active');
  });

  worker.on('completed', (job, result) => {
    AuditService.updateJobStatus(job.id as string, 'completed', {
      attempts: job.attemptsMade,
      result,
    });
  });

  worker.on('failed', (job, err) => {
    if (job) {
      AuditService.updateJobStatus(job.id as string, 'failed', {
        attempts: job.attemptsMade,
        errorMessage: err.message,
      });
    }
  });

  worker.on('error', (err) => {
    logger.error({ err, workerName: worker.name }, 'Worker emitted error');
  });
});

export const startWorkers = () => {
  logger.info('Workers started listening for jobs');
};
