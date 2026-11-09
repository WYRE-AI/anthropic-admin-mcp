export interface AnthropicAdminCredentials {
  adminKey: string;
}

export class AdminAuthError extends Error {}

export class AdminPermissionError extends Error {}

export class AdminNotFoundError extends Error {}

export class AdminRateLimitError extends Error {
  constructor(message: string, readonly retryAfterSeconds?: number) {
    super(message);
  }
}

export class AdminApiError extends Error {
  constructor(message: string, readonly status?: number, readonly requestId?: string) {
    super(message);
  }
}

export class AdminKeyError extends Error {}

export class MissingAdminKeyError extends Error {}

export class ArgumentError extends Error {}

