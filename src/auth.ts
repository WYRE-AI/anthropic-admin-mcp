import { AdminKeyError } from './types.js';

export const ADMIN_KEY_PREFIX = 'sk-ant-admin';

/**
 * Accepts only Anthropic Admin keys. Standard API keys (sk-ant-api...) are
 * rejected up front because they cannot call the Admin API. The key is also
 * restricted to visible ASCII so it can never inject header lines. No error
 * message here ever includes the key.
 */
export function validateAdminKey(raw: string): string {
  const key = raw.trim();
  if (!key) throw new AdminKeyError('No Anthropic Admin key was provided.');
  if (!key.startsWith(ADMIN_KEY_PREFIX)) {
    throw new AdminKeyError(
      `This is not an Anthropic Admin key. The Admin API only accepts keys that start with "${ADMIN_KEY_PREFIX}" (Claude Console > Settings > Admin keys); standard API keys do not work.`,
    );
  }
  if (!/^[\x21-\x7e]+$/.test(key)) throw new AdminKeyError('The Anthropic Admin key contains invalid characters.');
  return key;
}
