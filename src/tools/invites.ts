import { adminRequest } from '../client.js';
import { optionalStringArray } from '../validate.js';
import { cursorQuery } from './shared.js';
import { READ_ONLY } from './shared.js';
import type { ToolDef } from './types.js';

export const INVITE_TOOLS: ToolDef[] = [
  {
    tier: 'read',
    tool: {
      name: 'anthropic_admin_invites_list',
      description: 'List pending or historical Anthropic organization invites.',
      inputSchema: {
        type: 'object',
        properties: {
          after_id: { type: 'string', description: 'Return results before this invite ID.' },
          before_id: { type: 'string', description: 'Return results after this invite ID.' },
          limit: { type: 'integer', minimum: 1, maximum: 1000, description: 'Maximum number of results to return (1-1000).' },
          email: { type: 'string', description: 'Filter by invite email address.' },
          roles: { type: 'array', items: { type: 'string' }, description: 'Filter by role names.' },
          statuses: { type: 'array', items: { type: 'string' }, description: 'Filter by status: accepted, expired, or pending.' },
        },
      },
      annotations: READ_ONLY,
    },
    handler: async (args, creds) =>
      adminRequest(creds, {
        path: '/v1/organizations/invites',
        query: {
          ...cursorQuery(args, 100, 1000),
          ...(args.email === undefined ? {} : { email: String(args.email) }),
          ...(args.roles === undefined ? {} : { roles: optionalStringArray(args, 'roles') }),
          ...(args.statuses === undefined ? {} : { statuses: optionalStringArray(args, 'statuses') }),
        },
      }),
  },
  {
    tier: 'read',
    tool: {
      name: 'anthropic_admin_invite_get',
      description: 'Get one Anthropic organization invite by ID.',
      inputSchema: { type: 'object', properties: { invite_id: { type: 'string', description: 'Invite ID from the invites list.' } }, required: ['invite_id'] },
      annotations: READ_ONLY,
    },
    handler: async (args, creds) => adminRequest(creds, { path: `/v1/organizations/invites/${requiredArg(args, 'invite_id')}` }),
  },
];

function requiredArg(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  if (typeof value !== 'string' || value.length === 0) throw new Error(`Missing required parameter: ${key}.`);
  return value;
}
