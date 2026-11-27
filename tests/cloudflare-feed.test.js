import test from 'node:test';
import assert from 'node:assert/strict';
import { MarketFeed } from '../backend/cloudflare/worker.js';

const originalWebSocket = globalThis.WebSocket;
test.afterEach(() => {
  if (originalWebSocket === undefined) delete globalThis.WebSocket;
  else globalThis.WebSocket = originalWebSocket;
  FakeWebSocket.instances = [];
});

class FakeWebSocket {
  static OPEN = 1;
  static CLOSING = 2;
  static instances = [];

  constructor(url) {
    this.url = url;
    this.readyState = FakeWebSocket.OPEN;
    this.listeners = new Map();
    this.sent = [];
    FakeWebSocket.instances.push(this);
  }

  addEventListener(name, listener) {
    const entries = this.listeners.get(name) ?? [];
    entries.push(listener);
    this.listeners.set(name, entries);
  }

  emit(name, event = {}) {
    for (const listener of this.listeners.get(name) ?? []) listener(event);
  }

  send(message) { this.sent.push(message); }

  close() {
    this.readyState = 3;
    this.emit('close');
  }
}

function makeFeed() {
  const messages = [];
  const client = { readyState: FakeWebSocket.OPEN, send: (message) => messages.push(JSON.parse(message)) };
  const alarms = [];
  const state = {
    getWebSockets: () => [client],
    storage: {
      setAlarm: async (at) => alarms.push(at),
      deleteAlarm: async () => {},
    },
  };
  const feed = new MarketFeed(state, { FUGLE_API_KEY: 'test-key', MARKET_STALE_AFTER_MS: '30000' });
  return { feed, messages, alarms };
}

test('feed authenticates once and subscribes the fixed six-stock aggregate list', () => {
  FakeWebSocket.instances = [];
  globalThis.WebSocket = FakeWebSocket;
  const { feed } = makeFeed();
  feed.connectUpstream();

  const upstream = FakeWebSocket.instances[0];
  assert.equal(upstream.url, 'wss://api.fugle.tw/marketdata/v1.0/stock/streaming');
  upstream.emit('open');
  assert.deepEqual(JSON.parse(upstream.sent[0]), { event: 'auth', data: { apikey: 'test-key' } });

  upstream.emit('message', { data: JSON.stringify({ event: 'authenticated' }) });
  const subscriptions = upstream.sent.slice(1).map((message) => JSON.parse(message));
  assert.deepEqual(subscriptions.map((message) => message.data.symbol), ['2330', '2317', '2603', '2454', '2881', '1301']);
  assert.ok(subscriptions.every((message) => message.event === 'subscribe' && message.data.channel === 'aggregates'));

});

test('feed converts aggregate events and retries upstream errors with backoff', async () => {
  FakeWebSocket.instances = [];
  globalThis.WebSocket = FakeWebSocket;
  const { feed, messages, alarms } = makeFeed();
  feed.connectUpstream();
  const upstream = FakeWebSocket.instances[0];
  upstream.emit('open');
  upstream.emit('message', { data: JSON.stringify({ event: 'authenticated' }) });
  const lastUpdated = Date.now() * 1_000;
  upstream.emit('message', { data: JSON.stringify({
    event: 'data',
    channel: 'aggregates',
    data: { symbol: '2330', lastPrice: 1_234.5, previousClose: 1_220, lastUpdated },
  }) });

  const quoteMessage = messages.find((message) => message.type === 'quote');
  assert.equal(quoteMessage.data.quotes[0].priceCents, 123_450);
  assert.equal(quoteMessage.data.mode, 'live');

  upstream.emit('message', { data: JSON.stringify({ event: 'error', code: 1011 }) });
  assert.equal(messages.at(-1).mode, 'unavailable');
  await Promise.resolve();
  assert.equal(alarms.length, 1);
  assert.ok(alarms[0] > Date.now());

  await feed.alarm();
  assert.equal(FakeWebSocket.instances.length, 2);
});
