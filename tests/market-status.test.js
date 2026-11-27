import test from 'node:test';
import assert from 'node:assert/strict';
import { describeMarketStatus } from '../src/market-status.js';

const now = Date.UTC(2026, 0, 2, 3, 4, 5);
const sourceTimestamp = now - 15_000;

test('demo status explicitly identifies fixed non-live sample data', () => {
  assert.deepEqual(describeMarketStatus({ mode: 'demo' }), {
    kind: 'demo',
    label: '示意行情',
    detail: '固定示意資料，非即時行情。',
    source: '本機示意資料',
    sourceTimestamp: null,
  });
});

test('live and delayed states distinguish source timestamp from receipt freshness', () => {
  const live = describeMarketStatus({
    mode: 'live', source: '範例來源', sourceTimestamp, receivedTimestamp: now, staleAfterMs: 60_000, now,
  });
  assert.equal(live.kind, 'live');
  assert.equal(live.label, '即時行情');
  assert.match(live.detail, /來源 範例來源/);

  const delayed = describeMarketStatus({
    mode: 'delayed', source: '範例來源', sourceTimestamp, receivedTimestamp: now, staleAfterMs: 60_000, now,
  });
  assert.equal(delayed.kind, 'delayed');
  assert.equal(delayed.label, '延遲行情');
  assert.match(delayed.detail, /延遲資料時間/);
});

test('received data older than provider freshness window is marked stale', () => {
  const result = describeMarketStatus({
    mode: 'live', sourceTimestamp, receivedTimestamp: now - 60_001, staleAfterMs: 60_000, now,
  });
  assert.equal(result.kind, 'stale');
  assert.equal(result.label, '行情更新中斷');
  assert.match(result.detail, /可能已過期/);
});

test('unavailable and unknown timestamps never claim fresh data', () => {
  const unavailable = describeMarketStatus({ mode: 'unavailable', receivedTimestamp: now - 30_000 });
  assert.equal(unavailable.kind, 'error');
  assert.equal(unavailable.label, '行情服務中斷');

  const unknown = describeMarketStatus({ mode: 'live', sourceTimestamp: 'not-a-date', receivedTimestamp: now, staleAfterMs: 1_000, now });
  assert.equal(unknown.kind, 'unknown');
  assert.equal(unknown.label, '行情時間未確認');

  const outOfRange = describeMarketStatus({ mode: 'live', sourceTimestamp: Number.MAX_VALUE, now });
  assert.equal(outOfRange.kind, 'unknown');

  const futureSourceTime = describeMarketStatus({ mode: 'live', sourceTimestamp: now + 60_001, now });
  assert.equal(futureSourceTime.kind, 'unknown');

  const slightClockSkew = describeMarketStatus({ mode: 'live', sourceTimestamp: now + 5_000, now });
  assert.equal(slightClockSkew.kind, 'live');

  const futureReceiptTime = describeMarketStatus({
    mode: 'live', sourceTimestamp, receivedTimestamp: now + 60_001, staleAfterMs: 60_000, now,
  });
  assert.equal(futureReceiptTime.kind, 'unknown');

  const noReceiptTime = describeMarketStatus({ mode: 'delayed', sourceTimestamp, staleAfterMs: 1_000, now });
  assert.equal(noReceiptTime.kind, 'unknown');
});
