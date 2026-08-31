import { Worker, Job } from 'bullmq';
import puppeteer from 'puppeteer';
import { pdfQueueName, redisConnection } from '../queues';
import { StorageService } from '../services/storage.service';
import { TemplateService } from '../services/template.service';
import { logger } from '../config/logger';
import { PermanentError, TransientError } from './errors';

export const pdfWorker = new Worker(
  pdfQueueName,
  async (job: Job) => {
    logger.info({ jobId: job.id, attempt: job.attemptsMade + 1 }, 'Processing PDF job');
    const { template, data, htmlTemplate, filename } = job.data;

    if (!template && !htmlTemplate) {
      throw new PermanentError('Either named "template" or raw "htmlTemplate" is required');
    }

    let finalHtml = '';
    if (template) {
      try {
        finalHtml = TemplateService.renderPdfTemplate(template, data || {});
      } catch (err: any) {
        throw new PermanentError(`Failed to render PDF template "${template}": ${err.message}`);
      }
    } else {
      finalHtml = htmlTemplate;
    }

    let browser;
    try {
      browser = await puppeteer.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
        timeout: 30000, // 30s launch timeout (PRD §FR-2.5)
      });

      const page = await browser.newPage();
      page.setDefaultNavigationTimeout(30000);
      page.setDefaultTimeout(30000);

      await page.setContent(finalHtml, { waitUntil: 'load', timeout: 30000 });
      const pdfBuffer = await page.pdf({
        format: 'A4',
        printBackground: true,
        margin: { top: '20px', right: '20px', bottom: '20px', left: '20px' },
      });

      const safeFilename = filename || `${template || 'document'}-${job.id}.pdf`;
      const key = `pdfs/${job.id}/${safeFilename}`;

      await StorageService.uploadBuffer(Buffer.from(pdfBuffer), key, 'application/pdf');
      const downloadUrl = await StorageService.getSignedDownloadUrl(key, 3600); // 1h expiry

      logger.info({ jobId: job.id, key }, 'PDF successfully generated and stored');

      return {
        key,
        downloadUrl,
        filename: safeFilename,
        sizeBytes: pdfBuffer.length,
        generatedAt: new Date().toISOString(),
      };
    } catch (err: any) {
      logger.error({ err, jobId: job.id }, 'PDF generation failed');
      if (err instanceof PermanentError) throw err;
      throw new TransientError(`Puppeteer/PDF generation error: ${err.message}`);
    } finally {
      if (browser) {
        await browser.close().catch(() => {});
      }
    }
  },
  {
    connection: redisConnection,
    concurrency: 4, // CPU-bound
  }
);
