#!/usr/bin/env node
// Starts the built stdio server locally and verifies the read-only tool surface.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const transport = new StdioClientTransport({
  command: process.execPath,
  args: ['dist/index.js'],
  env: { PATH: process.env.PATH ?? '', LOG_LEVEL: 'error', ANTHROPIC_ADMIN_ADMIN_KEY: 'sk-ant-admin-smoke-not-real' },
});
const client = new Client({ name: 'smoke', version: '0.0.0' });

try {
  await client.connect(transport);
  const { tools } = await client.listTools();
  const names = tools.map((tool) => tool.name);
  const expected = [
    'anthropic_admin_analytics_cost',
    'anthropic_admin_analytics_usage',
    'anthropic_admin_api_key_get',
    'anthropic_admin_api_keys_list',
    'anthropic_admin_compliance_activities_list',
    'anthropic_admin_cost_report',
    'anthropic_admin_invites_list',
    'anthropic_admin_invite_get',
    'anthropic_admin_organization_info',
    'anthropic_admin_rate_limits',
    'anthropic_admin_user_get',
    'anthropic_admin_users_list',
    'anthropic_admin_usage_report_claude_code',
    'anthropic_admin_usage_report_messages',
    'anthropic_admin_workspace_get',
    'anthropic_admin_workspace_member_get',
    'anthropic_admin_workspace_members_list',
    'anthropic_admin_workspaces_list',
    'anthropic_admin_workspace_rate_limits',
  ];
  if (tools.length !== 19) throw new Error(`expected 19 tools, got ${tools.length}`);
  if (JSON.stringify(names.sort()) !== JSON.stringify(expected.sort())) throw new Error('Anthropic Admin tool names do not match the read-only surface.');
  if (tools.some((tool) => tool.annotations?.destructiveHint)) throw new Error('destructive tool annotations are exposed.');
  console.log(`smoke-stdio: OK (${tools.length} read-only tools)`);
} catch (err) {
  console.error(`smoke-stdio: FAIL - ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
} finally {
  await client.close().catch(() => {});
}
