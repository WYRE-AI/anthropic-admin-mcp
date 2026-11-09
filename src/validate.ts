import type { ToolArgs } from './tools/types.js';

export class ValidationError extends Error {}

export function requiredString(args: ToolArgs, key: string, maxLength = 1024): string {
  const value = args[key];
  if (typeof value !== 'string' || value.trim().length === 0) throw new ValidationError(`Missing required parameter: ${key}.`);
  if (value.length > maxLength) throw new ValidationError(`Parameter ${key} must be at most ${maxLength} characters.`);
  return value;
}

export function optionalString(args: ToolArgs, key: string, maxLength = 1024): string | undefined {
  const value = args[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw new ValidationError(`Parameter ${key} must be a string.`);
  if (value.length > maxLength) throw new ValidationError(`Parameter ${key} must be at most ${maxLength} characters.`);
  return value;
}

export function optionalBool(args: ToolArgs, key: string): boolean | undefined {
  const value = args[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') throw new ValidationError(`Parameter ${key} must be a boolean.`);
  return value;
}

export function optionalInt(args: ToolArgs, key: string, min: number, max: number): number | undefined {
  const value = args[key];
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new ValidationError(`Parameter ${key} must be an integer between ${min} and ${max}.`);
  }
  return parsed;
}

export function optionalStringArray(args: ToolArgs, key: string, allowed?: readonly string[]): string[] | undefined {
  const value = args[key];
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw new ValidationError(`Parameter ${key} must be an array.`);
  const values = value.map((item) => String(item));
  if (allowed && !values.every((item) => allowed.includes(item))) {
    throw new ValidationError(`Parameter ${key} contains an unsupported value.`);
  }
  return values;
}

export function optionalId(args: ToolArgs, key: string): string {
  const value = requiredString(args, key, 128);
  if (value.includes('/') || value.includes('\\')) throw new ValidationError(`Parameter ${key} must be a single path segment.`);
  return value;
}
