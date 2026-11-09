/**
 * Builds a read-only tool from a declarative description of one Admin API
 * endpoint, so every tool validates, encodes, and sends parameters the same
 * way:
 * - each `{name}` in the path is a required ID, validated and percent-encoded;
 * - array params go on the wire in bracket form (`roles[]=a&roles[]=b`);
 * - `wire` renames a param on the wire (`created_at_gte` -> `created_at[gte]`);
 * - integers above `maximum` are capped to the vendor maximum; with
 *   `maximumBy`, the maximum depends on another argument (e.g. `limit` per
 *   `bucket_width`).
 */
import type { Tool, ToolAnnotations } from '@modelcontextprotocol/sdk/types.js';
import { adminGet, type QueryValue } from '../client.js';
import { ArgumentError } from '../types.js';
import { pathSegment } from '../validate.js';
import type { ToolArgs, ToolDef } from './types.js';

export const READ_ONLY: ToolAnnotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };

type Common = { description: string; required?: boolean };

export type StringParam = Common & { type: 'string'; enum?: readonly string[]; wire?: string };

/** A maximum that depends on another enum argument, e.g. `limit` per `bucket_width`. */
export interface MaximumBy {
  param: string;
  /** Value `param` takes when the caller omits it (the vendor default). */
  default: string;
  caps: Readonly<Record<string, number>>;
}

export type IntegerParam = Common & { type: 'integer'; minimum: number; maximum?: number; maximumBy?: MaximumBy };

export type Param =
  | StringParam
  | IntegerParam
  | (Common & { type: 'boolean' })
  | (Common & { type: 'array'; enum?: readonly string[] });

export interface Endpoint {
  name: string;
  description: string;
  /** e.g. `/v1/organizations/users/{user_id}`. */
  path: string;
  /** Description for each `{placeholder}` in `path`. */
  pathParams?: Record<string, string>;
  query?: Record<string, Param>;
  /** Sends the analytics beta header. */
  beta?: boolean;
}

const MAX_STRING = 1000;
const MAX_ARRAY_ITEMS = 100;

function schemaFor(p: Param): Record<string, object | string | number> {
  switch (p.type) {
    case 'string':
      return { type: 'string', description: p.description, ...(p.enum ? { enum: [...p.enum] } : { maxLength: MAX_STRING }) };
    case 'integer': {
      const maximum = p.maximumBy ? Math.max(...Object.values(p.maximumBy.caps)) : p.maximum;
      return { type: 'integer', description: p.description, minimum: p.minimum, ...(maximum !== undefined ? { maximum } : {}) };
    }
    case 'boolean':
      return { type: 'boolean', description: p.description };
    case 'array':
      return {
        type: 'array',
        description: p.description,
        maxItems: MAX_ARRAY_ITEMS,
        items: p.enum ? { type: 'string', enum: [...p.enum] } : { type: 'string', maxLength: MAX_STRING },
      };
  }
}

function checkString(value: unknown, key: string, allowed?: readonly string[]): string {
  if (typeof value !== 'string' || value.trim() === '') throw new ArgumentError(`"${key}" must be a non-empty string.`);
  const s = value.trim();
  if (s.length > MAX_STRING) throw new ArgumentError(`"${key}" is too long (max ${MAX_STRING}).`);
  if (allowed && !allowed.includes(s)) throw new ArgumentError(`"${key}" must be one of: ${allowed.join(', ')}.`);
  return s;
}

/** The cap for an integer param on this call: per `maximumBy` value when set, else the flat `maximum`. */
function maximumFor(p: IntegerParam, args: ToolArgs): number | undefined {
  if (!p.maximumBy) return p.maximum;
  const { param, default: fallback, caps } = p.maximumBy;
  const chosen = args[param];
  return caps[typeof chosen === 'string' ? chosen.trim() : fallback];
}

function queryValue(key: string, p: Param, value: unknown, args: ToolArgs): QueryValue | undefined {
  switch (p.type) {
    case 'string':
      return checkString(value, key, p.enum);
    case 'integer': {
      const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
      if (typeof n !== 'number' || !Number.isInteger(n)) throw new ArgumentError(`"${key}" must be an integer.`);
      if (n < p.minimum) throw new ArgumentError(`"${key}" must be at least ${p.minimum}.`);
      const maximum = maximumFor(p, args);
      return maximum !== undefined ? Math.min(n, maximum) : n;
    }
    case 'boolean':
      if (typeof value !== 'boolean') throw new ArgumentError(`"${key}" must be true or false.`);
      return value;
    case 'array': {
      if (!Array.isArray(value)) throw new ArgumentError(`"${key}" must be an array of strings.`);
      if (value.length > MAX_ARRAY_ITEMS) throw new ArgumentError(`"${key}" accepts at most ${MAX_ARRAY_ITEMS} values.`);
      const items = value.map((item, i) => checkString(item, `${key}[${i}]`, p.enum));
      return items.length > 0 ? items : undefined;
    }
  }
}

function wireName(key: string, p: Param): string {
  if (p.type === 'array') return `${key}[]`;
  if (p.type === 'string' && p.wire) return p.wire;
  return key;
}

export function endpointTool(spec: Endpoint): ToolDef {
  const pathParams = spec.pathParams ?? {};
  const placeholders = [...spec.path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
  if (placeholders.join() !== Object.keys(pathParams).join()) {
    throw new Error(`${spec.name}: pathParams must match the placeholders in ${spec.path}.`);
  }
  const query = spec.query ?? {};
  for (const [key, p] of Object.entries(query)) {
    if (p.type === 'integer' && p.maximumBy) {
      const by = query[p.maximumBy.param];
      const values = by?.type === 'string' ? by.enum : undefined;
      if (!values || !values.every((v) => p.maximumBy!.caps[v] !== undefined) || p.maximumBy.caps[p.maximumBy.default] === undefined) {
        throw new Error(`${spec.name}: ${key}.maximumBy needs a cap for every value of enum param "${p.maximumBy.param}" and its default.`);
      }
    }
  }

  const properties: Record<string, object> = {};
  for (const [key, description] of Object.entries(pathParams)) properties[key] = { type: 'string', minLength: 1, maxLength: 256, description };
  for (const [key, p] of Object.entries(query)) properties[key] = schemaFor(p);
  const required = [...placeholders, ...Object.entries(query).filter(([, p]) => p.required).map(([key]) => key)];

  const tool: Tool = {
    name: spec.name,
    description: spec.description,
    inputSchema: { type: 'object', properties, ...(required.length ? { required } : {}), additionalProperties: false },
    annotations: READ_ONLY,
  };

  return {
    tier: 'read',
    tool,
    handler: (args: ToolArgs, creds) => {
      const path = spec.path.replace(/\{(\w+)\}/g, (_match, key: string) => pathSegment(args[key], key));
      const params: Record<string, QueryValue | undefined> = {};
      for (const [key, p] of Object.entries(query)) {
        const value = args[key];
        if (value === undefined || value === null) {
          if (p.required) throw new ArgumentError(`"${key}" is required.`);
          continue;
        }
        params[wireName(key, p)] = queryValue(key, p, value, args);
      }
      return adminGet(creds, { path, query: params, beta: spec.beta });
    },
  };
}
