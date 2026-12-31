import type { FundingHistory, GetFundingHistoryRequest } from '@siebly/hyperliquid-api';
import { getHyperliquidClient } from './clients.js';
import { formatExchangeError, UpstreamError } from './errors.js';
import { isHyperliquidSpotCoin, resolveHyperliquidCoins } from './hyperliquid.js';
import { validateIntegerRange, ValidationError } from './validation.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export interface FundingHistoryInput {
  coins?: string[] | null;
  days?: number | null;
  endTime?: number | null;
}

export type FundingHistoryLoader = (params: GetFundingHistoryRequest) => Promise<FundingHistory[]>;

export interface FundingPoint {
  time: number;
  timestamp: string;
  fundingRateHourly: number;
  premium: number | null;
}

function parseNumber(value: unknown, field: string): number {
  const n = typeof value === 'string' || typeof value === 'number' ? Number(value) : NaN;
  if (value === '' || !Number.isFinite(n)) {
    throw new Error('Hyperliquid returned an invalid ' + field);
  }
  return n;
}

export function summariseFundingHistory(
  coin: string,
  startTime: number,
  endTime: number,
  records: readonly FundingHistory[],
) {
  const unique = new Map<number, FundingPoint>();
  for (const record of records) {
    const time = parseNumber(record.time, 'funding timestamp');
    if (time < startTime || time > endTime) continue;
    unique.set(time, {
      time,
      timestamp: new Date(time).toISOString(),
      fundingRateHourly: parseNumber(record.fundingRate, 'funding rate'),
      premium:
        record.premium === null || record.premium === undefined || record.premium === ''
          ? null
          : parseNumber(record.premium, 'premium'),
    });
  }
  const points = [...unique.values()].sort((a, b) => a.time - b.time);
  const rates = points.map((p) => p.fundingRateHourly);
  const sum = rates.reduce((total, rate) => total + rate, 0);
  const average = rates.length ? sum / rates.length : null;

  const daily = new Map<string, { count: number; sum: number }>();
  for (const point of points) {
    const date = point.timestamp.slice(0, 10);
    const day = daily.get(date) ?? { count: 0, sum: 0 };
    day.count++;
    day.sum += point.fundingRateHourly;
    daily.set(date, day);
  }

  return {
    coin,
    startTime,
    endTime,
    count: points.length,
    cumulativeFundingPercent: rates.length ? sum * 100 : null,
    averageFundingRateHourly: average,
    averageFundingAprPercent: average === null ? null : average * 24 * 365 * 100,
    minimumFundingRateHourly: rates.length ? Math.min(...rates) : null,
    maximumFundingRateHourly: rates.length ? Math.max(...rates) : null,
    positiveCount: rates.filter((rate) => rate > 0).length,
    negativeCount: rates.filter((rate) => rate < 0).length,
    zeroCount: rates.filter((rate) => rate === 0).length,
    daily: [...daily].map(([date, day]) => ({
      date,
      count: day.count,
      cumulativeFundingPercent: day.sum * 100,
      averageFundingRateHourly: day.sum / day.count,
    })),
    points,
  };
}

export async function fetchHyperliquidFundingHistory(
  input: FundingHistoryInput,
  loader: FundingHistoryLoader = (params) => getHyperliquidClient().getFundingHistory(params),
  now: number = Date.now(),
) {
  const days = validateIntegerRange(input.days ?? 7, 1, 90, 'days');
  const endTime = input.endTime ?? now;
  if (!Number.isSafeInteger(endTime) || endTime <= 0 || endTime > now) {
    throw new ValidationError('Argument "endTime" must be a Unix timestamp in milliseconds, no later than now.');
  }
  const startTime = endTime - days * DAY;
  const requested = input.coins?.length ?? 1;
  if (requested > 10 || requested * days > 180) {
    throw new ValidationError(
      'Request at most 10 coins and at most 180 coin-days in one funding history query.',
    );
  }
  const coins = await resolveHyperliquidCoins(input.coins, ['BTC'], 10);
  for (const coin of coins) {
    if (isHyperliquidSpotCoin(coin) || coin.startsWith('#')) {
      throw new ValidationError('"' + coin + '" is not a Hyperliquid perpetual market with funding history.');
    }
  }

  const results = [];
  // Load coins sequentially to limit the number of concurrent exchange requests.
  for (const coin of coins) {
    try {
      const records: FundingHistory[] = [];
      // Hyperliquid returns up to 500 hourly funding records per request.
      for (let from = startTime; from <= endTime; from += 480 * HOUR) {
        const to = Math.min(endTime, from + 480 * HOUR - 1);
        const page = await loader({ coin, startTime: from, endTime: to });
        if (!Array.isArray(page)) throw new Error('Hyperliquid returned an invalid funding history');
        records.push(...page);
      }
      results.push(summariseFundingHistory(coin, startTime, endTime, records));
    } catch (error) {
      throw new UpstreamError(
        'Hyperliquid funding history request failed for ' + coin + ': ' + formatExchangeError(error),
      );
    }
  }
  return results;
}
