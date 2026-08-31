import { PrismaClient } from '@prisma/client';
import { logger } from '../config/logger';

export const prisma = new PrismaClient();

export const AuditService = {
  async logJobCreated(
    jobId: string,
    queueName: string,
    type: string,
    payload: any,
    maxAttempts: number,
    requestedBy: string = 'system'
  ) {
    try {
      await prisma.jobRecord.create({
        data: {
          id: jobId,
          queueName,
          type,
          payload,
          status: 'waiting',
          maxAttempts,
          requestedBy,
        },
      });
      logger.debug(`Audit: Job ${jobId} created in DB.`);
    } catch (err) {
      logger.error({ err, jobId }, 'Failed to write job creation to audit log');
    }
  },

  async updateJobStatus(
    jobId: string,
    status: 'waiting' | 'active' | 'completed' | 'failed' | 'delayed' | 'cancelled',
    extra: { attempts?: number; result?: any; errorMessage?: string } = {}
  ) {
    try {
      const data: any = { status };
      
      if (status === 'active') data.startedAt = new Date();
      if (status === 'completed') data.completedAt = new Date();
      if (extra.attempts !== undefined) data.attempts = extra.attempts;
      if (extra.result !== undefined) data.result = extra.result;
      if (extra.errorMessage !== undefined) data.errorMessage = extra.errorMessage;

      await prisma.jobRecord.update({
        where: { id: jobId },
        data,
      });
      logger.debug(`Audit: Job ${jobId} status updated to ${status}.`);
    } catch (err) {
      logger.error({ err, jobId }, 'Failed to update job status in audit log');
    }
  }
};
