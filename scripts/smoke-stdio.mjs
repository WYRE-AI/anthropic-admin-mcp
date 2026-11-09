#!/usr/bin/env node
// Spawns the built stdio server (dist/index.js) and checks the tool surface
// plus key handling. Makes no network call: the upstream host is fixed, so
// the only tool call made here is one the server must refuse before any
// request (a standard, non-Admin key). Upstream round-trips are covered by
// the mocked tests in src/__tests__.
// Usage: npm run build && npm run smoke
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const STANDARD_KEY = 'sk-ant-api03-smoke-standard-key-not-admin-0000';

const EXPECTED = [
  'anthropic_admin_analytics_cost',
  'anthropic_admin_analytics_usage',
  'anthropic_admin_api_key_get',
  'anthropic_admin_api_keys_list',
  'anthropic_admin_compliance_activities_list',
  'anthropic_admin_cost_report',
  'anthropic_admin_invite_get',
  'anthropic_admin_invites_list',
  'anthropic_admin_organization_get',
  'anthropic_admin_rate_limits_list',
  'anthropic_admin_usage_report_claude_code',
  'anthropic_admin_usage_report_messages',
  'anthropic_admin_user_get',
  'anthropic_admin_users_list',
  'anthropic_admin_workspace_get',
  'anthropic_admin_workspace_member_get',
  'anthropic_admin_workspace_members_list',
  'anthropic_admin_workspace_rate_limits_list',
  'anthropic_admin_workspaces_list',
];

function fail(message) {
  console.error(`smoke-stdio: FAIL - ${message}`);
  process.exitCode = 1;
}

const transport = new StdioClientTransport({
  command: process.execPath,
  args: ['dist/index.js'],
  env: { PATH: process.env.PATH ?? '', LOG_LEVEL: 'error', ANTHROPIC_ADMIN_KEY: STANDARD_KEY },
});
const client = new Client({ name: 'smoke', version: '0.0.0' });

try {
  await client.connect(transport);
  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name).sort();
  if (tools.length !== 19) fail(`expected 19 tools, got ${tools.length}`);
  if (JSON.stringify(names) !== JSON.stringify(EXPECTED)) fail(`tool names differ: ${names.join(', ')}`);
  if (!tools.every((t) => t.annotations?.readOnlyHint === true && t.annotations?.destructiveHint === false)) fail('a tool is not annotated read-only');

  const refused = await client.callTool({ name: 'anthropic_admin_organization_get', arguments: {} });
  const text = refused.content?.[0]?.text ?? '';
  if (!refused.isError || !/not an Anthropic Admin key/.test(text)) fail(`standard key was not refused: ${text.slice(0, 200)}`);
  if (text.includes(STANDARD_KEY)) fail('key leaked into tool output');

  const unknown = await client.callTool({ name: 'anthropic_admin_users_delete', arguments: {} });
  if (!unknown.isError) fail('unknown tool did not error');

  if (!process.exitCode) console.log(`smoke-stdio: OK (${tools.length} read-only tools; non-Admin key refused without a network call)`);
} catch (err) {
  fail(err instanceof Error ? err.message : String(err));
} finally {
  await client.close().catch(() => {});
}
