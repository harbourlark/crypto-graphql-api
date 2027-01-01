import { createSchema } from 'graphql-yoga';
import {
  computeOrderBookImbalance,
  rankHyperliquidFundingExtremes,
  summariseCandles,
  summariseCrossExchangeSpread,
} from './analytics.js';
import {
  comparePrices,
  EXCHANGE_INFOS,
  fetchHyperliquidAccount,
  fetchHyperliquidCandles,
  fetchHyperliquidPerps,
  fetchOrderBook,
} from './exchanges.js';
import { resolveHyperliquidCoin, resolveHyperliquidCoins } from './hyperliquid.js';
import { fetchHyperliquidFundingHistory, type FundingHistoryInput } from './funding-history.js';
import { fetchHyperliquidPortfolio, type PortfolioInput } from './portfolio.js';
import { streamHyperliquidMids } from './stream.js';
import {
  CANDLE_LIMIT_RANGE,
  DEPTH_RANGE,
  FUNDING_LIMIT_RANGE,
  validateAnalyticsInterval,
  validateCandleInterval,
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

  type VenueLatencyStats {
    minMs: Float
    maxMs: Float
    averageMs: Float
    medianMs: Float
  }

  type CrossExchangeSpreadSummary {
    symbol: String!
    venueCount: Int!
    errorCount: Int!
    bestBidVenue: ExchangeId
    bestBidPrice: Float
    bestAskVenue: ExchangeId
    bestAskPrice: Float
    crossVenueSpreadBps: Float
    medianMidPrice: Float
    lowestMidVenue: ExchangeId
    highestMidVenue: ExchangeId
    midDispersionBps: Float
    averageVenueSpreadBps: Float
    latency: VenueLatencyStats!
    fastestVenue: ExchangeId
    errors: [ExchangeError!]!
    fetchedAt: String!
  }

  type OrderBookImbalance {
    exchange: ExchangeId!
    market: String!
    symbol: String!
    levelsUsed: Int!
    bestBid: Float
    bestAsk: Float
    midPrice: Float
    spreadBps: Float
    bidDepthUsd: Float!
    askDepthUsd: Float!
    totalDepthUsd: Float!
    bidAskDepthRatio: Float
    imbalance: Float!
    microPrice: Float
  }

  type FundingExtremesRanking {
    limit: Int!
    totalMarkets: Int!
    topPositive: [HyperliquidPerp!]!
    topNegative: [HyperliquidPerp!]!
    averageFundingAprPercent: Float
    totalOpenInterestUsd: Float!
    totalDayVolumeUsd: Float!
  }

  type CandleAnalytics {
    coin: String!
    interval: String!
    count: Int!
    firstOpenTime: Float
    lastCloseTime: Float
    open: Float
    high: Float
    low: Float
    close: Float
    returnPercent: Float
    vwap: Float
    totalVolume: Float!
    totalTrades: Int!
    rangePercent: Float
  }

  type HyperliquidFundingPoint {
    time: Float!
    timestamp: String!
    fundingRateHourly: Float!
    premium: Float
  }

  type HyperliquidDailyFunding {
    date: String!
    count: Int!
    cumulativeFundingPercent: Float!
    averageFundingRateHourly: Float!
  }

  type HyperliquidFundingHistory {
    coin: String!
    startTime: Float!
    endTime: Float!
    count: Int!
    cumulativeFundingPercent: Float
    averageFundingRateHourly: Float
    averageFundingAprPercent: Float
    minimumFundingRateHourly: Float
    maximumFundingRateHourly: Float
    positiveCount: Int!
    negativeCount: Int!
    zeroCount: Int!
    daily: [HyperliquidDailyFunding!]!
    points: [HyperliquidFundingPoint!]!
  }

  type HyperliquidSpotBalance {
    token: Int!
    coin: String!
    total: Float!
    held: Float!
    available: Float!
    availableAfterMaintenance: Float
    entryNotional: Float!
    priceUsdc: Float
    valueUsdc: Float
    priceSource: String
  }

  type HyperliquidSpotPortfolio {
    balances: [HyperliquidSpotBalance!]!
    pricedValueUsdc: Float!
    unpricedTokens: [String!]!
  }

  type HyperliquidPortfolioPosition {
    coin: String!
    side: String!
    size: Float!
    entryPrice: Float
    markPrice: Float
    liquidationPrice: Float
    distanceToLiquidationPercent: Float
    positionValue: Float!
    unrealizedPnl: Float!
    marginUsed: Float!
    leverage: Float!
    leverageType: String!
    fundingSinceOpen: Float!
    returnOnEquityPercent: Float!
  }

  type HyperliquidPerpetualPortfolio {
    collateralToken: Int
    collateral: String
    accountValue: Float!
    accountValueUsdc: Float
    marginUsed: Float!
    crossMaintenanceMarginUsed: Float!
    withdrawable: Float!
    marginUsagePercent: Float
    longExposure: Float!
    shortExposure: Float!
    grossExposure: Float!
    netExposure: Float!
    unrealizedPnl: Float!
    updatedAt: String!
    positions: [HyperliquidPortfolioPosition!]!
  }

  type HyperliquidPortfolioOrder {
    orderId: String!
    parentOrderId: String
    clientOrderId: String
    coin: String!
    side: String!
    orderType: String!
    limitPrice: Float
    remainingSize: Float!
    originalSize: Float!
    reduceOnly: Boolean!
    isTrigger: Boolean!
    isPositionTpsl: Boolean!
    triggerPrice: Float
    triggerCondition: String
    timeInForce: String
    createdAt: String!
  }

  type HyperliquidDexPortfolio {
    dex: String
    account: HyperliquidPerpetualPortfolio
    openOrders: [HyperliquidPortfolioOrder!]
  }

  type HyperliquidPortfolioError {
    section: String!
    message: String!
  }

  type HyperliquidPortfolio {
    address: String!
    accountMode: String
    sharedCollateral: Boolean
    complete: Boolean!
    spot: HyperliquidSpotPortfolio
    perpetuals: [HyperliquidDexPortfolio!]!
    estimatedTotalValueUsdc: Float
    errors: [HyperliquidPortfolioError!]!
    warnings: [String!]!
    fetchedAt: String!
  }

  type Query {
    exchanges: [ExchangeInfo!]!
    comparePrices(symbol: String!, exchanges: [ExchangeId!]): ComparePricesResult!
    orderbook(exchange: ExchangeId!, symbol: String!, depth: Int = 10): OrderBook!
    hyperliquidPerps(coins: [String!]): [HyperliquidPerp!]!
    hyperliquidCandles(coin: String!, interval: CandleInterval = H1, limit: Int = 24): [Candle!]!
    hyperliquidAccount(address: String!): HyperliquidAccount!
    spreadAnalytics(symbol: String!, exchanges: [ExchangeId!]): CrossExchangeSpreadSummary!
    orderbookAnalytics(exchange: ExchangeId!, symbol: String!, depth: Int = 10): OrderBookImbalance!
    hyperliquidFundingRankings(limit: Int = 5): FundingExtremesRanking!
    hyperliquidCandleAnalytics(coin: String!, interval: String = "H1", limit: Int = 24): CandleAnalytics!
    hyperliquidPortfolio(address: String!, hip3Dexs: [String!], includeOpenOrders: Boolean = false): HyperliquidPortfolio!
    hyperliquidFundingHistory(coins: [String!] = ["BTC"], days: Int = 7, endTime: Float): [HyperliquidFundingHistory!]!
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
      orderbook: (_parent, args: { exchange: string; symbol: string; depth?: number | null }) => {
        const exchange = validateExchangeId(args.exchange);
        return fetchOrderBook(
          exchange,
          exchange === 'hyperliquid' ? args.symbol : validateSymbol(args.symbol),
          validateIntegerRange(args.depth ?? 10, DEPTH_RANGE.min, DEPTH_RANGE.max, 'depth'),
        );
      },
      hyperliquidPerps: async (_parent, args: { coins?: string[] | null }) =>
        fetchHyperliquidPerps(await resolveHyperliquidCoins(args.coins, DEFAULT_PERP_COINS)),
      hyperliquidCandles: (
        _parent,
        args: { coin: string; interval?: string | null; limit?: number | null },
      ) =>
        fetchHyperliquidCandles(
          args.coin,
          validateCandleInterval(args.interval ?? 'H1'),
          validateIntegerRange(
            args.limit ?? 24,
            CANDLE_LIMIT_RANGE.min,
            CANDLE_LIMIT_RANGE.max,
            'limit',
          ),
        ),
      hyperliquidPortfolio: (_parent, args: PortfolioInput) => fetchHyperliquidPortfolio(args),
      hyperliquidFundingHistory: (_parent, args: FundingHistoryInput) => fetchHyperliquidFundingHistory(args),
      hyperliquidAccount: (_parent, args: { address: string }) =>
        fetchHyperliquidAccount(validateEvmAddress(args.address)),
      spreadAnalytics: async (
        _parent,
        args: { symbol: string; exchanges?: string[] | null },
      ) => {
        const comparison = await comparePrices(
          validateSymbol(args.symbol),
          validateExchangeList(args.exchanges),
        );
        return { ...summariseCrossExchangeSpread(comparison), errors: comparison.errors };
      },
      orderbookAnalytics: async (
        _parent,
        args: { exchange: string; symbol: string; depth?: number | null },
      ) => {
        const depth = validateIntegerRange(
          args.depth ?? 10,
          DEPTH_RANGE.min,
          DEPTH_RANGE.max,
          'depth',
        );
        const exchange = validateExchangeId(args.exchange);
        const book = await fetchOrderBook(
          exchange,
          exchange === 'hyperliquid' ? args.symbol : validateSymbol(args.symbol),
          depth,
        );
        return computeOrderBookImbalance(book, depth);
      },
      hyperliquidFundingRankings: async (_parent, args: { limit?: number | null }) => {
        const limit = validateIntegerRange(
          args.limit ?? 5,
          FUNDING_LIMIT_RANGE.min,
          FUNDING_LIMIT_RANGE.max,
          'limit',
        );
        // An empty coin list asks the adapter for every listed perpetual market.
        const perps = await fetchHyperliquidPerps([]);
        return rankHyperliquidFundingExtremes(perps, limit);
      },
      hyperliquidCandleAnalytics: async (
        _parent,
        args: { coin: string; interval?: string | null; limit?: number | null },
      ) => {
        const interval = validateAnalyticsInterval(args.interval ?? 'H1');
        const limit = validateIntegerRange(
          args.limit ?? 24,
          CANDLE_LIMIT_RANGE.min,
          CANDLE_LIMIT_RANGE.max,
          'limit',
        );
        const coin = await resolveHyperliquidCoin(args.coin, 'coin');
        const candles = await fetchHyperliquidCandles(coin, validateCandleInterval(interval), limit);
        return { coin, interval, ...summariseCandles(candles) };
      },
    },
    Subscription: {
      hyperliquidMid: {
        subscribe: async (_parent, args: { coins?: string[] | null }) =>
          streamHyperliquidMids(await resolveHyperliquidCoins(args.coins, DEFAULT_MID_COINS)),
        resolve: (payload: unknown) => payload,
      },
    },
  },
});
