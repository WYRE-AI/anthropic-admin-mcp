import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDefaultToolset } from '../tools/index.js';
import { always, API_BASE, FAKE_ADMIN_KEY, jsonResponse, mockAnthropic, textOf } from './helpers.js';

/**
 * One row per spec endpoint (scratchpad anthropic-endpoints.txt, 1-19): the
 * tool, the arguments a model sends, and the exact upstream request. Query
 * pairs are compared as decoded (key, value) lists, so array params must use
 * the bracket form `name[]=v`.
 */
type Row = { tool: string; args: Record<string, unknown>; path: string; query: Array<[string, string]>; beta?: boolean };

const T0 = '2026-10-01T00:00:00Z';
const T1 = '2026-10-08T00:00:00Z';

const ROWS: Row[] = [
  { tool: 'anthropic_admin_organization_get', args: {}, path: '/v1/organizations/me', query: [] },
  {
    tool: 'anthropic_admin_users_list',
    args: { after_id: 'user_a', before_id: 'user_b', limit: 50, email: 'ops@example.com', roles: ['admin', 'developer'] },
    path: '/v1/organizations/users',
    query: [['after_id', 'user_a'], ['before_id', 'user_b'], ['limit', '50'], ['email', 'ops@example.com'], ['roles[]', 'admin'], ['roles[]', 'developer']],
  },
  { tool: 'anthropic_admin_user_get', args: { user_id: 'user_01' }, path: '/v1/organizations/users/user_01', query: [] },
  {
    tool: 'anthropic_admin_invites_list',
    args: { limit: 10, email: 'new@example.com', roles: ['user'], statuses: ['pending', 'expired'] },
    path: '/v1/organizations/invites',
    query: [['limit', '10'], ['email', 'new@example.com'], ['roles[]', 'user'], ['statuses[]', 'pending'], ['statuses[]', 'expired']],
  },
  { tool: 'anthropic_admin_invite_get', args: { invite_id: 'invite_01' }, path: '/v1/organizations/invites/invite_01', query: [] },
  {
    tool: 'anthropic_admin_workspaces_list',
    args: { after_id: 'wrkspc_a', limit: 5, include_archived: true, include_default: false },
    path: '/v1/organizations/workspaces',
    query: [['after_id', 'wrkspc_a'], ['limit', '5'], ['include_archived', 'true'], ['include_default', 'false']],
  },
  { tool: 'anthropic_admin_workspace_get', args: { workspace_id: 'wrkspc_01' }, path: '/v1/organizations/workspaces/wrkspc_01', query: [] },
  {
    tool: 'anthropic_admin_workspace_members_list',
    args: { workspace_id: 'wrkspc_01', before_id: 'user_z', limit: 3 },
    path: '/v1/organizations/workspaces/wrkspc_01/members',
    query: [['before_id', 'user_z'], ['limit', '3']],
  },
  {
    tool: 'anthropic_admin_workspace_member_get',
    args: { workspace_id: 'wrkspc_01', user_id: 'user_01' },
    path: '/v1/organizations/workspaces/wrkspc_01/members/user_01',
    query: [],
  },
  {
    tool: 'anthropic_admin_api_keys_list',
    args: { limit: 100, status: 'active', workspace_id: 'wrkspc_01', created_by_user_id: 'user_01' },
    path: '/v1/organizations/api_keys',
    query: [['limit', '100'], ['status', 'active'], ['workspace_id', 'wrkspc_01'], ['created_by_user_id', 'user_01']],
  },
  { tool: 'anthropic_admin_api_key_get', args: { api_key_id: 'apikey_01' }, path: '/v1/organizations/api_keys/apikey_01', query: [] },
  {
    tool: 'anthropic_admin_usage_report_messages',
    args: {
      starting_at: T0,
      ending_at: T1,
      bucket_width: '1h',
      limit: 24,
      page: 'page_tok_1',
      group_by: ['model', 'workspace_id'],
      models: ['claude-opus-4-1'],
      api_key_ids: ['apikey_01'],
      workspace_ids: ['wrkspc_01'],
      account_ids: ['acct_01'],
      service_account_ids: ['svc_01'],
      service_tiers: ['standard'],
      context_window: ['0-200k'],
      inference_geos: ['us'],
      speeds: ['fast'],
    },
    path: '/v1/organizations/usage_report/messages',
    query: [
      ['starting_at', T0],
      ['ending_at', T1],
      ['bucket_width', '1h'],
      ['limit', '24'],
      ['page', 'page_tok_1'],
      ['group_by[]', 'model'],
      ['group_by[]', 'workspace_id'],
      ['models[]', 'claude-opus-4-1'],
      ['api_key_ids[]', 'apikey_01'],
      ['workspace_ids[]', 'wrkspc_01'],
      ['account_ids[]', 'acct_01'],
      ['service_account_ids[]', 'svc_01'],
      ['service_tiers[]', 'standard'],
      ['context_window[]', '0-200k'],
      ['inference_geos[]', 'us'],
      ['speeds[]', 'fast'],
    ],
  },
  {
    tool: 'anthropic_admin_cost_report',
    args: { starting_at: T0, ending_at: T1, bucket_width: '1d', group_by: ['description', 'workspace_id'], limit: 7, page: 'page_tok_2' },
    path: '/v1/organizations/cost_report',
    query: [['starting_at', T0], ['ending_at', T1], ['bucket_width', '1d'], ['group_by[]', 'description'], ['group_by[]', 'workspace_id'], ['limit', '7'], ['page', 'page_tok_2']],
  },
  {
    tool: 'anthropic_admin_usage_report_claude_code',
    args: { starting_at: '2026-11-01', limit: 100, page: 'page_tok_3' },
    path: '/v1/organizations/usage_report/claude_code',
    query: [['starting_at', '2026-11-01'], ['limit', '100'], ['page', 'page_tok_3']],
  },
  {
    tool: 'anthropic_admin_analytics_usage',
    args: {
      starting_at: T0,
      ending_at: T1,
      time_bucket_width: '1d',
      limit: 31,
      page: 'page_tok_4',
      order: 'desc',
      order_by: 'total_tokens',
      group_by: ['actor', 'model'],
      actor_ids: ['actor_01'],
      api_key_ids: ['apikey_01'],
      models: ['claude-sonnet-4-5'],
      workspace_ids: ['wrkspc_01'],
      products: ['claude_code'],
      exclude_deleted_users: true,
    },
    path: '/v1/organizations/analytics/usage',
    query: [
      ['starting_at', T0],
      ['ending_at', T1],
      ['time_bucket_width', '1d'],
      ['limit', '31'],
      ['page', 'page_tok_4'],
      ['order', 'desc'],
      ['order_by', 'total_tokens'],
      ['group_by[]', 'actor'],
      ['group_by[]', 'model'],
      ['actor_ids[]', 'actor_01'],
      ['api_key_ids[]', 'apikey_01'],
      ['models[]', 'claude-sonnet-4-5'],
      ['workspace_ids[]', 'wrkspc_01'],
      ['products[]', 'claude_code'],
      ['exclude_deleted_users', 'true'],
    ],
    beta: true,
  },
  {
    tool: 'anthropic_admin_analytics_cost',
    args: {
      starting_at: T0,
      order_by: 'amount',
      group_by: ['cost_type', 'token_type'],
      actor_ids: ['actor_01'],
      products: ['api'],
      exclude_deleted_users: false,
    },
    path: '/v1/organizations/analytics/cost',
    query: [
      ['starting_at', T0],
      ['order_by', 'amount'],
      ['group_by[]', 'cost_type'],
      ['group_by[]', 'token_type'],
      ['actor_ids[]', 'actor_01'],
      ['products[]', 'api'],
      ['exclude_deleted_users', 'false'],
    ],
    beta: true,
  },
  {
    tool: 'anthropic_admin_compliance_activities_list',
    args: {
      after_id: 'activity_a',
      limit: 5000,
      order: 'asc',
      created_at_gte: T0,
      created_at_lt: T1,
      activity_types: ['user_login'],
      exclude_activity_types: ['api_key_used'],
      actor_ids: ['actor_01'],
      user_ids: ['user_01'],
    },
    path: '/v1/compliance/activities',
    query: [
      ['after_id', 'activity_a'],
      ['limit', '5000'],
      ['order', 'asc'],
      ['created_at[gte]', T0],
      ['created_at[lt]', T1],
      ['activity_types[]', 'user_login'],
      ['exclude_activity_types[]', 'api_key_used'],
      ['actor_ids[]', 'actor_01'],
      ['user_ids[]', 'user_01'],
    ],
  },
  {
    tool: 'anthropic_admin_rate_limits_list',
    args: { group_type: 'model', model: 'claude-opus-4-1', limit: 10, page: 'page_tok_5' },
    path: '/v1/organizations/rate_limits',
    query: [['group_type', 'model'], ['model', 'claude-opus-4-1'], ['limit', '10'], ['page', 'page_tok_5']],
  },
  {
    tool: 'anthropic_admin_workspace_rate_limits_list',
    args: { workspace_id: 'wrkspc_01', group_type: 'model', include_inherited: true, limit: 10, page: 'page_tok_6' },
    path: '/v1/organizations/workspaces/wrkspc_01/rate_limits',
    query: [['group_type', 'model'], ['include_inherited', 'true'], ['limit', '10'], ['page', 'page_tok_6']],
  },
];

const CURSOR = ['after_id', 'before_id', 'limit'];
const ANALYTICS_COMMON = [
  'starting_at', 'ending_at', 'time_bucket_width', 'limit', 'page', 'order', 'order_by', 'group_by',
  'actor_ids', 'api_key_ids', 'models', 'workspace_ids', 'products', 'exclude_deleted_users',
];

/** Tool argument names per spec endpoint (array args are sent as `name[]`, created_at_* as `created_at[*]`). */
const SPEC_PARAMS: Record<string, string[]> = {
  anthropic_admin_organization_get: [],
  anthropic_admin_users_list: [...CURSOR, 'email', 'roles'],
  anthropic_admin_user_get: ['user_id'],
  anthropic_admin_invites_list: [...CURSOR, 'email', 'roles', 'statuses'],
  anthropic_admin_invite_get: ['invite_id'],
  anthropic_admin_workspaces_list: [...CURSOR, 'include_archived', 'include_default'],
  anthropic_admin_workspace_get: ['workspace_id'],
  anthropic_admin_workspace_members_list: ['workspace_id', ...CURSOR],
  anthropic_admin_workspace_member_get: ['workspace_id', 'user_id'],
  anthropic_admin_api_keys_list: [...CURSOR, 'status', 'workspace_id', 'created_by_user_id'],
  anthropic_admin_api_key_get: ['api_key_id'],
  anthropic_admin_usage_report_messages: [
    'starting_at', 'ending_at', 'bucket_width', 'limit', 'page', 'group_by', 'models', 'api_key_ids', 'workspace_ids',
    'account_ids', 'service_account_ids', 'service_tiers', 'context_window', 'inference_geos', 'speeds',
  ],
  anthropic_admin_cost_report: ['starting_at', 'ending_at', 'bucket_width', 'group_by', 'limit', 'page'],
  anthropic_admin_usage_report_claude_code: ['starting_at', 'limit', 'page'],
  anthropic_admin_analytics_usage: ANALYTICS_COMMON,
  anthropic_admin_analytics_cost: ANALYTICS_COMMON,
  anthropic_admin_compliance_activities_list: [
    ...CURSOR, 'order', 'created_at_gt', 'created_at_gte', 'created_at_lt', 'created_at_lte',
    'activity_types', 'exclude_activity_types', 'actor_ids', 'user_ids',
  ],
  anthropic_admin_rate_limits_list: ['group_type', 'model', 'limit', 'page'],
  anthropic_admin_workspace_rate_limits_list: ['workspace_id', 'group_type', 'include_inherited', 'limit', 'page'],
};

const sorted = (pairs: Array<[string, string]>) => [...pairs].sort((a, b) => (a[0] + a[1]).localeCompare(b[0] + b[1]));

beforeEach(() => {
  process.env.ANTHROPIC_ADMIN_KEY = FAKE_ADMIN_KEY;
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.ANTHROPIC_ADMIN_KEY;
});

describe('endpoint mapping (all 19 spec endpoints)', () => {
  it('covers exactly the 19 exposed tools', () => {
    expect(ROWS.map((r) => r.tool).sort()).toEqual(getDefaultToolset().tools.map((t) => t.name).sort());
  });

  it.each(ROWS)('$tool -> GET $path', async (row) => {
    const { calls } = mockAnthropic([always(() => jsonResponse({ data: [], has_more: false }))]);
    const res = await getDefaultToolset().dispatch(row.tool, row.args);
    expect(res.isError, textOf(res)).toBeFalsy();
    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call.method).toBe('GET');
    expect(call.url.origin).toBe(API_BASE);
    expect(call.url.pathname).toBe(row.path);
    expect(sorted([...call.url.searchParams.entries()])).toEqual(sorted(row.query));
    expect(call.headers['anthropic-version']).toBe('2023-06-01');
    if (row.beta) expect(call.headers['anthropic-beta']).toBe('analytics-usage-cost-2026-08-24');
    else expect(call.headers['anthropic-beta']).toBeUndefined();
  });

  it('every tool declares exactly the spec parameters (nothing invented, nothing missing)', () => {
    const declared = Object.fromEntries(
      getDefaultToolset().tools.map((t) => [t.name, Object.keys(t.inputSchema.properties ?? {}).sort()]),
    );
    const sortedSpec = Object.fromEntries(Object.entries(SPEC_PARAMS).map(([name, params]) => [name, [...params].sort()]));
    expect(declared).toEqual(sortedSpec);
  });

  it('marks exactly the spec-required parameters as required', () => {
    const required = Object.fromEntries(
      getDefaultToolset()
        .tools.filter((t) => (t.inputSchema.required ?? []).length > 0)
        .map((t) => [t.name, [...(t.inputSchema.required ?? [])].sort()]),
    );
    expect(required).toEqual({
      anthropic_admin_user_get: ['user_id'],
      anthropic_admin_invite_get: ['invite_id'],
      anthropic_admin_workspace_get: ['workspace_id'],
      anthropic_admin_workspace_members_list: ['workspace_id'],
      anthropic_admin_workspace_member_get: ['user_id', 'workspace_id'],
      anthropic_admin_api_key_get: ['api_key_id'],
      anthropic_admin_usage_report_messages: ['starting_at'],
      anthropic_admin_cost_report: ['starting_at'],
      anthropic_admin_usage_report_claude_code: ['starting_at'],
      anthropic_admin_analytics_usage: ['starting_at'],
      anthropic_admin_analytics_cost: ['starting_at'],
      anthropic_admin_workspace_rate_limits_list: ['workspace_id'],
    });
  });
});

describe('path parameters', () => {
  it.each(['', '   ', '.', '..', 'a/b', '../api_keys', 'a\\b', '%2e%2e', 'x%2Fy', 'bad\nid'])('rejects %j without calling upstream', async (value) => {
    const { calls } = mockAnthropic([always(() => jsonResponse({}))]);
    const res = await getDefaultToolset().dispatch('anthropic_admin_user_get', { user_id: value });
    expect(res.isError).toBe(true);
    expect(textOf(res)).toMatch(/user_id/);
    expect(calls).toHaveLength(0);
  });

  it('rejects a non-string id', async () => {
    const { calls } = mockAnthropic([always(() => jsonResponse({}))]);
    const res = await getDefaultToolset().dispatch('anthropic_admin_workspace_get', { workspace_id: 42 });
    expect(res.isError).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it('percent-encodes reserved characters so they stay inside one segment', async () => {
    const { calls } = mockAnthropic([always(() => jsonResponse({ id: 'x' }))]);
    const res = await getDefaultToolset().dispatch('anthropic_admin_workspace_member_get', { workspace_id: 'ws 1?x=1#frag', user_id: 'user&2' });
    expect(res.isError).toBeFalsy();
    expect(calls[0].url.pathname).toBe('/v1/organizations/workspaces/ws%201%3Fx%3D1%23frag/members/user%262');
    expect(calls[0].url.search).toBe('');
  });
});

describe('arguments', () => {
  it('caps limit at the vendor maximum', async () => {
    const { calls } = mockAnthropic([always(() => jsonResponse({ data: [] }))]);
    await getDefaultToolset().dispatch('anthropic_admin_users_list', { limit: 999_999 });
    await getDefaultToolset().dispatch('anthropic_admin_compliance_activities_list', { limit: 999_999 });
    expect(calls.map((c) => c.url.searchParams.get('limit'))).toEqual(['1000', '5000']);
  });

  it.each([
    [{}, '31'],
    [{ bucket_width: '1d' }, '31'],
    [{ bucket_width: '1h' }, '168'],
    [{ bucket_width: '1m' }, '1440'],
  ])('caps the Messages usage report limit per bucket_width %j -> %s', async (bucket, expected) => {
    const { calls } = mockAnthropic([always(() => jsonResponse({ data: [] }))]);
    await getDefaultToolset().dispatch('anthropic_admin_usage_report_messages', { starting_at: T0, limit: 999_999, ...bucket });
    expect(calls[0].url.searchParams.get('limit')).toBe(expected);
  });

  it('keeps a limit under the per-bucket cap unchanged', async () => {
    const { calls } = mockAnthropic([always(() => jsonResponse({ data: [] }))]);
    await getDefaultToolset().dispatch('anthropic_admin_usage_report_messages', { starting_at: T0, bucket_width: '1h', limit: 100 });
    expect(calls[0].url.searchParams.get('limit')).toBe('100');
  });

  it('caps the cost report at 31 daily buckets and analytics at 1000 rows', async () => {
    const { calls } = mockAnthropic([always(() => jsonResponse({ data: [] }))]);
    const ts = getDefaultToolset();
    await ts.dispatch('anthropic_admin_cost_report', { starting_at: T0, limit: 999_999 });
    await ts.dispatch('anthropic_admin_analytics_usage', { starting_at: T0, time_bucket_width: '1m', ending_at: T1, limit: 999_999 });
    await ts.dispatch('anthropic_admin_analytics_cost', { starting_at: T0, limit: 999_999 });
    expect(calls.map((c) => c.url.searchParams.get('limit'))).toEqual(['31', '1000', '1000']);
  });

  it('documents the per-bucket maxima in the Messages usage report limit description', () => {
    const tool = getDefaultToolset().tools.find((t) => t.name === 'anthropic_admin_usage_report_messages')!;
    const limit = (tool.inputSchema.properties as Record<string, { description: string }>).limit;
    expect(limit.description).toMatch(/1d: 31/);
    expect(limit.description).toMatch(/1h: 168/);
    expect(limit.description).toMatch(/1m: 1440/);
    expect(limit.description).toMatch(/capped/);
  });

  it('rejects out-of-enum and malformed values before calling upstream', async () => {
    const { calls } = mockAnthropic([always(() => jsonResponse({}))]);
    const ts = getDefaultToolset();
    for (const [tool, args] of [
      ['anthropic_admin_invites_list', { statuses: ['revoked'] }],
      ['anthropic_admin_api_keys_list', { status: 'deleted' }],
      ['anthropic_admin_usage_report_messages', { starting_at: T0, group_by: ['actor'] }],
      ['anthropic_admin_cost_report', { starting_at: T0, bucket_width: '1h' }],
      ['anthropic_admin_analytics_cost', { starting_at: T0, order_by: 'total_tokens' }],
      ['anthropic_admin_users_list', { limit: 0 }],
      ['anthropic_admin_users_list', { limit: 'ten' }],
      ['anthropic_admin_users_list', { roles: 'admin' }],
      ['anthropic_admin_workspaces_list', { include_archived: 'yes' }],
      ['anthropic_admin_usage_report_messages', {}],
    ] as const) {
      const res = await ts.dispatch(tool, args);
      expect(res.isError, `${tool} ${JSON.stringify(args)}`).toBe(true);
    }
    expect(calls).toHaveLength(0);
  });

  it('drops undeclared arguments', async () => {
    const { calls } = mockAnthropic([always(() => jsonResponse({ id: 'user_01' }))]);
    await getDefaultToolset().dispatch('anthropic_admin_user_get', { user_id: 'user_01', path: '/v1/organizations/api_keys', limit: 5 });
    expect(calls[0].url.pathname).toBe('/v1/organizations/users/user_01');
    expect(calls[0].url.search).toBe('');
  });
});

describe('pagination passthrough', () => {
  it('returns ID-cursor fields exactly as the vendor sent them', async () => {
    const body = { data: [{ id: 'user_1', email: 'a@example.com' }], has_more: true, first_id: 'user_1', last_id: 'user_1' };
    mockAnthropic([always(() => jsonResponse(body))]);
    const res = await getDefaultToolset().dispatch('anthropic_admin_users_list', { limit: 1 });
    expect(JSON.parse(textOf(res))).toEqual(body);
  });

  it('returns next_page unchanged and accepts it back as the page token', async () => {
    const body = { data: [{ starting_at: T0, results: [] }], has_more: true, next_page: 'page_MjAyNi0xMC0wMlQwMDowMDowMFo=' };
    const { calls } = mockAnthropic([always(() => jsonResponse(body))]);
    const ts = getDefaultToolset();
    const first = await ts.dispatch('anthropic_admin_cost_report', { starting_at: T0 });
    expect(JSON.parse(textOf(first))).toEqual(body);
    await ts.dispatch('anthropic_admin_cost_report', { starting_at: T0, page: body.next_page });
    expect(calls[1].url.searchParams.get('page')).toBe(body.next_page);
  });

  it('does not auto-page', async () => {
    const { calls } = mockAnthropic([always(() => jsonResponse({ data: [], has_more: true, last_id: 'user_9' }))]);
    await getDefaultToolset().dispatch('anthropic_admin_users_list', {});
    expect(calls).toHaveLength(1);
  });
});
