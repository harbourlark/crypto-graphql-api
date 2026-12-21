# Changelog

## 0.2.0

- Added `src/analytics.ts` with pure, zero-network analytics helpers: `computeOrderBookImbalance`, `summariseCrossExchangeSpread`, `rankHyperliquidFundingExtremes` and `summariseCandles`, plus their result types. They are exported from the package root and from the new `crypto-graphql-api/analytics` subpath.
- Added four GraphQL analytics queries: `spreadAnalytics(symbol, exchanges)`, `orderbookAnalytics(exchange, symbol, depth)`, `hyperliquidFundingRankings(limit)` and `hyperliquidCandleAnalytics(coin, interval, limit)`, backed by the existing exchange adapters and the new helpers.
- Added `validateAnalyticsInterval` for the String `interval` argument of `hyperliquidCandleAnalytics` (accepts `M1 M5 M15 H1 H4 D1`, case-insensitively) and a funding rankings `limit` range of 1 to 50. Invalid arguments still return `BAD_USER_INPUT`.
- Added a zero-network `node:test` suite in `test/analytics.test.mjs` covering the four helpers, the analytics subpath, schema validity, introspection of the new queries and validation errors. Added the `npm test` script, made `prepublishOnly` run typecheck, build and test, and added `npm test` to CI on Node 20 and 22.
- Expanded the live smoke suite to 20 checks, adding the four analytics queries, the analytics subpath import and seven more validation cases.
- Documented the analytics queries and subpath in the README.

## 0.1.1

- Added `src/clients.ts`: a lazy per-exchange cache of public Siebly REST clients (`getPublicClient`, `getHyperliquidClient`, `publicClientCacheSize`, `clearClientCache`). Resolvers no longer create a new SDK client on every request.
- Added `src/validation.ts` with `ValidationError` (a `GraphQLError` with `BAD_USER_INPUT`) and strict validators for symbols, coins, exchange IDs, exchange lists, depth and limit ranges, candle intervals and EVM addresses. Duplicate exchanges and coins are removed.
- Rebuilt the CLI with `--port`, `--host`, `--cors`, `--help` and `--version`. Invalid flags exit with code 2, and a `realpathSync` entrypoint guard stops imports from starting a server.
- CORS is now off by default and enabled with `--cors` or `createCryptoGraphqlServer({ cors: true })`.
- `/health` reports the number of cached public clients.
- `package.json`: `author`, `bin`, `exports` (including `./package.json`), `prepublishOnly`, a tarball without the smoke suite, and broader keywords.
- Expanded the live smoke suite to 15 checks covering client cache reuse, all 10 SDKs, subset deduplication, Hyperliquid data, validation errors and CLI behaviour.
- Expanded the README and added `SECURITY.md`, `CONTRIBUTING.md` and this changelog.

## 0.1.0

- Initial release: GraphQL Yoga API for Hyperliquid and live market data across 10 exchanges.
