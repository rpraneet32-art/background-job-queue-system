import { redisConnection } from '../queues/connection';
import { logger } from '../config/logger';

export const IdempotencyService = {
  /**
   * Check if an idempotency key exists in Redis.
   * Returns the cached response string if found, or null otherwise.
   */
  async check(key: string): Promise<string | null> {
    try {
      return await redisConnection.get(`idempotency:${key}`);
    } catch (err) {
      logger.error({ err, key }, 'Failed to check idempotency key in Redis');
      return null;
    }
  },

  /**
   * Store an idempotency key with its response payload and TTL (default 24h).
   */
  async store(key: string, value: string, ttlSeconds: number = 86400): Promise<void> {
    try {
      await redisConnection.set(`idempotency:${key}`, value, 'EX', ttlSeconds);
    } catch (err) {
      logger.error({ err, key }, 'Failed to store idempotency key in Redis');
    }
  },
};
