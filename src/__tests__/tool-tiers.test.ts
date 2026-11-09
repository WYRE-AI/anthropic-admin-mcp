import { beforeEach, describe, expect, it } from 'vitest';
import { getDefaultToolset, toolsetForTiers } from '../tools/index.js';
import { narrowTiers, resetGatewayLock } from '../config.js';
import { ALL_TIERS } from '../config.js';

describe('Anthropic Admin tool tiers', () => {
  beforeEach(() => {
    resetGatewayLock();
    process.env.ANTHROPIC_ADMIN_TOOL_TIERS = 'read';
  });

  it('defaults to read only', () => {
    expect([...getDefaultToolset().tiers]).toEqual(['read']);
  });

  it('narrows to an empty set when the request header names no configured tier', () => {
    expect([...narrowTiers(new Set(['read']), '')]).toEqual([]);
  });

  it('intersects configured tiers with the request header', () => {
    expect([...narrowTiers(new Set(['read']), 'write')]).toEqual([]);
    expect([...narrowTiers(new Set(['read']), 'read')]).toEqual(['read']);
  });

  it('uses the default toolset for every configured read tier', () => {
    expect(toolsetForTiers(new Set(ALL_TIERS)).tools).toHaveLength(19);
  });
});
