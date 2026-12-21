import type {
  BookLevel,
  Candle,
  ComparePricesResult,
  ExchangeId,
  ExchangeTicker,
  HyperliquidPerp,
  NormalizedOrderBook,
} from './types.js';

/** Order book depth analytics derived from a normalised L2 book. */
export interface OrderBookImbalance {
  exchange: ExchangeId;
  market: string;
  symbol: string;
  levelsUsed: number;
  bestBid: number | null;
  bestAsk: number | null;
  midPrice: number | null;
  /** Spread between best ask and best bid in basis points of the mid price. */
  spreadBps: number | null;
  bidDepthUsd: number;
  askDepthUsd: number;
  totalDepthUsd: number;
  /** Ratio of bid depth to ask depth, or null when ask depth is zero. */
  bidAskDepthRatio: number | null;
  /** Signed imbalance in [-1, 1]: (bidDepthUsd - askDepthUsd) / totalDepthUsd. */
  imbalance: number;
  /** Size-weighted top-of-book micro-price, or null when either side is missing. */
  microPrice: number | null;
}

export interface VenueLatencyStats {
  minMs: number | null;
  maxMs: number | null;
  averageMs: number | null;
  medianMs: number | null;
}

/** Cross-exchange spread analytics derived from a comparePrices result. */
export interface CrossExchangeSpreadSummary {
  symbol: string;
  venueCount: number;
  errorCount: number;
  bestBidVenue: ExchangeId | null;
  bestBidPrice: number | null;
  bestAskVenue: ExchangeId | null;
  bestAskPrice: number | null;
  /**
   * Cross-venue spread in bps: ((bestBidPrice - bestAskPrice) / bestAskPrice) * 10000.
   * Positive means the best bid on one venue is above the best ask on another.
   */
  crossVenueSpreadBps: number | null;
  medianMidPrice: number | null;
  lowestMidVenue: ExchangeId | null;
  highestMidVenue: ExchangeId | null;
  /** Dispersion between the highest and lowest venue mid in bps of the lowest mid. */
  midDispersionBps: number | null;
  averageVenueSpreadBps: number | null;
  latency: VenueLatencyStats;
  fastestVenue: ExchangeId | null;
  fetchedAt: string;
}

export interface FundingExtremesRanking {
  limit: number;
  totalMarkets: number;
  /** Coins with the highest positive hourly funding, descending. */
  topPositive: HyperliquidPerp[];
  /** Coins with the most negative hourly funding, ascending. */
  topNegative: HyperliquidPerp[];
  averageFundingAprPercent: number | null;
  totalOpenInterestUsd: number;
  totalDayVolumeUsd: number;
}

export interface CandleSummary {
  count: number;
  firstOpenTime: number | null;
  lastCloseTime: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  /** Percentage change from the first open to the last close. */
  returnPercent: number | null;
  /** Volume-weighted average typical price ((high + low + close) / 3). */
  vwap: number | null;
  totalVolume: number;
  totalTrades: number;
  /** (high - low) as a percentage of the period open. */
  rangePercent: number | null;
}

function round(value: number, decimals = 4): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function finiteOrZero(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

function depthUsd(levels: readonly BookLevel[]): number {
  return levels.reduce((acc, lvl) => {
    if (!Number.isFinite(lvl.price) || !Number.isFinite(lvl.size) || lvl.price <= 0 || lvl.size <= 0) {
      return acc;
    }
    return acc + lvl.price * lvl.size;
  }, 0);
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Computes bid/ask depth, the bid/ask depth ratio, signed imbalance in [-1, 1],
 * mid price and spread in bps for a normalised order book.
 * When "levels" is given, only the top N levels on each side are used.
 */
export function computeOrderBookImbalance(
  book: NormalizedOrderBook,
  levels?: number,
): OrderBookImbalance {
  const maxLevels =
    levels !== undefined && Number.isInteger(levels) && levels > 0
      ? levels
      : Math.max(book.bids.length, book.asks.length);
  const bids = book.bids.slice(0, maxLevels);
  const asks = book.asks.slice(0, maxLevels);

  const bidDepth = depthUsd(bids);
  const askDepth = depthUsd(asks);
  const totalDepth = bidDepth + askDepth;

  const topBid = bids.find((lvl) => Number.isFinite(lvl.price) && lvl.price > 0);
  const topAsk = asks.find((lvl) => Number.isFinite(lvl.price) && lvl.price > 0);
  const bestBid = topBid ? topBid.price : null;
  const bestAsk = topAsk ? topAsk.price : null;
  const midPrice = bestBid !== null && bestAsk !== null ? round((bestBid + bestAsk) / 2, 6) : null;
  const spreadBps =
    bestBid !== null && bestAsk !== null && midPrice !== null && midPrice > 0
      ? round(((bestAsk - bestBid) / midPrice) * 10_000, 3)
      : null;

  const rawImbalance = totalDepth > 0 ? (bidDepth - askDepth) / totalDepth : 0;
  const imbalance = round(Math.max(-1, Math.min(1, rawImbalance)), 4);
  const bidAskDepthRatio = askDepth > 0 ? round(bidDepth / askDepth, 4) : null;

  let microPrice: number | null = null;
  if (topBid && topAsk && topBid.size + topAsk.size > 0) {
    microPrice = round(
      (topBid.price * topAsk.size + topAsk.price * topBid.size) / (topBid.size + topAsk.size),
      6,
    );
  }

  return {
    exchange: book.exchange,
    market: book.market,
    symbol: book.symbol,
    levelsUsed: Math.max(bids.length, asks.length),
    bestBid,
    bestAsk,
    midPrice,
    spreadBps,
    bidDepthUsd: round(bidDepth, 2),
    askDepthUsd: round(askDepth, 2),
    totalDepthUsd: round(totalDepth, 2),
    bidAskDepthRatio,
    imbalance,
    microPrice,
  };
}

/**
 * Summarises a cross-exchange comparison: best bid venue, best ask venue,
 * cross-venue spread in bps, median mid, venue count and latency stats.
 */
export function summariseCrossExchangeSpread(
  comparison: ComparePricesResult,
): CrossExchangeSpreadSummary {
  const tickers = comparison.tickers.filter(
    (t) =>
      Number.isFinite(t.bestBid) &&
      Number.isFinite(t.bestAsk) &&
      Number.isFinite(t.midPrice) &&
      t.bestBid > 0 &&
      t.bestAsk > 0,
  );

  const emptyLatency: VenueLatencyStats = { minMs: null, maxMs: null, averageMs: null, medianMs: null };
  if (tickers.length === 0) {
    return {
      symbol: comparison.symbol,
      venueCount: 0,
      errorCount: comparison.errors.length,
      bestBidVenue: null,
      bestBidPrice: null,
      bestAskVenue: null,
      bestAskPrice: null,
      crossVenueSpreadBps: null,
      medianMidPrice: null,
      lowestMidVenue: null,
      highestMidVenue: null,
      midDispersionBps: null,
      averageVenueSpreadBps: null,
      latency: emptyLatency,
      fastestVenue: null,
      fetchedAt: comparison.fetchedAt,
    };
  }

  let bestBid: ExchangeTicker = tickers[0];
  let bestAsk: ExchangeTicker = tickers[0];
  let lowestMid: ExchangeTicker = tickers[0];
  let highestMid: ExchangeTicker = tickers[0];
  let fastest: ExchangeTicker = tickers[0];

  for (const t of tickers) {
    if (t.bestBid > bestBid.bestBid) bestBid = t;
    if (t.bestAsk < bestAsk.bestAsk) bestAsk = t;
    if (t.midPrice < lowestMid.midPrice) lowestMid = t;
    if (t.midPrice > highestMid.midPrice) highestMid = t;
    if (t.latencyMs < fastest.latencyMs) fastest = t;
  }

  const medianMid = median(tickers.map((t) => t.midPrice));
  const latencies = tickers.map((t) => finiteOrZero(t.latencyMs));
  const medianLatency = median(latencies);

  return {
    symbol: comparison.symbol,
    venueCount: tickers.length,
    errorCount: comparison.errors.length,
    bestBidVenue: bestBid.exchange,
    bestBidPrice: bestBid.bestBid,
    bestAskVenue: bestAsk.exchange,
    bestAskPrice: bestAsk.bestAsk,
    crossVenueSpreadBps: round(((bestBid.bestBid - bestAsk.bestAsk) / bestAsk.bestAsk) * 10_000, 2),
    medianMidPrice: medianMid === null ? null : round(medianMid, 6),
    lowestMidVenue: lowestMid.exchange,
    highestMidVenue: highestMid.exchange,
    midDispersionBps:
      lowestMid.midPrice > 0
        ? round(((highestMid.midPrice - lowestMid.midPrice) / lowestMid.midPrice) * 10_000, 2)
        : null,
    averageVenueSpreadBps: round(
      tickers.reduce((acc, t) => acc + finiteOrZero(t.spreadBps), 0) / tickers.length,
      3,
    ),
    latency: {
      minMs: Math.min(...latencies),
      maxMs: Math.max(...latencies),
      averageMs: round(latencies.reduce((acc, v) => acc + v, 0) / latencies.length, 2),
      medianMs: medianLatency === null ? null : round(medianLatency, 2),
    },
    fastestVenue: fastest.exchange,
    fetchedAt: comparison.fetchedAt,
  };
}

/**
 * Ranks Hyperliquid perpetual markets by hourly funding rate, returning the top
 * positive and top negative coins with hourly and annualised % rates and open interest.
 */
export function rankHyperliquidFundingExtremes(
  perps: readonly HyperliquidPerp[],
  topN = 5,
): FundingExtremesRanking {
  const limit = Number.isFinite(topN) ? Math.max(1, Math.floor(topN)) : 5;
  const valid = perps.filter((p) => Number.isFinite(p.fundingRateHourly));

  if (valid.length === 0) {
    return {
      limit,
      totalMarkets: 0,
      topPositive: [],
      topNegative: [],
      averageFundingAprPercent: null,
      totalOpenInterestUsd: 0,
      totalDayVolumeUsd: 0,
    };
  }

  const topPositive = valid
    .filter((p) => p.fundingRateHourly > 0)
    .sort((a, b) => b.fundingRateHourly - a.fundingRateHourly || a.coin.localeCompare(b.coin))
    .slice(0, limit);

  const topNegative = valid
    .filter((p) => p.fundingRateHourly < 0)
    .sort((a, b) => a.fundingRateHourly - b.fundingRateHourly || a.coin.localeCompare(b.coin))
    .slice(0, limit);

  return {
    limit,
    totalMarkets: valid.length,
    topPositive,
    topNegative,
    averageFundingAprPercent: round(
      valid.reduce((acc, p) => acc + finiteOrZero(p.fundingAprPercent), 0) / valid.length,
      4,
    ),
    totalOpenInterestUsd: round(valid.reduce((acc, p) => acc + finiteOrZero(p.openInterestUsd), 0), 2),
    totalDayVolumeUsd: round(valid.reduce((acc, p) => acc + finiteOrZero(p.dayVolumeUsd), 0), 2),
  };
}

/**
 * Summarises a candle series: open, high, low, close, period return %,
 * VWAP, total volume and range %.
 */
export function summariseCandles(candles: readonly Candle[]): CandleSummary {
  const valid = candles.filter(
    (c) =>
      Number.isFinite(c.open) &&
      Number.isFinite(c.high) &&
      Number.isFinite(c.low) &&
      Number.isFinite(c.close),
  );

  if (valid.length === 0) {
    return {
      count: 0,
      firstOpenTime: null,
      lastCloseTime: null,
      open: null,
      high: null,
      low: null,
      close: null,
      returnPercent: null,
      vwap: null,
      totalVolume: 0,
      totalTrades: 0,
      rangePercent: null,
    };
  }

  const first = valid[0];
  const last = valid[valid.length - 1];
  let high = first.high;
  let low = first.low;
  let totalVolume = 0;
  let totalTrades = 0;
  let typicalPriceVolume = 0;

  for (const c of valid) {
    if (c.high > high) high = c.high;
    if (c.low < low) low = c.low;
    const volume = Math.max(0, finiteOrZero(c.volume));
    totalVolume += volume;
    totalTrades += Math.max(0, finiteOrZero(c.trades));
    typicalPriceVolume += ((c.high + c.low + c.close) / 3) * volume;
  }

  return {
    count: valid.length,
    firstOpenTime: first.openTime,
    lastCloseTime: last.closeTime,
    open: first.open,
    high,
    low,
    close: last.close,
    returnPercent: first.open > 0 ? round(((last.close - first.open) / first.open) * 100, 4) : null,
    vwap: totalVolume > 0 ? round(typicalPriceVolume / totalVolume, 6) : null,
    totalVolume: round(totalVolume, 6),
    totalTrades,
    rangePercent: first.open > 0 ? round(((high - low) / first.open) * 100, 4) : null,
  };
}
