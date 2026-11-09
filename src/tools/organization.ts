import { READ_ONLY } from './shared.js';
import type { ToolDef } from './types.js';
import { adminRequest } from '../client.js';

export const ORGANIZATION_TOOLS: ToolDef[] = [
  {
    tier: 'read',
    tool: {
      name: 'anthropic_admin_organization_info',
      description: 'Get information about the Anthropic organization targeted by the admin API key.',
      inputSchema: { type: 'object', properties: {} },
      annotations: READ_ONLY,
    },
    handler: async (_args, creds) => adminRequest(creds, { path: '/v1/organizations/me' }),
  },
];
