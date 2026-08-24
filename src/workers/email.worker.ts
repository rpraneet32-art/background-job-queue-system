import { Worker, Job } from 'bullmq';
import nodemailer from 'nodemailer';
import { emailQueueName, redisConnection } from '../queues';
import { config } from '../config';
import { logger } from '../config/logger';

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
    logger.info({ jobId: job.id }, 'Processing email job');
    const { to, subject, body, isHtml, attachments } = job.data;
    
    if (!transporter) await setupTransporter();

    const mailOptions: nodemailer.SendMailOptions = {
      from: config.smtp.from,
      to,
      subject,
      attachments,
    };

    if (isHtml) {
      mailOptions.html = body;
    } else {
      mailOptions.text = body;
    }

    const info = await transporter.sendMail(mailOptions);
    logger.info({ jobId: job.id, messageId: info.messageId }, 'Email sent');

    if (info.messageId && nodemailer.getTestMessageUrl(info)) {
      logger.info({ url: nodemailer.getTestMessageUrl(info) }, 'Preview Ethereal Email');
    }

    return { messageId: info.messageId, provider: 'smtp' };
  },
  {
    connection: redisConnection,
    concurrency: 10,
  }
);
