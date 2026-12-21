# Security Policy

## Supported Versions

The latest `0.1.x` release on `main` receives security fixes.

## Read-Only Default

`crypto-graphql-api` exposes read-only public market data and read-only Hyperliquid account lookups. It needs no exchange API keys or wallet private keys to run.

## Guidance When Extending with Authenticated Resolvers

If you fork or extend this server with private exchange endpoints or mutations:

1. **Strict IP whitelists**: lock every exchange API key to the exact static outbound IP addresses of your server.
2. **Minimum permissions**: grant only the permissions strictly required (for example read-only or trade-only). Never enable withdrawal permissions on server keys.
3. **Hyperliquid API wallets**: sign with a dedicated Hyperliquid API wallet rather than your main wallet private key.
4. **Secrets handling**: load keys from environment variables or a secrets manager and never return them through the GraphQL schema or logs.
5. **Network exposure**: the CLI binds to `127.0.0.1` by default and CORS is off unless `--cors` is passed. For public deployments, use a reverse proxy with TLS, rate limiting and an explicit origin allow list.

## Reporting a Vulnerability

Please open a private security advisory on GitHub at https://github.com/harbourlark/crypto-graphql-api/security/advisories/new rather than a public issue, and allow time for a fix before disclosure.
