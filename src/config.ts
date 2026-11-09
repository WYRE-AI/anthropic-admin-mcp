export type ToolTier = 'read';

export const ALL_TIERS: readonly ToolTier[] = ['read'];

export const DEFAULT_TIERS: readonly ToolTier[] = ['read'];

export function parseToolTiers(raw: string | undefined): ReadonlySet<ToolTier> {
  const tiers = new Set<ToolTier>();
  for (const part of (raw ?? '').split(',')) {
    const value = part.trim().toLowerCase();
    if (!value) continue;
    if (value !== 'read') {
      throw new Error(`Invalid ANTHROPIC_ADMIN_TOOL_TIERS entry "${value}". Allowed: ${ALL_TIERS.join(',')}.`);
    }
    tiers.add('read');
  }
  if (tiers.size === 0) return new Set(DEFAULT_TIERS);
  return tiers;
}

export function positiveInt(raw: string | undefined, fallback: number, max: number): number {
  const value = Number.parseInt((raw ?? '').trim(), 10);
  if (!Number.isFinite(value) || value <= 0) return fallback;
  return Math.min(value, max);
}

export const MAX_BODY_BYTES = 1024 * 1024;

export function requestTimeoutMs(): number {
  return positiveInt(process.env.ANTHROPIC_ADMIN_REQUEST_TIMEOUT_MS, 30_000, 120_000);
}

export function maxResponseChars(): number {
  return positiveInt(process.env.ANTHROPIC_ADMIN_MAX_RESPONSE_CHARS, 60_000, 1_000_000);
}

export function maxUpstreamBytes(): number {
  return positiveInt(process.env.ANTHROPIC_ADMIN_MAX_UPSTREAM_BYTES, 16 * 1024 * 1024, 128 * 1024 * 1024);
}

export type AuthMode = 'gateway' | 'env';

export const TOOL_TIERS_HEADER = 'x-conduit-tool-tiers';

export function parseAuthMode(raw: string | undefined): AuthMode {
  const value = (raw ?? '').trim().toLowerCase() || 'env';
  if (value !== 'gateway' && value !== 'env') {
    throw new Error(`AUTH_MODE must be "gateway" or "env" (got "${(raw ?? '').trim()}").`);
  }
  return value;
}

let gatewayLocked = false;

export function lockGatewayMode(): void {
  gatewayLocked = true;
}

export function resetGatewayLock(): void {
  gatewayLocked = false;
}

export function isGatewayMode(): boolean {
  if (gatewayLocked) return true;
  try {
    return parseAuthMode(process.env.AUTH_MODE) === 'gateway';
  } catch {
    return true;
  }
}

export function narrowTiers(configured: ReadonlySet<ToolTier>, header: string | undefined): ReadonlySet<ToolTier> {
  if (header === undefined) return configured;
  const requested = new Set(
    header
      .split(',')
      .map((part) => part.trim().toLowerCase())
      .filter(Boolean),
  );
  return new Set(ALL_TIERS.filter((tier) => configured.has(tier) && requested.has(tier)));
}
