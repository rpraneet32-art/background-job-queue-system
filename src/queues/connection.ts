import IORedis from 'ioredis';
import { config } from '../config';

// Reusable Redis connection for BullMQ to share
export const redisConnection = new IORedis({
  host: config.redis.host,
  port: config.redis.port,
  maxRetriesPerRequest: null, // Required by BullMQ
});

redisConnection.on('error', (err) => {
  console.error('Redis connection error:', err);
});
