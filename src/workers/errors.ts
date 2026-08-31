import { UnrecoverableError } from 'bullmq';

/**
 * Transient error that should be retried per queue retry policy.
 */
export class TransientError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TransientError';
  }
}

/**
 * Permanent error that should NOT be retried (unrecoverable).
 * Throws BullMQ UnrecoverableError under the hood.
 */
export class PermanentError extends UnrecoverableError {
  constructor(message: string) {
    super(message);
    this.name = 'PermanentError';
  }
}
