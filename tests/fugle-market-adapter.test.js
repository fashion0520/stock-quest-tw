import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeFugleAggregate } from '../src/fugle-market-adapter.js';

test('Fugle aggregate payload becomes a provider-neutral quote snapshot', () => {
  const result = normalizeFugleAggregate({
    event: 'data',
    data: {
      symbol: '2330',
      lastPrice: 1_234.5,
      previousClose: 1_220,
      lastUpdated: 1_785_000_000_123_456,
    },
  }, { receivedTimestamp: 1_785_000_000_124, staleAfterMs: 3_000 });

  assert.deepEqual(result, {
    mode: 'live',
    source: 'Fugle',
    sourceTimestamp: 1_785_000_000_123,
    receivedTimestamp: 1_785_000_000_124,
    staleAfterMs: 3_000,
    quotes: [{ symbol: '2330', priceCents: 123_450, isTrial: false, previousCloseCents: 122_000 }],
  });
});

test('Fugle test-auction prices keep an explicit trial marker', () => {
  const result = normalizeFugleAggregate({
    symbol: '2330', lastPrice: 1_230, lastUpdated: 1_785_000_000_123_456, isTrial: true,
  }, { receivedTimestamp: 1_785_000_000_124, staleAfterMs: 3_000 });
  assert.equal(result.source, 'Fugle · 試撮');
  assert.equal(result.quotes[0].isTrial, true);
});

test('invalid provider payload, timestamps, and freshness policy are rejected', () => {
  assert.throws(() => normalizeFugleAggregate('{bad json', { receivedTimestamp: 1, staleAfterMs: 10 }), /有效 JSON/);
  assert.throws(() => normalizeFugleAggregate({ symbol: '2330', lastPrice: 12 }, { receivedTimestamp: 1, staleAfterMs: 10 }), /來源資料時間/);
  assert.throws(() => normalizeFugleAggregate({ symbol: '2330', lastPrice: 12, lastUpdated: 1_785_000_000_123_456 }, { receivedTimestamp: 1, staleAfterMs: 0 }), /過期門檻/);
});
