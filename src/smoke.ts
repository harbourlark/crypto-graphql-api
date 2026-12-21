/**
 * Live zero-key smoke suite. Hits public market data through all 10 Siebly SDKs.
 * Run with: npm run smoke
 */
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { clearClientCache, getPublicClient, publicClientCacheSize } from './clients.js';
import { createCryptoGraphqlServer } from './server.js';
import { ALL_EXCHANGES } from './types.js';

const HLP_VAULT = '0xdfc24b077bc1425ad1dea75bcb6f8158e10df303';
const CLI_PATH = fileURLToPath(new URL('./cli.js', import.meta.url));
const TOTAL = 20;

interface GraphqlError {
  message: string;
  extensions?: { code?: string };
}

interface GraphqlResponse<T> {
  data?: T | null;
  errors?: GraphqlError[];
}

let passed = 0;

function pass(label: string, detail: string): void {
  passed += 1;
  console.log(`${passed}/${TOTAL} PASS ${label} -> ${detail}`);
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
}

async function gqlRaw<T>(url: string, query: string): Promise<GraphqlResponse<T>> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  return (await res.json()) as GraphqlResponse<T>;
}

async function gql<T>(url: string, query: string): Promise<T> {
  const body = await gqlRaw<T>(url, query);
  if (body.errors?.length) {
    throw new Error(`GraphQL error: ${body.errors.map((e) => e.message).join('; ')}`);
  }
  if (!body.data) throw new Error('Empty GraphQL data payload');
  return body.data;
}

interface TickerRow {
  exchange: string;
  midPrice: number;
}

interface CompareData {
  comparePrices: { tickers: TickerRow[]; errors: Array<{ exchange: string; message: string }>; crossExchangeSpreadBps: number | null };
}

function runCliSync(args: string[]): { status: number | null; stdout: string; stderr: string } {
  const res = spawnSync(process.execPath, [CLI_PATH, ...args], { encoding: 'utf8', timeout: 15_000 });
  return { status: res.status, stdout: res.stdout, stderr: res.stderr };
}

async function cliServerCheck(): Promise<string> {
  const child = spawn(process.execPath, [CLI_PATH, '--port', '0', '--host', '127.0.0.1', '--cors'], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    const url = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('CLI server did not start in 15s')), 15_000);
      let out = '';
      child.stdout.on('data', (chunk: Buffer) => {
        out += chunk.toString();
        const match = /listening at (\S+)/.exec(out);
        if (match) {
          clearTimeout(timer);
          resolve(match[1]);
        }
      });
      child.once('exit', (code) => reject(new Error(`CLI exited early with code ${code}`)));
    });
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://example.com' },
      body: JSON.stringify({ query: '{ exchanges { id } }' }),
    });
    const body = (await res.json()) as GraphqlResponse<{ exchanges: Array<{ id: string }> }>;
    const allowOrigin = res.headers.get('access-control-allow-origin');
    assert(body.data?.exchanges.length === 10, 'CLI server must serve 10 exchanges');
    assert(allowOrigin !== null, '--cors must send access-control-allow-origin');
    return `${url} served 10 exchanges, CORS allow-origin=${allowOrigin}`;
  } finally {
    child.kill('SIGTERM');
  }
}

async function run(): Promise<void> {
  const app = createCryptoGraphqlServer();
  const { url, port } = await app.listen(0, '127.0.0.1');

  try {
    // Health
    const health = (await (await fetch(`http://127.0.0.1:${port}/health`)).json()) as {
      ok: boolean;
      exchanges: number;
    };
    assert(health.ok && health.exchanges === 10, 'Health must report 10 exchanges');
    pass('/health', JSON.stringify(health));

    // Exchanges list covers all 10 Siebly SDKs
    const ex = await gql<{ exchanges: Array<{ id: string; sdk: string }> }>(url, '{ exchanges { id sdk } }');
    assert(ex.exchanges.length === 10, 'Expected 10 exchanges');
    pass('exchanges', ex.exchanges.map((e) => e.sdk).join(', '));

    // Cold cache then comparePrices across all 10
    clearClientCache();
    assert(publicClientCacheSize() === 0, 'Cache must be empty after clearClientCache()');
    const cold = await gql<CompareData>(
      url,
      '{ comparePrices(symbol: "BTC") { crossExchangeSpreadBps tickers { exchange midPrice } errors { exchange message } } }',
    );
    const coldRes = cold.comparePrices;
    assert(
      coldRes.tickers.length === 10 && coldRes.errors.length === 0,
      `Expected 10/10 exchanges, got ${coldRes.tickers.length} ok, errors: ${JSON.stringify(coldRes.errors)}`,
    );
    assert(publicClientCacheSize() === 10, `Expected 10 cached clients, got ${publicClientCacheSize()}`);
    pass(
      'cold cache comparePrices(BTC)',
      `10/10 ok, cache 0 -> ${publicClientCacheSize()}, spread=${coldRes.crossExchangeSpreadBps} bps`,
    );

    // Warm cache reuse
    const before = ALL_EXCHANGES.map((id) => getPublicClient(id));
    await gql<CompareData>(url, '{ comparePrices(symbol: "ETH") { tickers { exchange midPrice } errors { exchange message } } }');
    const sameInstances = ALL_EXCHANGES.every((id, i) => getPublicClient(id) === before[i]);
    assert(sameInstances && publicClientCacheSize() === 10, 'Warm requests must reuse the same 10 client instances');
    pass('warm cache reuse', '10/10 client instances reused, cache size still 10');

    // Per-exchange order book through each SDK
    const books = await Promise.all(
      ALL_EXCHANGES.map((id) =>
        gql<{ orderbook: { market: string; bids: unknown[]; asks: unknown[] } }>(
          url,
          `{ orderbook(exchange: ${id}, symbol: "BTC", depth: 3) { market bids { price } asks { price } } }`,
        ).then((d) => ({ id, ...d.orderbook })),
      ),
    );
    for (const b of books) {
      assert(b.bids.length > 0 && b.asks.length > 0, `Empty book on ${b.id}`);
    }
    pass('orderbook x10', books.map((b) => `${b.id}:${b.market}`).join(', '));

    // Subset with duplicates is deduplicated
    const subset = await gql<CompareData>(
      url,
      '{ comparePrices(symbol: "SOL", exchanges: [binance, binance, okx, hyperliquid, okx]) { tickers { exchange midPrice } errors { exchange message } } }',
    );
    const subsetIds = [...subset.comparePrices.tickers, ...subset.comparePrices.errors].map((t) => t.exchange).sort();
    assert(subsetIds.join(',') === 'binance,hyperliquid,okx', `Expected deduplicated subset, got ${subsetIds.join(',')}`);
    pass('subset deduplication', `5 requested (2 duplicates) -> ${subsetIds.join(', ')}`);

    // Hyperliquid order book
    const hlBook = await gql<{ orderbook: { spreadBps: number | null; bids: Array<{ price: number }>; asks: Array<{ price: number }> } }>(
      url,
      '{ orderbook(exchange: hyperliquid, symbol: "ETH", depth: 5) { spreadBps bids { price } asks { price } } }',
    );
    assert(hlBook.orderbook.bids.length === 5 && hlBook.orderbook.asks.length === 5, 'Expected 5 bid/ask levels');
    pass('orderbook(hyperliquid, ETH, 5)', `bid=${hlBook.orderbook.bids[0].price}, ask=${hlBook.orderbook.asks[0].price}, spread=${hlBook.orderbook.spreadBps} bps`);

    // Hyperliquid perps funding with duplicate coins deduplicated
    const perps = await gql<{ hyperliquidPerps: Array<{ coin: string; markPrice: number; fundingAprPercent: number }> }>(
      url,
      '{ hyperliquidPerps(coins: ["BTC", "eth", "BTC-PERP", "SOL", "HYPE"]) { coin markPrice fundingAprPercent } }',
    );
    const perpCoins = perps.hyperliquidPerps.map((p) => p.coin).join(',');
    assert(perpCoins === 'BTC,ETH,SOL,HYPE', `Expected BTC,ETH,SOL,HYPE, got ${perpCoins}`);
    pass('hyperliquidPerps funding + coin dedupe', `${perpCoins} (BTC mark=${perps.hyperliquidPerps[0].markPrice}, funding=${perps.hyperliquidPerps[0].fundingAprPercent}% APR)`);

    // Hyperliquid candles
    const candles = await gql<{ hyperliquidCandles: Array<{ close: number }> }>(
      url,
      '{ hyperliquidCandles(coin: "BTC", interval: H1, limit: 12) { close } }',
    );
    assert(candles.hyperliquidCandles.length === 12, 'Expected 12 candles');
    pass('hyperliquidCandles(BTC, H1, 12)', `12 bars, last close=${candles.hyperliquidCandles[11].close}`);

    // Hyperliquid HLP vault account
    const acct = await gql<{ hyperliquidAccount: { accountValue: number; positions: unknown[] } }>(
      url,
      `{ hyperliquidAccount(address: "${HLP_VAULT}") { accountValue positions { coin } } }`,
    );
    assert(acct.hyperliquidAccount.accountValue > 0, 'Expected positive HLP account value');
    pass('hyperliquidAccount(HLP vault)', `accountValue=$${Math.round(acct.hyperliquidAccount.accountValue).toLocaleString('en-GB')}, positions=${acct.hyperliquidAccount.positions.length}`);

    // Live SSE subscription for Hyperliquid mids
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    const subRes = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
      body: JSON.stringify({ query: 'subscription { hyperliquidMid(coins: ["BTC", "ETH", "BTC"]) { coin mid } }' }),
      signal: controller.signal,
    });
    assert(subRes.ok && subRes.body, 'Expected SSE response stream');
    const reader = subRes.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let received: Array<{ coin: string; mid: number }> | null = null;
    while (!received) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      for (const line of buffer.split('\n')) {
        if (!line.startsWith('data: ')) continue;
        const payload = JSON.parse(line.slice(6)) as GraphqlResponse<{ hyperliquidMid: Array<{ coin: string; mid: number }> }>;
        if (payload.data?.hyperliquidMid?.length) {
          received = payload.data.hyperliquidMid;
          break;
        }
      }
    }
    clearTimeout(timeout);
    controller.abort();
    await reader.cancel().catch(() => undefined);
    assert(received && received.length === 2, 'Expected deduplicated BTC and ETH mids from SSE');
    pass('subscription hyperliquidMid', received.map((u) => `${u.coin}=${u.mid}`).join(', '));

    // Analytics: cross-exchange spread summary
    const spread = await gql<{
      spreadAnalytics: {
        venueCount: number;
        bestBidVenue: string | null;
        bestAskVenue: string | null;
        crossVenueSpreadBps: number | null;
        medianMidPrice: number | null;
        latency: { minMs: number | null; maxMs: number | null; averageMs: number | null };
      };
    }>(
      url,
      '{ spreadAnalytics(symbol: "BTC") { venueCount bestBidVenue bestAskVenue crossVenueSpreadBps medianMidPrice latency { minMs maxMs averageMs } } }',
    );
    const sp = spread.spreadAnalytics;
    assert(sp.venueCount === 10, `Expected 10 venues in spreadAnalytics, got ${sp.venueCount}`);
    assert(sp.bestBidVenue && sp.bestAskVenue && sp.medianMidPrice !== null && sp.medianMidPrice > 0, 'spreadAnalytics must report venues and median mid');
    assert(sp.crossVenueSpreadBps !== null && sp.latency.minMs !== null, 'spreadAnalytics must report spread and latency');
    pass('spreadAnalytics(BTC)', `${sp.venueCount}/10 venues, best bid ${sp.bestBidVenue}, best ask ${sp.bestAskVenue}, cross-venue ${sp.crossVenueSpreadBps} bps, median mid=${sp.medianMidPrice}, latency ${sp.latency.minMs}-${sp.latency.maxMs} ms`);

    // Analytics: order book imbalance
    const oba = await gql<{
      orderbookAnalytics: { levelsUsed: number; imbalance: number; bidAskDepthRatio: number | null; midPrice: number | null; spreadBps: number | null; totalDepthUsd: number };
    }>(
      url,
      '{ orderbookAnalytics(exchange: hyperliquid, symbol: "ETH", depth: 10) { levelsUsed imbalance bidAskDepthRatio midPrice spreadBps totalDepthUsd } }',
    );
    const ob = oba.orderbookAnalytics;
    assert(ob.levelsUsed === 10 && ob.totalDepthUsd > 0, 'orderbookAnalytics must use 10 levels with positive depth');
    assert(ob.imbalance >= -1 && ob.imbalance <= 1, `imbalance out of [-1, 1]: ${ob.imbalance}`);
    assert(ob.midPrice !== null && ob.midPrice > 0, 'orderbookAnalytics must report a mid price');
    pass('orderbookAnalytics(hyperliquid, ETH, 10)', `imbalance=${ob.imbalance}, bid/ask ratio=${ob.bidAskDepthRatio}, mid=${ob.midPrice}, spread=${ob.spreadBps} bps, depth=${Math.round(ob.totalDepthUsd).toLocaleString('en-GB')}`);

    // Analytics: Hyperliquid funding rankings across every listed market
    interface FundingRow { coin: string; fundingRateHourly: number; fundingAprPercent: number; openInterestUsd: number }
    const fr = await gql<{ hyperliquidFundingRankings: { totalMarkets: number; topPositive: FundingRow[]; topNegative: FundingRow[] } }>(
      url,
      '{ hyperliquidFundingRankings(limit: 3) { totalMarkets topPositive { coin fundingRateHourly fundingAprPercent openInterestUsd } topNegative { coin fundingRateHourly fundingAprPercent openInterestUsd } } }',
    );
    const ranking = fr.hyperliquidFundingRankings;
    assert(ranking.totalMarkets > 20, `Expected many Hyperliquid markets, got ${ranking.totalMarkets}`);
    assert(ranking.topPositive.length > 0 && ranking.topPositive.length <= 3, 'Expected 1 to 3 positive funding coins');
    assert(ranking.topNegative.length <= 3, 'Expected at most 3 negative funding coins');
    for (let i = 1; i < ranking.topPositive.length; i += 1) {
      assert(ranking.topPositive[i - 1].fundingRateHourly >= ranking.topPositive[i].fundingRateHourly, 'topPositive must be sorted descending');
    }
    for (const row of ranking.topPositive) assert(row.fundingRateHourly > 0, 'topPositive rows must be positive');
    for (const row of ranking.topNegative) assert(row.fundingRateHourly < 0, 'topNegative rows must be negative');
    pass(
      'hyperliquidFundingRankings(3)',
      `${ranking.totalMarkets} markets, top positive ${ranking.topPositive.map((r) => `${r.coin}=${r.fundingAprPercent}% APR`).join(', ')}, top negative ${ranking.topNegative.map((r) => `${r.coin}=${r.fundingAprPercent}% APR`).join(', ') || 'none'}`,
    );

    // Analytics: Hyperliquid candle summary with lowercase String interval
    const ca = await gql<{
      hyperliquidCandleAnalytics: { coin: string; interval: string; count: number; open: number | null; high: number | null; low: number | null; close: number | null; returnPercent: number | null; vwap: number | null; totalVolume: number; rangePercent: number | null };
    }>(
      url,
      '{ hyperliquidCandleAnalytics(coin: "BTC", interval: "h1", limit: 24) { coin interval count open high low close returnPercent vwap totalVolume rangePercent } }',
    );
    const cs = ca.hyperliquidCandleAnalytics;
    assert(cs.count === 24 && cs.interval === 'H1', `Expected 24 H1 candles, got ${cs.count} ${cs.interval}`);
    assert(cs.open !== null && cs.high !== null && cs.low !== null && cs.close !== null, 'candle analytics must report OHLC');
    assert(cs.high >= cs.low && cs.vwap !== null && cs.vwap > 0 && cs.totalVolume > 0, 'candle analytics must report VWAP and volume');
    pass('hyperliquidCandleAnalytics(BTC, "h1", 24)', `${cs.count} bars, O=${cs.open} H=${cs.high} L=${cs.low} C=${cs.close}, return=${cs.returnPercent}%, VWAP=${cs.vwap}, range=${cs.rangePercent}%`);

    // Analytics helpers are importable from the crypto-graphql-api/analytics subpath
    const subpath = (await import('crypto-graphql-api/analytics')) as Record<string, unknown>;
    const helperNames = ['computeOrderBookImbalance', 'summariseCrossExchangeSpread', 'rankHyperliquidFundingExtremes', 'summariseCandles'];
    for (const name of helperNames) assert(typeof subpath[name] === 'function', `Subpath must export ${name}`);
    pass('crypto-graphql-api/analytics subpath', helperNames.join(', '));

    // Validation errors return BAD_USER_INPUT
    const badCases: Array<[string, string]> = [
      ['bad symbol', '{ comparePrices(symbol: "$$$") { symbol } }'],
      ['empty exchanges', '{ comparePrices(symbol: "BTC", exchanges: []) { symbol } }'],
      ['depth 0', '{ orderbook(exchange: binance, symbol: "BTC", depth: 0) { market } }'],
      ['depth 51', '{ orderbook(exchange: okx, symbol: "BTC", depth: 51) { market } }'],
      ['candle limit 501', '{ hyperliquidCandles(coin: "BTC", limit: 501) { close } }'],
      ['spreadAnalytics bad symbol', '{ spreadAnalytics(symbol: "$$") { venueCount } }'],
      ['spreadAnalytics empty exchanges', '{ spreadAnalytics(symbol: "BTC", exchanges: []) { venueCount } }'],
      ['orderbookAnalytics depth 0', '{ orderbookAnalytics(exchange: binance, symbol: "BTC", depth: 0) { imbalance } }'],
      ['funding rankings limit 0', '{ hyperliquidFundingRankings(limit: 0) { totalMarkets } }'],
      ['funding rankings limit 51', '{ hyperliquidFundingRankings(limit: 51) { totalMarkets } }'],
      ['candle analytics bad interval', '{ hyperliquidCandleAnalytics(coin: "BTC", interval: "7h") { count } }'],
      ['candle analytics limit 501', '{ hyperliquidCandleAnalytics(coin: "BTC", limit: 501) { count } }'],
      ['bad coin', '{ hyperliquidPerps(coins: ["BTC", "not a coin"]) { coin } }'],
      ['empty coins', '{ hyperliquidPerps(coins: []) { coin } }'],
      ['bad address', '{ hyperliquidAccount(address: "0x123") { address } }'],
    ];
    for (const [label, query] of badCases) {
      const body = await gqlRaw<unknown>(url, query);
      const code = body.errors?.[0]?.extensions?.code;
      assert(code === 'BAD_USER_INPUT', `${label}: expected BAD_USER_INPUT, got ${JSON.stringify(body.errors)}`);
    }
    const enumBody = await gqlRaw<unknown>(url, '{ orderbook(exchange: bitmex, symbol: "BTC") { market } }');
    assert(enumBody.errors?.length, 'Unknown exchange enum must be rejected');
    pass('validation errors', `${badCases.length}/${badCases.length} BAD_USER_INPUT, unknown exchange enum rejected`);

    // CLI flags
    const help = runCliSync(['--help']);
    const version = runCliSync(['--version']);
    const bogus = runCliSync(['--bogus']);
    const badPort = runCliSync(['--port', 'abc']);
    const missingHost = runCliSync(['--host']);
    assert(help.status === 0 && help.stdout.includes('--port') && help.stdout.includes('--cors'), '--help must exit 0 and list options');
    assert(version.status === 0 && /^\d+\.\d+\.\d+/.test(version.stdout.trim()), '--version must print semver');
    assert(bogus.status === 2 && badPort.status === 2 && missingHost.status === 2, 'Invalid flags must exit 2');
    pass('CLI flags', `--help 0, --version ${version.stdout.trim()}, --bogus/--port abc/--host exit 2`);

    // Importing the CLI module must not start a server
    const importCheck = spawnSync(
      process.execPath,
      ['--input-type=module', '-e', `const m = await import(${JSON.stringify(CLI_PATH)}); console.log(typeof m.runCli);`],
      { encoding: 'utf8', timeout: 10_000 },
    );
    assert(importCheck.status === 0 && importCheck.stdout.trim() === 'function' && !importCheck.stdout.includes('listening'), 'Import must not auto-start');
    pass('realpathSync entrypoint guard', 'import exits 0 without starting a server');

    // CLI server end to end
    pass('CLI server --port 0 --cors', await cliServerCheck());
  } finally {
    await app.close();
  }
}

run()
  .then(() => {
    assert(passed === TOTAL, `Expected ${TOTAL} checks, ran ${passed}`);
    console.log(`ALL ${TOTAL} SMOKE CHECKS PASSED`);
    process.exit(0);
  })
  .catch((err: unknown) => {
    console.error('SMOKE TEST FAILED:', err);
    process.exit(1);
  });
