/**
 * Output hygiene for anything returned to the model or written to logs.
 * Order matters: redact first, then truncate, so a secret straddling the
 * truncation boundary can never survive as a partial prefix.
 *
 * Admin API responses legitimately carry fields such as `api_key_id`,
 * `partial_key_hint`, and `token_type`, so key-name redaction is limited to
 * exact credential names; the key itself is caught by exact match (the key
 * in use) and by shape (any full-length `sk-ant-...` key).
 *
 * Text redaction runs on caller-influenced text (names, descriptions, log
 * lines) of up to several megabytes, so every pass is linear in its length.
 */

export const REDACTED = '[REDACTED]';

/** Normalized (lower-case, no `_`/`-`) key names whose string values are credentials. */
const SENSITIVE_KEYS = new Set(['xapikey', 'apikey', 'adminkey', 'xanthropicadminkey', 'authorization', 'password', 'secret', 'clientsecret']);

function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEYS.has(key.toLowerCase().replace(/[_-]/g, ''));
}

/** Recursively replaces string values under credential-named keys. Returns a new value; the input is not mutated. */
export function redactValue(value: unknown, depth = 0): unknown {
  if (depth > 64) return REDACTED;
  if (Array.isArray(value)) return value.map((v) => redactValue(v, depth + 1));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      out[key] = isSensitiveKey(key) && typeof v === 'string' && v.length > 0 ? REDACTED : redactValue(v, depth + 1);
    }
    return out;
  }
  return value;
}

/** A half-open range [start, end) of the text to replace with REDACTED. */
type Span = [start: number, end: number];

const DOT = 0x2e;

/** Base64url characters [A-Za-z0-9_-]: what Anthropic keys and JWT segments are made of. */
function isKeyChar(c: number): boolean {
  return (c >= 0x61 && c <= 0x7a) || (c >= 0x41 && c <= 0x5a) || (c >= 0x30 && c <= 0x39) || c === 0x5f || c === 0x2d;
}

const KEY_PREFIX = 'sk-ant-';
const MIN_KEY_BODY = 20;

/**
 * Full Anthropic keys (admin or standard): "sk-ant-" plus 20 or more key
 * characters. Vendor hints like "sk-ant-api03-R2D...igAA" are too short to match.
 *
 * One forward pass: the key characters after each "sk-ant-" are counted once
 * and the next search starts past them. An "sk-ant-" inside that run has fewer
 * characters after it, so it can only match when the outer one already did.
 */
function anthropicKeySpans(text: string): Span[] {
  const spans: Span[] = [];
  for (let at = text.indexOf(KEY_PREFIX); at >= 0; ) {
    let end = at + KEY_PREFIX.length;
    while (end < text.length && isKeyChar(text.charCodeAt(end))) end++;
    if (end - at - KEY_PREFIX.length >= MIN_KEY_BODY) spans.push([at, end]);
    at = text.indexOf(KEY_PREFIX, end);
  }
  return spans;
}

/** Index of the first "eyJ" inside text[from, to), or -1. Never looks past `to`. */
function findEyJ(text: string, from: number, to: number): number {
  for (let i = from; i + 3 <= to; i++) {
    if (text.charCodeAt(i) === 0x65 && text.charCodeAt(i + 1) === 0x79 && text.charCodeAt(i + 2) === 0x4a) return i;
  }
  return -1;
}

const MIN_JWT_SEGMENT = 8;

/**
 * JWT-shaped tokens (OAuth access/ID tokens): three consecutive dot-separated
 * segments of key characters, each at least 8 long, the first counted from an
 * "eyJ" (base64 of '{"'). The text before that "eyJ" is kept.
 *
 * Every segment holding such an "eyJ" is a candidate start, so a JWT glued
 * onto the end of another (or following an "eyJ..." segment) is covered in
 * full; the overlapping spans merge into one redaction.
 *
 * O(n): each maximal run of [A-Za-z0-9_.-] is scanned once to record its
 * segment bounds, then each segment is searched for "eyJ" once, within itself
 * only. A regex such as eyJ[...]{8,}\.[...]{8,}\.[...]{8,} instead retries
 * from every "eyJ" of a long run, which is quadratic on "-eyJ" repeated, and
 * its unbounded repeats overflow the regex stack on multi-megabyte runs.
 */
function jwtSpans(text: string): Span[] {
  const isTokenChar = (c: number) => isKeyChar(c) || c === DOT;
  const spans: Span[] = [];
  let i = 0;
  while (i < text.length) {
    if (!isTokenChar(text.charCodeAt(i))) {
      i++;
      continue;
    }
    const starts: number[] = [];
    const ends: number[] = [];
    let start = i;
    for (; i < text.length && isTokenChar(text.charCodeAt(i)); i++) {
      if (text.charCodeAt(i) === DOT) {
        starts.push(start);
        ends.push(i);
        start = i + 1;
      }
    }
    starts.push(start);
    ends.push(i);

    for (let k = 0; k + 2 < starts.length; k++) {
      if (ends[k + 1] - starts[k + 1] < MIN_JWT_SEGMENT || ends[k + 2] - starts[k + 2] < MIN_JWT_SEGMENT) continue;
      const at = findEyJ(text, starts[k], ends[k]);
      if (at >= 0 && ends[k] - at >= 'eyJ'.length + MIN_JWT_SEGMENT) spans.push([at, ends[k + 2]]);
    }
  }
  return spans;
}

/** \s of a JavaScript regex, tested one character at a time. */
function isSpace(c: number): boolean {
  return c === 0x20 || (c >= 0x09 && c <= 0x0d) || (c > 0x7f && /\s/.test(String.fromCharCode(c)));
}

/** [A-Za-z0-9._~+/-]: the token68 characters of an Authorization header, without the trailing "=". */
function isBearerChar(c: number): boolean {
  return isKeyChar(c) || c === DOT || c === 0x7e || c === 0x2b || c === 0x2f;
}

const EQUALS = 0x3d;

/** Regex word characters [A-Za-z0-9_], for \b. */
function isWordChar(c: number): boolean {
  return isKeyChar(c) && c !== 0x2d;
}

/**
 * Bearer credentials: "Bearer" (any case) at the start of a word, whitespace,
 * then a token of [A-Za-z0-9._~+/-] and any trailing "=". Finds every match
 * of the regex \bBearer\s+[A-Za-z0-9._~+/-]+=* with the i flag, without its
 * unbounded repeats.
 *
 * The search for the next "bearer" resumes at the token, not after it: a
 * "Bearer" ending the token (as in "Bearer sk-ant-....Bearer <jwt>") starts a
 * match of its own, which the key or JWT spans could otherwise leave short.
 *
 * Linear: the search only moves forward, and the whitespace and token loops
 * of successive matches read disjoint text, since a "bearer" inside a token
 * can only be followed by whitespace at that token's end.
 */
function bearerSpans(text: string): Span[] {
  const spans: Span[] = [];
  const bearer = /bearer/gi;
  for (let match = bearer.exec(text); match; match = bearer.exec(text)) {
    const at = match.index;
    if (at > 0 && isWordChar(text.charCodeAt(at - 1))) continue;
    let end = bearer.lastIndex;
    while (end < text.length && isSpace(text.charCodeAt(end))) end++;
    if (end === bearer.lastIndex) continue;
    const tokenStart = end;
    while (end < text.length && isBearerChar(text.charCodeAt(end))) end++;
    if (end > tokenStart) {
      while (end < text.length && text.charCodeAt(end) === EQUALS) end++;
      spans.push([at, end]);
    }
    bearer.lastIndex = tokenStart;
  }
  return spans;
}

/**
 * Replaces each span with one REDACTED, merging spans that overlap or touch.
 * Every detector reports spans on the same text, so what one of them finds
 * never hides a secret from another: a JWT glued after an "sk-ant-" key is
 * redacted in full even though the key's span also covers the JWT header.
 */
function replaceSpans(text: string, spans: Span[]): string {
  spans.sort((a, b) => a[0] - b[0]);
  const out: string[] = [];
  let copied = 0; // text[0, copied) is already in `out`
  for (let i = 0; i < spans.length; ) {
    const start = spans[i][0];
    let end = spans[i][1];
    for (i++; i < spans.length && spans[i][0] <= end; i++) end = Math.max(end, spans[i][1]);
    out.push(text.slice(copied, start), REDACTED);
    copied = end;
  }
  out.push(text.slice(copied));
  return out.join('');
}

/** Pattern-based redaction plus exact removal of any secrets known for this request. */
export function redactText(text: string, knownSecrets: readonly (string | undefined)[] = []): string {
  let out = text;
  for (const secret of knownSecrets) {
    if (secret && secret.length >= 4) out = out.split(secret).join(REDACTED);
  }
  return replaceSpans(out, [...anthropicKeySpans(out), ...bearerSpans(out), ...jwtSpans(out)]);
}

export function truncate(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const omitted = text.length - maxChars;
  return `${text.slice(0, maxChars)}\n\n[truncated: ${omitted} more characters omitted. Narrow the query with limit, page/after_id, or a shorter time range.]`;
}

type Page = Record<string, unknown> & { data: unknown[] };

function isPage(value: unknown): value is Page {
  return !!value && typeof value === 'object' && !Array.isArray(value) && Array.isArray((value as Page).data);
}

/** Largest n in [lo, hi] for which fits(n) holds, given fits(lo) and that fits only turns false as n grows. */
function largestFitting(lo: number, hi: number, fits: (n: number) => boolean): number {
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (fits(mid)) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * Fits a list page under the cap by dropping `data` items from the end while
 * keeping every other top-level field (has_more, next_page, first_id,
 * last_id), so the model can still page. When not even the first item fits,
 * its start is shown as text in `truncated_first_item` rather than returning
 * a bare empty page. Returns undefined when the page does not fit even
 * without its items.
 *
 * The other fields and each item are serialized and redacted once, up front;
 * the searches then only join already-redacted slices. Redacting the pieces
 * separately matches redacting the whole text: they are joined by JSON
 * punctuation outside any string, which no redaction pattern crosses. `data`
 * is written last.
 */
function shrinkPage(page: Page, maxChars: number, redact: (s: string) => string): string | undefined {
  const total = page.data.length;
  const fields = redact(JSON.stringify({ ...page, data: undefined })).slice(1, -1);
  const items = page.data.map((v) => redact(JSON.stringify(v) ?? 'null'));
  const build = (n: number, meta: Record<string, unknown>) => {
    const metaText = JSON.stringify({ truncated: true, returned_items: n, total_items_in_page: total, ...meta }).slice(1, -1);
    return `{${fields ? `${fields},` : ''}${metaText},"data":[${items.slice(0, n).join(',')}]}`;
  };
  const fits = (out: string) => out.length <= maxChars;

  const firstItems = (n: number) =>
    build(n, {
      truncation_hint:
        `Only the first ${n} of ${total} items in this page fit in the response. Paging on with these cursors skips the rest: ` +
        `to see them, repeat this request with a smaller limit (at most ${Math.max(n, 1)}).`,
    });
  if (!fits(firstItems(0))) return undefined;
  const n = largestFitting(0, total, (k) => fits(firstItems(k)));
  if (n > 0 || total === 0) return firstItems(n);

  const first = items[0];
  const cutFirst = (chars: number) =>
    build(0, {
      truncation_hint:
        `The first item alone is ${first.length} characters, over the ${maxChars}-character response cap, so data is empty and ` +
        `truncated_first_item holds the start of that item's JSON text, cut short. Paging on with these cursors skips all ${total} items in this page.`,
      truncated_first_item: first.slice(0, chars),
    });
  if (!fits(cutFirst(0))) return undefined;
  return cutFirst(largestFitting(0, Math.min(first.length, maxChars), (chars) => fits(cutFirst(chars))));
}

/**
 * Serializes, redacts, then fits the cap. The single exit path for tool
 * output. Length is measured on the redacted text. An oversized list page is
 * shrunk structurally (pagination fields kept); anything else is cut as text.
 */
export function renderSafe(value: unknown, maxChars: number, knownSecrets: readonly (string | undefined)[] = []): string {
  const redact = (text: string) => redactText(text, knownSecrets);
  if (typeof value === 'string') return truncate(redact(value), maxChars);
  const redacted = redactValue(value);
  const text = redact(JSON.stringify(redacted) ?? 'null');
  if (text.length <= maxChars) return text;
  return (isPage(redacted) && shrinkPage(redacted, maxChars, redact)) || truncate(text, maxChars);
}
