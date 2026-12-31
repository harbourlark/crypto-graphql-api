import assert from 'node:assert/strict';
import { it } from 'node:test';
import { summariseFundingHistory, fetchHyperliquidFundingHistory } from '../dist/funding-history.js';
import { graphql } from 'graphql';
import { schema } from '../dist/schema.js';

it('summarises Hyperliquid funding history and removes duplicate and out-of-range records', () => {
  const start = Date.UTC(2026, 11, 30, 23);
  const rows = [
    { coin: 'BTC', time: start, fundingRate: '0.0001', premium: '0.0002' },
    { coin: 'BTC', time: start, fundingRate: '0.0001', premium: '0.0002' },
    { coin: 'BTC', time: start + 3_600_000, fundingRate: '-0.0003', premium: '0' },
    { coin: 'BTC', time: start - 1, fundingRate: '1', premium: '0' },
  ];
  const result = summariseFundingHistory('BTC', start, start + 3_600_000, rows);
  assert.equal(result.count, 2);
  assert.ok(Math.abs(result.cumulativeFundingPercent + 0.02) < 1e-10);
  assert.equal(result.positiveCount, 1);
  assert.equal(result.negativeCount, 1);
  assert.deepEqual(result.daily.map((d) => d.date), ['2026-12-30', '2026-12-31']);
  const empty = summariseFundingHistory('BTC', start, start + 1, []);
  assert.equal(empty.count, 0);
  assert.equal(empty.averageFundingRateHourly, null);
});

it('rejects invalid historical funding windows before making requests', async () => {
  const loader = async () => { throw new Error('Unexpected request'); };
  await assert.rejects(fetchHyperliquidFundingHistory({ days: 91 }, loader), /days/);
  await assert.rejects(fetchHyperliquidFundingHistory({ coins: ['BTC', 'ETH', 'SOL'], days: 90 }, loader), /180 coin-days/);
  await assert.rejects(fetchHyperliquidFundingHistory({ endTime: Date.now() + 100000 }, loader), /endTime/);
  const result = await graphql({
    schema,
    source: '{ hyperliquidFundingHistory(days: 0) { coin } }',
  });
  assert.equal(result.errors?.[0]?.extensions?.code, 'BAD_USER_INPUT');
});
