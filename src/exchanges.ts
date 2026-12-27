import type { CandleInterval as HlCandleInterval } from '@siebly/hyperliquid-api';
import { GraphQLError } from 'graphql';
import { getHyperliquidClient, getPublicClient } from './clients.js';
import { formatExchangeError, UpstreamError } from './errors.js';
import {
  hyperliquidDexOf,
  hyperliquidMarketLabel,
  isHyperliquidSpotCoin,
  resolveHyperliquidCoin,
} from './hyperliquid.js';
import { normalizeBase, validateEvmAddress, ValidationError } from './validation.js';
import {
  ALL_EXCHANGES,
  type BookLevel,
  type Candle,
  type ComparePricesResult,
  type ExchangeError,
  type ExchangeId,
  type ExchangeInfo,
  type ExchangeTicker,
  type HyperliquidAccount,
  type HyperliquidPerp,
  type NormalizedOrderBook,
} from './types.js';

export const EXCHANGE_INFOS: readonly ExchangeInfo[] = [
  { id: 'hyperliquid', name: 'Hyperliquid', sdk: '@siebly/hyperliquid-api', marketFormat: 'BTC-PERP' },
  { id: 'binance', name: 'Binance', sdk: 'binance', marketFormat: 'BTCUSDT' },
  { id: 'bybit', name: 'Bybit', sdk: 'bybit-api', marketFormat: 'BTCUSDT' },
  { id: 'okx', name: 'OKX', sdk: 'okx-api', marketFormat: 'BTC-USDT' },
  { id: 'bitget', name: 'Bitget', sdk: 'bitget-api', marketFormat: 'BTCUSDT' },
  { id: 'kucoin', name: 'KuCoin', sdk: 'kucoin-api', marketFormat: 'BTC-USDT' },
  { id: 'gateio', name: 'Gate.io', sdk: 'gateio-api', marketFormat: 'BTC_USDT' },
  { id: 'coinbase', name: 'Coinbase', sdk: 'coinbase-api', marketFormat: 'BTC-USD' },
  { id: 'kraken', name: 'Kraken', sdk: '@siebly/kraken-api', marketFormat: 'XBTUSD' },
  { id: 'htx', name: 'HTX', sdk: '@siebly/htx-api', marketFormat: 'btcusdt' },
];

const INTERVAL_MS: Record<HlCandleInterval, number> = {
  '1m': 60_000,
  '3m': 180_000,
  '5m': 300_000,
  '15m': 900_000,
  '30m': 1_800_000,
  '1h': 3_600_000,
  '2h': 7_200_000,
  '4h': 14_400_000,
  '8h': 28_800_000,
  '12h': 43_200_000,
  '1d': 86_400_000,
  '3d': 259_200_000,
  '1w': 604_800_000,
  '1M': 2_592_000_000,
};

function round(value: number, dp = 2): number {
  const factor = 10 ** dp;
  return Math.round(value * factor) / factor;
}

export { normalizeBase };

function parseTupleLevels(rows: ReadonlyArray<ReadonlyArray<string | number>>): BookLevel[] {
  const levels: BookLevel[] = [];
  for (const row of rows) {
    const price = Number(row[0]);
    const size = Number(row[1]);
    if (Number.isFinite(price) && Number.isFinite(size) && price > 0 && size > 0) {
      levels.push({ price, size });
    }
  }
  return levels;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

function finalizeBook(
  exchange: ExchangeId,
  market: string,
  symbol: string,
  bids: BookLevel[],
  asks: BookLevel[],
  started: number,
): NormalizedOrderBook {
  const bestBid = bids[0]?.price;
  const bestAsk = asks[0]?.price;
  const spreadBps =
    bestBid !== undefined && bestAsk !== undefined && bestBid > 0
      ? round(((bestAsk - bestBid) / ((bestAsk + bestBid) / 2)) * 10_000, 3)
      : null;
  const topBidDepthUsd = round(bids.reduce((sum, l) => sum + l.price * l.size, 0), 2);
  const topAskDepthUsd = round(asks.reduce((sum, l) => sum + l.price * l.size, 0), 2);
  return {
    exchange,
    market,
    symbol,
    bids,
    asks,
    spreadBps,
    topBidDepthUsd,
    topAskDepthUsd,
    latencyMs: Math.round(performance.now() - started),
    timestampMs: Date.now(),
  };
}

/**
 * Fetch a normalised L2 order book. Rejects with ValidationError for unknown symbols and
 * coins, and with UpstreamError (readable message) when an exchange request fails.
 * For Hyperliquid, rawSymbol may be any coin name the SDK nameToCoin() understands.
 */
export async function fetchOrderBook(
  exchange: ExchangeId,
  rawSymbol: string,
  rawDepth = 10,
): Promise<NormalizedOrderBook> {
  try {
    const book = await loadOrderBook(exchange, rawSymbol, rawDepth);
    if (book.bids.length === 0 && book.asks.length === 0) {
      throw new ValidationError(
        'No order book for "' + rawSymbol + '" on ' + exchange + ' (market ' + book.market + '). Check that the symbol is listed.',
      );
    }
    return book;
  } catch (err) {
    if (err instanceof GraphQLError) throw err;
    throw new UpstreamError(exchange + ' order book request for "' + rawSymbol + '" failed: ' + formatExchangeError(err));
  }
}

async function loadOrderBook(
  exchange: ExchangeId,
  rawSymbol: string,
  rawDepth: number,
): Promise<NormalizedOrderBook> {
  const base = normalizeBase(rawSymbol);
  const depth = Math.max(1, Math.min(rawDepth, 50));
  const started = performance.now();

  switch (exchange) {
    case 'hyperliquid': {
      const coin = await resolveHyperliquidCoin(rawSymbol, 'symbol');
      const book = await getHyperliquidClient().getOrderBook({ coin });
      if (!book?.levels) {
        throw new ValidationError('No order book returned for ' + coin + ' on Hyperliquid');
      }
      const [rawBids, rawAsks] = book.levels;
      return finalizeBook(
        exchange,
        hyperliquidMarketLabel(coin),
        coin,
        rawBids.slice(0, depth).map((l) => ({ price: Number(l.px), size: Number(l.sz) })),
        rawAsks.slice(0, depth).map((l) => ({ price: Number(l.px), size: Number(l.sz) })),
        started,
      );
    }

    case 'binance': {
      const client = getPublicClient('binance');
      const market = `${base}USDT`;
      const book = await client.getOrderBook({ symbol: market, limit: Math.min(depth, 100) });
      return finalizeBook(
        exchange,
        market,
        base,
        parseTupleLevels(book.bids).slice(0, depth),
        parseTupleLevels(book.asks).slice(0, depth),
        started,
      );
    }

    case 'bybit': {
      const client = getPublicClient('bybit');
      const market = `${base}USDT`;
      const res = await client.getOrderbook({
        category: 'spot',
        symbol: market,
        limit: Math.min(depth, 100),
      });
      if (res.retCode !== 0 || !Array.isArray(res.result?.b) || !Array.isArray(res.result?.a)) {
        throw new ValidationError(
          'No order book for "' + rawSymbol + '" on Bybit (market ' + market + '): ' + (res.retMsg || 'unknown symbol') + '.',
        );
      }
      return finalizeBook(
        exchange,
        market,
        base,
        parseTupleLevels(res.result.b).slice(0, depth),
        parseTupleLevels(res.result.a).slice(0, depth),
        started,
      );
    }

    case 'okx': {
      const client = getPublicClient('okx');
      const market = `${base}-USDT`;
      const books = await client.getOrderBook({ instId: market, sz: String(Math.min(depth, 100)) });
      const first = books[0];
      if (!first) {
        throw new Error(`No order book returned for ${market} on OKX`);
      }
      return finalizeBook(
        exchange,
        market,
        base,
        parseTupleLevels(first.bids).slice(0, depth),
        parseTupleLevels(first.asks).slice(0, depth),
        started,
      );
    }

    case 'bitget': {
      const client = getPublicClient('bitget');
      const market = `${base}USDT`;
      const res = await client.getSpotOrderBookDepth({
        symbol: market,
        type: 'step0',
        limit: String(Math.min(depth, 100)),
      });
      return finalizeBook(
        exchange,
        market,
        base,
        parseTupleLevels(res.data.bids).slice(0, depth),
        parseTupleLevels(res.data.asks).slice(0, depth),
        started,
      );
    }

    case 'kucoin': {
      const client = getPublicClient('kucoin');
      const market = `${base}-USDT`;
      const res = await client.getOrderBookLevel100({ symbol: market });
      if (!res.data || !Array.isArray(res.data.bids) || !Array.isArray(res.data.asks)) {
        throw new ValidationError(
          'No order book for "' + rawSymbol + '" on KuCoin (market ' + market + '). Check that the symbol is listed.',
        );
      }
      return finalizeBook(
        exchange,
        market,
        base,
        parseTupleLevels(res.data.bids).slice(0, depth),
        parseTupleLevels(res.data.asks).slice(0, depth),
        started,
      );
    }

    case 'gateio': {
      const client = getPublicClient('gateio');
      const market = `${base}_USDT`;
      const book = await client.getSpotOrderBook({
        currency_pair: market,
        limit: Math.min(depth, 100),
      });
      return finalizeBook(
        exchange,
        market,
        base,
        parseTupleLevels(book.bids).slice(0, depth),
        parseTupleLevels(book.asks).slice(0, depth),
        started,
      );
    }

    case 'coinbase': {
      const client = getPublicClient('coinbase');
      const market = `${base}-USD`;
      const res = await client.getPublicProductBook({
        product_id: market,
        limit: Math.min(depth, 100),
      });
      return finalizeBook(
        exchange,
        market,
        base,
        res.pricebook.bids
          .slice(0, depth)
          .map((l) => ({ price: Number(l.price), size: Number(l.size) })),
        res.pricebook.asks
          .slice(0, depth)
          .map((l) => ({ price: Number(l.price), size: Number(l.size) })),
        started,
      );
    }

    case 'kraken': {
      const client = getPublicClient('kraken');
      const krakenBase = base === 'BTC' ? 'XBT' : base;
      const market = `${krakenBase}USD`;
      const res = await client.getOrderBook({ pair: market, count: Math.min(depth, 100) });
      const pairKey = Object.keys(res.result)[0];
      if (!pairKey) {
        throw new Error(`No order book returned for ${market} on Kraken`);
      }
      const book = res.result[pairKey];
      return finalizeBook(
        exchange,
        pairKey,
        base,
        parseTupleLevels(book.bids).slice(0, depth),
        parseTupleLevels(book.asks).slice(0, depth),
        started,
      );
    }

    case 'htx': {
      const client = getPublicClient('htx');
      const market = `${base.toLowerCase()}usdt`;
      const res = await client.getMarketDepth({ symbol: market, type: 'step0', depth: 20 });
      return finalizeBook(
        exchange,
        market.toUpperCase(),
        base,
        parseTupleLevels(res.tick.bids).slice(0, depth),
        parseTupleLevels(res.tick.asks).slice(0, depth),
        started,
      );
    }
  }
}

export async function comparePrices(
  rawSymbol: string,
  exchanges: readonly ExchangeId[] = ALL_EXCHANGES,
  timeoutMs = 10_000,
): Promise<ComparePricesResult> {
  const symbol = normalizeBase(rawSymbol);
  const targets = exchanges.length > 0 ? exchanges : ALL_EXCHANGES;

  const settled = await Promise.allSettled(
    targets.map((ex) =>
      withTimeout(fetchOrderBook(ex, symbol, 5), timeoutMs, `${ex} ticker`),
    ),
  );

  const tickers: ExchangeTicker[] = [];
  const errors: ExchangeError[] = [];

  settled.forEach((outcome, index) => {
    const exchange = targets[index];
    if (outcome.status === 'fulfilled') {
      const book = outcome.value;
      const bestBid = book.bids[0]?.price;
      const bestAsk = book.asks[0]?.price;
      if (bestBid === undefined || bestAsk === undefined) {
        errors.push({ exchange, message: `Empty order book for ${book.market}` });
        return;
      }
      const midPrice = round((bestBid + bestAsk) / 2, 6);
      tickers.push({
        exchange,
        market: book.market,
        symbol: book.symbol,
        bestBid,
        bestAsk,
        midPrice,
        spreadBps: book.spreadBps ?? 0,
        latencyMs: book.latencyMs,
      });
    } else {
      errors.push({ exchange, message: formatExchangeError(outcome.reason) });
    }
  });

  tickers.sort((a, b) => a.midPrice - b.midPrice);

  let bestBid: ExchangeTicker | null = null;
  let bestAsk: ExchangeTicker | null = null;
  for (const t of tickers) {
    if (!bestBid || t.bestBid > bestBid.bestBid) bestBid = t;
    if (!bestAsk || t.bestAsk < bestAsk.bestAsk) bestAsk = t;
  }

  let crossExchangeSpreadBps: number | null = null;
  if (tickers.length >= 2) {
    const low = tickers[0].midPrice;
    const high = tickers[tickers.length - 1].midPrice;
    if (low > 0) {
      crossExchangeSpreadBps = round(((high - low) / low) * 10_000, 2);
    }
  }

  return {
    symbol,
    tickers,
    errors,
    bestBidExchange: bestBid?.exchange ?? null,
    bestBidPrice: bestBid?.bestBid ?? null,
    bestAskExchange: bestAsk?.exchange ?? null,
    bestAskPrice: bestAsk?.bestAsk ?? null,
    crossExchangeSpreadBps,
    fetchedAt: new Date().toISOString(),
  };
}

async function listHip3DexNames(): Promise<string[]> {
  const dexes = await getHyperliquidClient().getPerpDexs();
  return dexes.slice(1).flatMap((dex) => (dex?.name ? [dex.name] : []));
}

async function loadPerpBook(dex: string | null) {
  const client = getHyperliquidClient();
  return dex ? client.getPerpAssetContexts({ dex }) : client.getPerpAssetContexts();
}

/**
 * Hyperliquid perpetual contexts. With no coins, returns every active market on the default
 * DEX and on every HIP-3 builder DEX, leaving out delisted markets. With coins, each coin is
 * resolved through the SDK nameToCoin() and looked up on its own DEX; delisted markets are
 * returned when asked for by name. Unknown coins and spot markets raise ValidationError.
 */
export async function fetchHyperliquidPerps(
  coins: readonly string[] = ['BTC', 'ETH', 'SOL', 'HYPE'],
): Promise<HyperliquidPerp[]> {
  try {
    return await loadHyperliquidPerps(coins);
  } catch (err) {
    if (err instanceof GraphQLError) throw err;
    throw new UpstreamError('Hyperliquid perpetual contexts request failed: ' + formatExchangeError(err));
  }
}

async function loadHyperliquidPerps(coins: readonly string[]): Promise<HyperliquidPerp[]> {
  const rows: HyperliquidPerp[] = [];
  const collect = (
    [meta, contexts]: Awaited<ReturnType<typeof loadPerpBook>>,
    wanted: ReadonlySet<string> | null,
  ): void => {
    meta.universe.forEach((asset, index) => {
      const ctx = contexts[index];
      if (!ctx) return;
      if (wanted ? !wanted.has(asset.name) : asset.isDelisted) return;
      const markPrice = Number(ctx.markPx);
      const fundingRateHourly = Number(ctx.funding);
      rows.push({
        coin: asset.name,
        markPrice,
        oraclePrice: Number(ctx.oraclePx),
        fundingRateHourly,
        fundingAprPercent: round(fundingRateHourly * 24 * 365 * 100, 4),
        openInterestUsd: round(Number(ctx.openInterest) * markPrice, 2),
        dayVolumeUsd: round(Number(ctx.dayNtlVlm), 2),
      });
    });
  };

  if (coins.length === 0) {
    const dexNames = await listHip3DexNames().catch(() => [] as string[]);
    const books = await Promise.all([
      loadPerpBook(null),
      ...dexNames.map((dex) => loadPerpBook(dex).catch(() => null)),
    ]);
    for (const book of books) {
      if (book) collect(book, null);
    }
    return rows;
  }

  const resolved: string[] = [];
  for (const coin of coins) {
    const canonical = await resolveHyperliquidCoin(coin, 'coin');
    if (isHyperliquidSpotCoin(canonical)) {
      throw new ValidationError(
        '"' + coin + '" is the Hyperliquid spot market ' + canonical + ', which has no perpetual funding or open interest. Use orderbook or hyperliquidCandles for spot markets.',
      );
    }
    if (!resolved.includes(canonical)) resolved.push(canonical);
  }

  const byDex = new Map<string | null, Set<string>>();
  for (const coin of resolved) {
    const dex = hyperliquidDexOf(coin);
    const set = byDex.get(dex) ?? new Set<string>();
    set.add(coin);
    byDex.set(dex, set);
  }
  const books = await Promise.all(
    [...byDex.entries()].map(async ([dex, wanted]) => ({ wanted, book: await loadPerpBook(dex) })),
  );
  for (const { wanted, book } of books) collect(book, wanted);

  const missing = resolved.filter((coin) => !rows.some((row) => row.coin === coin));
  if (missing.length > 0) {
    throw new ValidationError('No Hyperliquid perpetual market found for: ' + missing.join(', ') + '.');
  }
  rows.sort((a, b) => resolved.indexOf(a.coin) - resolved.indexOf(b.coin));
  return rows;
}

export async function fetchHyperliquidCandles(
  rawCoin: string,
  interval: HlCandleInterval = '1h',
  rawLimit = 24,
): Promise<Candle[]> {
  const limit = Math.max(1, Math.min(rawLimit, 500));
  let coin = rawCoin;
  try {
    coin = await resolveHyperliquidCoin(rawCoin, 'coin');
    const endTime = Date.now();
    const startTime = endTime - INTERVAL_MS[interval] * (limit + 2);
    const rows = await getHyperliquidClient().getCandles({ coin, interval, startTime, endTime });
    if (!Array.isArray(rows) || rows.length === 0) {
      throw new ValidationError('No Hyperliquid candles returned for ' + coin + ' (' + interval + ').');
    }
    return rows.slice(-limit).map((bar) => ({
      openTime: bar.t,
      closeTime: bar.T,
      open: Number(bar.o),
      high: Number(bar.h),
      low: Number(bar.l),
      close: Number(bar.c),
      volume: Number(bar.v),
      trades: bar.n,
    }));
  } catch (err) {
    if (err instanceof GraphQLError) throw err;
    throw new UpstreamError(
      'Hyperliquid candles request for "' + rawCoin + '" failed: ' + formatExchangeError(err),
    );
  }
}

export async function fetchHyperliquidAccount(address: string): Promise<HyperliquidAccount> {
  const cleaned = validateEvmAddress(address);
  let summary: Awaited<ReturnType<ReturnType<typeof getHyperliquidClient>['getPerpAccountSummary']>>;
  try {
    summary = await getHyperliquidClient().getPerpAccountSummary({ user: cleaned });
  } catch (err) {
    throw new UpstreamError('Hyperliquid account request failed: ' + formatExchangeError(err));
  }
  return {
    address: cleaned,
    accountValue: Number(summary.marginSummary.accountValue),
    totalNotional: Number(summary.marginSummary.totalNtlPos),
    withdrawable: Number(summary.withdrawable),
    positions: summary.assetPositions.map(({ position }) => ({
      coin: position.coin,
      size: Number(position.szi),
      entryPrice: position.entryPx ? Number(position.entryPx) : null,
      positionValue: Number(position.positionValue),
      unrealizedPnl: Number(position.unrealizedPnl),
    })),
  };
}
