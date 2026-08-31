import { Worker, Job } from 'bullmq';
import sharp from 'sharp';
import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
import { imageQueueName, redisConnection } from '../queues';
import { StorageService } from '../services/storage.service';
import { config } from '../config';
import { logger } from '../config/logger';
import { PermanentError, TransientError } from './errors';

const s3Client = new S3Client({
  endpoint: config.s3.endpoint,
  region: config.s3.region,
  credentials: {
    accessKeyId: config.s3.accessKey,
    secretAccessKey: config.s3.secretKey,
  },
  forcePathStyle: true,
});

async function streamToBuffer(stream: any): Promise<Buffer> {
  const chunks: any[] = [];
  for await (const chunk of stream) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export const imageWorker = new Worker(
  imageQueueName,
  async (job: Job) => {
    logger.info({ jobId: job.id, attempt: job.attemptsMade + 1 }, 'Processing image job');
    const { sourceKey, variants } = job.data;

    if (!sourceKey || !variants || !Array.isArray(variants) || variants.length === 0) {
      throw new PermanentError('Both "sourceKey" and a non-empty "variants" array are required');
    }

    // 1. Fetch original image from S3 / MinIO
    let originalBuffer: Buffer;
    try {
      const getCmd = new GetObjectCommand({
        Bucket: config.s3.bucketName,
        Key: sourceKey,
      });

      const { Body } = await s3Client.send(getCmd);
      if (!Body) {
        throw new PermanentError(`Source image not found in storage: ${sourceKey}`);
      }
      originalBuffer = await streamToBuffer(Body);
    } catch (err: any) {
      if (err instanceof PermanentError) throw err;
      if (err.name === 'NoSuchKey' || err.$metadata?.httpStatusCode === 404) {
        throw new PermanentError(`Image key "${sourceKey}" does not exist in bucket`);
      }
      throw new TransientError(`Storage fetch error for "${sourceKey}": ${err.message}`);
    }

    // 2. Validate image format with sharp
    try {
      await sharp(originalBuffer).metadata();
    } catch (err: any) {
      throw new PermanentError(`File at "${sourceKey}" is not a valid image format: ${err.message}`);
    }

    // 3. Process each variant
    const processedVariants = [];
    const baseKey = sourceKey.includes('.') ? sourceKey.substring(0, sourceKey.lastIndexOf('.')) : sourceKey;

    for (const variant of variants) {
      const { suffix, width, height, format = 'webp', quality = 80 } = variant;

      if (!suffix || !width) {
        throw new PermanentError('Each variant requires at least "suffix" and "width"');
      }

      let sharpInstance = sharp(originalBuffer).resize(width, height || null, {
        fit: 'inside', // Preserves aspect ratio per PRD §FR-4.2
        withoutEnlargement: true,
      });

      let contentType = 'image/webp';
      let extension = 'webp';

      if (format === 'jpeg' || format === 'jpg') {
        sharpInstance = sharpInstance.jpeg({ quality });
        contentType = 'image/jpeg';
        extension = 'jpg';
      } else if (format === 'png') {
        sharpInstance = sharpInstance.png({ quality });
        contentType = 'image/png';
        extension = 'png';
      } else {
        sharpInstance = sharpInstance.webp({ quality });
        contentType = 'image/webp';
        extension = 'webp';
      }

      const processedBuffer = await sharpInstance.toBuffer();
      const variantKey = `${baseKey}_${suffix}.${extension}`;

      await StorageService.uploadBuffer(processedBuffer, variantKey, contentType);
      const downloadUrl = await StorageService.getSignedDownloadUrl(variantKey, 3600);

      processedVariants.push({
        suffix,
        key: variantKey,
        format: extension,
        width,
        height: height || 'auto',
        sizeBytes: processedBuffer.length,
        downloadUrl,
      });
    }

    logger.info(
      { jobId: job.id, sourceKey, generatedCount: processedVariants.length },
      'All image variants successfully generated'
    );

    return {
      sourceKey,
      variants: processedVariants,
      processedAt: new Date().toISOString(),
    };
  },
  {
    connection: redisConnection,
    concurrency: 6, // CPU-bound
  }
);
