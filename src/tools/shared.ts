import type { ToolAnnotations } from '@modelcontextprotocol/sdk/types.js';
import type { ToolArgs } from './types.js';


export const READ_ONLY: ToolAnnotations = { readOnlyHint: true, openWorldHint: true };

export const MAX_LIST_LIMIT = 5000;

export const CURSOR_PAGING_PROPS = {
  after_id: { type: 'string', description: 'Return results before this resource ID.' },
  before_id: { type: 'string', description: 'Return results after this resource ID.' },
  limit: { type: 'integer', minimum: 1, maximum: MAX_LIST_LIMIT, description: `Maximum number of results to return (1-${MAX_LIST_LIMIT}).` },
} as const;

export const TOKEN_PAGING_PROPS = {
  page: { type: 'integer', minimum: 0, description: 'Zero-based page token. Default 0.' },
  limit: { type: 'integer', minimum: 1, maximum: 1000, description: 'Maximum number of results to return. Default varies by endpoint.' },
} as const;

export function cursorQuery(
  args: ToolArgs,
  defaultLimit = 20,
  maxLimit = MAX_LIST_LIMIT,
): Record<string, string | number | boolean | readonly string[]> {
  const limit = args.limit === undefined ? defaultLimit : Number(args.limit);
  const query: Record<string, string | number | boolean | readonly string[]> = {};
  if (args.after_id !== undefined) query.after_id = String(args.after_id);
  if (args.before_id !== undefined) query.before_id = String(args.before_id);
  if (args.limit !== undefined) query.limit = Math.min(limit, maxLimit);
  return query;
}

export function tokenQuery(args: ToolArgs, defaultLimit = 20, maxLimit = 1000): Record<string, string | number | boolean | readonly string[]> {
  const limit = args.limit === undefined ? defaultLimit : Number(args.limit);
  const query: Record<string, string | number | boolean | readonly string[]> = {};
  if (args.page !== undefined) query.page = Number(args.page);
  if (args.limit !== undefined) query.limit = Math.min(limit, maxLimit);
  return query;
}

export function booleanQuery(args: ToolArgs, key: string): Record<string, boolean | undefined> {
  const value = args[key];
  if (value === undefined) return {};
  if (typeof value !== 'boolean') throw new Error(`Parameter ${key} must be a boolean.`);
  return { [key]: value };
}
