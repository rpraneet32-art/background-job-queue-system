import { Worker, Job } from 'bullmq';
import nodemailer from 'nodemailer';
import { emailQueueName, redisConnection } from '../queues';
import { config } from '../config';
import { logger } from '../config/logger';
import { TemplateService } from '../services/template.service';
import { PermanentError, TransientError } from './errors';

let transporter: nodemailer.Transporter;

async function setupTransporter() {
  if (config.smtp.host && config.smtp.user) {
    transporter = nodemailer.createTransport({
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.port === 465,
      auth: {
        user: config.smtp.user,
        pass: config.smtp.pass,
      },
    });
  } else {
    logger.info('No SMTP config provided. Creating Ethereal test account...');
    const testAccount = await nodemailer.createTestAccount();
    transporter = nodemailer.createTransport({
      host: 'smtp.ethereal.email',
      port: 587,
      secure: false,
      auth: {
        user: testAccount.user,
        pass: testAccount.pass,
      },
    });
    logger.info(`Ethereal account created: ${testAccount.user}`);
  }
}
setupTransporter();

export const emailWorker = new Worker(
  emailQueueName,
  async (job: Job) => {
    logger.info({ jobId: job.id, attempt: job.attemptsMade + 1 }, 'Processing email job');
    const { to, subject, templateId, variables, body, isHtml, attachments } = job.data;

    if (!to || (!templateId && !body)) {
      throw new PermanentError('Recipient email ("to") and either "templateId" or "body" are required');
    }

    if (!transporter) await setupTransporter();

    let emailHtml = '';
    let emailText = '';

    if (templateId) {
      try {
        emailHtml = TemplateService.renderEmailTemplate(templateId, variables || {});
      } catch (err: any) {
        throw new PermanentError(`Failed to render template "${templateId}": ${err.message}`);
      }
    } else if (isHtml) {
      emailHtml = body;
    } else {
      emailText = body;
    }

    const mailOptions: nodemailer.SendMailOptions = {
      from: config.smtp.from,
      to,
      subject,
      attachments,
    };

    if (emailHtml) mailOptions.html = emailHtml;
    if (emailText) mailOptions.text = emailText;

    try {
      const info = await transporter.sendMail(mailOptions);
      const previewUrl = nodemailer.getTestMessageUrl(info);

      logger.info({ jobId: job.id, messageId: info.messageId, previewUrl }, 'Email sent successfully');

      return {
        messageId: info.messageId,
        provider: 'smtp',
        to,
        subject,
        previewUrl: previewUrl || undefined,
        sentAt: new Date().toISOString(),
      };
    } catch (err: any) {
      logger.error({ err, jobId: job.id }, 'Failed to deliver email');

      // 4xx or syntax errors are permanent; network/timeout issues are transient
      if (err.responseCode && err.responseCode >= 400 && err.responseCode < 500) {
        throw new PermanentError(`SMTP permanent rejection: ${err.message}`);
      }
      throw new TransientError(`SMTP delivery failure: ${err.message}`);
    }
  },
  {
    connection: redisConnection,
    concurrency: 10,
  }
);
