import { describe, expect, it } from 'vitest';
import { redactText, renderSafe } from '../redact.js';

describe('Anthropic Admin redaction', () => {
  it('redacts the admin key from text', () => {
    expect(redactText('Authorization: Bearer sk-ant-admin-secret-value', ['sk-ant-admin-secret-value'])).toBe('Authorization: Bearer [REDACTED]');
  });

  it('redacts nested API key fields', () => {
    expect(renderSafe({ api_key: 'sk-ant-admin-secret-value', name: 'test' }, 1000, ['sk-ant-admin-secret-value'])).toContain('[REDACTED]');
  });
});
