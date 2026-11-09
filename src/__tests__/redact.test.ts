import { describe, expect, it } from 'vitest';
import { maxUpstreamBytes } from '../config.js';
import { redactText, redactValue, REDACTED, renderSafe } from '../redact.js';
import { FAKE_ADMIN_KEY } from './helpers.js';

const FULL_KEY = 'sk-ant-admin01-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA-BBBBBBAA';

describe('redaction', () => {
  it('removes known secrets and anything shaped like a full Anthropic key', () => {
    expect(redactText(`a ${FAKE_ADMIN_KEY} b`, [FAKE_ADMIN_KEY])).toBe(`a ${REDACTED} b`);
    expect(redactText(`x-api-key: ${FULL_KEY}`)).toBe(`x-api-key: ${REDACTED}`);
    expect(redactText('Authorization: Bearer abc.def-ghi')).toBe(`Authorization: ${REDACTED}`);
  });

  it('keeps the vendor partial key hint and ID fields (inventory data, not secrets)', () => {
    const body = {
      id: 'apikey_01',
      partial_key_hint: 'sk-ant-api03-R2D...igAA',
      api_key_id: 'apikey_01',
      api_key_ids: ['apikey_01'],
      token_type: 'uncached_input_tokens',
      total_tokens: 1234,
    };
    expect(JSON.parse(renderSafe(body, 10_000))).toEqual(body);
  });

  it('redacts string values under credential-named keys', () => {
    expect(redactValue({ 'x-api-key': 'k', authorization: 'Bearer y', api_key: 'z', nested: [{ password: 'p' }] })).toEqual({
      'x-api-key': REDACTED,
      authorization: REDACTED,
      api_key: REDACTED,
      nested: [{ password: REDACTED }],
    });
  });

  it('serializes tool output compactly (no pretty-print whitespace counted against the cap)', () => {
    expect(renderSafe({ data: [{ id: 'a' }], has_more: false }, 10_000)).toBe('{"data":[{"id":"a"}],"has_more":false}');
  });

  it('caps upstream bodies at 4 MiB by default', () => {
    delete process.env.ANTHROPIC_ADMIN_MAX_UPSTREAM_BYTES;
    expect(maxUpstreamBytes()).toBe(4 * 1024 * 1024);
  });

  it('redacts before truncating so a key cannot survive as a prefix', () => {
    const out = renderSafe(`${'x'.repeat(10)}${FULL_KEY}`, 30);
    expect(out).not.toContain('sk-ant-admin01-AAAA');
  });

  it('redacts full keys wherever they sit in a token, and leaves near-misses alone', () => {
    expect(redactText(`key:${FULL_KEY}.`)).toBe(`key:${REDACTED}.`);
    expect(redactText(`x${FULL_KEY}`)).toBe(`x${REDACTED}`);
    expect(redactText(`sk-ant-sk-ant-${'a'.repeat(20)}`)).toBe(REDACTED);
    for (const text of ['sk-ant-api03-R2D...igAA', `sk-ant-${'a'.repeat(19)}`, `sk-ant-${'a'.repeat(19)}.${'b'.repeat(20)}`]) {
      expect(redactText(text)).toBe(text);
    }
  });
});

/** Built at runtime so secret scanners never see a literal JWT in the source. */
const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
const JWT = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'test-user-not-real' })}.test-signature-not-real-000000`;
const [JWT_HEADER, JWT_PAYLOAD, JWT_SIGNATURE] = JWT.split('.');

describe('JWT redaction', () => {
  it('redacts a JWT and keeps the text around it', () => {
    expect(redactText(`id_token: ${JWT}, next`)).toBe(`id_token: ${REDACTED}, next`);
    expect(redactText(`prefix${JWT}`)).toBe(`prefix${REDACTED}`);
    expect(redactText(`${JWT}.`)).toBe(`${REDACTED}.`);
  });

  it.each([
    ['joined by a dot', `${JWT}.${JWT}`],
    ['glued with no separator', `${JWT}${JWT}`],
    ['glued after another token', `token-${JWT}${JWT}`],
    ['after a dotted eyJ segment', `eyJ${'z'.repeat(8)}.${JWT}`],
    ['three in a row, glued', `${JWT}${JWT}${JWT}`],
  ])('fully redacts back-to-back JWTs: %s', (_why, text) => {
    const out = redactText(text);
    for (const part of [JWT_HEADER, JWT_PAYLOAD, JWT_SIGNATURE]) expect(out).not.toContain(part);
  });

  const API_KEY = `sk-ant-api03-${'C'.repeat(80)}AA`;
  it.each([
    ['a full key', `${API_KEY}${JWT}`],
    ['a bare "sk-ant-"', `sk-ant-${JWT}`],
    ['"sk-ant-" after other text', `see:sk-ant-${JWT}`],
    ['a key and a dash', `${FULL_KEY}-${JWT}`],
    ['"Bearer" and a key', `Bearer ${FULL_KEY}${JWT}`],
  ])('fully redacts a JWT glued after %s', (_why, text) => {
    const out = redactText(text);
    for (const part of [JWT_HEADER, JWT_PAYLOAD, JWT_SIGNATURE, 'C'.repeat(20), 'A'.repeat(20)]) expect(out).not.toContain(part);
  });

  it('redacts a second Bearer token that ends the first one', () => {
    const second = `eyJ${'z'.repeat(8)}`;
    expect(redactText(`Bearer ${FULL_KEY}+${'C'.repeat(24)}.Bearer -${second}`)).not.toContain(second);
  });

  it('redacts a whole key whose characters happen to contain a JWT start', () => {
    const key = `sk-ant-api03-${'D'.repeat(40)}eyJ${'E'.repeat(40)}`;
    expect(redactText(`${key}.${'f'.repeat(8)}.${'g'.repeat(8)}`)).toBe(REDACTED);
  });

  it.each([
    'eyJabc.def.ghi',
    `eyJ${'a'.repeat(8)}.${'b'.repeat(8)}.${'c'.repeat(7)}`,
    `eyJ${'a'.repeat(7)}.${'b'.repeat(8)}.${'c'.repeat(8)}`,
    `${'a'.repeat(11)}.${'b'.repeat(8)}.${'c'.repeat(8)}`,
    'Ordinary text. With sentences, keyJar words, and a.b.c dotted names.',
  ])('leaves non-JWT text untouched: %s', (text) => {
    expect(redactText(text)).toBe(text);
  });
});

/**
 * The regex passes redaction used before the linear scans, applied in their old order. Fine on the
 * short inputs below; on long hostile runs they are quadratic or overflow the regex stack.
 */
const regexRedact = (text: string) =>
  [/sk-ant-[A-Za-z0-9_-]{20,}/g, /\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g].reduce(
    (out, pattern) => out.replace(pattern, REDACTED),
    text,
  );

describe('redaction never hides less than the regex passes did', () => {
  const pieces = [FULL_KEY, 'sk-ant-', 'api03-', 'C'.repeat(24), JWT, JWT_HEADER, JWT_PAYLOAD, JWT_SIGNATURE, `eyJ${'z'.repeat(8)}`];
  const glue = ['', '', '.', '-', '_', '+', ' ', 'eyJ', 'Bearer ', 'BEARER  ', 'bearer\t', ' ', 'x', '==', ':', '/', '"'];

  /** Deterministic PRNG (mulberry32) so a failure reproduces. */
  let seed = 0x5eed;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)];

  it('hides every alphanumeric run the regex passes hid, over 5000 random gluings', () => {
    for (let run = 0; run < 5000; run++) {
      let text = '';
      for (let n = 1 + Math.floor(random() * 6); n > 0; n--) text += pick(glue) + pick(pieces);
      const before = regexRedact(text);
      const after = redactText(text);
      for (const word of text.match(/[A-Za-z0-9]{6,}/g) ?? []) {
        if (!before.includes(word)) expect(after, text).not.toContain(word);
      }
    }
  });
});

/**
 * Redaction runs on caller-influenced text (names, descriptions, log lines) up to the 4 MiB
 * upstream cap. It must stay linear so one hostile field cannot stall the event loop: each case
 * runs at 1M and 4M characters and must finish quickly and scale roughly linearly.
 */
describe('redaction runs in linear time on hostile input', () => {
  const M = 1_000_000;
  const fill = (unit: string) => (n: number) => unit.repeat(Math.ceil(n / unit.length)).slice(0, n);
  const chained = (n: number) => Array(Math.ceil(n / (JWT.length + 1))).fill(JWT).join('.');
  const fastest = (fn: () => unknown) => {
    let best = Infinity;
    for (let i = 0; i < 3; i++) {
      const started = performance.now();
      fn();
      best = Math.min(best, performance.now() - started);
    }
    return best;
  };
  /** Best of 3 at 4M chars under 500 ms, and 4x the input costs < 8x the time (2 ms floor absorbs timer noise). */
  const expectLinear = <I, T>(make: (n: number) => I, run: (input: I) => T): T => {
    const small = make(M);
    const large = make(4 * M);
    const result = run(large); // also warms up
    const t1 = fastest(() => run(small));
    const t4 = fastest(() => run(large));
    expect(t4).toBeLessThan(500);
    expect(t4 / Math.max(t1, 2)).toBeLessThan(8);
    return result;
  };

  it.each([
    ['"-eyJ" repeated', fill('-eyJ')],
    ['"eyJ" repeated', fill('eyJ')],
    ['dotted JWT near-misses', fill('eyJabcdefgh.abc.')],
    ['"sk-ant-" near-misses', fill('sk-ant-abcdefghij ')],
    ['"Bearer" then whitespace', (n: number) => `Bearer${' '.repeat(n - 7)}!`],
    ['"bearer" repeated', fill('bearer')],
  ])('redactText leaves %s unchanged', (_why, make) => {
    const out = expectLinear(make, (text) => redactText(text) === text);
    expect(out).toBe(true);
  });

  it('redactText: chained JWTs', () => {
    expect(expectLinear(chained, (text) => redactText(text))).toBe(REDACTED);
  });

  it('redactText: "sk-ant-" repeated is one long key', () => {
    expect(expectLinear(fill('sk-ant-'), (text) => redactText(text))).toBe(REDACTED);
  });

  it.each([
    ['"-eyJ" repeated', fill('-eyJ'), { truncated: true, returned_items: 0, total_items_in_page: 4 }],
    ['plain text', fill('x'), { truncated: true, returned_items: 0, total_items_in_page: 4 }],
    ['chained JWTs (each redacts to one marker, so the page fits)', chained, { data: ['0', '1', '2', '3'].map((id) => ({ id, note: REDACTED })) }],
  ])('renderSafe: a 4-item page whose items hold %s', (_why, make, expected) => {
    const page = (n: number) => {
      const note = make(n / 4);
      return { data: Array.from({ length: 4 }, (_, i) => ({ id: String(i), note })), has_more: true, last_id: '3' };
    };
    const out = expectLinear(page, (body) => renderSafe(body, 60_000));
    expect(out.length).toBeLessThanOrEqual(60_000);
    expect(JSON.parse(out)).toMatchObject({ has_more: true, last_id: '3', ...expected });
    expect(out).not.toContain(JWT_PAYLOAD);
  });
});
