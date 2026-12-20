import { createCryptoGraphqlServer } from './server.js';

const HLP_VAULT = '0xdfc24b077bc1425ad1dea75bcb6f8158e10df303';

interface GraphqlResponse<T> {
  data?: T;
  errors?: Array<{ message: string }>;
}

async function gql<T>(url: string, query: string): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from ${url}`);
  }
  const body = (await res.json()) as GraphqlResponse<T>;
  if (body.errors?.length) {
    throw new Error(`GraphQL error: ${body.errors.map((e) => e.message).join('; ')}`);
  }
  if (!body.data) {
    throw new Error('Empty GraphQL data payload');
  }
  return body.data;
}

function assert(condition: unknown, message: string): void {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
}

async function run(): Promise<void> {
  const app = createCryptoGraphqlServer();
  const { url, port } = await app.listen(0, '127.0.0.1');
  const healthUrl = `http://127.0.0.1:${port}/health`;

  try {
    // 1. Health endpoint
    const healthRes = await fetch(healthUrl);
    const health = (await healthRes.json()) as { ok: boolean; exchanges: number };
    assert(health.ok && health.exchanges === 10, 'Health check must report 10 exchanges');
    console.log('1/8 PASS /health ->', JSON.stringify(health));

    // 2. Exchanges query
    const exData = await gql<{ exchanges: Array<{ id: string; sdk: string }> }>(
      url,
      '{ exchanges { id sdk } }',
    );
    assert(exData.exchanges.length === 10, 'Expected 10 exchanges');
    console.log('2/8 PASS exchanges ->', exData.exchanges.map((e) => e.id).join(', '));

    // 3. Compare BTC prices across all 10 exchanges
    const priceData = await gql<{
      comparePrices: {
        symbol: string;
        crossExchangeSpreadBps: number | null;
        tickers: Array<{ exchange: string; midPrice: number; spreadBps: number }>;
        errors: Array<{ exchange: string; message: string }>;
      };
    }>(
      url,
      '{ comparePrices(symbol: "BTC") { symbol crossExchangeSpreadBps tickers { exchange midPrice spreadBps } errors { exchange message } } }',
    );
    const { tickers, errors, crossExchangeSpreadBps } = priceData.comparePrices;
    assert(tickers.length === 10 && errors.length === 0, `Expected 10/10 exchanges, got ${tickers.length} ok and ${errors.length} errors`);
    console.log(
      `3/8 PASS comparePrices(BTC) -> ${tickers.length}/10 ok, 0 errors, low=${tickers[0].exchange} ${tickers[0].midPrice}, high=${tickers[tickers.length - 1].exchange} ${tickers[tickers.length - 1].midPrice}, spread=${crossExchangeSpreadBps} bps`,
    );

    // 4. Hyperliquid ETH L2 order book
    const bookData = await gql<{
      orderbook: {
        market: string;
        spreadBps: number | null;
        topBidDepthUsd: number;
        topAskDepthUsd: number;
        bids: Array<{ price: number; size: number }>;
        asks: Array<{ price: number; size: number }>;
      };
    }>(
      url,
      '{ orderbook(exchange: hyperliquid, symbol: "ETH", depth: 5) { market spreadBps topBidDepthUsd topAskDepthUsd bids { price size } asks { price size } } }',
    );
    assert(bookData.orderbook.bids.length === 5 && bookData.orderbook.asks.length === 5, 'Expected 5 bid/ask levels');
    console.log(
      `4/8 PASS orderbook(hyperliquid, ETH) -> bid=${bookData.orderbook.bids[0].price}, ask=${bookData.orderbook.asks[0].price}, spread=${bookData.orderbook.spreadBps} bps, depth=$${bookData.orderbook.topBidDepthUsd}/$${bookData.orderbook.topAskDepthUsd}`,
    );

    // 5. Hyperliquid perpetuals funding & OI
    const perpsData = await gql<{
      hyperliquidPerps: Array<{
        coin: string;
        markPrice: number;
        fundingAprPercent: number;
        openInterestUsd: number;
      }>;
    }>(
      url,
      '{ hyperliquidPerps(coins: ["BTC", "ETH", "SOL", "HYPE"]) { coin markPrice fundingAprPercent openInterestUsd } }',
    );
    assert(perpsData.hyperliquidPerps.length === 4, 'Expected 4 Hyperliquid perps');
    const btcPerp = perpsData.hyperliquidPerps[0];
    console.log(
      `5/8 PASS hyperliquidPerps -> ${perpsData.hyperliquidPerps.length} coins (BTC mark=${btcPerp.markPrice}, funding=${btcPerp.fundingAprPercent}% APR, OI=$${Math.round(btcPerp.openInterestUsd).toLocaleString('en-US')})`,
    );

    // 6. Hyperliquid BTC 1h candles
    const candlesData = await gql<{
      hyperliquidCandles: Array<{ openTime: number; close: number; volume: number }>;
    }>(
      url,
      '{ hyperliquidCandles(coin: "BTC", interval: H1, limit: 12) { openTime close volume } }',
    );
    assert(candlesData.hyperliquidCandles.length === 12, 'Expected 12 candles');
    const lastBar = candlesData.hyperliquidCandles[candlesData.hyperliquidCandles.length - 1];
    console.log(
      `6/8 PASS hyperliquidCandles(BTC, H1, 12) -> 12 bars, last close=${lastBar.close}`,
    );

    // 7. Hyperliquid read-only account summary (HLP vault)
    const acctData = await gql<{
      hyperliquidAccount: {
        address: string;
        accountValue: number;
        positions: Array<{ coin: string; size: number }>;
      };
    }>(
      url,
      `{ hyperliquidAccount(address: "${HLP_VAULT}") { address accountValue positions { coin size } } }`,
    );
    assert(acctData.hyperliquidAccount.accountValue > 0, 'Expected positive HLP account value');
    console.log(
      `7/8 PASS hyperliquidAccount(HLP) -> accountValue=$${Math.round(acctData.hyperliquidAccount.accountValue).toLocaleString('en-US')}, positions=${acctData.hyperliquidAccount.positions.length}`,
    );

    // 8. Live SSE subscription for Hyperliquid allMids
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    const subRes = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'text/event-stream',
      },
      body: JSON.stringify({
        query: 'subscription { hyperliquidMid(coins: ["BTC", "ETH"]) { coin mid updatedAt } }',
      }),
      signal: controller.signal,
    });
    if (!subRes.ok || !subRes.body) {
      throw new Error('Expected SSE response stream');
    }

    const reader = subRes.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let received: Array<{ coin: string; mid: number }> | null = null;

    while (!received) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      for (const line of buffer.split('\n')) {
        if (line.startsWith('data: ')) {
          const payload = JSON.parse(line.slice(6)) as GraphqlResponse<{
            hyperliquidMid: Array<{ coin: string; mid: number }>;
          }>;
          if (payload.data?.hyperliquidMid?.length) {
            received = payload.data.hyperliquidMid;
            break;
          }
        }
      }
    }

    clearTimeout(timeout);
    controller.abort();
    await reader.cancel().catch(() => undefined);

    assert(received && received.length >= 2, 'Expected live BTC and ETH mid prices from SSE subscription');
    console.log(
      '8/8 PASS subscription hyperliquidMid ->',
      received!.map((u) => `${u.coin}=${u.mid}`).join(', '),
    );
  } finally {
    await app.close();
  }
}

run()
  .then(() => {
    console.log('ALL 8 SMOKE CHECKS PASSED');
    process.exit(0);
  })
  .catch((err: unknown) => {
    console.error('SMOKE TEST FAILED:', err);
    process.exit(1);
  });
