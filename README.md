# crypto-graphql-api

Typed [GraphQL Yoga](https://the-guild.dev/graphql/yoga-server) API for Hyperliquid perpetuals and real-time crypto market data across 10 exchanges, built in strict TypeScript on the [Siebly](https://siebly.io) exchange SDKs.

No API keys are required for public market data, order books, OHLCV candles, funding rates, read-only Hyperliquid clearinghouse lookups, or live Server-Sent Events (SSE) subscriptions.

## Features

- **Cross-exchange price comparison** (`comparePrices`) across all 10 supported exchanges in parallel, with best bid, best ask, per-exchange spread in basis points, latency, and cross-exchange spread.
- **Normalized L2 order books** (`orderbook`) with bid/ask levels, spread in bps, and top-N USD depth.
- **Hyperliquid perpetuals** (`hyperliquidPerps`, `hyperliquidCandles`, `hyperliquidAccount`) covering mark and oracle prices, hourly and annualised funding rates, open interest, 24h volume, OHLCV candles, and read-only margin/position lookups.
- **Live SSE GraphQL subscriptions** (`subscription { hyperliquidMid }`) backed by `@siebly/hyperliquid-api` WebSockets, with automatic WebSocket teardown when the client disconnects.
- **Interactive GraphiQL playground** built in at `http://127.0.0.1:4000/graphql` plus a JSON health check at `/health`.

## Supported Exchanges

All 10 active Siebly exchange SDKs are wired in with zero hardcoded exchange URLs or raw exchange `fetch` calls:

| Exchange | Enum ID | npm Package | GitHub Repo |
| --- | --- | --- | --- |
| Hyperliquid | `hyperliquid` | `@siebly/hyperliquid-api` | [sieblyio/hyperliquid-api](https://github.com/sieblyio/hyperliquid-api) |
| Binance | `binance` | `binance` | [sieblyio/binance](https://github.com/sieblyio/binance) |
| Bybit | `bybit` | `bybit-api` | [sieblyio/bybit-api](https://github.com/sieblyio/bybit-api) |
| OKX | `okx` | `okx-api` | [sieblyio/okx-api](https://github.com/sieblyio/okx-api) |
| Bitget | `bitget` | `bitget-api` | [sieblyio/bitget-api](https://github.com/sieblyio/bitget-api) |
| KuCoin | `kucoin` | `kucoin-api` | [sieblyio/kucoin-api](https://github.com/sieblyio/kucoin-api) |
| Gate.io | `gateio` | `gateio-api` | [sieblyio/gateio-api](https://github.com/sieblyio/gateio-api) |
| Coinbase | `coinbase` | `coinbase-api` | [sieblyio/coinbase-api](https://github.com/sieblyio/coinbase-api) |
| Kraken | `kraken` | `@siebly/kraken-api` | [sieblyio/kraken-api](https://github.com/sieblyio/kraken-api) |
| HTX | `htx` | `@siebly/htx-api` | [sieblyio/htx-api](https://github.com/sieblyio/htx-api) |

## Quick Start

Requires Node.js 20 or newer.

```bash
git clone https://github.com/harbourlark/crypto-graphql-api.git
cd crypto-graphql-api
npm install
npm run build
npm start
```

Open `http://127.0.0.1:4000/graphql` in a browser to explore the schema in GraphiQL, or run the live mainnet smoke test (no keys required):

```bash
npm run smoke
```

Set `PORT` and `HOST` environment variables to bind a different address.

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
    tickers {
      exchange
      market
      midPrice
      spreadBps
      latencyMs
    }
    errors {
      exchange
      message
    }
  }
}
```

### Hyperliquid perpetuals, L2 order book, candles, and read-only account state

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
    topBidDepthUsd
    topAskDepthUsd
    bids { price size }
    asks { price size }
  }
  hyperliquidCandles(coin: "BTC", interval: H1, limit: 12) {
    openTime
    open
    high
    low
    close
    volume
  }
  hyperliquidAccount(address: "0xdfc24b077bc1425ad1dea75bcb6f8158e10df303") {
    accountValue
    totalNotional
    positions {
      coin
      size
      unrealizedPnl
    }
  }
}
```

### Live SSE subscription (Hyperliquid mid prices)

GraphQL Yoga serves subscriptions over standard HTTP Server-Sent Events:

```bash
curl -N -X POST http://127.0.0.1:4000/graphql \
  -H 'content-type: application/json' \
  -H 'accept: text/event-stream' \
  -d '{"query":"subscription { hyperliquidMid(coins: [\"BTC\", \"ETH\"]) { coin mid updatedAt } }"}'
```

## Security Notes

This server uses read-only public endpoints by default and does not require any credentials. If you extend it with authenticated exchange resolvers or trading mutations:

- Always restrict exchange API keys with strict IP whitelists.
- Grant each API key only the minimum permissions needed for the endpoints your resolvers call.
- On Hyperliquid, use a dedicated API/agent wallet with scoped permissions rather than your primary wallet key.

## Documentation & Links

- Hyperliquid TypeScript SDK docs: [docs.siebly.com/hyperliquid/](https://docs.siebly.com/hyperliquid/)
- Full multi-exchange SDK docs: [docs.siebly.com](https://docs.siebly.com/)
- Siebly ecosystem: [siebly.com](https://siebly.com) and [siebly.io](https://siebly.io)

## License

MIT
