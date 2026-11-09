import { adminRequest } from '../client.js';
import { booleanQuery, cursorQuery } from './shared.js';
import { READ_ONLY } from './shared.js';
import type { ToolDef } from './types.js';

export const WORKSPACE_TOOLS: ToolDef[] = [
  {
    tier: 'read',
    tool: {
      name: 'anthropic_admin_workspaces_list',
      description: 'List Anthropic organization workspaces, including archived or default workspaces when requested.',
      inputSchema: {
        type: 'object',
        properties: {
          after_id: { type: 'string', description: 'Return results before this workspace ID.' },
          before_id: { type: 'string', description: 'Return results after this workspace ID.' },
          limit: { type: 'integer', minimum: 1, maximum: 1000, description: 'Maximum number of results to return (1-1000).' },
          include_archived: { type: 'boolean', description: 'Include archived workspaces.' },
          include_default: { type: 'boolean', description: 'Include default workspaces.' },
        },
      },
      annotations: READ_ONLY,
    },
    handler: async (args, creds) =>
      adminRequest(creds, {
        path: '/v1/organizations/workspaces',
        query: {
          ...cursorQuery(args, 100, 1000),
          ...booleanQuery(args, 'include_archived'),
          ...booleanQuery(args, 'include_default'),
        },
      }),
  },
  {
    tier: 'read',
    tool: {
      name: 'anthropic_admin_workspace_get',
      description: 'Get one Anthropic organization workspace by ID.',
      inputSchema: { type: 'object', properties: { workspace_id: { type: 'string', description: 'Workspace ID from the workspaces list.' } }, required: ['workspace_id'] },
      annotations: READ_ONLY,
    },
    handler: async (args, creds) => adminRequest(creds, { path: `/v1/organizations/workspaces/${requiredArg(args, 'workspace_id')}` }),
  },
  {
    tier: 'read',
    tool: {
      name: 'anthropic_admin_workspace_members_list',
      description: 'List members of one Anthropic organization workspace.',
      inputSchema: {
        type: 'object',
        properties: {
          workspace_id: { type: 'string', description: 'Workspace ID.' },
          after_id: { type: 'string', description: 'Return results before this user ID.' },
          before_id: { type: 'string', description: 'Return results after this user ID.' },
          limit: { type: 'integer', minimum: 1, maximum: 1000, description: 'Maximum number of results to return (1-1000).' },
        },
        required: ['workspace_id'],
      },
      annotations: READ_ONLY,
    },
    handler: async (args, creds) =>
      adminRequest(creds, {
        path: `/v1/organizations/workspaces/${requiredArg(args, 'workspace_id')}/members`,
        query: cursorQuery(args, 100, 1000),
      }),
  },
  {
    tier: 'read',
    tool: {
      name: 'anthropic_admin_workspace_member_get',
      description: 'Get one member of an Anthropic organization workspace.',
      inputSchema: { type: 'object', properties: { workspace_id: { type: 'string' }, user_id: { type: 'string' } }, required: ['workspace_id', 'user_id'] },
      annotations: READ_ONLY,
    },
    handler: async (args, creds) =>
      adminRequest(creds, { path: `/v1/organizations/workspaces/${requiredArg(args, 'workspace_id')}/members/${requiredArg(args, 'user_id')}` }),
  },
];

function requiredArg(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  if (typeof value !== 'string' || value.length === 0) throw new Error(`Missing required parameter: ${key}.`);
  return value;
}
