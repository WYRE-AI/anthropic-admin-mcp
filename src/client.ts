/**
 * The only path to the Anthropic Admin API. The host is a compile-time
 * constant (never tenant-supplied), so there is no base-URL, host-allowlist,
 * or DNS-pinning layer; what remains is the request contract:
 * - GET only, fixed headers, redirect: "manual" and every 3xx is an error;
 * - the URL is built from an already-encoded path and checked to stay on
 *   https://api.anthropic.com at exactly that path;
 * - response bodies are bounded while streaming;
 * - vendor errors keep HTTP status, error type, message, and request_id.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { validateAdminKey } from './auth.js';
import { ADMIN_KEY_ENV, isGatewayMode, maxUpstreamBytes, requestTimeoutMs } from './config.js';
import { AdminApiError, AdminKeyError, ArgumentError, type AnthropicAdminCredentials } from './types.js';
import { VERSION } from './version.js';

export const ANTHROPIC_API_BASE = 'https://api.anthropic.com';
export const ANTHROPIC_VERSION = '2023-06-01';
export const ANALYTICS_BETA = 'analytics-usage-cost-2026-08-24';

const credentialStore = new AsyncLocalStorage<AnthropicAdminCredentials>();
const callerSignal = new AsyncLocalStorage<AbortSignal>();

/** Runs fn with per-request credentials (gateway mode: from X-Anthropic-Admin-Key). */
export function runWithCredentials<T>(creds: AnthropicAdminCredentials, fn: () => T): T {
  return credentialStore.run(creds, fn);
}

/** The per-request (gateway) key in scope, if any. Used by the logger to redact it exactly. */
export function scopedAdminKey(): string | undefined {
  return credentialStore.getStore()?.adminKey.trim() || undefined;
}

/** Per-request credentials if in scope; otherwise ANTHROPIC_ADMIN_KEY, except in gateway mode, which never reads env. */
export function resolveCredentials(): AnthropicAdminCredentials {
  const scoped = credentialStore.getStore();
  if (scoped) return scoped;
  if (isGatewayMode()) {
    throw new AdminKeyError('No Anthropic Admin key on this request. Gateway mode requires the X-Anthropic-Admin-Key header.');
  }
  const adminKey = process.env[ADMIN_KEY_ENV]?.trim();
  if (!adminKey) throw new AdminKeyError(`No Anthropic Admin key configured. Set ${ADMIN_KEY_ENV}.`);
  return { adminKey };
}

/** Runs fn with the MCP request's cancellation signal, so upstream calls abort when the client cancels or disconnects. */
export function runWithAbortSignal<T>(signal: AbortSignal | undefined, fn: () => T): T {
  return signal ? callerSignal.run(signal, fn) : fn();
}

function requestSignal(): AbortSignal {
  const timeout = AbortSignal.timeout(requestTimeoutMs());
  const caller = callerSignal.getStore();
  return caller ? AbortSignal.any([timeout, caller]) : timeout;
}

export type QueryValue = string | number | boolean | readonly string[];

export interface AdminRequest {
  /** Path with every dynamic segment already validated and percent-encoded. */
  path: string;
  /** Wire names as the vendor expects them, e.g. `roles[]` or `created_at[gte]`. Arrays repeat the key. */
  query?: Record<string, QueryValue | undefined>;
  /** Adds the analytics beta header (analytics usage/cost endpoints only). */
  beta?: boolean;
}

export function buildUrl(path: string, query: AdminRequest['query'] = {}): URL {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) for (const item of value) params.append(key, item);
    else params.append(key, String(value));
  }
  const qs = params.toString();
  const url = new URL(`${path}${qs ? `?${qs}` : ''}`, ANTHROPIC_API_BASE);
  if (url.origin !== ANTHROPIC_API_BASE || url.pathname !== path) {
    throw new ArgumentError('Refusing to call a path outside the Anthropic Admin API.');
  }
  return url;
}

export async function adminGet(creds: AnthropicAdminCredentials, req: AdminRequest): Promise<unknown> {
  const adminKey = validateAdminKey(creds.adminKey);
  const url = buildUrl(req.path, req.query);
  const headers: Record<string, string> = {
    'x-api-key': adminKey,
    'anthropic-version': ANTHROPIC_VERSION,
    accept: 'application/json',
    'user-agent': `anthropic-admin-mcp/${VERSION}`,
  };
  if (req.beta) headers['anthropic-beta'] = ANALYTICS_BETA;

  let res: Response;
  try {
    res = await fetch(url, { method: 'GET', headers, redirect: 'manual', signal: requestSignal() });
  } catch (err) {
    const aborted = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    throw new AdminApiError(
      aborted ? 'The Anthropic Admin API request timed out or was cancelled.' : 'Could not reach the Anthropic Admin API (network error).',
    );
  }

  if ((res.status >= 300 && res.status < 400) || res.type === 'opaqueredirect') {
    await res.body?.cancel().catch(() => undefined);
    throw new AdminApiError(`Anthropic Admin API answered GET ${req.path} with a redirect (HTTP ${res.status}); refusing to follow it.`, res.status);
  }
  if (!res.ok) throw await vendorError(res);

  const text = await readBoundedText(res, maxUpstreamBytes());
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new AdminApiError(`Anthropic Admin API returned a non-JSON body for GET ${req.path}.`, res.status);
  }
}

const MAX_VENDOR_MESSAGE = 1000;

async function vendorError(res: Response): Promise<AdminApiError> {
  const body = await readBoundedText(res, 64 * 1024).catch(() => '');
  let type: string | undefined;
  let message: string | undefined;
  let requestId: string | undefined;
  try {
    const parsed = JSON.parse(body) as { error?: { type?: unknown; message?: unknown }; request_id?: unknown };
    if (typeof parsed.error?.type === 'string') type = parsed.error.type;
    if (typeof parsed.error?.message === 'string') message = parsed.error.message;
    if (typeof parsed.request_id === 'string') requestId = parsed.request_id;
  } catch {
    message = body.trim() || undefined;
  }
  requestId ??= res.headers.get('request-id') ?? undefined;

  const status = res.status;
  const hint =
    status === 401 || status === 403
      ? ': the Admin key is invalid or lacks permission for this endpoint'
      : status === 404
        ? ': resource not found'
        : status === 429
          ? ': rate limited'
          : '';
  const retryAfter = status === 429 ? Number.parseInt(res.headers.get('retry-after') ?? '', 10) : Number.NaN;
  const parts = [
    `Anthropic Admin API error (HTTP ${status}${type ? ` ${type}` : ''})${hint}.`,
    message ? message.slice(0, MAX_VENDOR_MESSAGE) : undefined,
    Number.isFinite(retryAfter) ? `Retry after ${retryAfter}s.` : undefined,
    requestId ? `(request_id: ${requestId})` : undefined,
  ];
  return new AdminApiError(parts.filter(Boolean).join(' '), status, requestId);
}

/** Reads a response body as text, cancelling the stream as soon as it exceeds maxBytes. */
async function readBoundedText(res: Response, maxBytes: number): Promise<string> {
  const tooLarge = () => new AdminApiError(`Anthropic Admin API response exceeded ${maxBytes} bytes; narrow the query with limit or a shorter time range.`);
  const declared = Number.parseInt(res.headers.get('content-length') ?? '', 10);
  if (Number.isFinite(declared) && declared > maxBytes) {
    await res.body?.cancel().catch(() => undefined);
    throw tooLarge();
  }
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw tooLarge();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}
