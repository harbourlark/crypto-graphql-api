# Changelog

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
