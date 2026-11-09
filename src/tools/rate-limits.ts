import { adminRequest } from '../client.js';
import { booleanQuery, tokenQuery } from './shared.js';
import { READ_ONLY } from './shared.js';
import type { ToolDef } from './types.js';

export const RATE_LIMIT_TOOLS: ToolDef[] = [
  {
    tier: 'read',
    tool: {
      name: 'anthropic_admin_rate_limits',
      description: 'Get Anthropic organization rate limits, optionally filtered by group type and model.',
      inputSchema: {
        type: 'object',
        properties: {
          group_type: { type: 'string', description: 'Filter by group type.' },
          model: { type: 'string', description: 'Filter by model.' },
          limit: { type: 'integer', minimum: 1, maximum: 1000, description: 'Maximum number of results to return (1-1000).' },
          page: { type: 'integer', minimum: 0, description: 'Zero-based page token. Default 0.' },
        },
      },
      annotations: READ_ONLY,
    },
    handler: async (args, creds) => adminRequest(creds, { path: '/v1/organizations/rate_limits', query: tokenQuery(args, 20, 1000) }),
  },
  {
    tier: 'read',
    tool: {
      name: 'anthropic_admin_workspace_rate_limits',
      description: 'Get Anthropic workspace rate limits, optionally including inherited limits.',
      inputSchema: {
        type: 'object',
        properties: {
          workspace_id: { type: 'string', description: 'Workspace ID.' },
          group_type: { type: 'string', description: 'Filter by group type.' },
          include_inherited: { type: 'boolean', description: 'Include inherited limits.' },
          limit: { type: 'integer', minimum: 1, maximum: 1000, description: 'Maximum number of results to return (1-1000).' },
          page: { type: 'integer', minimum: 0, description: 'Zero-based page token. Default 0.' },
        },
        required: ['workspace_id'],
      },
      annotations: READ_ONLY,
    },
    handler: async (args, creds) =>
      adminRequest(creds, {
        path: `/v1/organizations/workspaces/${requiredArg(args, 'workspace_id')}/rate_limits`,
        query: {
          ...tokenQuery(args, 20, 1000),
          ...(args.group_type === undefined ? {} : { group_type: String(args.group_type) }),
          ...booleanQuery(args, 'include_inherited'),
        },
      }),
  },
];

function requiredArg(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  if (typeof value !== 'string' || value.length === 0) throw new Error(`Missing required parameter: ${key}.`);
  return value;
}
