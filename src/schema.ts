import { createSchema } from 'graphql-yoga';
import type { CandleInterval as HlCandleInterval } from '@siebly/hyperliquid-api';
import {
  comparePrices,
  EXCHANGE_INFOS,
  fetchHyperliquidAccount,
  fetchHyperliquidCandles,
  fetchHyperliquidPerps,
  fetchOrderBook,
} from './exchanges.js';
import { streamHyperliquidMids } from './stream.js';
import type { ExchangeId } from './types.js';

type GraphqlInterval = 'M1' | 'M5' | 'M15' | 'H1' | 'H4' | 'D1';

const INTERVAL_MAP: Record<GraphqlInterval, HlCandleInterval> = {
  M1: '1m',
  M5: '5m',
  M15: '15m',
  H1: '1h',
  H4: '4h',
  D1: '1d',
};

export const typeDefs = /* GraphQL */ `
  enum ExchangeId {
    hyperliquid
    binance
    bybit
    okx
    bitget
    kucoin
    gateio
    coinbase
    kraken
    htx
  }

  enum CandleInterval {
    M1
    M5
    M15
    H1
    H4
    D1
  }

  type ExchangeInfo {
    id: ExchangeId!
    name: String!
    sdk: String!
    marketFormat: String!
  }

  type BookLevel {
    price: Float!
    size: Float!
  }

  type OrderBook {
    exchange: ExchangeId!
    market: String!
    symbol: String!
    bids: [BookLevel!]!
    asks: [BookLevel!]!
    spreadBps: Float
    topBidDepthUsd: Float!
    topAskDepthUsd: Float!
    latencyMs: Int!
    timestampMs: Float!
  }

  type ExchangeTicker {
    exchange: ExchangeId!
    market: String!
    symbol: String!
    bestBid: Float!
    bestAsk: Float!
    midPrice: Float!
    spreadBps: Float!
    latencyMs: Int!
  }

  type ExchangeError {
    exchange: ExchangeId!
    message: String!
  }

  type ComparePricesResult {
    symbol: String!
    tickers: [ExchangeTicker!]!
    errors: [ExchangeError!]!
    bestBidExchange: ExchangeId
    bestBidPrice: Float
    bestAskExchange: ExchangeId
    bestAskPrice: Float
    crossExchangeSpreadBps: Float
    fetchedAt: String!
  }

  type HyperliquidPerp {
    coin: String!
    markPrice: Float!
    oraclePrice: Float!
    fundingRateHourly: Float!
    fundingAprPercent: Float!
    openInterestUsd: Float!
    dayVolumeUsd: Float!
  }

  type Candle {
    openTime: Float!
    closeTime: Float!
    open: Float!
    high: Float!
    low: Float!
    close: Float!
    volume: Float!
    trades: Int!
  }

  type HyperliquidPosition {
    coin: String!
    size: Float!
    entryPrice: Float
    positionValue: Float!
    unrealizedPnl: Float!
  }

  type HyperliquidAccount {
    address: String!
    accountValue: Float!
    totalNotional: Float!
    withdrawable: Float!
    positions: [HyperliquidPosition!]!
  }

  type MidPriceUpdate {
    coin: String!
    mid: Float!
    updatedAt: String!
  }

  type Query {
    exchanges: [ExchangeInfo!]!
    comparePrices(symbol: String!, exchanges: [ExchangeId!]): ComparePricesResult!
    orderbook(exchange: ExchangeId!, symbol: String!, depth: Int = 10): OrderBook!
    hyperliquidPerps(coins: [String!]): [HyperliquidPerp!]!
    hyperliquidCandles(coin: String!, interval: CandleInterval = H1, limit: Int = 24): [Candle!]!
    hyperliquidAccount(address: String!): HyperliquidAccount!
  }

  type Subscription {
    hyperliquidMid(coins: [String!]): [MidPriceUpdate!]!
  }
`;

export const schema = createSchema({
  typeDefs,
  resolvers: {
    Query: {
      exchanges: () => EXCHANGE_INFOS,
      comparePrices: (_parent, args: { symbol: string; exchanges?: ExchangeId[] }) =>
        comparePrices(args.symbol, args.exchanges),
      orderbook: (_parent, args: { exchange: ExchangeId; symbol: string; depth?: number }) =>
        fetchOrderBook(args.exchange, args.symbol, args.depth ?? 10),
      hyperliquidPerps: (_parent, args: { coins?: string[] }) =>
        fetchHyperliquidPerps(args.coins ?? ['BTC', 'ETH', 'SOL', 'HYPE']),
      hyperliquidCandles: (
        _parent,
        args: { coin: string; interval?: GraphqlInterval; limit?: number },
      ) =>
        fetchHyperliquidCandles(
          args.coin,
          INTERVAL_MAP[args.interval ?? 'H1'],
          args.limit ?? 24,
        ),
      hyperliquidAccount: (_parent, args: { address: string }) =>
        fetchHyperliquidAccount(args.address),
    },
    Subscription: {
      hyperliquidMid: {
        subscribe: (_parent, args: { coins?: string[] }) =>
          streamHyperliquidMids(args.coins ?? ['BTC', 'ETH', 'SOL']),
        resolve: (payload: unknown) => payload,
      },
    },
  },
});
