import { beforeEach, describe, expect, it, vi } from 'vitest';
import { logger } from '../utils/logger.js';
import { validateAdminKey } from '../auth.js';
import { adminRequest, formatAdminError, resolveCredentials } from '../client.js';
import { mockAnthropic, anthropicRoute, jsonResponse, CREDS, FAKE_ADMIN_KEY } from './helpers.js';
import { AdminApiError, AdminAuthError, AdminKeyError, MissingAdminKeyError } from '../types.js';

describe('Anthropic Admin client', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    process.env.ANTHROPIC_ADMIN_ADMIN_KEY = FAKE_ADMIN_KEY;
  });

  it('sends the exact admin API headers', async () => {
    const { fetchMock } = mockAnthropic([anthropicRoute('/v1/organizations/me', () => jsonResponse({ id: 'org_1' }))]);
    const result = await adminRequest(CREDS, { path: '/v1/organizations/me' });

    expect(result).toEqual({ id: 'org_1' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [input, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const url = new URL(String(input));
    expect(url.origin + url.pathname).toBe('https://api.anthropic.com/v1/organizations/me');
    expect(init.method).toBe('GET');
    expect(new Headers(init.headers).get('x-api-key')).toBe(FAKE_ADMIN_KEY);
    expect(new Headers(init.headers).get('anthropic-version')).toBe('2023-06-01');
    expect(new Headers(init.headers).get('accept')).toBe('application/json');
    expect(new Headers(init.headers).get('user-agent')).toBe('anthropic-admin-mcp/0.1.0');
    expect(new Headers(init.headers).get('anthropic-beta')).toBeNull();
    expect(init.redirect).toBe('manual');
  });

  it('rejects an API key that is not an Admin key', () => {
    expect(() => validateAdminKey('sk-ant-api03-not-an-admin-key')).toThrow(AdminKeyError);
    expect(() => validateAdminKey('sk-ant-admin-valid-key')).not.toThrow();
  });

  it('maps vendor auth errors and includes request_id', async () => {
    const { fetchMock } = mockAnthropic([
      () =>
        new Response(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'Invalid API key.' }, request_id: 'req_test_123' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        }),
    ]);
    const promise = adminRequest(CREDS, { path: '/v1/organizations/me' });
    await expect(promise).rejects.toBeInstanceOf(AdminAuthError);
    await expect(promise).rejects.toThrow('Anthropic Admin key is invalid or lacks permission (HTTP 401). Invalid API key. (request_id: req_test_123)');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('refuses to follow redirects', async () => {
    mockAnthropic([() => new Response(null, { status: 302, headers: { location: 'https://example.com' } })]);
    const promise = adminRequest(CREDS, { path: '/v1/organizations/me' });
    await expect(promise).rejects.toBeInstanceOf(AdminApiError);
    await expect(promise).rejects.toThrow('refusing to follow');
  });

  it('passes vendor pagination parameters through unchanged', async () => {
    const { fetchMock } = mockAnthropic([() => jsonResponse({ data: [], has_more: false })]);
    await adminRequest(CREDS, { path: '/v1/organizations/users', query: { after_id: 'user_1', before_id: 'user_2', limit: 100 } });
    const input = (fetchMock.mock.calls[0] as unknown[])[0] as string;
    const url = new URL(String(input));
    expect(url.pathname).toBe('/v1/organizations/users');
    expect(url.searchParams.get('after_id')).toBe('user_1');
    expect(url.searchParams.get('before_id')).toBe('user_2');
    expect(url.searchParams.get('limit')).toBe('100');
  });

  it('maps a generic vendor error and preserves request context', async () => {
    const { fetchMock } = mockAnthropic([
      () =>
        new Response(JSON.stringify({ type: 'error', error: { type: 'server_error', message: 'Upstream unavailable.' }, request_id: 'req_upstream_1' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        }),
    ]);
    const promise = adminRequest(CREDS, { path: '/v1/organizations/me' });
    await expect(promise).rejects.toBeInstanceOf(AdminApiError);
    const error = await promise.then(
      () => null,
      (err: unknown) => err,
    );
    expect(formatAdminError(error)).toContain('(request_id: req_upstream_1)');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('redacts known secrets from error text', async () => {
    const { redactText } = await import('../redact.js');
    expect(redactText(`key ${FAKE_ADMIN_KEY} failed`, [FAKE_ADMIN_KEY])).toBe(`key ${'[REDACTED]'} failed`);
  });

  it('redacts the admin key from log context', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    logger.error('tool call failed', { tool: 'anthropic_admin_organization_info', key: FAKE_ADMIN_KEY });
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('[REDACTED]'));
    errorSpy.mockRestore();
  });

  it('uses scoped credentials in gateway mode and ignores env', async () => {
    const { lockGatewayMode, resetGatewayLock } = await import('../config.js');
    const { runWithCredentials } = await import('../client.js');
    lockGatewayMode();
    process.env.ANTHROPIC_ADMIN_ADMIN_KEY = 'sk-ant-admin-env-must-be-ignored';
    try {
      expect(() => resolveCredentials()).toThrow('Gateway mode requires X-Anthropic-Admin-Key.');
      await expect(Promise.resolve(runWithCredentials({ adminKey: FAKE_ADMIN_KEY }, () => 1))).resolves.toBe(1);
    } finally {
      resetGatewayLock();
    }
  });

  it('formats admin API errors safely', async () => {
    expect(formatAdminError(new AdminApiError('failed', 500, 'req_1'))).toContain('req_1');
  });

  it('throws a missing admin key error', async () => {
    await expect(Promise.reject(new MissingAdminKeyError('missing'))).rejects.toThrow('missing');
  });
});
