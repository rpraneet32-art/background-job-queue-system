import { Queue } from 'bullmq';
import { redisConnection } from './connection';

export const imageQueueName = 'imageQueue';

export const imageQueue = new Queue(imageQueueName, {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 3,
    backoff: {
      type: 'fixed',
      delay: 10000,
    },
    removeOnComplete: { age: 24 * 3600, count: 1000 },
    removeOnFail: { age: 7 * 24 * 3600 },
  },
});
