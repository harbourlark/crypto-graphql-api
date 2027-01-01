# crypto-graphql-api

[![CI](https://github.com/harbourlark/crypto-graphql-api/actions/workflows/ci.yml/badge.svg)](https://github.com/harbourlark/crypto-graphql-api/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/crypto-graphql-api.svg)](https://www.npmjs.com/package/crypto-graphql-api)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6.svg)](./tsconfig.json)
[![Node.js](https://img.shields.io/badge/node-%3E%3D20-339933.svg)](https://nodejs.org)
[![Powered by Siebly](https://img.shields.io/badge/powered%20by-Siebly%20SDKs-111111.svg)](https://siebly.io)

Typed [GraphQL Yoga](https://the-guild.dev/graphql/yoga-server) API for Hyperliquid perpetuals and real-time crypto market data across 10 exchanges, built in strict TypeScript on the [Siebly](https://siebly.io) exchange SDKs.

One GraphQL endpoint gives you the Hyperliquid API, the Binance API and eight more crypto exchange APIs side by side: prices, spreads, L2 order books, OHLCV candles, funding rates, read-only Hyperliquid vault and account lookups, market analytics, and live Server-Sent Events (SSE) subscriptions. No API keys are required.

## Features

- **Cross-exchange price comparison** (`comparePrices`) across all 10 exchanges in parallel, with best bid, best ask, per-exchange spread in basis points, latency and cross-exchange spread.
- **Normalised L2 order books** (`orderbook`) with bid/ask levels, spread in bps and top-N USD depth.
- **Market analytics queries** (`spreadAnalytics`, `orderbookAnalytics`, `hyperliquidFundingRankings`, `hyperliquidCandleAnalytics`) computed by pure, zero-network helpers that are also published as the `crypto-graphql-api/analytics` subpath.
- **Hyperliquid perpetuals** (`hyperliquidPerps`, `hyperliquidCandles`, `hyperliquidAccount`): mark and oracle prices, hourly and annualised funding, open interest, 24h volume, candles and read-only vault or wallet margin and positions.
- **Hyperliquid portfolios** (`hyperliquidPortfolio`): Spot balances valued in USDC, default and HIP-3 perpetual positions, exposure, margin and optional open orders.
- **Live SSE subscriptions** (`subscription { hyperliquidMid }`) backed by `@siebly/hyperliquid-api` WebSockets, torn down automatically when the client disconnects.
- **Lazy client cache**: one public Siebly REST client per exchange, created on first use and reused by every later request.
- **Strict input validation**: symbols, coins, exchange lists, depth and limit ranges, candle intervals and EVM addresses are checked and deduplicated, and invalid input returns a GraphQL error with `extensions.code = "BAD_USER_INPUT"`.
- **Hardened CLI** with `--port`, `--host`, `--cors`, `--help` and `--version`, plus clean programmatic exports.
- **GraphiQL playground** at `http://127.0.0.1:4000/graphql` and a JSON health check at `/health`.

## Architecture

```
  GraphQL client / GraphiQL / curl (SSE)
                  |
                  v
  +-----------------------------------+
  |  node:http  ->  GraphQL Yoga       |   /graphql, /health
  |  schema.ts resolvers               |
  |    -> validation.ts (BAD_USER_INPUT)|
  |    -> exchanges.ts / stream.ts     |
  +-----------------+-----------------+
                    |
                    v
  +-----------------------------------+
  |  clients.ts: lazy public client    |
  |  cache, one instance per exchange  |
  +-----------------+-----------------+
                    |
   +-------+-------+--+-----+-------+-------+
   |       |       |        |       |       |
  Hyperliquid Binance Bybit OKX Bitget KuCoin
  Gate.io Coinbase Kraken HTX  (10 Siebly SDKs)
```

The Siebly SDKs own every base URL, WebSocket endpoint and transport detail, so this project contains no hardcoded exchange URLs and no raw exchange `fetch` calls.

## Supported Exchanges

All 10 active Siebly exchange SDKs are wired in:

| Exchange | Enum ID | npm package | GitHub repo | Docs |
| --- | --- | --- | --- | --- |
| Hyperliquid | `hyperliquid` | [`@siebly/hyperliquid-api`](https://www.npmjs.com/package/@siebly/hyperliquid-api) | [sieblyio/hyperliquid-api](https://github.com/sieblyio/hyperliquid-api) | [docs.siebly.com/hyperliquid/](https://docs.siebly.com/hyperliquid/) |
| Binance | `binance` | [`binance`](https://www.npmjs.com/package/binance) | [sieblyio/binance](https://github.com/sieblyio/binance) | [docs.siebly.com/binance/](https://docs.siebly.com/binance/) |
| Bybit | `bybit` | [`bybit-api`](https://www.npmjs.com/package/bybit-api) | [sieblyio/bybit-api](https://github.com/sieblyio/bybit-api) | [docs.siebly.com/bybit/](https://docs.siebly.com/bybit/) |
| OKX | `okx` | [`okx-api`](https://www.npmjs.com/package/okx-api) | [sieblyio/okx-api](https://github.com/sieblyio/okx-api) | [docs.siebly.com/okx/](https://docs.siebly.com/okx/) |
| Bitget | `bitget` | [`bitget-api`](https://www.npmjs.com/package/bitget-api) | [sieblyio/bitget-api](https://github.com/sieblyio/bitget-api) | [docs.siebly.com/bitget/](https://docs.siebly.com/bitget/) |
| KuCoin | `kucoin` | [`kucoin-api`](https://www.npmjs.com/package/kucoin-api) | [sieblyio/kucoin-api](https://github.com/sieblyio/kucoin-api) | [docs.siebly.com/kucoin/](https://docs.siebly.com/kucoin/) |
| Gate.io | `gateio` | [`gateio-api`](https://www.npmjs.com/package/gateio-api) | [sieblyio/gateio-api](https://github.com/sieblyio/gateio-api) | [docs.siebly.com/gateio/](https://docs.siebly.com/gateio/) |
| Coinbase | `coinbase` | [`coinbase-api`](https://www.npmjs.com/package/coinbase-api) | [sieblyio/coinbase-api](https://github.com/sieblyio/coinbase-api) | [docs.siebly.com/coinbase/](https://docs.siebly.com/coinbase/) |
| Kraken | `kraken` | [`@siebly/kraken-api`](https://www.npmjs.com/package/@siebly/kraken-api) | [sieblyio/kraken-api](https://github.com/sieblyio/kraken-api) | [docs.siebly.com/kraken/](https://docs.siebly.com/kraken/) |
| HTX | `htx` | [`@siebly/htx-api`](https://www.npmjs.com/package/@siebly/htx-api) | [sieblyio/htx-api](https://github.com/sieblyio/htx-api) | [docs.siebly.com/htx/](https://docs.siebly.com/htx/) |

## Quick Start

Install from npm:

```bash
npm install crypto-graphql-api
```

Requires Node.js 20 or newer. You can also run the published CLI directly:

```bash
npx crypto-graphql-api
```

```bash
git clone https://github.com/harbourlark/crypto-graphql-api.git
cd crypto-graphql-api
npm install
npm run build
npm start
```

Open `http://127.0.0.1:4000/graphql` to explore the schema in GraphiQL, or run the live zero-key smoke suite:

```bash
npm run smoke
```

Run the zero-network unit tests (analytics helpers and GraphQL schema validation):

```bash
npm test
```

## CLI Options

```
crypto-graphql-api [options]

  --port <n>     Port to listen on (default: PORT env or 4000)
  --host <addr>  Host to bind (default: HOST env or 127.0.0.1)
  --cors         Send permissive CORS headers (any origin)
  -h, --help     Show this help
  -v, --version  Print the version
```

Unknown or invalid flags print the help text and exit with code 2. CORS is off by default; for public deployments, put a reverse proxy in front and restrict origins rather than using `--cors`.

```bash
npx crypto-graphql-api --port 8080 --host 0.0.0.0
```

## Programmatic Usage

```ts
import {
  createCryptoGraphqlServer,
  comparePrices,
  fetchHyperliquidPerps,
  getHyperliquidClient,
  getPublicClient,
  validateExchangeList,
} from 'crypto-graphql-api';

// Embed the GraphQL server
const app = createCryptoGraphqlServer({ cors: false });
const { url } = await app.listen(4000, '127.0.0.1');
console.log(url);

// Or call the typed helpers directly
const btc = await comparePrices('BTC', validateExchangeList(['binance', 'okx', 'hyperliquid']));
const perps = await fetchHyperliquidPerps(['BTC', 'ETH', 'HYPE']);

// Reuse the cached Siebly SDK clients for anything else they offer
const binance = getPublicClient('binance');
const hyperliquid = getHyperliquidClient();
```

`getPublicClient`, `getHyperliquidClient`, `publicClientCacheSize` and `clearClientCache` are exported from `clients.ts`. `ValidationError` and every validator are exported from `validation.ts`.

### Analytics subpath

The pure analytics helpers have no network access and work on the normalised types returned by this package, so you can reuse them in your own code:

```ts
import { fetchOrderBook, comparePrices, fetchHyperliquidPerps } from 'crypto-graphql-api';
import {
  computeOrderBookImbalance,
  summariseCrossExchangeSpread,
  rankHyperliquidFundingExtremes,
  summariseCandles,
} from 'crypto-graphql-api/analytics';

const book = await fetchOrderBook('binance', 'BTC', 20);
const depth = computeOrderBookImbalance(book);
console.log(depth.imbalance, depth.bidAskDepthRatio, depth.midPrice, depth.spreadBps);

const spread = summariseCrossExchangeSpread(await comparePrices('ETH'));
console.log(spread.bestBidVenue, spread.bestAskVenue, spread.crossVenueSpreadBps, spread.latency);

const ranking = rankHyperliquidFundingExtremes(await fetchHyperliquidPerps([]), 5);
console.log(ranking.topPositive.map((p) => [p.coin, p.fundingAprPercent]));
```

| Helper | Input | Output |
| --- | --- | --- |
| `computeOrderBookImbalance(book, levels?)` | `NormalizedOrderBook` | Bid and ask USD depth, bid/ask depth ratio, signed imbalance in [-1, 1], mid price, spread in bps, micro-price |
| `summariseCrossExchangeSpread(comparison)` | `ComparePricesResult` | Best bid venue, best ask venue, cross-venue spread in bps, median mid, venue count, latency stats |
| `rankHyperliquidFundingExtremes(perps, topN?)` | `HyperliquidPerp[]` | Top positive and top negative funding coins with hourly and annualised % rates and open interest |
| `summariseCandles(candles)` | `Candle[]` | Open, high, low, close, period return %, VWAP, total volume, range % |

The same helpers are also exported from the package root.

## GraphQL Schema

```graphql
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
```

Validation limits: symbols on exchanges other than Hyperliquid are 1 to 16 alphanumeric characters after normalisation (`BTC`, `btc-usdt` and `BTC-PERP` all normalise to `BTC`). Hyperliquid symbols and coins accept Hyperliquid market names such as `kPEPE`, `PURR/USDC`, `@107` and `xyz:TSLA` (see Symbols and Hyperliquid Coin Names). Other limits: up to 50 coins per request, `depth` 1 to 50, candle `limit` 1 to 500, intervals `M1 M5 M15 H1 H4 D1` (the `hyperliquidCandleAnalytics` String interval also accepts lower case, such as `h1`), funding rankings `limit` 1 to 50, and addresses must be 42-character 0x EVM addresses. Duplicate exchanges and coins are removed.

## Example Queries

### Compare BTC prices across all 10 exchanges

```graphql
query CompareBtc {
  comparePrices(symbol: "BTC") {
    symbol
    crossExchangeSpreadBps
    bestBidExchange
    bestBidPrice
    bestAskExchange
    bestAskPrice
    tickers { exchange market midPrice spreadBps latencyMs }
    errors { exchange message }
  }
}
```

### Compare a subset of exchanges

```graphql
query CompareSubset {
  comparePrices(symbol: "ETH", exchanges: [binance, okx, coinbase, hyperliquid]) {
    tickers { exchange midPrice }
  }
}
```

### Hyperliquid funding, order book, candles and HLP vault state

```graphql
query HyperliquidSnapshot {
  hyperliquidPerps(coins: ["BTC", "ETH", "SOL", "HYPE"]) {
    coin
    markPrice
    fundingAprPercent
    openInterestUsd
    dayVolumeUsd
  }
  orderbook(exchange: hyperliquid, symbol: "ETH", depth: 5) {
    market
    spreadBps
    bids { price size }
    asks { price size }
  }
  hyperliquidCandles(coin: "BTC", interval: H1, limit: 12) {
    openTime
    close
    volume
  }
  hyperliquidAccount(address: "0xdfc24b077bc1425ad1dea75bcb6f8158e10df303") {
    accountValue
    totalNotional
    positions { coin size unrealizedPnl }
  }
}
```

### Hyperliquid historical funding rates

```graphql
query FundingHistory {
  hyperliquidFundingHistory(coins: ["BTC", "ETH", "kPEPE", "xyz:TSLA"], days: 30) {
    coin
    count
    cumulativeFundingPercent
    averageFundingAprPercent
    positiveCount
    negativeCount
    daily { date count cumulativeFundingPercent }
  }
}
```

Returns historical hourly funding for Hyperliquid perpetual markets, including HIP-3 markets, using `getFundingHistory()` from `@siebly/hyperliquid-api`. The default window is the last seven days. `days` accepts 1 to 90, with up to 10 coins and 180 coin-days per query. Set `endTime` to a Unix timestamp in milliseconds to query an earlier period.

Longer windows are retrieved in 20-day chunks. Cumulative funding is the uncompounded sum of the returned funding rates, expressed as a percentage. Daily groups use UTC dates; the first and last day of a window may be partial. Request `points` to include every individual funding record.

### Hyperliquid Spot, perpetual and HIP-3 portfolio

Read a public wallet's Spot balances and perpetual accounts in one query with `hyperliquidPortfolio`, using `@siebly/hyperliquid-api` from [Siebly](https://siebly.com/). No API key is required.

```graphql
query Portfolio {
  hyperliquidPortfolio(
    address: "0xdfc24b077bc1425ad1dea75bcb6f8158e10df303"
    hip3Dexs: ["xyz"]
    includeOpenOrders: true
  ) {
    accountMode
    complete
    spot {
      pricedValueUsdc
      unpricedTokens
      balances { coin total held available priceUsdc valueUsdc priceSource }
    }
    perpetuals {
      dex
      account {
        collateral
        accountValue
        accountValueUsdc
        marginUsed
        grossExposure
        netExposure
        positions { coin side size entryPrice markPrice liquidationPrice distanceToLiquidationPercent }
      }
      openOrders { orderId parentOrderId coin side orderType remainingSize limitPrice triggerPrice }
    }
    estimatedTotalValueUsdc
    errors { section message }
    warnings
  }
}
```

- The default perpetual DEX is always included and has `dex: null`. Omit `hip3Dexs` to include every HIP-3 DEX (up to 20), or pass an empty list to read only Spot and the default perpetual DEX. The default DEX also returns Spot orders when `includeOpenOrders` is `true`.
- Spot tokens are valued through direct USDC markets or through up to four markets. `priceSource` is `USDC`, `DIRECT` or `ROUTED`. USDC is valued at one. Unpriced tokens are listed and excluded from `pricedValueUsdc`.
- Each perpetual account reports its own collateral token. Position exposure is expressed in the units reported by Hyperliquid and is summarised separately for each DEX.
- `estimatedTotalValueUsdc` is the estimated total of Spot and perpetual accounts, excluding staking and vault deposits held outside those balances. It is returned only for `default` and `disabled` account modes when the full portfolio is complete and priced. Unified accounts and portfolio margin accounts share collateral, so their values remain separate.
- If part of the request fails, `complete` is `false` and `errors` identifies the affected section. Other sections remain available. The underlying requests are not an atomic snapshot.
- To use the same data without GraphQL, import `fetchHyperliquidPortfolio` from `crypto-graphql-api`. Passing a `RestClient` configured for Testnet reads Testnet accounts.

See the [Hyperliquid SDK documentation](https://docs.siebly.com/hyperliquid/) and the [@siebly/hyperliquid-api package](https://www.npmjs.com/package/@siebly/hyperliquid-api). If you extend this read-only service to use private keys or signing, apply strict IP whitelists and the minimum API key or API wallet permissions required.

### Validation error example

```json
{
  "errors": [
    {
      "message": "Argument \"depth\" must be an integer between 1 and 50.",
      "extensions": { "code": "BAD_USER_INPUT" }
    }
  ]
}
```

### Live SSE subscription (Hyperliquid mid prices)

```bash
curl -N -X POST http://127.0.0.1:4000/graphql \
  -H 'content-type: application/json' \
  -H 'accept: text/event-stream' \
  -d '{"query":"subscription { hyperliquidMid(coins: [\"BTC\", \"ETH\"]) { coin mid updatedAt } }"}'
```

### Analytics queries

```graphql
query Analytics {
  spreadAnalytics(symbol: "BTC") {
    venueCount
    bestBidVenue
    bestBidPrice
    bestAskVenue
    bestAskPrice
    crossVenueSpreadBps
    medianMidPrice
    latency { minMs maxMs averageMs medianMs }
    fastestVenue
    errors { exchange message }
  }
  orderbookAnalytics(exchange: hyperliquid, symbol: "ETH", depth: 10) {
    levelsUsed
    bidDepthUsd
    askDepthUsd
    bidAskDepthRatio
    imbalance
    midPrice
    spreadBps
    microPrice
  }
  hyperliquidFundingRankings(limit: 3) {
    totalMarkets
    averageFundingAprPercent
    topPositive { coin fundingRateHourly fundingAprPercent openInterestUsd }
    topNegative { coin fundingRateHourly fundingAprPercent openInterestUsd }
  }
  hyperliquidCandleAnalytics(coin: "BTC", interval: "H1", limit: 24) {
    count
    open
    high
    low
    close
    returnPercent
    vwap
    totalVolume
    rangePercent
  }
}
```

- `spreadAnalytics` compares top-of-book prices across the selected exchanges (all 10 by default). `crossVenueSpreadBps` is `((bestBidPrice - bestAskPrice) / bestAskPrice) * 10000`, so a positive value means the best bid on one venue is above the best ask on another. Venues that fail are listed under `errors`.
- `orderbookAnalytics` summarises the top `depth` levels on each side of one venue's L2 book. `imbalance` is `(bidDepthUsd - askDepthUsd) / totalDepthUsd` and stays within [-1, 1].
- `hyperliquidFundingRankings` ranks every listed Hyperliquid perpetual market by hourly funding and returns the top `limit` positive and negative coins.
- `hyperliquidCandleAnalytics` summarises the latest `limit` Hyperliquid candles for one coin.


## Symbols and Hyperliquid Coin Names

On Binance, Bybit, OKX, Bitget, KuCoin, Gate.io, Coinbase, Kraken and HTX, the symbol is a base asset. It is trimmed, upper-cased, and a trailing USDT, USDC, USD or PERP quote suffix is removed, so BTC, btc, BTCUSDT, BTC-USDT, BTC/USDT and BTC-PERP all mean BTC. Each adapter then builds that exchange's spot market name (BTCUSDT, BTC-USDT, BTC_USDT, BTC-USD, XBTUSD on Kraken, btcusdt on HTX).

On Hyperliquid, the symbol or coin is resolved through the nameToCoin() helper of the [Hyperliquid TypeScript SDK](https://github.com/sieblyio/hyperliquid-api) ([docs](https://docs.siebly.com/hyperliquid/)), so every Hyperliquid market type works:

| You send | Resolved coin | Market |
| --- | --- | --- |
| BTC, btc, BTC-PERP, BTC-USDT | BTC | BTC perpetual |
| kPEPE, KPEPE, kpepe | kPEPE | kPEPE perpetual (1000 PEPE) |
| PURR/USDC | PURR/USDC | PURR/USDC spot |
| HYPE/USDC, @107 | @107 | HYPE/USDC spot |
| xyz:TSLA, XYZ:TSLA | xyz:TSLA | HIP-3 perpetual on the xyz DEX |

This applies to orderbook and orderbookAnalytics when exchange is hyperliquid, and to hyperliquidCandles, hyperliquidCandleAnalytics, hyperliquidPerps and the hyperliquidMid subscription. Responses report the resolved coin in symbol or coin, and the market label is the coin name followed by -PERP for perpetuals or the spot name for spot markets. comparePrices and spreadAnalytics compare base assets across exchanges, so they take base symbols such as BTC.

hyperliquidPerps returns perpetual markets only. Asking it for a spot market such as PURR/USDC returns a BAD_USER_INPUT error. Without a coins argument it returns BTC, ETH, SOL and HYPE. hyperliquidFundingRankings ranks every active perpetual on the default DEX and on the HIP-3 builder DEXes, and leaves out delisted markets.

## Errors

Errors are returned in the standard GraphQL errors array, and each error carries extensions.code:

| Code | When | Example message |
| --- | --- | --- |
| BAD_USER_INPUT | Invalid or unknown symbol, coin, interval, depth, limit, exchange list or address | Unknown Hyperliquid coin "NOPECOIN". Use a perpetual ticker such as BTC or kPEPE, ... |
| GRAPHQL_VALIDATION_FAILED | The query itself is invalid, for example interval: "h1" on the CandleInterval enum or an unknown exchange enum value | Enum "CandleInterval" cannot represent non-enum value: "h1". |
| UPSTREAM_ERROR | An exchange rejected the request or could not be reached; the message includes the exchange's own error text | okx order book request for "NOPECOIN" failed: Instrument ID does not exist. |

comparePrices and spreadAnalytics do not fail the whole query when one exchange fails. They return the venues that answered under tickers and list the others under errors { exchange message } with readable messages.

Unknown symbol on one exchange:

```graphql
{ orderbook(exchange: okx, symbol: "NOPECOIN") { market } }
```

```json
{
  "errors": [
    {
      "message": "okx order book request for \"NOPECOIN\" failed: Instrument ID does not exist.",
      "path": ["orderbook"],
      "extensions": { "code": "UPSTREAM_ERROR" }
    }
  ],
  "data": null
}
```

Unknown Hyperliquid coin:

```json
{
  "errors": [
    {
      "message": "Unknown Hyperliquid coin \"NOPECOIN\". Use a perpetual ticker such as BTC or kPEPE, a spot pair such as PURR/USDC or HYPE/USDC, a spot index such as @107, or a HIP-3 coin such as xyz:TSLA.",
      "path": ["hyperliquidCandles"],
      "extensions": { "code": "BAD_USER_INPUT" }
    }
  ],
  "data": null
}
```

## Example Responses

Captured from public, read-only mainnet endpoints on 27 Dec 2026 at about 18:12 UK. Prices change constantly, so live responses will differ.

comparePrices for BTC on four exchanges:

```json
{
  "data": {
    "comparePrices": {
      "symbol": "BTC",
      "crossExchangeSpreadBps": 6.75,
      "bestBidExchange": "binance",
      "bestBidPrice": 50198.73,
      "bestAskExchange": "coinbase",
      "bestAskPrice": 50164.86,
      "tickers": [
        { "exchange": "coinbase", "market": "BTC-USD", "midPrice": 50164.855, "spreadBps": 0.002 },
        { "exchange": "hyperliquid", "market": "BTC-PERP", "midPrice": 50185.5, "spreadBps": 0.199 },
        { "exchange": "okx", "market": "BTC-USDT", "midPrice": 50197.75, "spreadBps": 0.02 },
        { "exchange": "binance", "market": "BTCUSDT", "midPrice": 50198.735, "spreadBps": 0.002 }
      ],
      "errors": []
    }
  }
}
```

Hyperliquid order book for kPEPE, sent as orderbook(exchange: hyperliquid, symbol: "kPEPE", depth: 2):

```json
{
  "data": {
    "orderbook": {
      "exchange": "hyperliquid",
      "market": "kPEPE-PERP",
      "symbol": "kPEPE",
      "spreadBps": 2.595,
      "bids": [{ "price": 0.003853, "size": 160404 }, { "price": 0.003852, "size": 3048116 }],
      "asks": [{ "price": 0.003854, "size": 4643273 }, { "price": 0.003855, "size": 6353094 }]
    }
  }
}
```

Hyperliquid spot order book, sent as orderbook(exchange: hyperliquid, symbol: "PURR/USDC", depth: 2):

```json
{
  "data": {
    "orderbook": {
      "market": "PURR/USDC",
      "symbol": "PURR/USDC",
      "bids": [{ "price": 0.07649, "size": 1000 }, { "price": 0.076476, "size": 371 }],
      "asks": [{ "price": 0.076661, "size": 652 }, { "price": 0.076707, "size": 2873 }]
    }
  }
}
```

Hyperliquid perpetuals, including a k-prefixed coin and a HIP-3 market:

```graphql
{
  hyperliquidPerps(coins: ["BTC", "kPEPE", "xyz:TSLA"]) {
    coin markPrice oraclePrice fundingRateHourly fundingAprPercent openInterestUsd
  }
}
```

```json
{
  "data": {
    "hyperliquidPerps": [
      { "coin": "BTC", "markPrice": 50185, "oraclePrice": 50197.1, "fundingRateHourly": 0.0000125, "fundingAprPercent": 10.95, "openInterestUsd": 2548786020.02 },
      { "coin": "kPEPE", "markPrice": 0.003853, "oraclePrice": 0.003858, "fundingRateHourly": -0.0000671835, "fundingAprPercent": -58.8527, "openInterestUsd": 14891982.2 },
      { "coin": "xyz:TSLA", "markPrice": 392.92, "oraclePrice": 392.72, "fundingRateHourly": 0.0000112187, "fundingAprPercent": 9.8276, "openInterestUsd": 55761992.28 }
    ]
  }
}
```

Hyperliquid candles, sent as hyperliquidCandles(coin: "ETH", interval: M15, limit: 2). openTime is in milliseconds since the Unix epoch:

```json
{
  "data": {
    "hyperliquidCandles": [
      { "openTime": 1798393500000, "open": 1597.8, "high": 1615, "low": 1597.6, "close": 1608.9, "volume": 13326.3012, "trades": 3276 },
      { "openTime": 1798394400000, "open": 1609, "high": 1610.2, "low": 1605.2, "close": 1608.4, "volume": 6942.5623, "trades": 1987 }
    ]
  }
}
```

Order book analytics, sent as orderbookAnalytics(exchange: binance, symbol: "BTC", depth: 10):

```json
{
  "data": {
    "orderbookAnalytics": {
      "levelsUsed": 10,
      "bidDepthUsd": 55303.95,
      "askDepthUsd": 724448.48,
      "imbalance": -0.8581,
      "midPrice": 50198.735,
      "spreadBps": 0.002,
      "microPrice": 50198.7305
    }
  }
}
```

Live SSE subscription, sent with curl as shown above using coins ["BTC", "kPEPE"]:

```
:
event: next
data: {"data":{"hyperliquidMid":[{"coin":"BTC","mid":50185.5,"updatedAt":"2026-12-27T18:12:26.639Z"},{"coin":"kPEPE","mid":0.003854,"updatedAt":"2026-12-27T18:12:26.639Z"}]}}
```

Health check:

```bash
curl http://127.0.0.1:4000/health
```

```json
{ "ok": true, "endpoint": "/graphql", "exchanges": 10, "publicClientsCached": 10 }
```

## Deployment

- The server is a plain Node.js HTTP process (Node.js 20 or newer). Build with npm run build, then run node dist/cli.js or npx crypto-graphql-api.
- It binds to 127.0.0.1 by default. Use --host 0.0.0.0 (or HOST=0.0.0.0) inside a container, and set the port with --port or the PORT environment variable.
- Run it under a process manager such as systemd, pm2 or a container restart policy. SIGINT and SIGTERM close the server cleanly.
- Put a reverse proxy (nginx, Caddy or a cloud load balancer) in front for TLS. Subscriptions use Server-Sent Events, so disable response buffering on /graphql (for nginx, proxy_buffering off or the X-Accel-Buffering header) and allow long-lived connections.
- CORS is off by default. If a browser app on another origin calls the API, allow that origin at the reverse proxy rather than enabling --cors, which allows any origin.
- The server has no authentication or rate limiting. If it is reachable from the internet, add those at the proxy, and remember that each query fans out to public exchange endpoints that have their own rate limits.
- Use GET /health for liveness checks.

Example systemd unit:

```ini
[Service]
WorkingDirectory=/opt/crypto-graphql-api
ExecStart=/usr/bin/node dist/cli.js --port 4000 --host 127.0.0.1
Restart=on-failure
Environment=NODE_ENV=production
```

Example Dockerfile:

```dockerfile
FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build
ENV HOST=0.0.0.0 PORT=4000
EXPOSE 4000
CMD ["node", "dist/cli.js"]
```

## Troubleshooting

- **"Unexpected error."**: upgrade to the latest version. Earlier versions masked exchange errors; they now return the exchange's message with code UPSTREAM_ERROR.
- **Unknown Hyperliquid coin**: check the exact market name. k-prefixed coins are lower-case k plus upper-case ticker (kPEPE, kSHIB, kBONK). Spot markets use BASE/QUOTE or @index, and HIP-3 markets use dex:COIN.
- **PURR/USDC returned the PURR perpetual book**: fixed. PURR/USDC now returns the spot book, and PURR still returns the perpetual.
- **hyperliquidPerps returned an empty list for a coin**: fixed. Unknown coins now return a BAD_USER_INPUT error that names the coin.
- **Invalid symbol on another exchange**: use the base asset (BTC, ETH, SOL). A symbol that is not listed on that exchange returns the exchange's own message, such as "Invalid symbol." on Binance.
- **Interval errors**: hyperliquidCandles takes the CandleInterval enum without quotes (M1, M5, M15, H1, H4, D1). hyperliquidCandleAnalytics takes a String, so quote it ("H1" or "h1").
- **Subscription returns no events**: check that the request sends accept: text/event-stream, and that no proxy buffers the response. Unknown coins fail immediately with BAD_USER_INPUT.
- **Browser calls fail with a CORS error**: the API and the page are on different origins. Allow the page origin at your reverse proxy, or use --cors for local development.
- **Port already in use**: start with --port 4100 or another free port.
- **Timeouts or network errors**: the host must be able to reach the public exchange APIs. Check outbound firewall rules and DNS. npm run smoke checks all 10 exchanges live.

## Security

This server only calls public, read-only endpoints and needs no credentials. If you extend it with authenticated resolvers or mutations:

- Restrict every exchange API key with a strict IP whitelist limited to your server's outbound addresses.
- Grant each API key only the minimum permissions needed for the capabilities you use, and never enable withdrawals on server keys.
- On Hyperliquid, use a dedicated API wallet (agent wallet) for signing rather than your main wallet private key.
- Keep keys in environment variables or a secrets manager, never in the GraphQL schema, logs or source control.

The analytics queries use the same public, read-only data, so they need no API keys either.

See [SECURITY.md](./SECURITY.md) for reporting guidance.

## Documentation and Links

- Hyperliquid TypeScript SDK docs: [docs.siebly.com/hyperliquid/](https://docs.siebly.com/hyperliquid/)
- All Siebly SDK docs: [docs.siebly.com](https://docs.siebly.com/)
- Siebly: [siebly.io](https://siebly.io) and [siebly.com](https://siebly.com)
- Siebly SDKs on GitHub: [github.com/sieblyio](https://github.com/sieblyio)
- Changelog: [CHANGELOG.md](./CHANGELOG.md) and contributing guide: [CONTRIBUTING.md](./CONTRIBUTING.md)

## License

MIT
