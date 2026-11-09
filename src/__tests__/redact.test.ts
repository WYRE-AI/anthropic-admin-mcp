import { describe, expect, it } from 'vitest';
import { maxUpstreamBytes } from '../config.js';
import { redactText, redactValue, REDACTED, renderSafe } from '../redact.js';
import { FAKE_ADMIN_KEY } from './helpers.js';

const FULL_KEY = 'sk-ant-admin01-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA-BBBBBBAA';

describe('redaction', () => {
  it('removes known secrets and anything shaped like a full Anthropic key', () => {
    expect(redactText(`a ${FAKE_ADMIN_KEY} b`, [FAKE_ADMIN_KEY])).toBe(`a ${REDACTED} b`);
    expect(redactText(`x-api-key: ${FULL_KEY}`)).toBe(`x-api-key: ${REDACTED}`);
    expect(redactText('Authorization: Bearer abc.def-ghi')).toBe(`Authorization: ${REDACTED}`);
  });

  it('keeps the vendor partial key hint and ID fields (inventory data, not secrets)', () => {
    const body = {
      id: 'apikey_01',
      partial_key_hint: 'sk-ant-api03-R2D...igAA',
      api_key_id: 'apikey_01',
      api_key_ids: ['apikey_01'],
      token_type: 'uncached_input_tokens',
      total_tokens: 1234,
    };
    expect(JSON.parse(renderSafe(body, 10_000))).toEqual(body);
  });

  it('redacts string values under credential-named keys', () => {
    expect(redactValue({ 'x-api-key': 'k', authorization: 'Bearer y', api_key: 'z', nested: [{ password: 'p' }] })).toEqual({
      'x-api-key': REDACTED,
      authorization: REDACTED,
      api_key: REDACTED,
      nested: [{ password: REDACTED }],
    });
  });

  it('serializes tool output compactly (no pretty-print whitespace counted against the cap)', () => {
    expect(renderSafe({ data: [{ id: 'a' }], has_more: false }, 10_000)).toBe('{"data":[{"id":"a"}],"has_more":false}');
  });

  it('caps upstream bodies at 4 MiB by default', () => {
    delete process.env.ANTHROPIC_ADMIN_MAX_UPSTREAM_BYTES;
    expect(maxUpstreamBytes()).toBe(4 * 1024 * 1024);
  });

  it('redacts before truncating so a key cannot survive as a prefix', () => {
    const out = renderSafe(`${'x'.repeat(10)}${FULL_KEY}`, 30);
    expect(out).not.toContain('sk-ant-admin01-AAAA');
  });
});
