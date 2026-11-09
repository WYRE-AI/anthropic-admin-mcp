import { AsyncLocalStorage } from 'node:async_hooks';
import { isGatewayMode, maxUpstreamBytes } from './config.js';
import { outboundFetch, outboundSignal, readBoundedText } from './egress.js';
import { VERSION } from './version.js';
import { AdminApiError, AdminAuthError, AdminKeyError, AdminNotFoundError, AdminPermissionError, AdminRateLimitError, MissingAdminKeyError } from './types.js';
import type { AnthropicAdminCredentials } from './types.js';
import { validateAdminKey } from './auth.js';

const adminApiBaseUrl = 'https://api.anthropic.com';
const credentialStore = new AsyncLocalStorage<AnthropicAdminCredentials>();

export function runWithCredentials<T>(creds: AnthropicAdminCredentials, fn: () => T): T {
  return credentialStore.run(creds, fn);
}

export function resolveCredentials(): AnthropicAdminCredentials {
  const scoped = credentialStore.getStore();
  if (scoped) return scoped;
  if (isGatewayMode()) {
    throw new MissingAdminKeyError('No Anthropic Admin key on this request. Gateway mode requires X-Anthropic-Admin-Key.');
  }
  const adminKey = process.env.ANTHROPIC_ADMIN_ADMIN_KEY?.trim();
  if (!adminKey) {
    throw new MissingAdminKeyError('No Anthropic Admin key configured. Set ANTHROPIC_ADMIN_ADMIN_KEY.');
  }
  return { adminKey };
}

export function adminRequest(creds: AnthropicAdminCredentials, req: {
  method?: 'GET';
  path: string;
  query?: Record<string, string | number | boolean | readonly string[] | undefined>;
  beta?: boolean;
}): Promise<unknown> {
  const adminKey = validateAdminKey(creds.adminKey);
  const url = new URL(adminApiBaseUrl);
  url.pathname = req.path;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(req.query ?? {})) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) query.append(key, String(item));
    } else {
      query.append(key, String(value));
    }
  }
  url.search = query.toString();

  const headers: Record<string, string> = {
    'x-api-key': adminKey,
    'anthropic-version': '2023-06-01',
    accept: 'application/json',
    'user-agent': `anthropic-admin-mcp/${VERSION}`,
  };
  if (req.beta) headers['anthropic-beta'] = 'analytics-usage-cost-2026-08-24';

  return outboundFetch(url, {
    method: 'GET',
    headers,
    redirect: 'manual',
    signal: outboundSignal(false),
  }).then(async (res) => {
      if (res.status >= 300 && res.status < 400) {
        await res.body?.cancel().catch(() => undefined);
        throw new AdminApiError(`Anthropic Admin redirected ${req.path} (HTTP ${res.status}); refusing to follow.`, res.status);
      }
      if (!res.ok) {
        const error = await errorPayload(res);
        if (res.status === 401 || res.status === 403) {
          const errorDetail = error.requestId ? ` (request_id: ${error.requestId})` : '';
          throw new AdminAuthError(`Anthropic Admin key is invalid or lacks permission (HTTP ${res.status}). ${error.message}${errorDetail}`);
        }
        if (res.status === 404) throw new AdminNotFoundError(`Anthropic Admin resource not found (HTTP 404). ${error.message}`);
        if (res.status === 429) throw new AdminRateLimitError(`Anthropic Admin rate-limited the request (HTTP 429). ${error.message}`);
        throw new AdminApiError(`Anthropic Admin API request failed (HTTP ${res.status}). ${error.message}`, res.status, error.requestId);
      }
      const text = await readBoundedText(res, maxUpstreamBytes(), `GET ${req.path}`);
      if (!text) return null;
      const contentType = res.headers.get('content-type') ?? '';
      if (!contentType.includes('json')) return text;
      try {
        return JSON.parse(text) as unknown;
      } catch {
        throw new AdminApiError(`Anthropic Admin returned malformed JSON for GET ${req.path}.`);
      }
    });
}

async function errorPayload(res: Response): Promise<{ message: string; requestId?: string }> {
  const body = await readBoundedText(res, 64 * 1024, 'an error response');
  const data = parseErrorBody(body);
  return { message: data.message || 'Anthropic Admin API returned an error.', requestId: data.requestId };
}

function parseErrorBody(body: string): { message: string; requestId?: string } {
  try {
    const parsed = JSON.parse(body) as { error?: { type?: string; message?: string }; request_id?: string };
    return { message: parsed.error?.message ?? 'Anthropic Admin API returned an error.', requestId: parsed.request_id };
  } catch {
    return { message: body || 'Anthropic Admin API returned an error.' };
  }
}

export function formatAdminError(err: unknown): string {
  if (err instanceof AdminAuthError) return err.message;
  if (err instanceof AdminKeyError) return err.message;
  if (err instanceof AdminNotFoundError) return `Anthropic Admin resource not found: ${err.message}`;
  if (err instanceof AdminPermissionError) return err.message;
  if (err instanceof AdminRateLimitError) return err.message;
  if (err instanceof AdminApiError) {
    const suffix = err.requestId ? ` (request_id: ${err.requestId})` : '';
    return `${err.message}${suffix}`;
  }
  if (err instanceof Error) return err.message;
  return 'Unexpected error while calling the Anthropic Admin API.';
}
