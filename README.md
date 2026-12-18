# Anthropic Admin MCP Server

A read-only [Model Context Protocol](https://modelcontextprotocol.io) server for the [Anthropic Admin API](https://docs.claude.com/en/api/administration-api). It gives an MSP the inventory view of a client's Anthropic organization: who has a seat, which API keys exist, what is being used, what it costs, and what happened (audit feed).

Every tool is a `GET` against the fixed host `https://api.anthropic.com`. Nothing here can create, change, or delete anything in the organization.

## Tools

| # | Tool | Endpoint |
| --- | --- | --- |
| 1 | `anthropic_admin_organization_get` | `GET /v1/organizations/me` |
| 2 | `anthropic_admin_users_list` | `GET /v1/organizations/users` |
| 3 | `anthropic_admin_user_get` | `GET /v1/organizations/users/{user_id}` |
| 4 | `anthropic_admin_invites_list` | `GET /v1/organizations/invites` |
| 5 | `anthropic_admin_invite_get` | `GET /v1/organizations/invites/{invite_id}` |
| 6 | `anthropic_admin_workspaces_list` | `GET /v1/organizations/workspaces` |
| 7 | `anthropic_admin_workspace_get` | `GET /v1/organizations/workspaces/{workspace_id}` |
| 8 | `anthropic_admin_workspace_members_list` | `GET /v1/organizations/workspaces/{workspace_id}/members` |
| 9 | `anthropic_admin_workspace_member_get` | `GET /v1/organizations/workspaces/{workspace_id}/members/{user_id}` |
| 10 | `anthropic_admin_api_keys_list` | `GET /v1/organizations/api_keys` (metadata and partial hint only, never the secret) |
| 11 | `anthropic_admin_api_key_get` | `GET /v1/organizations/api_keys/{api_key_id}` |
| 12 | `anthropic_admin_usage_report_messages` | `GET /v1/organizations/usage_report/messages` |
| 13 | `anthropic_admin_cost_report` | `GET /v1/organizations/cost_report` (USD) |
| 14 | `anthropic_admin_usage_report_claude_code` | `GET /v1/organizations/usage_report/claude_code` (one UTC day) |
| 15 | `anthropic_admin_analytics_usage` | `GET /v1/organizations/analytics/usage` (beta) |
| 16 | `anthropic_admin_analytics_cost` | `GET /v1/organizations/analytics/cost` (beta; amounts in **cents**) |
| 17 | `anthropic_admin_compliance_activities_list` | `GET /v1/compliance/activities` |
| 18 | `anthropic_admin_rate_limits_list` | `GET /v1/organizations/rate_limits` |
| 19 | `anthropic_admin_workspace_rate_limits_list` | `GET /v1/organizations/workspaces/{workspace_id}/rate_limits` |

The whole catalog is one table in [`src/tools/catalog.ts`](src/tools/catalog.ts).

**Pagination.** List tools take the vendor's own parameters, either ID cursors (`after_id`, `before_id`, `limit`) or page tokens (`page`, `limit`), and return the vendor's `has_more`, `first_id`, `last_id`, and `next_page` unchanged. The server never pages automatically. `limit` is capped at the vendor maximum; for the Messages usage report that maximum depends on `bucket_width` (1d: 31, 1h: 168, 1m: 1440), the cost report allows 31 daily buckets, and analytics allows 1000 rows.

**Large pages.** When a list page is larger than `ANTHROPIC_ADMIN_MAX_RESPONSE_CHARS`, items are dropped from the end of `data` until it fits; every other top-level field (`has_more`, `next_page`, `first_id`, `last_id`) is kept, and the response adds `truncated: true`, `returned_items`, `total_items_in_page`, and a `truncation_hint`. The cursors still describe the full vendor page, so paging on skips the dropped items; repeat the request with a smaller `limit` to see them. If not even the first item fits, `data` is empty and `truncated_first_item` holds the start of that item's JSON text, cut short (the hint says so). Only output with no `data` array, or one too large even with an empty `data`, is cut as text.

**Parameters.** Array filters are sent in bracket form (`group_by[]=model&models[]=x`). The compliance feed's `created_at_gt|gte|lt|lte` are sent as `created_at[gt]` etc. Path IDs are validated and percent-encoded.

**Errors.** Vendor errors come back as tool errors (`isError: true`) with the HTTP status, error type, message, and `request_id`. 401/403 say the Admin key is invalid or lacks permission.

## Authentication

The Admin API needs an **Admin key** (`sk-ant-admin...`, created by an org admin in Claude Console > Settings > Admin keys). Standard API keys (`sk-ant-api...`) are rejected before any request with "This is not an Anthropic Admin key".

| Mode | Where the key comes from |
| --- | --- |
| stdio | `ANTHROPIC_ADMIN_KEY` |
| HTTP, `AUTH_MODE=env` | `ANTHROPIC_ADMIN_KEY` (startup refuses a missing or non-Admin key) |
| HTTP, `AUTH_MODE=gateway` (container default) | The `X-Anthropic-Admin-Key` header on each request, **only**. The environment is never read, and the process stays locked to gateway mode once started. |

Every upstream request sends `x-api-key`, `anthropic-version: 2023-06-01`, `accept: application/json`, and `user-agent: anthropic-admin-mcp/<version>`. The two analytics tools also send `anthropic-beta: analytics-usage-cost-2026-08-24`.

## Tool tiers

All tools are tier `read`, and `read` is the default (`ANTHROPIC_ADMIN_TOOL_TIERS=read`). The tier machinery matches the rest of the fleet: Conduit's `X-Conduit-Tool-Tiers` header can only narrow the set, and a present-but-empty (or non-`read`) header exposes zero tools.

## Configuration

| Variable | Default | Description |
| --- | --- | --- |
| `ANTHROPIC_ADMIN_KEY` | unset | Admin key for stdio and `AUTH_MODE=env`. Ignored in gateway mode. |
| `ANTHROPIC_ADMIN_TOOL_TIERS` | `read` | Comma-separated tiers. Only `read` is valid. |
| `MCP_TRANSPORT` | `stdio` | `stdio` or `http`. The image sets `http`. |
| `AUTH_MODE` | `env` | `env` or `gateway`. The image sets `gateway`. |
| `MCP_HTTP_HOST` | `127.0.0.1` | HTTP bind address. The image sets `0.0.0.0`. |
| `MCP_HTTP_PORT` | `8080` | HTTP port. |
| `MCP_ALLOWED_HOSTS` | unset | Optional `Host` header allowlist for `/mcp`. |
| `CONDUIT_S2S_SECRET` | unset | Required for HTTP. 32+ characters, not a placeholder (`openssl rand -hex 32`). Never logged. |
| `MCP_ALLOW_INSECURE_DEV` | unset | `1` = local development without S2S; binds 127.0.0.1 only. |
| `ANTHROPIC_ADMIN_REQUEST_TIMEOUT_MS` | `30000` | Upstream request timeout (max 120000). |
| `ANTHROPIC_ADMIN_MAX_RESPONSE_CHARS` | `60000` | Tool output cap (redacted first, then measured; list pages shrink `data` and keep pagination fields). |
| `ANTHROPIC_ADMIN_MAX_UPSTREAM_BYTES` | `4194304` (4 MiB) | Upstream body cap, enforced while streaming (max 128 MiB). |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn`, `error`. Logs go to stderr and are redacted. |

See [`.env.example`](.env.example).

## Running

### stdio

```bash
npm ci && npm run build
ANTHROPIC_ADMIN_KEY=sk-ant-admin... node dist/index.js
```

### HTTP behind the Conduit gateway

```bash
export CONDUIT_S2S_SECRET="$(openssl rand -hex 32)"
docker compose up --build
```

`GET /health` is unauthenticated liveness only and reads no credentials. `POST /mcp` requires a valid `X-Gateway-S2S` header and, in gateway mode, `X-Anthropic-Admin-Key`.

## Security

- Fixed upstream host; no base-URL override exists, and the built URL is checked to stay on `https://api.anthropic.com` at the expected path.
- Redirects are never followed; any 3xx is an error.
- Only `sk-ant-admin` keys are accepted; the key is restricted to visible ASCII.
- The key is redacted from tool output, tool errors, and logs. Unexpected internal errors are reported generically.
- HTTP fails closed without a real `CONDUIT_S2S_SECRET`; S2S verification is the fleet's shared `s2s-verify.ts`.
- Only arguments declared in a tool's schema reach the handler.

## Development

```bash
npm ci
npm run build
npm test
npm run lint
npm run lint:destructive
npm run smoke
```

Tests mock `fetch`; nothing calls an Anthropic host. `npm run smoke` starts the built stdio server and checks the 19-tool read-only surface and key refusal without any network call.

## Verifying the image

Release images on `ghcr.io/wyre-ai/anthropic-admin-mcp` are signed with
[cosign](https://docs.sigstore.dev/cosign/overview/) keyless signing (Sigstore,
GitHub OIDC) by the shared
[release workflow](https://github.com/WYRE-AI/reusable-workflows#verifying-the-image).
Releases published before signing was turned on are not signed.

**cosign v3 or later is required.** Images are signed with cosign v3, which uses
the new Sigstore bundle format; cosign v2 does not find the signature.

Resolve the tag to a digest, then verify the digest:

```bash
IMAGE=ghcr.io/wyre-ai/anthropic-admin-mcp
DIGEST=$(docker buildx imagetools inspect "$IMAGE:latest" --format '{{json .Manifest.Digest}}' | tr -d '"')

cosign verify "$IMAGE@$DIGEST" \
  --certificate-identity-regexp '^https://github\.com/WYRE-AI/reusable-workflows/\.github/workflows/mcp-server-release\.yml@.+$' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-github-workflow-repository WYRE-AI/anthropic-admin-mcp \
  --certificate-github-workflow-ref refs/heads/main \
  --certificate-github-workflow-trigger push
```

Deploy by the `@sha256:...` digest, not a tag. Each release's workflow summary
prints the digest and this command with the values filled in.

## License

[Apache-2.0](LICENSE)
