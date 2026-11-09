import { AsyncLocalStorage } from 'node:async_hooks';

const callerSignals = new AsyncLocalStorage<AbortSignal>();
let transport: typeof fetch = globalThis.fetch;

export function setTransport(override: typeof fetch): void {
  transport = override;
}

export function outboundFetch(input: string | URL, init: RequestInit): Promise<Response> {
  return transport(input, { ...init, redirect: 'manual' });
}

export function runWithAbortSignal<T>(signal: AbortSignal | undefined, fn: () => T): T {
  return signal ? callerSignals.run(signal, fn) : fn();
}

export function outboundSignal(ignoreCaller = false): AbortSignal {
  const timeout = AbortSignal.timeout(30_000);
  const caller = !ignoreCaller ? callerSignals.getStore() : undefined;
  return caller ? AbortSignal.any([timeout, caller]) : timeout;
}

export async function readBoundedText(res: Response, maxBytes: number, where: string): Promise<string> {
  const declared = Number.parseInt(res.headers.get('content-length') ?? '', 10);
  if (Number.isFinite(declared) && declared > maxBytes) {
    await res.body?.cancel().catch(() => undefined);
    throw new Error(`Anthropic Admin response for ${where} exceeded ${maxBytes} bytes.`);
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
      throw new Error(`Anthropic Admin response for ${where} exceeded ${maxBytes} bytes.`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}
