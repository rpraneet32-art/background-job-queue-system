import { Queue } from 'bullmq';
import { redisConnection } from './connection';

export const notificationQueueName = 'notificationQueue';

export const notificationQueue = new Queue(notificationQueueName, {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 4,
    backoff: {
      type: 'exponential',
      delay: 3000,
    },
    removeOnComplete: { age: 24 * 3600, count: 1000 },
    removeOnFail: { age: 7 * 24 * 3600 },
  },
});
