import { vi } from 'vitest';
import type { AnthropicAdminCredentials } from '../types.js';
import type { CallToolResult } from '../tools/types.js';

export const FAKE_ADMIN_KEY = 'sk-ant-admin-test-key-not-real-1234567890';

export const CREDS: AnthropicAdminCredentials = { adminKey: FAKE_ADMIN_KEY };

export function textOf(result: CallToolResult): string {
  const block = result.content?.[0];
  if (!block || block.type !== 'text') throw new Error(`Expected text content, got ${JSON.stringify(block)}`);
  return block.text;
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

export interface RecordedCall {
  method: string;
  url: URL;
  headers: Record<string, string>;
  body: string | undefined;
}

export type Route = (call: RecordedCall) => Response | undefined | Promise<Response | undefined>;

export function mockAnthropic(routes: Route[] = []): { calls: RecordedCall[]; fetchMock: ReturnType<typeof vi.fn> } {
  const calls: RecordedCall[] = [];
  const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((value, key) => {
      headers[key] = value;
    });
    const call: RecordedCall = { method: init?.method ?? 'GET', url, headers, body: init?.body === undefined ? undefined : String(init.body) };
    calls.push(call);
    for (const route of routes) {
      const response = await route(call);
      if (response) return response;
    }
    return jsonResponse({ type: 'error', error: { type: 'not_found', message: 'Unmatched request' } }, 404);
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock };
}

export function anthropicRoute(pathname: string, respond: (call: RecordedCall) => Response): Route {
  return (call) => (call.url.pathname === pathname ? respond(call) : undefined);
}
