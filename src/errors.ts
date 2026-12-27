import { GraphQLError } from 'graphql';

const GENERIC_MESSAGES = new Set(['OK', 'Bad Request', 'Not Found', '[object Object]', 'Internal Server Error']);

function text(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed && !GENERIC_MESSAGES.has(trimmed) ? trimmed : undefined;
}

function isRecord(value: unknown): value is object {
  return typeof value === 'object' && value !== null;
}

function messageFromBody(body: unknown): string | undefined {
  if (!isRecord(body)) return undefined;
  const direct =
    text(Reflect.get(body, 'msg')) ??
    text(Reflect.get(body, 'message')) ??
    text(Reflect.get(body, 'err-msg')) ??
    text(Reflect.get(body, 'err_msg')) ??
    text(Reflect.get(body, 'retMsg')) ??
    text(Reflect.get(body, 'error_details'));
  if (direct) return direct;
  const list = Reflect.get(body, 'error');
  return Array.isArray(list) && typeof list[0] === 'string' ? list[0] : undefined;
}

function pickMessage(obj: object): string | undefined {
  for (const key of ['body', 'response']) {
    const nested = Reflect.get(obj, key);
    if (!isRecord(nested)) continue;
    const data = key === 'response' ? (Reflect.get(nested, 'data') ?? nested) : nested;
    const found = messageFromBody(data);
    if (found) return found;
  }
  for (const key of ['msg', 'retMsg', 'err_msg', 'err-msg', 'message', 'error']) {
    const value = Reflect.get(obj, key);
    const direct = text(value);
    if (direct) return direct;
    if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
    if (isRecord(value)) {
      const nested = text(Reflect.get(value, 'message')) ?? text(Reflect.get(value, 'msg'));
      if (nested) return nested;
    }
  }
  return undefined;
}

/**
 * Turn any rejection reason into a readable message. The Siebly SDKs reject with Error
 * instances for network failures, but exchange API errors can be plain response objects
 * such as { code: "51001", msg: "Instrument ID does not exist." } (OKX),
 * { message: "Bad Request", body: { msg } } (Bitget) or
 * { message: "OK", body: { "err-msg": "invalid symbol" } } (HTX).
 * String(reason) prints "[object Object]" for these.
 */
export function formatExchangeError(reason: unknown): string {
  if (isRecord(reason)) {
    const found = pickMessage(reason);
    if (found) return found;
  }
  if (reason instanceof Error && reason.message && !GENERIC_MESSAGES.has(reason.message)) {
    return reason.message;
  }
  if (typeof reason === 'string' && reason.trim()) return reason;
  if (isRecord(reason)) {
    try {
      const serialised = JSON.stringify(reason);
      if (serialised && serialised !== '{}') {
        return serialised.length > 300 ? serialised.slice(0, 300) + '...' : serialised;
      }
    } catch {
      // Circular structure; fall through.
    }
  }
  return String(reason);
}

/**
 * An upstream exchange request failed (network error, timeout or an exchange-side error).
 * Extends GraphQLError so GraphQL Yoga returns the readable message instead of masking it
 * as "Unexpected error." with INTERNAL_SERVER_ERROR.
 */
export class UpstreamError extends GraphQLError {
  constructor(message: string) {
    super(message, { extensions: { code: 'UPSTREAM_ERROR' } });
    this.name = 'UpstreamError';
  }
}
