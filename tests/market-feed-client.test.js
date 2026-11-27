import test from 'node:test';
import assert from 'node:assert/strict';
import { connectMarketFeed } from '../src/market-feed-client.js';

class FakeWebSocket {
  static instances = [];

  constructor(url) {
    this.url = url;
    this.listeners = new Map();
    this.closed = false;
    FakeWebSocket.instances.push(this);
  }

  addEventListener(name, listener) {
    const listeners = this.listeners.get(name) ?? [];
    listeners.push(listener);
    this.listeners.set(name, listeners);
  }

  emit(name, event = {}) {
    for (const listener of this.listeners.get(name) ?? []) listener(event);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.emit('close');
  }
}

test('market feed client forwards snapshots and marks provider interruptions', () => {
  FakeWebSocket.instances = [];
  const timers = [];
  const snapshots = [];
  let unavailable = 0;
  const stop = connectMarketFeed('wss://market.example/stream', {
    WebSocketImpl: FakeWebSocket,
    setTimer: (callback, delay) => { timers.push({ callback, delay }); return timers.length; },
    clearTimer: () => {},
    onSnapshot: (snapshot) => snapshots.push(snapshot),
    onUnavailable: () => { unavailable += 1; },
  });

  const socket = FakeWebSocket.instances[0];
  socket.emit('message', { data: JSON.stringify({ type: 'quote', data: { mode: 'live', quotes: [] } }) });
  socket.emit('message', { data: JSON.stringify({ type: 'status', mode: 'unavailable' }) });
  socket.close();

  assert.equal(snapshots.length, 1);
  assert.equal(unavailable, 2);
  assert.equal(timers[0].delay, 1_000);
  timers[0].callback();
  assert.equal(FakeWebSocket.instances.length, 2);
  stop();
  assert.equal(FakeWebSocket.instances[1].closed, true);
});

test('market feed client rejects insecure URLs and missing callbacks', () => {
  assert.throws(() => connectMarketFeed('ws://market.example/stream', { onSnapshot() {}, onUnavailable() {}, WebSocketImpl: FakeWebSocket }), /安全 WebSocket/);
  assert.throws(() => connectMarketFeed('wss://market.example/stream', { WebSocketImpl: FakeWebSocket }), /更新與中斷/);
});
