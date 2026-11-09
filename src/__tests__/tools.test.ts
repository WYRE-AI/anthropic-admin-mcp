import { beforeEach, describe, expect, it } from 'vitest';
import { getDefaultToolset, ALL_TOOL_DEFS, toolsetForTiers } from '../tools/index.js';
import { parseToolTiers } from '../config.js';
import { mockAnthropic, anthropicRoute, jsonResponse } from './helpers.js';

describe('Anthropic Admin tools', () => {
  beforeEach(() => {
    process.env.ANTHROPIC_ADMIN_ADMIN_KEY = 'sk-ant-admin-test-key-not-real-1234567890';
  });

  it('lists exactly 19 read-only tools', () => {
    const toolset = getDefaultToolset();
    expect(toolset.tools).toHaveLength(19);
    expect([...toolset.tiers]).toEqual(['read']);
    expect(toolset.tools.every((tool) => tool.annotations?.readOnlyHint)).toBe(true);
  });

  it('exposes the documented tool names', () => {
    const names = ALL_TOOL_DEFS.map((def) => def.tool.name).sort();
    expect(names).toEqual([
      'anthropic_admin_analytics_cost',
      'anthropic_admin_analytics_usage',
      'anthropic_admin_api_key_get',
      'anthropic_admin_api_keys_list',
      'anthropic_admin_compliance_activities_list',
      'anthropic_admin_cost_report',
      'anthropic_admin_invite_get',
      'anthropic_admin_invites_list',
      'anthropic_admin_organization_info',
      'anthropic_admin_rate_limits',
      'anthropic_admin_usage_report_claude_code',
      'anthropic_admin_usage_report_messages',
      'anthropic_admin_user_get',
      'anthropic_admin_users_list',
      'anthropic_admin_workspace_get',
      'anthropic_admin_workspace_member_get',
      'anthropic_admin_workspace_members_list',
      'anthropic_admin_workspace_rate_limits',
      'anthropic_admin_workspaces_list',
    ]);
  });

  it('narrows to an empty tool set with an empty tier header', () => {
    const configured = parseToolTiers('read');
    expect([...toolsetForTiers(new Set()).tools]).toHaveLength(0);
    expect([...toolsetForTiers(configured).tools]).toHaveLength(19);
  });

  it('performs one mocked read end to end', async () => {
    const localMock = mockAnthropic([anthropicRoute('/v1/organizations/me', () => jsonResponse({ id: 'org_123' }))]);
    const { getDefaultToolset: makeToolset } = await import('../tools/index.js');
    const toolset = makeToolset();
    const result = await toolset.dispatch('anthropic_admin_organization_info', {}, undefined);
    expect(result.isError ?? false).toBe(false);
    expect((result.content?.[0] as { text: string }).text).toContain('org_123');
    expect(localMock.calls[0]?.url.pathname).toBe('/v1/organizations/me');
  });
});
