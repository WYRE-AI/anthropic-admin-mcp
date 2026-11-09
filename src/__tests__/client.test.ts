import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveCredentials, runWithCredentials } from '../client.js';
import { lockGatewayMode, resetGatewayLock } from '../config.js';
import { createServer } from '../server.js';
import { getDefaultToolset } from '../tools/index.js';
import { logger } from '../utils/logger.js';
import { VERSION } from '../version.js';
import {
  always,
  FAKE_ADMIN_KEY,
  FAKE_ENV_ADMIN_KEY,
  FAKE_STANDARD_KEY,
  jsonResponse,
  mockAnthropic,
  textOf,
  vendorError,
} from './helpers.js';

const ORG = 'anthropic_admin_organization_get';

let logSpy: ReturnType<typeof vi.spyOn>;
const logged = () => logSpy.mock.calls.map((c) => c.map(String).join(' ')).join('\n');

beforeEach(() => {
  process.env.ANTHROPIC_ADMIN_KEY = FAKE_ADMIN_KEY;
  process.env.LOG_LEVEL = 'debug';
  logSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  logSpy.mockRestore();
  resetGatewayLock();
  for (const k of ['ANTHROPIC_ADMIN_KEY', 'AUTH_MODE']) delete process.env[k];
  process.env.LOG_LEVEL = 'error';
});

describe('upstream request headers', () => {
  it('sends exactly x-api-key, anthropic-version, accept, user-agent (no beta) and redirect: manual', async () => {
    const { calls } = mockAnthropic([always(() => jsonResponse({ id: 'org_1', type: 'organization', name: 'Contoso' }))]);
    const res = await getDefaultToolset().dispatch(ORG, {});
    expect(res.isError, textOf(res)).toBeFalsy();
    expect(calls).toHaveLength(1);
    expect(calls[0].headers).toEqual({
      'x-api-key': FAKE_ADMIN_KEY,
      'anthropic-version': '2023-06-01',
      accept: 'application/json',
      'user-agent': `anthropic-admin-mcp/${VERSION}`,
    });
    expect(calls[0].redirect).toBe('manual');
  });

  it('adds the analytics beta header only on the two analytics endpoints', async () => {
    const { calls } = mockAnthropic([always(() => jsonResponse({ data: [] }))]);
    const ts = getDefaultToolset();
    for (const tool of ts.tools) {
      const required = tool.inputSchema.required ?? [];
      const args = Object.fromEntries(required.map((k) => [k, k === 'starting_at' ? '2026-11-01' : 'id_1']));
      const res = await ts.dispatch(tool.name, args);
      expect(res.isError, `${tool.name}: ${textOf(res)}`).toBeFalsy();
    }
    expect(calls).toHaveLength(19);
    const withBeta = calls.filter((c) => c.headers['anthropic-beta'] !== undefined);
    expect(withBeta.map((c) => c.url.pathname).sort()).toEqual(['/v1/organizations/analytics/cost', '/v1/organizations/analytics/usage']);
    expect(withBeta.every((c) => c.headers['anthropic-beta'] === 'analytics-usage-cost-2026-08-24')).toBe(true);
    expect(calls.every((c) => c.headers['anthropic-version'] === '2023-06-01' && c.headers['x-api-key'] === FAKE_ADMIN_KEY)).toBe(true);
  });

  it('reports the package version in user-agent', () => {
    expect(VERSION).toMatch(/^\d+\.\d+\.\d+/);
  });
});

describe('admin key validation', () => {
  it.each([FAKE_STANDARD_KEY, 'sk-ant-api03-abc', 'not-a-key', 'sk-ant-xyz-not-admin'])('rejects %j as not an Admin key without calling upstream', async (key) => {
    process.env.ANTHROPIC_ADMIN_KEY = key;
    const { calls } = mockAnthropic([always(() => jsonResponse({}))]);
    const res = await getDefaultToolset().dispatch(ORG, {});
    expect(res.isError).toBe(true);
    expect(textOf(res)).toMatch(/not an Anthropic Admin key/);
    expect(textOf(res)).toMatch(/sk-ant-admin/);
    expect(textOf(res)).not.toContain(key);
    expect(calls).toHaveLength(0);
  });

  it('rejects an admin-prefixed key containing whitespace or control characters', async () => {
    process.env.ANTHROPIC_ADMIN_KEY = 'sk-ant-admin01-abc\r\nX-Injected: 1';
    const { calls } = mockAnthropic([always(() => jsonResponse({}))]);
    const res = await getDefaultToolset().dispatch(ORG, {});
    expect(res.isError).toBe(true);
    expect(textOf(res)).not.toContain('X-Injected');
    expect(calls).toHaveLength(0);
  });

  it('reports a missing key clearly in stdio mode', async () => {
    delete process.env.ANTHROPIC_ADMIN_KEY;
    const { calls } = mockAnthropic();
    const res = await getDefaultToolset().dispatch(ORG, {});
    expect(res.isError).toBe(true);
    expect(textOf(res)).toMatch(/ANTHROPIC_ADMIN_KEY/);
    expect(calls).toHaveLength(0);
  });
});

describe('redirects', () => {
  it.each([301, 302, 303, 307, 308])('refuses HTTP %i and never follows Location', async (status) => {
    const { calls } = mockAnthropic([always(() => new Response(null, { status, headers: { location: 'https://evil.example.net/steal' } }))]);
    const res = await getDefaultToolset().dispatch(ORG, {});
    expect(res.isError).toBe(true);
    expect(textOf(res)).toMatch(new RegExp(`redirect.*HTTP ${status}|HTTP ${status}.*redirect`, 'i'));
    expect(calls).toHaveLength(1);
    expect(calls[0].url.hostname).toBe('api.anthropic.com');
  });
});

describe('error mapping', () => {
  it.each([
    [401, 'authentication_error', /HTTP 401/, /invalid or lacks permission/],
    [403, 'permission_error', /HTTP 403/, /invalid or lacks permission/],
    [404, 'not_found_error', /HTTP 404/, /not found/i],
    [429, 'rate_limit_error', /HTTP 429/, /rate/i],
    [500, 'api_error', /HTTP 500/, /Upstream says/],
    [529, 'overloaded_error', /HTTP 529/, /Upstream says/],
  ])('HTTP %i surfaces status, vendor message and request_id', async (status, type, statusRe, hintRe) => {
    mockAnthropic([always(() => vendorError(status, type, `Upstream says ${type}`, `req_${status}_abc`))]);
    const res = await getDefaultToolset().dispatch(ORG, {});
    expect(res.isError).toBe(true);
    const text = textOf(res);
    expect(text).toMatch(statusRe);
    expect(text).toMatch(hintRe);
    expect(text).toContain(`Upstream says ${type}`);
    expect(text).toContain(`request_id: req_${status}_abc`);
  });

  it('includes Retry-After on 429', async () => {
    mockAnthropic([always(() => jsonResponse({ type: 'error', error: { type: 'rate_limit_error', message: 'slow down' }, request_id: 'req_rl' }, 429, { 'retry-after': '17' }))]);
    const res = await getDefaultToolset().dispatch(ORG, {});
    expect(textOf(res)).toMatch(/Retry after 17s/);
  });

  it('handles a non-JSON error body', async () => {
    mockAnthropic([always(() => new Response('<html>Bad gateway</html>', { status: 502, headers: { 'request-id': 'req_hdr_1' } }))]);
    const res = await getDefaultToolset().dispatch(ORG, {});
    expect(res.isError).toBe(true);
    expect(textOf(res)).toMatch(/HTTP 502/);
    expect(textOf(res)).toContain('request_id: req_hdr_1');
  });

  it('maps a network failure to a clear error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed'); }));
    const res = await getDefaultToolset().dispatch(ORG, {});
    expect(res.isError).toBe(true);
    expect(textOf(res)).toMatch(/could not reach/i);
  });
});

describe('the admin key never leaks', () => {
  const FULL_LOOKING_KEY = 'sk-ant-admin01-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA-BBBBBBAA';

  it('is redacted when the vendor echoes it in an error message, and absent from logs', async () => {
    mockAnthropic([always(() => vendorError(401, 'authentication_error', `invalid x-api-key: ${FAKE_ADMIN_KEY}`))]);
    const res = await getDefaultToolset().dispatch(ORG, {});
    expect(res.isError).toBe(true);
    expect(textOf(res)).not.toContain(FAKE_ADMIN_KEY);
    expect(textOf(res)).toContain('[REDACTED]');
    expect(logged()).not.toContain(FAKE_ADMIN_KEY);
  });

  it('is redacted from successful output that happens to contain it', async () => {
    mockAnthropic([always(() => jsonResponse({ note: `key=${FAKE_ADMIN_KEY}` }))]);
    const res = await getDefaultToolset().dispatch(ORG, {});
    expect(textOf(res)).not.toContain(FAKE_ADMIN_KEY);
  });

  it('a gateway (header) key is redacted from errors and logs too', async () => {
    lockGatewayMode();
    delete process.env.ANTHROPIC_ADMIN_KEY;
    mockAnthropic([always(() => vendorError(500, 'api_error', `boom ${FULL_LOOKING_KEY}`))]);
    const res = await runWithCredentials({ adminKey: FULL_LOOKING_KEY }, () => getDefaultToolset().dispatch(ORG, {}));
    expect(textOf(res)).not.toContain(FULL_LOOKING_KEY);
    expect(logged()).not.toContain(FULL_LOOKING_KEY);
  });

  it('the logger redacts the per-request gateway key even when it is too short to match the key pattern', () => {
    // 'sk-ant-admin-gw-key9' is a valid prefix but below the 20-char shape rule, so only exact-match redaction catches it.
    const SHORT_GATEWAY_KEY = 'sk-ant-admin-gw-key9';
    lockGatewayMode();
    delete process.env.ANTHROPIC_ADMIN_KEY;
    runWithCredentials({ adminKey: SHORT_GATEWAY_KEY }, () => {
      logger.warn(`message with ${SHORT_GATEWAY_KEY}`, { echoed: SHORT_GATEWAY_KEY });
    });
    expect(logSpy).toHaveBeenCalled();
    expect(logged()).not.toContain(SHORT_GATEWAY_KEY);
    expect(logged()).toContain('[REDACTED]');
  });

  it('an unexpected internal error never echoes raw error text', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error(`socket closed for ${FAKE_ADMIN_KEY}`); }));
    const res = await getDefaultToolset().dispatch(ORG, {});
    expect(res.isError).toBe(true);
    expect(textOf(res)).not.toContain(FAKE_ADMIN_KEY);
    expect(logged()).not.toContain(FAKE_ADMIN_KEY);
  });

  it('nothing logged during a full successful call contains the key', async () => {
    mockAnthropic([always(() => jsonResponse({ id: 'org_1' }))]);
    await getDefaultToolset().dispatch(ORG, {});
    expect(logSpy).toHaveBeenCalled();
    expect(logged()).not.toContain(FAKE_ADMIN_KEY);
  });
});

describe('credential source', () => {
  it('stdio/env mode reads ANTHROPIC_ADMIN_KEY', () => {
    expect(resolveCredentials()).toEqual({ adminKey: FAKE_ADMIN_KEY });
  });

  it('gateway mode never falls back to the environment', async () => {
    process.env.ANTHROPIC_ADMIN_KEY = FAKE_ENV_ADMIN_KEY;
    process.env.AUTH_MODE = 'gateway';
    expect(() => resolveCredentials()).toThrow(/X-Anthropic-Admin-Key/);
    const { calls } = mockAnthropic([always(() => jsonResponse({}))]);
    const res = await getDefaultToolset().dispatch(ORG, {});
    expect(res.isError).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it('gateway mode uses the per-request key, not env', async () => {
    process.env.ANTHROPIC_ADMIN_KEY = FAKE_ENV_ADMIN_KEY;
    lockGatewayMode();
    const { calls } = mockAnthropic([always(() => jsonResponse({ id: 'org_1' }))]);
    const res = await runWithCredentials({ adminKey: FAKE_ADMIN_KEY }, () => getDefaultToolset().dispatch(ORG, {}));
    expect(res.isError).toBeFalsy();
    expect(calls[0].headers['x-api-key']).toBe(FAKE_ADMIN_KEY);
  });
});

describe('end to end over MCP (mocked upstream)', () => {
  it('tools/list returns 19 read-only tools and tools/call round-trips a read', async () => {
    const { calls } = mockAnthropic([
      (call) =>
        call.url.pathname === '/v1/organizations/api_keys'
          ? jsonResponse({
              data: [{ id: 'apikey_01', type: 'api_key', name: 'prod', status: 'active', partial_key_hint: 'sk-ant-api03-R2D...igAA', workspace_id: 'wrkspc_01' }],
              has_more: false,
              first_id: 'apikey_01',
              last_id: 'apikey_01',
            })
          : undefined,
    ]);
    const server = createServer(getDefaultToolset());
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    const client = new Client({ name: 'e2e', version: '0.0.0' });
    await client.connect(clientSide);
    try {
      const { tools } = await client.listTools();
      expect(tools).toHaveLength(19);
      expect(tools.every((t) => t.annotations?.readOnlyHint === true && t.annotations?.destructiveHint !== true)).toBe(true);

      const result = (await client.callTool({ name: 'anthropic_admin_api_keys_list', arguments: { status: 'active', limit: 1 } })) as {
        isError?: boolean;
        content: Array<{ type: string; text: string }>;
      };
      expect(result.isError).toBeFalsy();
      const body = JSON.parse(result.content[0].text);
      expect(body.data[0]).toMatchObject({ id: 'apikey_01', partial_key_hint: 'sk-ant-api03-R2D...igAA', workspace_id: 'wrkspc_01' });
      expect(body).toMatchObject({ has_more: false, first_id: 'apikey_01', last_id: 'apikey_01' });
      expect(calls).toHaveLength(1);
      expect(calls[0].url.search).toBe('?limit=1&status=active');
    } finally {
      await client.close();
      await server.close();
    }
  });
});
