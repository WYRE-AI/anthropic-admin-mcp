import { adminRequest } from '../client.js';
import { optionalStringArray, requiredString } from '../validate.js';
import { tokenQuery } from './shared.js';
import { READ_ONLY } from './shared.js';
import type { ToolDef } from './types.js';

export const COST_REPORT_TOOLS: ToolDef[] = [
  {
    tier: 'read',
    tool: {
      name: 'anthropic_admin_cost_report',
      description: 'Get Anthropic cost report in USD for the organization.',
      inputSchema: {
        type: 'object',
        properties: {
          starting_at: { type: 'string', description: 'RFC 3339 start timestamp.' },
          ending_at: { type: 'string', description: 'RFC 3339 end timestamp.' },
          bucket_width: { type: 'string', enum: ['1d'], description: 'Time bucket width. Only 1d is supported.' },
          limit: { type: 'integer', minimum: 1, maximum: 1000, description: 'Maximum number of results to return (1-1000).' },
          page: { type: 'integer', minimum: 0, description: 'Zero-based page token. Default 0.' },
          group_by: { type: 'array', items: { type: 'string' }, description: 'Fields to group by: description or workspace_id.' },
        },
        required: ['starting_at'],
      },
      annotations: READ_ONLY,
    },
    handler: async (args, creds) =>
      adminRequest(creds, {
        path: '/v1/organizations/cost_report',
        query: {
          ...tokenQuery(args, 20, 1000),
          starting_at: requiredString(args, 'starting_at', 128),
          ...(args.ending_at === undefined ? {} : { ending_at: String(args.ending_at) }),
          ...(args.bucket_width === undefined ? {} : { bucket_width: String(args.bucket_width) }),
          ...(optionalStringArray(args, 'group_by') === undefined ? {} : { group_by: optionalStringArray(args, 'group_by') }),
        },
      }),
  },
];
