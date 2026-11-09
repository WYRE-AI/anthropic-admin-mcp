import { adminRequest } from '../client.js';
import { cursorQuery } from './shared.js';
import { READ_ONLY } from './shared.js';
import type { ToolDef } from './types.js';

export const API_KEY_TOOLS: ToolDef[] = [
  {
    tier: 'read',
    tool: {
      name: 'anthropic_admin_api_keys_list',
      description: 'List Anthropic API keys. Returns metadata and partial hints only; secret values are never returned.',
      inputSchema: {
        type: 'object',
        properties: {
          after_id: { type: 'string', description: 'Return results before this API key ID.' },
          before_id: { type: 'string', description: 'Return results after this API key ID.' },
          limit: { type: 'integer', minimum: 1, maximum: 1000, description: 'Maximum number of results to return (1-1000). Default 20.' },
          status: { type: 'string', enum: ['active', 'archived', 'expired', 'inactive'], description: 'Filter by key status.' },
          workspace_id: { type: 'string', description: 'Filter by workspace ID.' },
          created_by_user_id: { type: 'string', description: 'Filter by user ID that created the key.' },
        },
      },
      annotations: READ_ONLY,
    },
    handler: async (args, creds) =>
      adminRequest(creds, {
        path: '/v1/organizations/api_keys',
        query: {
          ...cursorQuery(args, 20, 1000),
          ...(args.status === undefined ? {} : { status: String(args.status) }),
          ...(args.workspace_id === undefined ? {} : { workspace_id: String(args.workspace_id) }),
          ...(args.created_by_user_id === undefined ? {} : { created_by_user_id: String(args.created_by_user_id) }),
        },
      }),
  },
  {
    tier: 'read',
    tool: {
      name: 'anthropic_admin_api_key_get',
      description: 'Get metadata for one Anthropic API key. The secret value is never returned.',
      inputSchema: { type: 'object', properties: { api_key_id: { type: 'string', description: 'API key ID from the API key list.' } }, required: ['api_key_id'] },
      annotations: READ_ONLY,
    },
    handler: async (args, creds) => adminRequest(creds, { path: `/v1/organizations/api_keys/${requiredArg(args, 'api_key_id')}` }),
  },
];

function requiredArg(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  if (typeof value !== 'string' || value.length === 0) throw new Error(`Missing required parameter: ${key}.`);
  return value;
}
