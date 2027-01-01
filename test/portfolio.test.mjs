import assert from 'node:assert/strict';
import { it } from 'node:test';
import { graphql } from 'graphql';
import { fetchHyperliquidPortfolio, buildSpotPrices } from '../dist/portfolio.js';
import { schema } from '../dist/schema.js';

const address = '0xdfc24b077bc1425ad1dea75bcb6f8158e10df303';

function fixture(overrides = {}) {
  const calls = [];
  const position = {
    coin: 'BTC', szi: '-2', entryPx: '100', liquidationPx: '125',
    positionValue: '200', unrealizedPnl: '0', marginUsed: '20',
    leverage: { type: 'cross', value: 10 },
    cumFunding: { sinceOpen: '1', allTime: '1', sinceChange: '1' },
    returnOnEquity: '0',
  };
  const child = {
    oid: 647138973148, coin: 'BTC', side: 'A', orderType: 'Take Profit Market',
    limitPx: '80', sz: '2', origSz: '2', reduceOnly: true, isTrigger: true,
    isPositionTpsl: false, triggerPx: '80', triggerCondition: 'Price below 80',
    timestamp: Date.UTC(2027, 0, 1),
  };
  const client = {
    getPerpDexs: async () => [null, { name: 'xyz' }],
    getUserAbstraction: async () => 'disabled',
    getSpotBalances: async () => ({
      balances: [
        { coin: 'USDC', token: 0, total: '100', hold: '20', entryNtl: '0' },
        { coin: 'ALT', token: 2, total: '3', hold: '0', entryNtl: '5' },
        { coin: 'UNKNOWN', token: 3, total: '0', hold: '0', entryNtl: '0' },
      ],
    }),
    getSpotAssetContexts: async () => [
      {
        tokens: [
          { index: 0, name: 'USDC' }, { index: 1, name: 'HYPE' },
          { index: 2, name: 'ALT' }, { index: 3, name: 'UNKNOWN' },
        ],
        universe: [
          { name: '@2', tokens: [2, 1] },
          { name: '@1', tokens: [1, 0] },
        ],
      },
      [
        { coin: '@1', midPx: '10', markPx: '11' },
        { coin: '@2', midPx: null, markPx: '2' },
      ],
    ],
    getPerpAccountSummary: async ({ dex }) => ({
      marginSummary: { accountValue: dex ? '50' : '300', totalMarginUsed: dex ? '0' : '20' },
      crossMaintenanceMarginUsed: '5',
      withdrawable: '40',
      time: Date.UTC(2027, 0, 1),
      assetPositions: dex ? [] : [{ type: 'oneWay', position }],
    }),
    getAllPerpMetadata: async () => {
      calls.push('metadata');
      return [{ collateralToken: 0, universe: [] }, { collateralToken: 1, universe: [] }];
    },
    getPerpAssetContexts: async () => [
      { collateralToken: 0, universe: [{ name: 'BTC' }] },
      [{ markPx: '100' }],
    ],
    getFrontendOpenOrders: async ({ dex }) => {
      calls.push('orders:' + (dex ?? 'default'));
      return dex ? [] : [{ ...child, oid: 647138973147, isTrigger: false, children: [child] }, child];
    },
    ...overrides,
  };
  return { client, calls };
}

it('combines Spot, default and HIP-3 accounts and values different collateral tokens', async () => {
  const { client, calls } = fixture();
  const result = await fetchHyperliquidPortfolio(
    { address, hip3Dexs: ['XYZ', 'xyz'], includeOpenOrders: true }, client,
  );
  assert.equal(result.complete, true);
  assert.equal(result.spot.balances[0].coin, 'USDC');
  assert.equal(result.spot.balances[0].available, 80);
  assert.equal(result.spot.balances[1].valueUsdc, 60);
  assert.equal(result.spot.balances[1].priceSource, 'ROUTED');
  assert.equal(result.spot.pricedValueUsdc, 160);
  assert.deepEqual(result.perpetuals.map((p) => p.dex), [null, 'xyz']);
  const main = result.perpetuals[0];
  assert.equal(main.account.positions[0].distanceToLiquidationPercent, 25);
  assert.equal(main.account.netExposure, -200);
  assert.equal(result.perpetuals[1].account.collateral, 'HYPE');
  assert.equal(result.perpetuals[1].account.accountValueUsdc, 500);
  assert.equal(main.openOrders.length, 2);
  const nested = main.openOrders.find((o) => o.orderId === '647138973148');
  assert.equal(nested.parentOrderId, '647138973147');
  assert.equal(main.openOrders.find((o) => o.orderId === '647138973147').triggerPrice, null);
  assert.deepEqual(calls.sort(), ['metadata', 'orders:default', 'orders:xyz']);
  assert.equal(result.estimatedTotalValueUsdc, null);

  const all = await fetchHyperliquidPortfolio({ address }, fixture().client);
  assert.equal(all.estimatedTotalValueUsdc, 960);
  assert.equal(all.perpetuals[0].openOrders, null);
});

it('keeps shared collateral separate and returns partial portfolios after upstream failures', async () => {
  const unified = await fetchHyperliquidPortfolio(
    { address }, fixture({ getUserAbstraction: async () => 'unifiedAccount' }).client,
  );
  assert.equal(unified.sharedCollateral, true);
  assert.equal(unified.estimatedTotalValueUsdc, null);
  assert.equal(unified.warnings.length, 1);

  const { client } = fixture();
  const original = client.getPerpAccountSummary;
  client.getPerpAccountSummary = async (params) => {
    if (params.dex === 'xyz') throw new Error('DEX unavailable');
    return original(params);
  };
  const partial = await fetchHyperliquidPortfolio({ address }, client);
  assert.equal(partial.complete, false);
  assert.equal(partial.perpetuals[0].account.accountValue, 300);
  assert.equal(partial.perpetuals[1].account, null);
  assert.deepEqual(partial.errors, [{ section: 'perpetual:xyz', message: 'DEX unavailable' }]);
  assert.equal(partial.estimatedTotalValueUsdc, null);
});

it('validates portfolio arguments and supports a default-only portfolio', async () => {
  const { client } = fixture({
    getPerpDexs: async () => { throw new Error('Should not discover DEXs'); },
  });
  const onlyDefault = await fetchHyperliquidPortfolio({ address, hip3Dexs: [] }, client);
  assert.equal(onlyDefault.complete, true);
  assert.equal(onlyDefault.perpetuals.length, 1);
  await assert.rejects(
    fetchHyperliquidPortfolio({ address, hip3Dexs: ['missing'] }, fixture().client),
    /Unknown Hyperliquid HIP-3 DEX/,
  );
  const invalid = await graphql({
    schema,
    source: '{ hyperliquidPortfolio(address: "invalid") { address } }',
  });
  assert.equal(invalid.errors?.[0]?.extensions?.code, 'BAD_USER_INPUT');
  assert.equal(buildSpotPrices([{ tokens: [], universe: [] }, []]).size, 0);
});
