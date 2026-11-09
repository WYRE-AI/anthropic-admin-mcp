import { adminRequest } from '../client.js';
import { optionalBool, optionalStringArray, requiredString } from '../validate.js';
import { tokenQuery } from './shared.js';
import { READ_ONLY } from './shared.js';
import type { ToolDef } from './types.js';

export const ANALYTICS_TOOLS: ToolDef[] = [
  {
    tier: 'read',
    tool: {
      name: 'anthropic_admin_analytics_usage',
      description: 'Get Anthropic usage analytics, optionally grouped by actor, API key, model, product, service tier, workspace, user, session, inference geography, speed, context window, or other supported dimension. For MSPs, use it to understand spend and adoption.',
      inputSchema: {
        type: 'object',
        properties: {
          starting_at: { type: 'string', description: 'RFC 3339 start timestamp; within the last 365 days.' },
          ending_at: { type: 'string', description: 'RFC 3339 end timestamp; required when time_bucket_width is set.' },
          time_bucket_width: { type: 'string', enum: ['1d', '1h', '1m'], description: 'Time bucket width; omit for totals.' },
          limit: { type: 'integer', minimum: 1, maximum: 1000, description: 'Maximum number of results to return (1-1000).' },
          page: { type: 'integer', minimum: 0, description: 'Zero-based page token. Default 0.' },
          order: { type: 'string', enum: ['asc', 'desc'], description: 'Sort order.' },
          order_by: { type: 'string', enum: ['total_tokens', 'output_tokens', 'uncached_input_tokens', 'requests', 'time'], description: 'Metric used for ordering.' },
          group_by: { type: 'array', items: { type: 'string' }, description: 'Fields to group by, including actor, actor_type, API key, model, product, service tier, workspace, user profile, session, inference geography, speed, context window, or other supported field.' },
          actor_ids: { type: 'array', items: { type: 'string' }, description: 'Filter actor IDs.' },
          api_key_ids: { type: 'array', items: { type: 'string' }, description: 'Filter API key IDs.' },
          models: { type: 'array', items: { type: 'string' }, description: 'Filter models.' },
          workspace_ids: { type: 'array', items: { type: 'string' }, description: 'Filter workspace IDs.' },
          products: { type: 'array', items: { type: 'string' }, description: 'Filter products.' },
          exclude_deleted_users: { type: 'boolean', description: 'Exclude deleted users.' },
        },
        required: ['starting_at'],
      },
      annotations: READ_ONLY,
    },
    handler: async (args, creds) =>
      adminRequest(creds, {
        path: '/v1/organizations/analytics/usage',
        query: {
          ...tokenQuery(args, 20, 1000),
          starting_at: requiredString(args, 'starting_at', 128),
          ...(args.ending_at === undefined ? {} : { ending_at: String(args.ending_at) }),
          ...(args.time_bucket_width === undefined ? {} : { time_bucket_width: String(args.time_bucket_width) }),
          ...(args.limit === undefined ? {} : { limit: Number(args.limit) }),
          ...(args.page === undefined ? {} : { page: Number(args.page) }),
          ...(args.order === undefined ? {} : { order: String(args.order) }),
          ...(args.order_by === undefined ? {} : { order_by: String(args.order_by) }),
          ...(optionalStringArray(args, 'group_by') === undefined ? {} : { group_by: optionalStringArray(args, 'group_by') }),
          ...(optionalStringArray(args, 'actor_ids') === undefined ? {} : { actor_ids: optionalStringArray(args, 'actor_ids') }),
          ...(optionalStringArray(args, 'api_key_ids') === undefined ? {} : { api_key_ids: optionalStringArray(args, 'api_key_ids') }),
          ...(optionalStringArray(args, 'models') === undefined ? {} : { models: optionalStringArray(args, 'models') }),
          ...(optionalStringArray(args, 'workspace_ids') === undefined ? {} : { workspace_ids: optionalStringArray(args, 'workspace_ids') }),
          ...(optionalStringArray(args, 'products') === undefined ? {} : { products: optionalStringArray(args, 'products') }),
          ...(optionalBool(args, 'exclude_deleted_users') === undefined ? {} : { exclude_deleted_users: optionalBool(args, 'exclude_deleted_users') }),
        },
        beta: true,
      }),
  },
  {
    tier: 'read',
    tool: {
      name: 'anthropic_admin_analytics_cost',
      description: 'Get Anthropic cost analytics, optionally grouped by cost type or token type. Amounts are decimal strings in cents; for example, "41280.000000" means $412.80.',
      inputSchema: {
        type: 'object',
        properties: {
          starting_at: { type: 'string', description: 'RFC 3339 start timestamp; within the last 365 days.' },
          ending_at: { type: 'string', description: 'RFC 3339 end timestamp; required when time_bucket_width is set.' },
          time_bucket_width: { type: 'string', enum: ['1d', '1h', '1m'], description: 'Time bucket width; omit for totals.' },
          limit: { type: 'integer', minimum: 1, maximum: 1000, description: 'Maximum number of results to return (1-1000).' },
          page: { type: 'integer', minimum: 0, description: 'Zero-based page token. Default 0.' },
          order: { type: 'string', enum: ['asc', 'desc'], description: 'Sort order.' },
          order_by: { type: 'string', enum: ['amount', 'list_amount', 'time'], description: 'Metric used for ordering.' },
          group_by: { type: 'array', items: { type: 'string' }, description: 'Fields to group by, including cost type, token type, description, or workspace ID.' },
        },
        required: ['starting_at'],
      },
      annotations: READ_ONLY,
    },
    handler: async (args, creds) =>
      adminRequest(creds, {
        path: '/v1/organizations/analytics/cost',
        query: {
          ...tokenQuery(args, 20, 1000),
          starting_at: requiredString(args, 'starting_at', 128),
          ...(args.ending_at === undefined ? {} : { ending_at: String(args.ending_at) }),
          ...(args.time_bucket_width === undefined ? {} : { time_bucket_width: String(args.time_bucket_width) }),
          ...(args.limit === undefined ? {} : { limit: Number(args.limit) }),
          ...(args.page === undefined ? {} : { page: Number(args.page) }),
          ...(args.order === undefined ? {} : { order: String(args.order) }),
          ...(args.order_by === undefined ? {} : { order_by: String(args.order_by) }),
          ...(optionalStringArray(args, 'group_by') === undefined ? {} : { group_by: optionalStringArray(args, 'group_by') }),
        },
        beta: true,
      }),
  },
];
