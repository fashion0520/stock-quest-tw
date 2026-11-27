import test from 'node:test';
import assert from 'node:assert/strict';
import { QUOTES, MARKET_DATA_STATUS } from '../src/market-data.js';
import { createMarketDataStore } from '../src/market-data-store.js';

const sourceTimestamp = Date.UTC(2026, 0, 2, 3, 4, 5);

test('market snapshots update quote list and freshness state for subscribed views', () => {
  const store = createMarketDataStore({ quotes: QUOTES, status: MARKET_DATA_STATUS });
  let emitted;
  const unsubscribe = store.subscribe((snapshot) => { emitted = snapshot; });

  store.updateSnapshot({
    mode: 'live',
    source: '測試行情來源',
    sourceTimestamp,
    receivedTimestamp: sourceTimestamp + 200,
    staleAfterMs: 5_000,
    quotes: [{ symbol: '2330', priceCents: 123_400 }],
  });

  assert.equal(store.getQuote('2330').priceCents, 123_400);
  assert.equal(store.getQuote('2330').previousCloseCents, 107_000);
  assert.equal(store.getQuote('2317').priceCents, 17_850);
  assert.equal(store.getStatus(sourceTimestamp + 1_000).kind, 'live');
  assert.equal(emitted.quotes.length, QUOTES.length);
  assert.equal(emitted.status.source, '測試行情來源');
  unsubscribe();
});

test('stale streams and unavailable sources never keep a live label', () => {
  const store = createMarketDataStore({ quotes: QUOTES });
  store.updateSnapshot({
    mode: 'live', source: '測試行情來源', sourceTimestamp,
    receivedTimestamp: sourceTimestamp, staleAfterMs: 1_000,
    quotes: [{ symbol: '2330', priceCents: 123_400 }],
  });
  assert.equal(store.getStatus(sourceTimestamp + 1_001).kind, 'stale');

  store.markUnavailable();
  const unavailable = store.getStatus(sourceTimestamp + 2_000);
  assert.equal(unavailable.kind, 'error');
  assert.match(unavailable.detail, /最後收到資料/);
  const lastReceivedLabel = new Intl.DateTimeFormat('zh-TW', {
    month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).format(new Date(sourceTimestamp));
  assert.ok(unavailable.detail.includes(lastReceivedLabel));
});

test('invalid snapshot is rejected atomically without changing quotes or status', () => {
  const store = createMarketDataStore({ quotes: QUOTES });
  assert.throws(() => store.updateSnapshot({
    mode: 'live', source: '測試行情來源', sourceTimestamp,
    receivedTimestamp: sourceTimestamp, staleAfterMs: 1_000,
    quotes: [
      { symbol: '2330', priceCents: 123_400 },
      { symbol: '2317', priceCents: -1 },
    ],
  }), /有效的正整數價格/);
  assert.equal(store.getQuote('2330').priceCents, 108_500);
  assert.equal(store.getStatus().kind, 'demo');
});
