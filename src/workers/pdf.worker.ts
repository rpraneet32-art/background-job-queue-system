import { Worker, Job } from 'bullmq';
import puppeteer from 'puppeteer';
import { pdfQueueName, redisConnection } from '../queues';
import { StorageService } from '../services/storage.service';
import { logger } from '../config/logger';

export const pdfWorker = new Worker(
  pdfQueueName,
  async (job: Job) => {
    logger.info({ jobId: job.id }, 'Processing PDF job');
    const { htmlTemplate, filename } = job.data;

    if (!htmlTemplate) {
      throw new Error('htmlTemplate is required');
    }

    const browser = await puppeteer.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox']
    });

    try {
      const page = await browser.newPage();
      await page.setContent(htmlTemplate, { waitUntil: 'networkidle0' });
      const pdfBuffer = await page.pdf({ format: 'A4', printBackground: true });
      
      const key = `pdfs/${job.id}/${filename || 'document.pdf'}`;
      await StorageService.uploadBuffer(Buffer.from(pdfBuffer), key, 'application/pdf');

      const url = await StorageService.getSignedDownloadUrl(key);
      logger.info({ jobId: job.id, key }, 'PDF generated and uploaded');

      return { key, url };
    } finally {
      await browser.close();
    }
  },
  {
    connection: redisConnection,
    concurrency: 4,
  }
);
