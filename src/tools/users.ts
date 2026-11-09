import { adminRequest } from '../client.js';
import { optionalStringArray } from '../validate.js';
import { cursorQuery } from './shared.js';
import { READ_ONLY } from './shared.js';
import type { ToolDef } from './types.js';

export const USER_TOOLS: ToolDef[] = [
  {
    tier: 'read',
    tool: {
      name: 'anthropic_admin_users_list',
      description: 'List members of the Anthropic organization. Useful for MSP seat inventory.',
      inputSchema: {
        type: 'object',
        properties: {
          after_id: { type: 'string', description: 'Return results before this user ID.' },
          before_id: { type: 'string', description: 'Return results after this user ID.' },
          limit: { type: 'integer', minimum: 1, maximum: 1000, description: 'Maximum number of results to return (1-1000). Default 20.' },
          email: { type: 'string', description: 'Filter by email address.' },
          roles: { type: 'array', items: { type: 'string' }, description: 'Filter by role names.' },
        },
      },
      annotations: READ_ONLY,
    },
    handler: async (args, creds) =>
      adminRequest(creds, {
        path: '/v1/organizations/users',
        query: {
          ...cursorQuery(args, 20, 1000),
          ...(args.email === undefined ? {} : { email: String(args.email) }),
          ...(args.roles === undefined ? {} : { roles: optionalStringArray(args, 'roles') }),
        },
      }),
  },
  {
    tier: 'read',
    tool: {
      name: 'anthropic_admin_user_get',
      description: 'Get one Anthropic organization user by ID.',
      inputSchema: { type: 'object', properties: { user_id: { type: 'string', description: 'User ID from the users list.' } }, required: ['user_id'] },
      annotations: READ_ONLY,
    },
    handler: async (args, creds) => adminRequest(creds, { path: `/v1/organizations/users/${requiredArg(args, 'user_id')}` }),
  },
];

function requiredArg(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  if (typeof value !== 'string' || value.length === 0) throw new Error(`Missing required parameter: ${key}.`);
  return value;
}
