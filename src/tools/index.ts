import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { formatAdminError, resolveCredentials } from '../client.js';
import { maxResponseChars, parseToolTiers, type ToolTier } from '../config.js';
import { runWithAbortSignal } from '../egress.js';
import { renderSafe } from '../redact.js';
import { ArgumentError, AdminApiError, AdminAuthError, AdminKeyError, AdminNotFoundError, AdminPermissionError, AdminRateLimitError, MissingAdminKeyError } from '../types.js';
import type { AnthropicAdminCredentials } from '../types.js';
import { logger } from '../utils/logger.js';
import { ANALYTICS_TOOLS } from './analytics.js';
import { API_KEY_TOOLS } from './api-keys.js';
import { COMPLIANCE_TOOLS } from './compliance.js';
import { COST_REPORT_TOOLS } from './cost-reports.js';
import { INVITE_TOOLS } from './invites.js';
import { ORGANIZATION_TOOLS } from './organization.js';
import { RATE_LIMIT_TOOLS } from './rate-limits.js';
import { USAGE_REPORT_TOOLS } from './usage-reports.js';
import { USER_TOOLS } from './users.js';
import { WORKSPACE_TOOLS } from './workspaces.js';
import type { CallToolResult, ToolArgs, ToolDef } from './types.js';

export const ALL_TOOL_DEFS: readonly ToolDef[] = [
  ...ORGANIZATION_TOOLS,
  ...USER_TOOLS,
  ...INVITE_TOOLS,
  ...WORKSPACE_TOOLS,
  ...API_KEY_TOOLS,
  ...USAGE_REPORT_TOOLS,
  ...COST_REPORT_TOOLS,
  ...ANALYTICS_TOOLS,
  ...COMPLIANCE_TOOLS,
  ...RATE_LIMIT_TOOLS,
];

export interface Toolset {
  tiers: ReadonlySet<ToolTier>;
  tools: Tool[];
  dispatch: (name: string, args: unknown, signal?: AbortSignal) => Promise<CallToolResult>;
}

export function toolsetForTiers(tiers: ReadonlySet<ToolTier>): Toolset {
  const enabled = ALL_TOOL_DEFS.filter((def) => tiers.has(def.tier));
  const byName = new Map(enabled.map((def) => [def.tool.name, def]));
  const tools = enabled.map((def) => def.tool);

  async function dispatch(name: string, rawArgs: unknown, signal?: AbortSignal): Promise<CallToolResult> {
    const def = byName.get(name);
    if (!def || !tiers.has(def.tier)) {
      return errorResult(`Unknown tool: ${name}`);
    }

    const started = Date.now();
    let creds: AnthropicAdminCredentials | undefined;
    try {
      const resolvedCreds = resolveCredentials();
      const args = pickDeclaredArgs(def.tool, rawArgs);
      const value = await runWithAbortSignal(signal, () => def.handler(args, resolvedCreds));
      logger.info('Tool call succeeded', { tool: name, tier: def.tier, ms: Date.now() - started });
      return { content: [{ type: 'text', text: renderSafe(value, maxResponseChars(), [resolvedCreds.adminKey]) }] };
    } catch (err) {
      const redactedKey = creds?.adminKey;
      const message = renderSafe(describeError(err), 4000, redactedKey ? [redactedKey] : []);
      logger.warn('Tool call failed', { tool: name, tier: def.tier, ms: Date.now() - started });
      return errorResult(message);
    }
  }

  return { tiers, tools, dispatch };
}

export function getDefaultToolset(): Toolset {
  const tiers = parseToolTiers(process.env.ANTHROPIC_ADMIN_TOOL_TIERS);
  return toolsetForTiers(tiers);
}

export function pickDeclaredArgs(tool: Tool, args: unknown): ToolArgs {
  const declared = Object.keys(tool.inputSchema.properties ?? {});
  const source = args && typeof args === 'object' && !Array.isArray(args) ? (args as ToolArgs) : {};
  const output: ToolArgs = {};
  for (const key of declared) {
    if (Object.prototype.hasOwnProperty.call(source, key)) output[key] = source[key];
  }
  return output;
}

function errorResult(message: string): CallToolResult {
  return { content: [{ type: 'text', text: `Error: ${message}` }], isError: true };
}

function describeError(err: unknown): string {
  if (err instanceof AdminAuthError) return err.message;
  if (err instanceof AdminKeyError) return err.message;
  if (err instanceof AdminNotFoundError) return `Anthropic Admin resource not found: ${err.message}`;
  if (err instanceof AdminPermissionError) return err.message;
  if (err instanceof AdminRateLimitError) return err.message;
  if (err instanceof AdminApiError) return formatAdminError(err);
  if (err instanceof ArgumentError) return err.message;
  if (err instanceof AdminPermissionError) return err.message;
  if (err instanceof MissingAdminKeyError) return err.message;
  if (err instanceof Error) return err.message;
  return 'Unexpected error while calling the Anthropic Admin API.';
}
