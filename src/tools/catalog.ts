/**
 * The 19 Anthropic Admin API endpoints this server exposes, one tool each,
 * all GET and all read tier. Paths, parameter names, enums, and limits follow
 * the endpoint list in the build spec; review changes against it line by line.
 */
import { endpointTool, type Endpoint, type Param, type StringParam } from './endpoint.js';
import type { ToolDef } from './types.js';

// ---- shared parameters ----------------------------------------------------

const afterId: Param = {
  type: 'string',
  description: 'Cursor: return the page of results immediately after this object ID (pass last_id from the previous response).',
};
const beforeId: Param = {
  type: 'string',
  description: 'Cursor: return the page of results immediately before this object ID (pass first_id from the previous response).',
};
const page: Param = {
  type: 'string',
  description: 'Page token: pass next_page from the previous response to get the next page. Omit for the first page.',
};

function limit(maximum: number | undefined, note = ''): Param {
  const range = maximum === undefined ? 'Results per page' : `Results per page (1-${maximum}; larger values are capped)`;
  return { type: 'integer', minimum: 1, maximum, description: `${range}.${note ? ` ${note}` : ''}` };
}

/** Vendor `limit` maxima per bucket_width (time buckets per page). */
const BUCKET_LIMITS = { '1d': 31, '1h': 168, '1m': 1440 } as const;

function bucketLimit(caps: Readonly<Record<string, number>>, defaults: string): Param {
  const maxima = Object.entries(caps).map(([width, max]) => `${width}: ${max}`).join(', ');
  return {
    type: 'integer',
    minimum: 1,
    maximumBy: { param: 'bucket_width', default: '1d', caps },
    description: `Number of time buckets per page. The maximum depends on bucket_width (${maxima}); larger values are capped to the maximum for the chosen bucket_width. ${defaults}`,
  };
}

function cursorPaging(max: number, note = ''): Record<string, Param> {
  return { after_id: afterId, before_id: beforeId, limit: limit(max, note) };
}

const rfc3339 = (what: string, required = false): StringParam => ({
  type: 'string',
  required,
  description: `${what} as an RFC 3339 timestamp, e.g. 2026-10-01T00:00:00Z.`,
});

const ids = (what: string): Param => ({ type: 'array', description: `Only include these ${what}.` });

const ORG_ROLES_NOTE = 'Organization roles, e.g. user, developer, billing, admin, claude_code_user.';

const ANALYTICS_USAGE_GROUP_BY = [
  'actor', 'actor_type', 'api_key_id', 'model', 'product', 'service_tier', 'workspace_id',
  'user_profile_id', 'session_id', 'inference_geo', 'speed', 'context_window',
] as const;

/** Endpoints 15 and 16 share every parameter except order_by and the group_by values. */
function analyticsQuery(orderBy: readonly string[], groupBy: readonly string[]): Record<string, Param> {
  return {
    starting_at: { type: 'string', required: true, description: 'Start of the range (RFC 3339). Must be within the last 365 days; at most 31 days per call.' },
    ending_at: rfc3339('End of the range (exclusive); required when time_bucket_width is set'),
    time_bucket_width: {
      type: 'string',
      enum: ['1d', '1h', '1m'],
      description: 'Bucket size for a time series. Omit to get totals for the whole range. With 1m the range may span at most 24 hours.',
    },
    limit: limit(1000, 'Rows, not time buckets, for every time_bucket_width. Default 20.'),
    page,
    order: { type: 'string', enum: ['asc', 'desc'], description: 'Sort direction.' },
    order_by: { type: 'string', enum: orderBy, description: 'Field to sort by.' },
    group_by: { type: 'array', enum: groupBy, description: 'Break results down by these dimensions.' },
    actor_ids: ids('actor IDs (users or API keys)'),
    api_key_ids: ids('API key IDs'),
    models: ids('models'),
    workspace_ids: ids('workspace IDs'),
    products: ids('products'),
    exclude_deleted_users: { type: 'boolean', description: 'Leave out activity from users who have since been deleted.' },
  };
}

// ---- endpoints ------------------------------------------------------------

const ENDPOINTS: Endpoint[] = [
  // 1
  {
    name: 'anthropic_admin_organization_get',
    description: "Get the Anthropic organization this Admin key belongs to (ID, name). Use it to confirm which client's org you are looking at.",
    path: '/v1/organizations/me',
  },
  // 2
  {
    name: 'anthropic_admin_users_list',
    description: 'List members of the Anthropic organization with their role and when they were added. Seat inventory for an MSP: who has access, at what role.',
    path: '/v1/organizations/users',
    query: {
      ...cursorPaging(1000, 'Default 20.'),
      email: { type: 'string', description: 'Only the member with this email address.' },
      roles: { type: 'array', description: `Only members with these roles. ${ORG_ROLES_NOTE}` },
    },
  },
  // 3
  {
    name: 'anthropic_admin_user_get',
    description: 'Get one organization member (email, name, role, added date) by user ID.',
    path: '/v1/organizations/users/{user_id}',
    pathParams: { user_id: 'User ID, e.g. from anthropic_admin_users_list.' },
  },
  // 4
  {
    name: 'anthropic_admin_invites_list',
    description: 'List organization invites and their status (pending, accepted, expired). Shows seats that are about to be, or were never, taken up.',
    path: '/v1/organizations/invites',
    query: {
      ...cursorPaging(1000),
      email: { type: 'string', description: 'Only invites sent to this email address.' },
      roles: { type: 'array', description: `Only invites for these roles. ${ORG_ROLES_NOTE}` },
      statuses: { type: 'array', enum: ['accepted', 'expired', 'pending'], description: 'Only invites with these statuses.' },
    },
  },
  // 5
  {
    name: 'anthropic_admin_invite_get',
    description: 'Get one organization invite (email, role, status, expiry) by invite ID.',
    path: '/v1/organizations/invites/{invite_id}',
    pathParams: { invite_id: 'Invite ID, e.g. from anthropic_admin_invites_list.' },
  },
  // 6
  {
    name: 'anthropic_admin_workspaces_list',
    description: 'List workspaces in the organization. Workspaces are how usage, keys, and limits are split per team, project, or end client.',
    path: '/v1/organizations/workspaces',
    query: {
      ...cursorPaging(1000),
      include_archived: { type: 'boolean', description: 'Also return archived workspaces.' },
      include_default: { type: 'boolean', description: 'Also return the default workspace.' },
    },
  },
  // 7
  {
    name: 'anthropic_admin_workspace_get',
    description: 'Get one workspace (name, display color, created/archived dates) by workspace ID.',
    path: '/v1/organizations/workspaces/{workspace_id}',
    pathParams: { workspace_id: 'Workspace ID, e.g. from anthropic_admin_workspaces_list.' },
  },
  // 8
  {
    name: 'anthropic_admin_workspace_members_list',
    description: 'List the members of one workspace and their workspace role. Per-workspace seat inventory.',
    path: '/v1/organizations/workspaces/{workspace_id}/members',
    pathParams: { workspace_id: 'Workspace ID.' },
    query: cursorPaging(1000),
  },
  // 9
  {
    name: 'anthropic_admin_workspace_member_get',
    description: "Get one user's membership and role in one workspace.",
    path: '/v1/organizations/workspaces/{workspace_id}/members/{user_id}',
    pathParams: { workspace_id: 'Workspace ID.', user_id: 'User ID.' },
  },
  // 10
  {
    name: 'anthropic_admin_api_keys_list',
    description:
      'List API keys in the organization: name, status, workspace, creator, and created date. Key inventory for an MSP. Returns key metadata and the partial key hint only; secret key values are never returned.',
    path: '/v1/organizations/api_keys',
    query: {
      ...cursorPaging(1000, 'Default 20.'),
      status: { type: 'string', enum: ['active', 'archived', 'expired', 'inactive'], description: 'Only keys with this status.' },
      workspace_id: { type: 'string', description: 'Only keys in this workspace.' },
      created_by_user_id: { type: 'string', description: 'Only keys created by this user ID.' },
    },
  },
  // 11
  {
    name: 'anthropic_admin_api_key_get',
    description: 'Get metadata for one API key (name, status, workspace, creator, partial hint). The secret key value is never returned.',
    path: '/v1/organizations/api_keys/{api_key_id}',
    pathParams: { api_key_id: 'API key ID, e.g. from anthropic_admin_api_keys_list.' },
  },
  // 12
  {
    name: 'anthropic_admin_usage_report_messages',
    description:
      'Token usage for the Messages API in time buckets (input, cache, and output tokens), optionally grouped by model, workspace, API key and more. Use it to see who is consuming what before looking at spend.',
    path: '/v1/organizations/usage_report/messages',
    query: {
      starting_at: rfc3339('Start of the range (inclusive)', true),
      ending_at: rfc3339('End of the range (exclusive)'),
      bucket_width: { type: 'string', enum: ['1d', '1h', '1m'], description: 'Bucket size. Default 1d.' },
      limit: bucketLimit(BUCKET_LIMITS, 'Default 7 (1d), 24 (1h), or 60 (1m).'),
      page,
      group_by: {
        type: 'array',
        enum: ['account_id', 'api_key_id', 'context_window', 'inference_geo', 'model', 'service_account_id', 'service_tier', 'speed', 'workspace_id'],
        description: 'Break usage down by these dimensions.',
      },
      models: ids('models'),
      api_key_ids: ids('API key IDs'),
      workspace_ids: ids('workspace IDs'),
      account_ids: ids('account IDs'),
      service_account_ids: ids('service account IDs'),
      service_tiers: ids('service tiers'),
      context_window: ids('context window ranges'),
      inference_geos: ids('inference geographies'),
      speeds: { type: 'array', enum: ['standard', 'fast'], description: 'Only include these speeds.' },
    },
  },
  // 13
  {
    name: 'anthropic_admin_cost_report',
    description: 'Daily cost report in USD for the organization, optionally broken down by workspace or line-item description. The spend view for client billing and chargeback.',
    path: '/v1/organizations/cost_report',
    query: {
      starting_at: rfc3339('Start of the range (inclusive)', true),
      ending_at: rfc3339('End of the range (exclusive)'),
      bucket_width: { type: 'string', enum: ['1d'], description: 'Bucket size. Only 1d is supported.' },
      group_by: { type: 'array', enum: ['description', 'workspace_id'], description: 'Break cost down by these dimensions.' },
      limit: bucketLimit({ '1d': BUCKET_LIMITS['1d'] }, 'Default 7.'),
      page,
    },
  },
  // 14
  {
    name: 'anthropic_admin_usage_report_claude_code',
    description: 'Claude Code usage per user for one UTC day: sessions, lines of code, commits, PRs, tool acceptance, tokens and estimated cost. Adoption and value reporting for Claude Code seats.',
    path: '/v1/organizations/usage_report/claude_code',
    query: {
      starting_at: { type: 'string', required: true, description: 'The UTC day to report, as YYYY-MM-DD.' },
      limit: limit(1000, 'Default 20.'),
      page,
    },
  },
  // 15
  {
    name: 'anthropic_admin_analytics_usage',
    description:
      'Usage analytics (beta): tokens and requests as totals or a time series, grouped by actor, model, product, workspace, API key and more. Use it to see adoption per person or team. At most 31 days per call; starting_at must be within the last 365 days.',
    path: '/v1/organizations/analytics/usage',
    query: analyticsQuery(['total_tokens', 'output_tokens', 'uncached_input_tokens', 'requests', 'time'], ANALYTICS_USAGE_GROUP_BY),
    beta: true,
  },
  // 16
  {
    name: 'anthropic_admin_analytics_cost',
    description:
      'Cost analytics (beta): spend as totals or a time series, grouped by actor, model, product, workspace, cost type, token type and more. Amounts are decimal strings in US CENTS, not dollars: "41280.000000" means $412.80. At most 31 days per call; starting_at must be within the last 365 days.',
    path: '/v1/organizations/analytics/cost',
    query: analyticsQuery(['amount', 'list_amount', 'time'], [...ANALYTICS_USAGE_GROUP_BY, 'cost_type', 'token_type']),
    beta: true,
  },
  // 17
  {
    name: 'anthropic_admin_compliance_activities_list',
    description: 'Compliance activity feed: audit events such as sign-ins, membership and role changes, and API key lifecycle events, with actor and timestamp. Use it for security reviews and incident response.',
    path: '/v1/compliance/activities',
    query: {
      ...cursorPaging(5000, 'Default 100.'),
      order: { type: 'string', enum: ['asc', 'desc'], description: 'Sort direction by creation time.' },
      created_at_gt: { ...rfc3339('Only events created after this time'), wire: 'created_at[gt]' },
      created_at_gte: { ...rfc3339('Only events created at or after this time'), wire: 'created_at[gte]' },
      created_at_lt: { ...rfc3339('Only events created before this time'), wire: 'created_at[lt]' },
      created_at_lte: { ...rfc3339('Only events created at or before this time'), wire: 'created_at[lte]' },
      activity_types: ids('activity types'),
      exclude_activity_types: { type: 'array', description: 'Leave out these activity types.' },
      actor_ids: ids('actor IDs'),
      user_ids: ids('user IDs'),
    },
  },
  // 18
  {
    name: 'anthropic_admin_rate_limits_list',
    description: "List the organization's rate limits (requests and tokens per minute) by model group. Use it to check headroom before a rollout or to explain 429s.",
    path: '/v1/organizations/rate_limits',
    query: {
      group_type: { type: 'string', description: 'Only limits of this group type.' },
      model: { type: 'string', description: 'Only limits that apply to this model.' },
      limit: limit(undefined),
      page,
    },
  },
  // 19
  {
    name: 'anthropic_admin_workspace_rate_limits_list',
    description: "List one workspace's rate limits, optionally including limits inherited from the organization.",
    path: '/v1/organizations/workspaces/{workspace_id}/rate_limits',
    pathParams: { workspace_id: 'Workspace ID.' },
    query: {
      group_type: { type: 'string', description: 'Only limits of this group type.' },
      include_inherited: { type: 'boolean', description: 'Also return limits inherited from the organization.' },
      limit: limit(undefined),
      page,
    },
  },
];

export const CATALOG_TOOLS: ToolDef[] = ENDPOINTS.map(endpointTool);
