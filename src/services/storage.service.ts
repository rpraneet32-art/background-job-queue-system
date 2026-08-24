import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { config } from '../config';
import { logger } from '../config/logger';

const s3Client = new S3Client({
  endpoint: config.s3.endpoint,
  region: config.s3.region,
  credentials: {
    accessKeyId: config.s3.accessKey,
    secretAccessKey: config.s3.secretKey,
  },
  forcePathStyle: true, // Required for MinIO
});

export const StorageService = {
  async uploadBuffer(buffer: Buffer, key: string, contentType: string): Promise<string> {
    try {
      const command = new PutObjectCommand({
        Bucket: config.s3.bucketName,
        Key: key,
        Body: buffer,
        ContentType: contentType,
      });
      await s3Client.send(command);
      logger.info({ key }, 'File uploaded successfully to storage');
      return key;
    } catch (err) {
      logger.error({ err, key }, 'Failed to upload file to storage');
      throw err;
    }
  },

  async getSignedDownloadUrl(key: string, expiresIn = 3600): Promise<string> {
    try {
      const command = new GetObjectCommand({
        Bucket: config.s3.bucketName,
        Key: key,
      });
      const url = await getSignedUrl(s3Client, command, { expiresIn });
      return url;
    } catch (err) {
      logger.error({ err, key }, 'Failed to generate signed url');
      throw err;
    }
  }
};
