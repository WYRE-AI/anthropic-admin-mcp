import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderSafe } from '../redact.js';
import { getDefaultToolset } from '../tools/index.js';
import { always, FAKE_ADMIN_KEY, jsonResponse, mockAnthropic, textOf } from './helpers.js';

const CAP = 2_000;

/** Pagination fields go AFTER `data`, as the vendor sends them, so cutting from the end would lose them. */
function idCursorPage(n: number) {
  const data = Array.from({ length: n }, (_, i) => ({ id: `user_${i}`, email: `person${i}@example.com`, role: 'developer', added_at: '2026-10-01T00:00:00Z' }));
  return { data, has_more: true, first_id: 'user_0', last_id: `user_${n - 1}` };
}

function pageTokenPage(n: number) {
  const data = Array.from({ length: n }, (_, i) => ({ starting_at: `2026-10-${String((i % 28) + 1).padStart(2, '0')}T00:00:00Z`, results: [{ amount: '123.45', currency: 'USD' }] }));
  return { data, has_more: true, next_page: 'page_MjAyNi0xMC0wMlQwMDowMDowMFo=' };
}

describe('truncation keeps pagination intact', () => {
  it('shrinks data on an ID-cursor page and keeps has_more/first_id/last_id', () => {
    const body = idCursorPage(200);
    const out = renderSafe(body, CAP);
    expect(out.length).toBeLessThanOrEqual(CAP);
    const parsed = JSON.parse(out);
    expect(parsed).toMatchObject({ has_more: true, first_id: 'user_0', last_id: 'user_199', truncated: true, total_items_in_page: 200 });
    expect(parsed.returned_items).toBeGreaterThan(0);
    expect(parsed.returned_items).toBeLessThan(200);
    expect(parsed.data).toEqual(body.data.slice(0, parsed.returned_items));
    expect(parsed.truncation_hint).toMatch(/limit/);
  });

  it('shrinks data on a page-token page and keeps has_more/next_page', () => {
    const body = pageTokenPage(300);
    const parsed = JSON.parse(renderSafe(body, CAP));
    expect(parsed).toMatchObject({ has_more: true, next_page: body.next_page, truncated: true, total_items_in_page: 300 });
    expect(parsed.data).toHaveLength(parsed.returned_items);
  });

  it('fits as many items as the cap allows (one more would not fit)', () => {
    const body = idCursorPage(200);
    const parsed = JSON.parse(renderSafe(body, CAP));
    const oneMore = { ...parsed, data: body.data.slice(0, parsed.returned_items + 1), returned_items: parsed.returned_items + 1 };
    expect(JSON.stringify(oneMore).length).toBeGreaterThan(CAP);
  });

  it('leaves pages under the cap unchanged', () => {
    const body = idCursorPage(3);
    expect(renderSafe(body, CAP)).toBe(JSON.stringify(body));
  });

  it('redacts before measuring, so secrets in items never reach the output', () => {
    const body = { data: Array.from({ length: 100 }, (_, i) => ({ id: `k${i}`, note: `leaked ${FAKE_ADMIN_KEY}` })), has_more: true, last_id: 'k99' };
    const out = renderSafe(body, CAP, [FAKE_ADMIN_KEY]);
    expect(out).not.toContain(FAKE_ADMIN_KEY);
    expect(JSON.parse(out)).toMatchObject({ has_more: true, last_id: 'k99', truncated: true });
  });

  it('falls back to string truncation only when even an empty data array does not fit', () => {
    const body = { data: [{ id: 'a' }], has_more: true, next_page: 'p'.repeat(CAP * 2) };
    const out = renderSafe(body, CAP);
    expect(out).toMatch(/\[truncated: \d+ more characters omitted/);
  });

  it('shows a first item too big for the cap as clearly-marked truncated text, keeping the cursors', () => {
    const body = { data: [{ id: 'big', blob: 'x'.repeat(CAP * 2) }, { id: 'small' }], has_more: true, last_id: 'small' };
    const out = renderSafe(body, CAP);
    expect(out.length).toBeLessThanOrEqual(CAP);
    expect(out.length).toBeGreaterThan(CAP - 10); // the cut text fills the room left
    const parsed = JSON.parse(out);
    expect(parsed).toMatchObject({ has_more: true, last_id: 'small', truncated: true, returned_items: 0, total_items_in_page: 2, data: [] });
    expect(parsed.truncated_first_item).toMatch(/^\{"id":"big","blob":"x+$/);
    expect(parsed.truncation_hint).toMatch(/first item alone is \d+ characters/);
  });

  it('cuts an oversized first item only after redacting it', () => {
    const body = { data: [{ id: 'big', note: `${FAKE_ADMIN_KEY} ${'x'.repeat(CAP * 2)}` }], has_more: false };
    const out = renderSafe(body, CAP, [FAKE_ADMIN_KEY]);
    expect(out).not.toContain(FAKE_ADMIN_KEY);
    expect(JSON.parse(out).truncated_first_item).toContain('[REDACTED]');
  });

  it('string-truncates responses with no data array', () => {
    const out = renderSafe({ id: 'org_1', blob: 'x'.repeat(CAP * 2) }, CAP);
    expect(out).toMatch(/\[truncated: \d+ more characters omitted/);
  });
});

describe('truncation through a tool call', () => {
  beforeEach(() => {
    process.env.ANTHROPIC_ADMIN_KEY = FAKE_ADMIN_KEY;
    process.env.ANTHROPIC_ADMIN_MAX_RESPONSE_CHARS = String(CAP);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.ANTHROPIC_ADMIN_KEY;
    delete process.env.ANTHROPIC_ADMIN_MAX_RESPONSE_CHARS;
  });

  it('a large users page still returns has_more and last_id the model can page with', async () => {
    mockAnthropic([always(() => jsonResponse(idCursorPage(500)))]);
    const res = await getDefaultToolset().dispatch('anthropic_admin_users_list', { limit: 500 });
    expect(res.isError).toBeFalsy();
    const parsed = JSON.parse(textOf(res));
    expect(parsed).toMatchObject({ has_more: true, last_id: 'user_499', truncated: true, total_items_in_page: 500 });
  });

  it('a large cost report page still returns has_more and next_page', async () => {
    mockAnthropic([always(() => jsonResponse(pageTokenPage(31)))]);
    process.env.ANTHROPIC_ADMIN_MAX_RESPONSE_CHARS = '1000';
    const res = await getDefaultToolset().dispatch('anthropic_admin_cost_report', { starting_at: '2026-10-01T00:00:00Z' });
    const parsed = JSON.parse(textOf(res));
    expect(parsed).toMatchObject({ has_more: true, next_page: 'page_MjAyNi0xMC0wMlQwMDowMDowMFo=', truncated: true, total_items_in_page: 31 });
  });
});
