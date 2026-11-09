import { logger } from './utils/logger.js';
import { AdminKeyError } from './types.js';

const ADMIN_KEY_PREFIX = 'sk-ant-admin';

export function validateAdminKey(key: string): string {
  const value = key.trim();
  if (!value.startsWith(ADMIN_KEY_PREFIX)) {
    throw new AdminKeyError('Anthropic Admin key rejected: this is not an Admin key. Admin keys start with "sk-ant-admin".');
  }
  logger.debug('Validated Anthropic Admin API key prefix');
  return value;
}
