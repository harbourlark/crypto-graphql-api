import { GraphQLError } from 'graphql';
import type { CandleInterval } from '@siebly/hyperliquid-api';
import { ALL_EXCHANGES, type ExchangeId } from './types.js';

/**
 * Thrown for invalid client input. Extends GraphQLError so GraphQL Yoga returns
 * the message unmasked with `extensions.code = "BAD_USER_INPUT"`.
 */
export class ValidationError extends GraphQLError {
  readonly statusCode = 400;

  constructor(message: string) {
    super(message, { extensions: { code: 'BAD_USER_INPUT', http: { status: 400 } } });
    this.name = 'ValidationError';
  }
}

const EXCHANGE_SET = new Set<string>(ALL_EXCHANGES);
const SYMBOL_RE = /^[A-Z0-9]{1,16}$/;
const EVM_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;

export const MAX_COINS = 50;
export const DEPTH_RANGE = { min: 1, max: 50 } as const;
export const CANDLE_LIMIT_RANGE = { min: 1, max: 500 } as const;
export const FUNDING_LIMIT_RANGE = { min: 1, max: 50 } as const;

export const GRAPHQL_INTERVALS = {
  M1: '1m',
  M5: '5m',
  M15: '15m',
  H1: '1h',
  H4: '4h',
  D1: '1d',
} as const satisfies Record<string, CandleInterval>;

export type GraphqlInterval = keyof typeof GRAPHQL_INTERVALS;

export function normalizeBase(symbol: string): string {
  return symbol
    .trim()
    .toUpperCase()
    .replace(/[-/_]?(USDT|USDC|USD|PERP)$/, '');
}

export function validateSymbol(raw: string, field = 'symbol'): string {
  const base = normalizeBase(raw);
  if (!base || !SYMBOL_RE.test(base)) {
    throw new ValidationError(
      `Invalid ${field} "${raw}". Expected 1-16 alphanumeric characters (e.g. BTC, ETH, SOL, HYPE).`,
    );
  }
  return base;
}

export function isExchangeId(value: string): value is ExchangeId {
  return EXCHANGE_SET.has(value);
}

export function validateExchangeId(raw: string): ExchangeId {
  const id = raw.trim().toLowerCase();
  if (!isExchangeId(id)) {
    throw new ValidationError(
      `Unsupported exchange "${raw}". Supported exchanges: ${ALL_EXCHANGES.join(', ')}.`,
    );
  }
  return id;
}

export function dedupeExchanges(exchanges: readonly ExchangeId[]): ExchangeId[] {
  return [...new Set(exchanges)];
}

/** Undefined or null means all 10 exchanges; an explicit empty list is rejected. */
export function validateExchangeList(list?: readonly string[] | null): ExchangeId[] {
  if (list === undefined || list === null) {
    return [...ALL_EXCHANGES];
  }
  if (list.length === 0) {
    throw new ValidationError('Argument "exchanges" must contain at least one exchange ID.');
  }
  return dedupeExchanges(list.map((item) => validateExchangeId(item)));
}

/** Validates, normalises and deduplicates coins. Undefined or null returns the fallback. */
export function validateCoinList(
  list: readonly string[] | null | undefined,
  fallback: readonly string[],
  maxCoins = MAX_COINS,
): string[] {
  if (list === undefined || list === null) {
    return [...fallback];
  }
  if (list.length === 0) {
    throw new ValidationError('Argument "coins" must contain at least one coin symbol.');
  }
  if (list.length > maxCoins) {
    throw new ValidationError(`Argument "coins" supports at most ${maxCoins} symbols.`);
  }
  return [...new Set(list.map((coin) => validateSymbol(coin, 'coin')))];
}

export function validateIntegerRange(
  value: number,
  min: number,
  max: number,
  field: string,
): number {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new ValidationError(`Argument "${field}" must be an integer between ${min} and ${max}.`);
  }
  return value;
}

export function isGraphqlInterval(value: string): value is GraphqlInterval {
  return Object.hasOwn(GRAPHQL_INTERVALS, value);
}

export function validateCandleInterval(raw: string): CandleInterval {
  const value = raw.trim();
  if (!isGraphqlInterval(value)) {
    throw new ValidationError(
      `Unsupported interval "${raw}". Supported intervals: ${Object.keys(GRAPHQL_INTERVALS).join(', ')}.`,
    );
  }
  return GRAPHQL_INTERVALS[value];
}

export function validateEvmAddress(raw: string): string {
  const cleaned = raw.trim();
  if (!EVM_ADDRESS_RE.test(cleaned)) {
    throw new ValidationError('Address must be a 42-character 0x EVM address.');
  }
  return cleaned;
}

/**
 * Validates the String interval argument of analytics queries. Accepts the
 * GraphQL interval names (M1, M5, M15, H1, H4, D1), case-insensitively, and
 * returns the canonical upper-case name.
 */
export function validateAnalyticsInterval(raw: string): GraphqlInterval {
  const value = raw.trim().toUpperCase();
  if (!isGraphqlInterval(value)) {
    throw new ValidationError(
      `Unsupported interval "${raw}". Supported intervals: ${Object.keys(GRAPHQL_INTERVALS).join(', ')}.`,
    );
  }
  return value;
}
