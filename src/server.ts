import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createYoga } from 'graphql-yoga';
import { EXCHANGE_INFOS } from './exchanges.js';
import { schema } from './schema.js';

const DEFAULT_QUERY = `query MarketOverview {
  comparePrices(symbol: "BTC") {
    symbol
    crossExchangeSpreadBps
    bestBidExchange
    bestBidPrice
    bestAskExchange
    bestAskPrice
    tickers {
      exchange
      midPrice
      spreadBps
      latencyMs
    }
  }
  hyperliquidPerps(coins: ["BTC", "ETH", "SOL", "HYPE"]) {
    coin
    markPrice
    fundingAprPercent
    openInterestUsd
  }
}`;

export interface CryptoGraphqlServer {
  yoga: ReturnType<typeof createYoga>;
  server: Server;
  listen: (port?: number, host?: string) => Promise<{ url: string; port: number }>;
  close: () => Promise<void>;
}

export function createCryptoGraphqlServer(): CryptoGraphqlServer {
  const yoga = createYoga({
    schema,
    graphqlEndpoint: '/graphql',
    landingPage: false,
    graphiql: {
      title: 'Crypto GraphQL API (10 Exchanges + Hyperliquid)',
      defaultQuery: DEFAULT_QUERY,
    },
  });

  const server = createServer((req, res) => {
    const pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    if (pathname === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          endpoint: '/graphql',
          exchanges: EXCHANGE_INFOS.length,
        }),
      );
      return;
    }
    void yoga(req, res);
  });

  return {
    yoga,
    server,
    listen: (port = 4000, host = '127.0.0.1') =>
      new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => {
          server.off('error', reject);
          const addr = server.address() as AddressInfo;
          resolve({
            url: `http://${host}:${addr.port}/graphql`,
            port: addr.port,
          });
        });
      }),
    close: () =>
      new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}
