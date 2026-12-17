# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).
Released versions are appended by semantic-release from Conventional Commits.

## [Unreleased]

### Fixed

- Oversized list pages no longer lose their pagination cursors. Output used to be cut at the character cap from the end, which dropped `has_more`, `next_page`, `first_id`, and `last_id` (the vendor sends them after `data`). Now items are dropped from the end of `data` until the page fits, every other top-level field is kept, and the response adds `truncated`, `returned_items`, `total_items_in_page`, and a `truncation_hint` to request a smaller `limit`. Text truncation is only the fallback when even an empty `data` does not fit. Redaction still runs before the size is measured.
- A list page whose first item alone is over the cap no longer comes back as an empty page with a "smaller limit" hint that cannot help. `data` is empty and `truncated_first_item` holds the start of that item's redacted JSON text, cut short; the hint says why, and the cursor fields are kept.
- The HTTP transport answers 400 to a request target that does not parse as a URL (for example `//h:99999/`). It used to throw inside the async request listener, an unhandled rejection that could stop the process.
- `limit` on the Messages usage report is capped per `bucket_width` (1d: 31, 1h: 168, 1m: 1440) instead of a flat 1440, so a daily report no longer sends `limit=1440`. The cost report uses the same per-bucket cap (1d: 31). Tool descriptions state the per-bucket maxima, analytics' 1000-row limit, and the 24-hour range limit for 1m analytics buckets.

### Security


- Bump vite to 7.3.8 (via lockfile refresh) to fix CVE-2026-140097 / GHSA-p4f5-76q4-ffq7 in the dev server (WYREAI-2194).
- Text redaction is linear in its input. The JWT regex retried from every `eyJ` of a long token run, so 1M characters of `-eyJ` repeated took about 300 s to redact (one tool response or log line could stall the event loop). JWT, `sk-ant-` key, and `Bearer` detection are now single forward scans with no unbounded regex repeats, and they take about 10 to 45 ms on 4M-character hostile inputs and about 1.3 s at most on 32M-character ones. The old `sk-ant-` and JWT regexes also threw `RangeError` (regex stack overflow) on runs of about 8M characters; the scans do not.
- A JWT glued directly after an `sk-ant-` run (`sk-ant-<jwt>`, `<key><jwt>`, `<key>-<jwt>`) is now redacted in full. The key pass ran first and took the JWT header as part of the key, so the JWT pass no longer saw an `eyJ` and left `[REDACTED].<payload>.<signature>`. The key, `Bearer`, and JWT detectors now each report ranges of the same text and overlapping ranges merge into one redaction, so no detector's match can hide a secret from another.
- JWTs glued together (`<jwt><jwt>`), or following another `eyJ...` segment, are now redacted in full; the regex left the second token's payload and signature visible. A JWT glued to the end of other text is redacted from its `eyJ`, and the text before it is kept.
- Page shrinking redacts the page fields and each item once, then only joins redacted slices, instead of redacting the whole page again at each binary-search step.

### Changed

- Release images are now signed with cosign keyless signing (Sigstore, GitHub OIDC), by digest. The release workflow pin moves to `WYRE-AI/reusable-workflows@4c8ca03`, and the caller grants `actions: read` where it was missing. See "Verifying the image" in the README.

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
