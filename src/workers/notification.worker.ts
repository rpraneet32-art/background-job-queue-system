import { Worker, Job } from 'bullmq';
import * as admin from 'firebase-admin';
import { notificationQueueName, redisConnection } from '../queues';
import { config } from '../config';
import { logger } from '../config/logger';

let isFirebaseInitialized = false;

if (config.firebase.projectId && config.firebase.clientEmail && config.firebase.privateKey) {
  admin.initializeApp({
    credential: admin.credential.cert({
      projectId: config.firebase.projectId,
      clientEmail: config.firebase.clientEmail,
      privateKey: config.firebase.privateKey.replace(/\\n/g, '\n'),
    }),
  });
  isFirebaseInitialized = true;
  logger.info('Firebase Admin initialized');
} else {
  logger.warn('Firebase config missing. Notifications will be mocked.');
}

export const notificationWorker = new Worker(
  notificationQueueName,
  async (job: Job) => {
    logger.info({ jobId: job.id }, 'Processing notification job');
    const { tokens, title, body, data } = job.data;

    if (!tokens || !Array.isArray(tokens) || tokens.length === 0) {
      throw new Error('tokens array is required');
    }

    if (!isFirebaseInitialized) {
      logger.info({ jobId: job.id, tokens, title }, 'Mock sending notification');
      // Simulate network delay
      await new Promise(r => setTimeout(r, 500));
      return { successCount: tokens.length, failureCount: 0, mocked: true };
    }

    const message = {
      notification: { title, body },
      data,
      tokens,
    };

    const response = await admin.messaging().sendMulticast(message);
    logger.info({ jobId: job.id, success: response.successCount }, 'Notifications sent');

    return {
      successCount: response.successCount,
      failureCount: response.failureCount,
    };
  },
  {
    connection: redisConnection,
    concurrency: 20,
  }
);
