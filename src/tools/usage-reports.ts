import { adminRequest } from '../client.js';
import { optionalStringArray, requiredString } from '../validate.js';
import { tokenQuery } from './shared.js';
import { READ_ONLY } from './shared.js';
import type { ToolDef } from './types.js';

export const USAGE_REPORT_TOOLS: ToolDef[] = [
  {
    tier: 'read',
    tool: {
      name: 'anthropic_admin_usage_report_messages',
      description: 'Get token usage report for Anthropic messages, bucketed by time and optionally grouped by account, API key, context window, inference geography, model, service account, service tier, or workspace.',
      inputSchema: {
        type: 'object',
        properties: {
          starting_at: { type: 'string', description: 'RFC 3339 start timestamp.' },
          ending_at: { type: 'string', description: 'RFC 3339 end timestamp.' },
          bucket_width: { type: 'string', enum: ['1d', '1h', '1m'], description: 'Time bucket width.' },
          limit: { type: 'integer', minimum: 1, maximum: 1000, description: 'Maximum number of results to return (1-1000).' },
          page: { type: 'integer', minimum: 0, description: 'Zero-based page token. Default 0.' },
          group_by: { type: 'array', items: { type: 'string' }, description: 'Fields to group by: account_id, api_key_id, context_window, inference_geo, model, service_account_id, service_tier, or workspace_id.' },
          models: { type: 'array', items: { type: 'string' }, description: 'Filter models.' },
          api_key_ids: { type: 'array', items: { type: 'string' }, description: 'Filter API key IDs.' },
          workspace_ids: { type: 'array', items: { type: 'string' }, description: 'Filter workspace IDs.' },
          account_ids: { type: 'array', items: { type: 'string' }, description: 'Filter account IDs.' },
          service_account_ids: { type: 'array', items: { type: 'string' }, description: 'Filter service account IDs.' },
          service_tiers: { type: 'array', items: { type: 'string' }, description: 'Filter service tiers.' },
          context_window: { type: 'array', items: { type: 'string' }, description: 'Filter context windows.' },
          inference_geos: { type: 'array', items: { type: 'string' }, description: 'Filter inference geographies.' },
          speeds: { type: 'array', items: { type: 'string' }, description: 'Filter speeds: standard or fast.' },
        },
        required: ['starting_at'],
      },
      annotations: READ_ONLY,
    },
    handler: async (args, creds) =>
      adminRequest(creds, {
        path: '/v1/organizations/usage_report/messages',
        query: {
          ...tokenQuery(args, 20, 1000),
          starting_at: requiredString(args, 'starting_at', 128),
          ...(args.ending_at === undefined ? {} : { ending_at: String(args.ending_at) }),
          ...(args.bucket_width === undefined ? {} : { bucket_width: String(args.bucket_width) }),
          ...(optionalStringArray(args, 'group_by') === undefined ? {} : { group_by: optionalStringArray(args, 'group_by') }),
          ...(optionalStringArray(args, 'models') === undefined ? {} : { models: optionalStringArray(args, 'models') }),
          ...(optionalStringArray(args, 'api_key_ids') === undefined ? {} : { api_key_ids: optionalStringArray(args, 'api_key_ids') }),
          ...(optionalStringArray(args, 'workspace_ids') === undefined ? {} : { workspace_ids: optionalStringArray(args, 'workspace_ids') }),
          ...(optionalStringArray(args, 'account_ids') === undefined ? {} : { account_ids: optionalStringArray(args, 'account_ids') }),
          ...(optionalStringArray(args, 'service_account_ids') === undefined ? {} : { service_account_ids: optionalStringArray(args, 'service_account_ids') }),
          ...(optionalStringArray(args, 'service_tiers') === undefined ? {} : { service_tiers: optionalStringArray(args, 'service_tiers') }),
          ...(optionalStringArray(args, 'context_window') === undefined ? {} : { context_window: optionalStringArray(args, 'context_window') }),
          ...(optionalStringArray(args, 'inference_geos') === undefined ? {} : { inference_geos: optionalStringArray(args, 'inference_geos') }),
          ...(optionalStringArray(args, 'speeds') === undefined ? {} : { speeds: optionalStringArray(args, 'speeds') }),
        },
      }),
  },
  {
    tier: 'read',
    tool: {
      name: 'anthropic_admin_usage_report_claude_code',
      description: 'Get Claude Code usage for one UTC day.',
      inputSchema: {
        type: 'object',
        properties: { starting_at: { type: 'string', description: 'UTC date in YYYY-MM-DD format.' }, limit: { type: 'integer', minimum: 1, maximum: 1000, description: 'Maximum number of results to return (1-1000). Default 20.' }, page: { type: 'integer', minimum: 0, description: 'Zero-based page token. Default 0.' } },
        required: ['starting_at'],
      },
      annotations: READ_ONLY,
    },
    handler: async (args, creds) =>
      adminRequest(creds, {
        path: '/v1/organizations/usage_report/claude_code',
        query: {
          ...tokenQuery(args, 20, 1000),
          starting_at: requiredString(args, 'starting_at', 16),
        },
      }),
  },
];
