# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).
Released versions are appended by semantic-release from Conventional Commits.

## [Unreleased]

### Fixed

- Oversized list pages no longer lose their pagination cursors. Output used to be cut at the character cap from the end, which dropped `has_more`, `next_page`, `first_id`, and `last_id` (the vendor sends them after `data`). Now items are dropped from the end of `data` until the page fits, every other top-level field is kept, and the response adds `truncated`, `returned_items`, `total_items_in_page`, and a `truncation_hint` to request a smaller `limit`. Text truncation is only the fallback when even an empty `data` does not fit. Redaction still runs before the size is measured.
- `limit` on the Messages usage report is capped per `bucket_width` (1d: 31, 1h: 168, 1m: 1440) instead of a flat 1440, so a daily report no longer sends `limit=1440`. The cost report uses the same per-bucket cap (1d: 31). Tool descriptions state the per-bucket maxima, analytics' 1000-row limit, and the 24-hour range limit for 1m analytics buckets.

## [1.0.0] - 2026-11-09

### Added

- Read-only MCP server for the Anthropic Admin API (WYREAI-663): stdio and stateless streamable HTTP (Conduit gateway) transports.
- 19 read-tier tools, one per Admin API endpoint: organization, members, invites, workspaces and workspace members, API key metadata, Messages usage report, cost report, Claude Code usage report, usage and cost analytics (beta), compliance activity feed, and organization/workspace rate limits.
- List tools expose the vendor's cursor (`after_id`/`before_id`) or page-token (`page`) parameters and return `has_more`, `first_id`, `last_id`, and `next_page` unchanged; no automatic paging. `limit` is capped at the vendor maximum.
- Vendor errors surface as tool errors with HTTP status, error type, message, and `request_id`; 401/403 say the Admin key is invalid or lacks permission; 429 includes `Retry-After`.

### Security

- Fixed upstream host `https://api.anthropic.com`; no base-URL setting, header, or field exists. The built URL is checked to stay on that origin and path.
- Path IDs are validated (no empty, `.`, `..`, `/`, `\`, encoded separators, or control characters) and percent-encoded.
- Redirects are never followed (`redirect: "manual"`; any 3xx is an error).
- Only keys starting with `sk-ant-admin` are accepted; anything else is refused before any request with a clear "not an Anthropic Admin key" error.
- Gateway mode (`AUTH_MODE=gateway`) reads the key only from `X-Anthropic-Admin-Key` and never from the environment; the process is locked to gateway mode once the HTTP server starts. stdio reads `ANTHROPIC_ADMIN_KEY`.
- The key is redacted from tool output, tool errors, and logs (exact match on the env key and the per-request gateway key, plus any full-length `sk-ant-` key).
- Upstream bodies are capped at 4 MiB by default (`ANTHROPIC_ADMIN_MAX_UPSTREAM_BYTES`), and tool output is serialized compactly before truncation.
- CI installs dependencies with `npm ci --ignore-scripts`, and checkouts use `persist-credentials: false`.
- HTTP transport preserves the fleet contract: `X-Gateway-S2S` verification, fail-closed `CONDUIT_S2S_SECRET` (32+ characters, no placeholders), `X-Conduit-Tool-Tiers` can only narrow the tool set (empty header = zero tools), 1 MiB request cap, bounded upstream bodies.
