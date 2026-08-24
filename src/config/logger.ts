import pino from 'pino';
import { config } from './index';

export const logger = pino({
  level: config.env === 'development' ? 'debug' : 'info',
  transport: config.env === 'development'
    ? {
        target: 'pino-pretty',
        options: {
          colorize: true,
          translateTime: 'SYS:standard',
        },
      }
    : undefined,
});
