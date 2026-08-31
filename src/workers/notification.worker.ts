import { Worker, Job } from 'bullmq';
import { initializeApp, cert } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import { notificationQueueName, redisConnection } from '../queues';
import { config } from '../config';
import { logger } from '../config/logger';
import { PermanentError, TransientError } from './errors';

let isFirebaseInitialized = false;

if (config.firebase.projectId && config.firebase.clientEmail && config.firebase.privateKey) {
  try {
    initializeApp({
      credential: cert({
        projectId: config.firebase.projectId,
        clientEmail: config.firebase.clientEmail,
        privateKey: config.firebase.privateKey.replace(/\\n/g, '\n'),
      }),
    });
    isFirebaseInitialized = true;
    logger.info('Firebase Admin initialized for push notifications');
  } catch (err) {
    logger.error({ err }, 'Failed to initialize Firebase Admin');
  }
} else {
  logger.warn('Firebase config missing. Notifications will run in simulated/mock mode.');
}

export const notificationWorker = new Worker(
  notificationQueueName,
  async (job: Job) => {
    logger.info({ jobId: job.id, attempt: job.attemptsMade + 1 }, 'Processing notification job');
    const { channel = 'push', tokens, recipients, title, body, data } = job.data;

    const targets = tokens || recipients;
    if (!targets || !Array.isArray(targets) || targets.length === 0) {
      throw new PermanentError('Notification requires at least one target in "tokens" or "recipients"');
    }

    if (!title || !body) {
      throw new PermanentError('"title" and "body" are required for notification');
    }

    // ── In-App Notification Channel ──
    if (channel === 'in-app') {
      logger.info({ jobId: job.id, recipientCount: targets.length }, 'Dispatched in-app notification');
      const recipientStatuses = targets.map((recipient) => ({
        recipient,
        status: 'delivered',
        channel: 'in-app',
        deliveredAt: new Date().toISOString(),
      }));

      return {
        channel: 'in-app',
        total: targets.length,
        delivered: targets.length,
        failed: 0,
        recipientStatuses,
      };
    }

    // ── Push Notification Channel (FCM or Mock) ──
    if (!isFirebaseInitialized) {
      logger.info({ jobId: job.id, targetCount: targets.length, title }, 'Mock push notification dispatched');
      await new Promise((resolve) => setTimeout(resolve, 300)); // Simulate async provider latency

      const recipientStatuses = targets.map((token) => ({
        token,
        status: 'delivered',
        channel: 'push',
        deliveredAt: new Date().toISOString(),
      }));

      return {
        channel: 'push',
        mocked: true,
        total: targets.length,
        delivered: targets.length,
        failed: 0,
        recipientStatuses,
      };
    }

    try {
      const message = {
        notification: { title, body },
        data: data || {},
        tokens: targets,
      };

      const response = await getMessaging().sendEachForMulticast(message);

      const recipientStatuses = targets.map((token, index) => {
        const resp = response.responses[index];
        return {
          token,
          status: resp.success ? 'delivered' : 'failed',
          error: resp.error ? resp.error.message : undefined,
          messageId: resp.messageId,
        };
      });

      logger.info(
        { jobId: job.id, successCount: response.successCount, failureCount: response.failureCount },
        'Push notifications sent via FCM'
      );

      return {
        channel: 'push',
        total: targets.length,
        delivered: response.successCount,
        failed: response.failureCount,
        recipientStatuses,
      };
    } catch (err: any) {
      logger.error({ err, jobId: job.id }, 'Push notification provider error');
      throw new TransientError(`FCM delivery failure: ${err.message}`);
    }
  },
  {
    connection: redisConnection,
    concurrency: 20,
  }
);
