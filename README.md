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

Requires Node.js 20 or newer.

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
}

type Subscription {
  hyperliquidMid(coins: [String!]): [MidPriceUpdate!]!
}
```

Validation limits: symbols and coins are 1 to 16 alphanumeric characters (`BTC`, `btc-usdt` and `BTC-PERP` all normalise to `BTC`), up to 50 coins per request, `depth` 1 to 50, candle `limit` 1 to 500, intervals `M1 M5 M15 H1 H4 D1` (the `hyperliquidCandleAnalytics` String interval also accepts lower case, such as `h1`), funding rankings `limit` 1 to 50, and addresses must be 42-character 0x EVM addresses. Duplicate exchanges and coins are removed.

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
