export const REDACTED = '[REDACTED]';

const TEXT_PATTERNS: RegExp[] = [
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  /\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi,
];

export function redactValue(value: unknown, depth = 0): unknown {
  if (depth > 64) return REDACTED;
  if (Array.isArray(value)) return value.map((item) => redactValue(item, depth + 1));
  if (value && typeof value === 'object') {
    const source = value as Record<string, unknown>;
    const output: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(source)) {
      if (key.toLowerCase().includes('api_key') || key.toLowerCase().includes('authorization')) {
        output[key] = typeof item === 'string' && item.length > 0 ? REDACTED : item;
      } else {
        output[key] = redactValue(item, depth + 1);
      }
    }
    return output;
  }
  return value;
}

export function redactText(text: string, knownSecrets: readonly (string | undefined)[] = []): string {
  let output = text;
  for (const secret of knownSecrets) {
    if (secret && secret.length >= 4) output = output.split(secret).join(REDACTED);
  }
  for (const pattern of TEXT_PATTERNS) output = output.replace(pattern, REDACTED);
  return output;
}

export function truncate(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars)}\n\n[truncated: ${text.length - maxChars} more characters omitted.]`;
}

export function renderSafe(value: unknown, maxChars: number, knownSecrets: readonly (string | undefined)[] = []): string {
  const text = typeof value === 'string' ? value : JSON.stringify(redactValue(value), null, 2) ?? 'null';
  return truncate(redactText(text, knownSecrets), maxChars);
}
