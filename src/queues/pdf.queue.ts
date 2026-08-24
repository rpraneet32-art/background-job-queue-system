import { Queue } from 'bullmq';
import { redisConnection } from './connection';

export const pdfQueueName = 'pdfQueue';

export const pdfQueue = new Queue(pdfQueueName, {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 3,
    backoff: {
      type: 'exponential',
      delay: 5000,
    },
    removeOnComplete: { age: 24 * 3600, count: 1000 },
    removeOnFail: { age: 7 * 24 * 3600 },
  },
});
