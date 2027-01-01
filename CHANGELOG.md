# Changelog

## Unreleased

- Added the `hyperliquidPortfolio` query for read-only Spot balances valued in USDC, default and HIP-3 perpetual accounts, position exposure, distance to liquidation and optional open orders, with partial results when an upstream request fails.

- Added the `hyperliquidFundingHistory` query for paginated historical Hyperliquid and HIP-3 perpetual funding, with cumulative, average and daily statistics.

- Hyperliquid symbols and coins are resolved through the @siebly/hyperliquid-api nameToCoin() helper on orderbook and orderbookAnalytics (exchange hyperliquid), hyperliquidCandles, hyperliquidCandleAnalytics, hyperliquidPerps and the hyperliquidMid subscription. kPEPE, KPEPE and kpepe resolve to kPEPE, PURR/USDC returns the PURR spot book instead of the PURR perpetual, HYPE/USDC and @107 load the HYPE spot market, and HIP-3 coins such as xyz:TSLA load. Responses report the resolved coin. BTC-PERP and BTC-USDT still resolve to BTC.
- Unknown Hyperliquid coins now return a GraphQL error with BAD_USER_INPUT that names the coin, instead of "Unexpected error.", an empty hyperliquidPerps list, or a subscription that opened and never emitted. hyperliquidPerps returns a clear error when asked for a spot market such as PURR/USDC.
- hyperliquidPerps looks up HIP-3 perpetuals on their own DEX. When no coins are given, hyperliquidFundingRankings ranks active perpetuals on the default DEX and the HIP-3 builder DEXes and leaves out delisted markets.
- The hyperliquidMid subscription subscribes to the HIP-3 DEX allMids feeds for HIP-3 coins, and reports resolved coin names.
- Exchange failures on orderbook, orderbookAnalytics, hyperliquidCandles, hyperliquidCandleAnalytics, hyperliquidPerps and hyperliquidAccount now return the exchange message with the new UPSTREAM_ERROR code instead of the masked "Unexpected error." (INTERNAL_SERVER_ERROR). comparePrices and spreadAnalytics errors list readable exchange messages instead of [object Object], "rows is not iterable" or "Cannot read properties of null".
- Unknown symbols on Bybit and KuCoin, which answer with an empty result instead of an error, now return a clear BAD_USER_INPUT message, as do order books that come back empty on both sides.
- Added src/hyperliquid.ts (coin cleaning and resolution) and src/errors.ts (formatExchangeError and UpstreamError).
- README: added an npx quick start, Symbols and Hyperliquid Coin Names, Errors, Example Responses captured from public read-only mainnet endpoints, Deployment and Troubleshooting sections. llms.txt: added curl examples, CLI options, operations, symbols, errors, deployment and troubleshooting.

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
