import { adminRequest } from '../client.js';
import { optionalStringArray } from '../validate.js';
import { cursorQuery } from './shared.js';
import { READ_ONLY } from './shared.js';
import type { ToolDef } from './types.js';

export const COMPLIANCE_TOOLS: ToolDef[] = [
  {
    tier: 'read',
    tool: {
      name: 'anthropic_admin_compliance_activities_list',
      description: 'List Anthropic compliance activity audit events for MSP security review.',
      inputSchema: {
        type: 'object',
        properties: {
          after_id: { type: 'string', description: 'Return results before this activity ID.' },
          before_id: { type: 'string', description: 'Return results after this activity ID.' },
          limit: { type: 'integer', minimum: 1, maximum: 5000, description: 'Maximum number of results to return (1-5000). Default 100.' },
          order: { type: 'string', enum: ['asc', 'desc'], description: 'Sort order.' },
          created_at: {
            type: 'object',
            properties: {
              gt: { type: 'string', description: 'Return activities after this timestamp.' },
              gte: { type: 'string', description: 'Return activities at or after this timestamp.' },
              lt: { type: 'string', description: 'Return activities before this timestamp.' },
              lte: { type: 'string', description: 'Return activities at or before this timestamp.' },
            },
          },
          activity_types: { type: 'array', items: { type: 'string' }, description: 'Filter activity types.' },
          exclude_activity_types: { type: 'array', items: { type: 'string' }, description: 'Exclude activity types.' },
          actor_ids: { type: 'array', items: { type: 'string' }, description: 'Filter actor IDs.' },
          user_ids: { type: 'array', items: { type: 'string' }, description: 'Filter user IDs.' },
        },
      },
      annotations: READ_ONLY,
    },
    handler: async (args, creds) => {
      const createdAt = args.created_at;
      const query: Record<string, string | number | boolean | readonly string[]> = {
        ...cursorQuery(args, 100, 5000),
      };
      if (args.order !== undefined) query.order = String(args.order);
      if (createdAt && typeof createdAt === 'object') {
        const range = createdAt as Record<string, unknown>;
        for (const key of ['gt', 'gte', 'lt', 'lte'] as const) {
          const value = range[key];
          if (value !== undefined) query[`created_at[${key}]`] = String(value);
        }
      }
      const activityTypes = optionalStringArray(args, 'activity_types');
      const excludeActivityTypes = optionalStringArray(args, 'exclude_activity_types');
      const actorIds = optionalStringArray(args, 'actor_ids');
      const userIds = optionalStringArray(args, 'user_ids');
      if (activityTypes !== undefined) query.activity_types = activityTypes;
      if (excludeActivityTypes !== undefined) query.exclude_activity_types = excludeActivityTypes;
      if (actorIds !== undefined) query.actor_ids = actorIds;
      if (userIds !== undefined) query.user_ids = userIds;
      return adminRequest(creds, { path: '/v1/compliance/activities', query });
    },
  },
];
