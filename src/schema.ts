import { createSchema } from 'graphql-yoga';
import {
  comparePrices,
  EXCHANGE_INFOS,
  fetchHyperliquidAccount,
  fetchHyperliquidCandles,
  fetchHyperliquidPerps,
  fetchOrderBook,
} from './exchanges.js';
import { streamHyperliquidMids } from './stream.js';
import {
  CANDLE_LIMIT_RANGE,
  DEPTH_RANGE,
  validateCandleInterval,
  validateCoinList,
  validateEvmAddress,
  validateExchangeId,
  validateExchangeList,
  validateIntegerRange,
  validateSymbol,
} from './validation.js';

const DEFAULT_PERP_COINS = ['BTC', 'ETH', 'SOL', 'HYPE'] as const;
const DEFAULT_MID_COINS = ['BTC', 'ETH', 'SOL'] as const;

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
      comparePrices: (_parent, args: { symbol: string; exchanges?: string[] | null }) =>
        comparePrices(validateSymbol(args.symbol), validateExchangeList(args.exchanges)),
      orderbook: (_parent, args: { exchange: string; symbol: string; depth?: number | null }) =>
        fetchOrderBook(
          validateExchangeId(args.exchange),
          validateSymbol(args.symbol),
          validateIntegerRange(args.depth ?? 10, DEPTH_RANGE.min, DEPTH_RANGE.max, 'depth'),
        ),
      hyperliquidPerps: (_parent, args: { coins?: string[] | null }) =>
        fetchHyperliquidPerps(validateCoinList(args.coins, DEFAULT_PERP_COINS)),
      hyperliquidCandles: (
        _parent,
        args: { coin: string; interval?: string | null; limit?: number | null },
      ) =>
        fetchHyperliquidCandles(
          validateSymbol(args.coin, 'coin'),
          validateCandleInterval(args.interval ?? 'H1'),
          validateIntegerRange(
            args.limit ?? 24,
            CANDLE_LIMIT_RANGE.min,
            CANDLE_LIMIT_RANGE.max,
            'limit',
          ),
        ),
      hyperliquidAccount: (_parent, args: { address: string }) =>
        fetchHyperliquidAccount(validateEvmAddress(args.address)),
    },
    Subscription: {
      hyperliquidMid: {
        subscribe: (_parent, args: { coins?: string[] | null }) =>
          streamHyperliquidMids(validateCoinList(args.coins, DEFAULT_MID_COINS)),
        resolve: (payload: unknown) => payload,
      },
    },
  },
});
