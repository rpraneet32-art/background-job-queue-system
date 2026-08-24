import { Worker, Job } from 'bullmq';
import sharp from 'sharp';
import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
import { imageQueueName, redisConnection } from '../queues';
import { StorageService } from '../services/storage.service';
import { config } from '../config';
import { logger } from '../config/logger';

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
  const chunks = [];
  for await (const chunk of stream) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export const imageWorker = new Worker(
  imageQueueName,
  async (job: Job) => {
    logger.info({ jobId: job.id }, 'Processing image job');
    const { sourceKey, variants } = job.data;
    // variants is array of { suffix: string, width: number, height: number, format: 'jpeg'|'webp' }

    if (!sourceKey || !variants) {
      throw new Error('sourceKey and variants are required');
    }

    // 1. Fetch original image
    const getCmd = new GetObjectCommand({
      Bucket: config.s3.bucketName,
      Key: sourceKey,
    });
    
    const { Body } = await s3Client.send(getCmd);
    if (!Body) throw new Error('Could not read source image from storage');
    
    const originalBuffer = await streamToBuffer(Body);

    const results = [];
    
    // 2. Process variants
    for (const variant of variants) {
      const { suffix, width, height, format } = variant;
      
      let sharpInstance = sharp(originalBuffer).resize(width, height, { fit: 'inside' });
      let contentType = 'image/jpeg';
      
      if (format === 'webp') {
        sharpInstance = sharpInstance.webp({ quality: 80 });
        contentType = 'image/webp';
      } else {
        sharpInstance = sharpInstance.jpeg({ quality: 80 });
      }

      const processedBuffer = await sharpInstance.toBuffer();
      const newKey = `${sourceKey.split('.')[0]}_${suffix}.${format || 'jpg'}`;
      
      await StorageService.uploadBuffer(processedBuffer, newKey, contentType);
      results.push({ variant: suffix, key: newKey });
    }

    logger.info({ jobId: job.id }, 'Image variants processed');
    return { results };
  },
  {
    connection: redisConnection,
    concurrency: 6,
  }
);
