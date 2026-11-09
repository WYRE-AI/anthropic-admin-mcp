# Anthropic Admin MCP Server

A read-only Model Context Protocol server for the [Anthropic Admin API](https://docs.anthropic.com), focused on MSP seat, key, and spend inventory.

The server exposes 19 read-only Anthropic Admin tools. It never calls an Anthropic host with anything except the fixed production base URL `https://api.anthropic.com`.

## What it covers

| Area | Tools |
| --- | --- |
| Organization | `anthropic_admin_organization_info` |
| Users | `anthropic_admin_users_list`, `anthropic_admin_user_get` |
| Invites | `anthropic_admin_invites_list`, `anthropic_admin_invite_get` |
| Workspaces | `anthropic_admin_workspaces_list`, `anthropic_admin_workspace_get`, `anthropic_admin_workspace_members_list`, `anthropic_admin_workspace_member_get` |
| API keys | `anthropic_admin_api_keys_list`, `anthropic_admin_api_key_get` |
| Usage reports | `anthropic_admin_usage_report_messages`, `anthropic_admin_usage_report_claude_code` |
| Cost reports | `anthropic_admin_cost_report` |
| Analytics | `anthropic_admin_analytics_usage`, `anthropic_admin_analytics_cost` |
| Compliance | `anthropic_admin_compliance_activities_list` |
| Rate limits | `anthropic_admin_rate_limits`, `anthropic_admin_workspace_rate_limits` |

List tools return vendor pagination fields unchanged, such as `after_id`, `before_id`, `limit`, `page`, `has_more`, `first_id`, `last_id`, and `next_page`. No automatic paging is performed.

## Tool tiers

All tools are read tier. `DEFAULT_TIERS` is `read`, and `ALL_TIERS` contains only `read`.

The optional `X-Conduit-Tool-Tiers` request header narrows the enabled set. It can only remove tiers, never add them. A header that names no enabled tier, including an empty value, exposes zero tools.

## Authentication

- **stdio:** reads `ANTHROPIC_ADMIN_ADMIN_KEY`.
- **HTTP gateway:** reads the key only from `X-Anthropic-Admin-Key` on each request. It never reads the environment in gateway mode.
- HTTP also requires a valid gateway service-to-service header (`X-Gateway-S2S`) when `CONDUIT_S2S_SECRET` is configured.

Admin keys must start with `sk-ant-admin`. Keys that do not are rejected before an upstream request is made.

## Configuration

| Variable | Default | Description |
| --- | --- | --- |
| `ANTHROPIC_ADMIN_ADMIN_KEY` | unset | Single admin API key. Required for stdio and for HTTP when `AUTH_MODE=env`. |
| `ANTHROPIC_ADMIN_TOOL_TIERS` | `read` | Comma-separated enabled tiers. Only `read` is valid. |
| `MCP_TRANSPORT` | `stdio` | Transport: `stdio` or `http`. |
| `MCP_HTTP_HOST` | `127.0.0.1` | HTTP bind host. |
| `MCP_HTTP_PORT` | `8080` | HTTP bind port. |
| `AUTH_MODE` | `env` | Credential source: `env` or `gateway`. |
| `CONDUIT_S2S_SECRET` | unset | Gateway service-to-service secret. Required by the container. |
| `MCP_ALLOW_INSECURE_DEV` | unset | Local development-only escape hatch; loopback only and cannot disable S2S when a real secret is set. |
| `ANTHROPIC_ADMIN_REQUEST_TIMEOUT_MS` | `30000` | Request timeout. |
| `ANTHROPIC_ADMIN_MAX_RESPONSE_CHARS` | `60000` | Tool response character limit. |
| `ANTHROPIC_ADMIN_MAX_UPSTREAM_BYTES` | `16777216` | Upstream response byte limit. |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn`, or `error`. Logs go to stderr and never include credentials. |

See [`.env.example`](.env.example).

## Running

### stdio

```bash
npm ci && npm run build
ANTHROPIC_ADMIN_ADMIN_KEY=sk-ant-admin-... node dist/index.js
```

### HTTP gateway

```bash
export CONDUIT_S2S_SECRET="$(openssl rand -hex 32)"
docker compose up --build
```

`GET /health` is unauthenticated liveness only and reads no credentials.

## Security

- The upstream host is fixed at `https://api.anthropic.com`; no base URL override exists.
- Requests use `x-api-key`, `anthropic-version: 2023-06-01`, `accept: application/json`, and `user-agent: anthropic-admin-mcp/<version>`.
- Endpoints under the analytics beta also send `anthropic-beta: analytics-usage-cost-2026-08-24`.
- Redirects are set to `manual`; any 3xx response is returned as an error and never followed.
- Tool output and errors are redacted before truncation; admin keys are never logged.
- The admin key must use the `sk-ant-admin` prefix.

## Development

```bash
npm ci
npm run lint
npm run lint:destructive
npm run typecheck
npm test
npm run build
npm run smoke
```

The smoke script performs no outbound network call and verifies the 19-tool read-only surface.

## License

[MIT](LICENSE)
