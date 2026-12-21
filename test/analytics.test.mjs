import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildSchema, graphql, introspectionFromSchema, validateSchema } from 'graphql';

import {
  computeOrderBookImbalance,
  rankHyperliquidFundingExtremes,
  summariseCandles,
  summariseCrossExchangeSpread,
} from '../dist/analytics.js';
import * as rootAnalytics from '../dist/index.js';
import { schema, typeDefs } from '../dist/schema.js';

const NEW_QUERIES = [
  'spreadAnalytics',
  'orderbookAnalytics',
  'hyperliquidFundingRankings',
  'hyperliquidCandleAnalytics',
];

function book(bids, asks, exchange = 'binance') {
  return {
    exchange,
    market: 'BTCUSDT',
    symbol: 'BTC',
    bids,
    asks,
    spreadBps: null,
    topBidDepthUsd: 0,
    topAskDepthUsd: 0,
    latencyMs: 10,
    timestampMs: 1_700_000_000_000,
  };
}

function ticker(exchange, bestBid, bestAsk, latencyMs) {
  return {
    exchange,
    market: exchange,
    symbol: 'BTC',
    bestBid,
    bestAsk,
    midPrice: (bestBid + bestAsk) / 2,
    spreadBps: ((bestAsk - bestBid) / ((bestAsk + bestBid) / 2)) * 10_000,
    latencyMs,
  };
}

function comparison(tickers, errors = []) {
  return {
    symbol: 'BTC',
    tickers,
    errors,
    bestBidExchange: null,
    bestBidPrice: null,
    bestAskExchange: null,
    bestAskPrice: null,
    crossExchangeSpreadBps: null,
    fetchedAt: '2026-12-21T22:00:00.000Z',
  };
}

function perp(coin, fundingRateHourly, openInterestUsd = 1_000_000) {
  return {
    coin,
    markPrice: 100,
    oraclePrice: 100,
    fundingRateHourly,
    fundingAprPercent: fundingRateHourly * 24 * 365 * 100,
    openInterestUsd,
    dayVolumeUsd: openInterestUsd * 2,
  };
}

function candle(i, open, high, low, close, volume, trades = 10) {
  return { openTime: i * 3_600_000, closeTime: (i + 1) * 3_600_000 - 1, open, high, low, close, volume, trades };
}

describe('computeOrderBookImbalance', () => {
  it('computes depth ratio, imbalance, mid price and spread in bps', () => {
    const result = computeOrderBookImbalance(
      book(
        [
          { price: 100, size: 2 },
          { price: 99, size: 1 },
        ],
        [
          { price: 101, size: 1 },
          { price: 102, size: 1 },
        ],
      ),
    );
    assert.equal(result.exchange, 'binance');
    assert.equal(result.bestBid, 100);
    assert.equal(result.bestAsk, 101);
    assert.equal(result.midPrice, 100.5);
    assert.equal(result.spreadBps, 99.502);
    assert.equal(result.bidDepthUsd, 299);
    assert.equal(result.askDepthUsd, 203);
    assert.equal(result.totalDepthUsd, 502);
    assert.equal(result.bidAskDepthRatio, 1.4729);
    assert.equal(result.imbalance, 0.1912);
    assert.equal(result.levelsUsed, 2);
    assert.ok(result.microPrice !== null && result.microPrice > 100 && result.microPrice < 101);
  });

  it('respects the levels argument', () => {
    const result = computeOrderBookImbalance(
      book(
        [
          { price: 100, size: 1 },
          { price: 99, size: 100 },
        ],
        [{ price: 101, size: 1 }],
      ),
      1,
    );
    assert.equal(result.levelsUsed, 1);
    assert.equal(result.bidDepthUsd, 100);
    assert.equal(result.askDepthUsd, 101);
  });

  it('bounds imbalance to [-1, 1] for one-sided books', () => {
    const bidOnly = computeOrderBookImbalance(book([{ price: 100, size: 1 }], []));
    assert.equal(bidOnly.imbalance, 1);
    assert.equal(bidOnly.bidAskDepthRatio, null);
    assert.equal(bidOnly.midPrice, null);
    assert.equal(bidOnly.spreadBps, null);

    const askOnly = computeOrderBookImbalance(book([], [{ price: 100, size: 1 }]));
    assert.equal(askOnly.imbalance, -1);
    assert.equal(askOnly.bidAskDepthRatio, 0);
  });

  it('returns neutral values for empty books and zero depth', () => {
    const empty = computeOrderBookImbalance(book([], []));
    assert.equal(empty.levelsUsed, 0);
    assert.equal(empty.totalDepthUsd, 0);
    assert.equal(empty.imbalance, 0);
    assert.equal(empty.bidAskDepthRatio, null);
    assert.equal(empty.microPrice, null);

    const zeroSize = computeOrderBookImbalance(book([{ price: 100, size: 0 }], [{ price: 101, size: 0 }]));
    assert.equal(zeroSize.totalDepthUsd, 0);
    assert.equal(zeroSize.imbalance, 0);
  });
});

describe('summariseCrossExchangeSpread', () => {
  it('finds best bid and best ask venues, cross-venue spread, median mid and latency stats', () => {
    const result = summariseCrossExchangeSpread(
      comparison(
        [
          ticker('binance', 100, 100.2, 30),
          ticker('okx', 100.3, 100.5, 10),
          ticker('hyperliquid', 99.8, 100.1, 20),
        ],
        [{ exchange: 'htx', message: 'timeout' }],
      ),
    );
    assert.equal(result.venueCount, 3);
    assert.equal(result.errorCount, 1);
    assert.equal(result.bestBidVenue, 'okx');
    assert.equal(result.bestBidPrice, 100.3);
    assert.equal(result.bestAskVenue, 'hyperliquid');
    assert.equal(result.bestAskPrice, 100.1);
    assert.equal(result.crossVenueSpreadBps, 19.98);
    assert.equal(result.medianMidPrice, 100.1);
    assert.equal(result.lowestMidVenue, 'hyperliquid');
    assert.equal(result.highestMidVenue, 'okx');
    assert.deepEqual(result.latency, { minMs: 10, maxMs: 30, averageMs: 20, medianMs: 20 });
    assert.equal(result.fastestVenue, 'okx');
  });

  it('averages the two middle mids for an even venue count', () => {
    const result = summariseCrossExchangeSpread(
      comparison([ticker('binance', 100, 100, 5), ticker('kraken', 102, 102, 15)]),
    );
    assert.equal(result.medianMidPrice, 101);
    assert.equal(result.latency.medianMs, 10);
    assert.equal(result.crossVenueSpreadBps, 200);
  });

  it('handles a single venue and empty input', () => {
    const single = summariseCrossExchangeSpread(comparison([ticker('bybit', 50, 50.1, 7)]));
    assert.equal(single.venueCount, 1);
    assert.equal(single.bestBidVenue, 'bybit');
    assert.equal(single.bestAskVenue, 'bybit');
    assert.ok(single.crossVenueSpreadBps < 0);

    const empty = summariseCrossExchangeSpread(comparison([], [{ exchange: 'okx', message: 'down' }]));
    assert.equal(empty.venueCount, 0);
    assert.equal(empty.errorCount, 1);
    assert.equal(empty.bestBidVenue, null);
    assert.equal(empty.crossVenueSpreadBps, null);
    assert.equal(empty.medianMidPrice, null);
    assert.deepEqual(empty.latency, { minMs: null, maxMs: null, averageMs: null, medianMs: null });
  });
});

describe('rankHyperliquidFundingExtremes', () => {
  const perps = [
    perp('BTC', 0.0000125),
    perp('ETH', -0.00003),
    perp('SOL', 0.0002),
    perp('DOGE', -0.0001),
    perp('HYPE', 0),
    perp('XRP', 0.00005),
  ];

  it('ranks top positive and top negative funding coins', () => {
    const result = rankHyperliquidFundingExtremes(perps, 2);
    assert.equal(result.limit, 2);
    assert.equal(result.totalMarkets, 6);
    assert.deepEqual(result.topPositive.map((p) => p.coin), ['SOL', 'XRP']);
    assert.deepEqual(result.topNegative.map((p) => p.coin), ['DOGE', 'ETH']);
    assert.equal(result.topPositive[0].fundingRateHourly, 0.0002);
    assert.ok(Math.abs(result.topPositive[0].fundingAprPercent - 175.2) < 1e-9);
    assert.equal(result.topNegative[0].openInterestUsd, 1_000_000);
    assert.equal(result.totalOpenInterestUsd, 6_000_000);
  });

  it('defaults to the top 5 and handles empty input', () => {
    assert.equal(rankHyperliquidFundingExtremes(perps).topPositive.length, 3);
    const empty = rankHyperliquidFundingExtremes([]);
    assert.equal(empty.totalMarkets, 0);
    assert.deepEqual(empty.topPositive, []);
    assert.deepEqual(empty.topNegative, []);
    assert.equal(empty.averageFundingAprPercent, null);
  });

  it('returns no extremes when every funding rate is zero', () => {
    const flat = rankHyperliquidFundingExtremes([perp('BTC', 0), perp('ETH', 0)]);
    assert.deepEqual(flat.topPositive, []);
    assert.deepEqual(flat.topNegative, []);
    assert.equal(flat.averageFundingAprPercent, 0);
  });
});

describe('summariseCandles', () => {
  it('computes OHLC, period return, VWAP, volume and range', () => {
    const result = summariseCandles([
      candle(0, 100, 110, 95, 105, 10),
      candle(1, 105, 120, 104, 118, 30),
      candle(2, 118, 119, 108, 110, 20, 5),
    ]);
    assert.equal(result.count, 3);
    assert.equal(result.open, 100);
    assert.equal(result.high, 120);
    assert.equal(result.low, 95);
    assert.equal(result.close, 110);
    assert.equal(result.returnPercent, 10);
    const vwap = ((110 + 95 + 105) / 3) * 10 + ((120 + 104 + 118) / 3) * 30 + ((119 + 108 + 110) / 3) * 20;
    assert.equal(result.vwap, Math.round((vwap / 60) * 1e6) / 1e6);
    assert.equal(result.totalVolume, 60);
    assert.equal(result.totalTrades, 25);
    assert.equal(result.rangePercent, 25);
    assert.equal(result.firstOpenTime, 0);
    assert.equal(result.lastCloseTime, 3 * 3_600_000 - 1);
  });

  it('returns nulls for empty input and null VWAP for zero volume', () => {
    const empty = summariseCandles([]);
    assert.equal(empty.count, 0);
    assert.equal(empty.open, null);
    assert.equal(empty.returnPercent, null);
    assert.equal(empty.vwap, null);
    assert.equal(empty.rangePercent, null);
    assert.equal(empty.totalVolume, 0);

    const zeroVolume = summariseCandles([candle(0, 10, 12, 9, 11, 0)]);
    assert.equal(zeroVolume.vwap, null);
    assert.equal(zeroVolume.returnPercent, 10);
  });
});

describe('analytics subpath', () => {
  it('is also exported from the package root', async () => {
    for (const name of [
      'computeOrderBookImbalance',
      'summariseCrossExchangeSpread',
      'rankHyperliquidFundingExtremes',
      'summariseCandles',
    ]) {
      assert.equal(typeof rootAnalytics[name], 'function', name);
    }
    const subpath = await import('crypto-graphql-api/analytics');
    assert.equal(typeof subpath.computeOrderBookImbalance, 'function');
  });
});

function printType(type) {
  if (type.kind === 'NON_NULL') return `${printType(type.ofType)}!`;
  if (type.kind === 'LIST') return `[${printType(type.ofType)}]`;
  return type.name;
}

describe('GraphQL schema', () => {
  it('is valid and exposes the new analytics queries', () => {
    assert.deepEqual(validateSchema(schema), []);
    assert.deepEqual(validateSchema(buildSchema(typeDefs)), []);
    const introspection = introspectionFromSchema(schema);
    const queryType = introspection.__schema.types.find((t) => t.name === 'Query');
    const fields = new Map(queryType.fields.map((f) => [f.name, f]));
    for (const name of NEW_QUERIES) assert.ok(fields.has(name), name);

    const spreadArgs = fields.get('spreadAnalytics').args.map((a) => `${a.name}:${printType(a.type)}`);
    assert.deepEqual(spreadArgs, ['symbol:String!', 'exchanges:[ExchangeId!]']);
    const bookArgs = fields.get('orderbookAnalytics').args.map((a) => `${a.name}:${printType(a.type)}`);
    assert.deepEqual(bookArgs, ['exchange:ExchangeId!', 'symbol:String!', 'depth:Int']);
    const candleArgs = fields.get('hyperliquidCandleAnalytics').args.map((a) => `${a.name}:${printType(a.type)}`);
    assert.deepEqual(candleArgs, ['coin:String!', 'interval:String', 'limit:Int']);
    const fundingArgs = fields.get('hyperliquidFundingRankings').args.map((a) => `${a.name}:${printType(a.type)}`);
    assert.deepEqual(fundingArgs, ['limit:Int']);
  });

  it('keeps the existing queries and subscription', () => {
    const introspection = introspectionFromSchema(schema);
    const names = introspection.__schema.types.find((t) => t.name === 'Query').fields.map((f) => f.name);
    for (const name of ['exchanges', 'comparePrices', 'orderbook', 'hyperliquidPerps', 'hyperliquidCandles', 'hyperliquidAccount']) {
      assert.ok(names.includes(name), name);
    }
    assert.ok(introspection.__schema.subscriptionType);
  });

  const badQueries = [
    ['spreadAnalytics bad symbol', '{ spreadAnalytics(symbol: "$$$") { venueCount } }'],
    ['spreadAnalytics empty exchanges', '{ spreadAnalytics(symbol: "BTC", exchanges: []) { venueCount } }'],
    ['spreadAnalytics unknown exchange', '{ spreadAnalytics(symbol: "BTC", exchanges: [bitmex]) { venueCount } }'],
    ['orderbookAnalytics depth 0', '{ orderbookAnalytics(exchange: binance, symbol: "BTC", depth: 0) { imbalance } }'],
    ['orderbookAnalytics depth 51', '{ orderbookAnalytics(exchange: okx, symbol: "BTC", depth: 51) { imbalance } }'],
    ['orderbookAnalytics bad symbol', '{ orderbookAnalytics(exchange: okx, symbol: "no spaces") { imbalance } }'],
    ['orderbookAnalytics unknown exchange', '{ orderbookAnalytics(exchange: bitmex, symbol: "BTC") { imbalance } }'],
    ['hyperliquidFundingRankings limit 0', '{ hyperliquidFundingRankings(limit: 0) { totalMarkets } }'],
    ['hyperliquidFundingRankings limit 51', '{ hyperliquidFundingRankings(limit: 51) { totalMarkets } }'],
    ['hyperliquidCandleAnalytics bad coin', '{ hyperliquidCandleAnalytics(coin: "!!") { count } }'],
    ['hyperliquidCandleAnalytics bad interval', '{ hyperliquidCandleAnalytics(coin: "BTC", interval: "7h") { count } }'],
    ['hyperliquidCandleAnalytics limit 501', '{ hyperliquidCandleAnalytics(coin: "BTC", limit: 501) { count } }'],
  ];

  for (const [label, query] of badQueries) {
    it(`rejects ${label} with an error before any network call`, async () => {
      const result = await graphql({ schema, source: query });
      assert.ok(result.errors && result.errors.length > 0, label);
      const error = result.errors[0];
      if (label.includes('unknown exchange')) {
        assert.match(error.message, /ExchangeId/);
      } else {
        assert.equal(error.extensions?.code, 'BAD_USER_INPUT', `${label}: ${error.message}`);
      }
    });
  }

  it('resolves the exchanges query offline', async () => {
    const result = await graphql({ schema, source: '{ exchanges { id sdk } }' });
    assert.equal(result.errors, undefined);
    assert.equal(result.data.exchanges.length, 10);
  });
});
