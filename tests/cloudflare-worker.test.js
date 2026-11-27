import test from 'node:test';
import assert from 'node:assert/strict';
import { MarketFeed, routeMarketRequest } from '../backend/cloudflare/worker.js';

const baseEnv = {
  ALLOWED_ORIGIN: 'https://fashion0520.github.io',
  PUBLIC_RETRANSMISSION_LICENSE_CONFIRMED: 'false',
  MARKET_STALE_AFTER_MS: '',
};

test('market Worker health endpoint does not expose secrets and defaults disabled', async () => {
  const response = await routeMarketRequest(new Request('https://market.example/health'), {
    ...baseEnv,
    FUGLE_API_KEY: 'must-not-be-returned',
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { service: 'stock-quest-market-feed', configured: false });
});

test('market Worker refuses public stream until authorization is explicitly enabled', async () => {
  let reachedDurableObject = false;
  const request = new Request('https://market.example/stream', {
    headers: { Origin: baseEnv.ALLOWED_ORIGIN, Upgrade: 'websocket' },
  });
  const response = await routeMarketRequest(request, {
    ...baseEnv,
    FUGLE_API_KEY: 'secret',
    MARKET_STALE_AFTER_MS: '30000',
    MARKET_FEED: { idFromName() { return 'singleton'; }, get() { reachedDurableObject = true; } },
  });
  assert.equal(response.status, 503);
  assert.equal(reachedDurableObject, false);
  assert.match((await response.json()).error, /尚未完成授權/);
});

test('market Worker enforces the website origin before accessing the feed', async () => {
  const response = await routeMarketRequest(new Request('https://market.example/stream', {
    headers: { Origin: 'https://untrusted.example', Upgrade: 'websocket' },
  }), { ...baseEnv, PUBLIC_RETRANSMISSION_LICENSE_CONFIRMED: 'true' });
  assert.equal(response.status, 403);
});

test('market Worker requires provider secret and a calibrated freshness threshold', async () => {
  const request = new Request('https://market.example/stream', {
    headers: { Origin: baseEnv.ALLOWED_ORIGIN, Upgrade: 'websocket' },
  });
  const enabledEnv = { ...baseEnv, PUBLIC_RETRANSMISSION_LICENSE_CONFIRMED: 'true' };
  const noKey = await routeMarketRequest(request, { ...enabledEnv, MARKET_STALE_AFTER_MS: '30000' });
  assert.equal(noKey.status, 503);
  assert.match((await noKey.json()).error, /來源尚未設定/);

  const noThreshold = await routeMarketRequest(request, { ...enabledEnv, FUGLE_API_KEY: 'secret' });
  assert.equal(noThreshold.status, 503);
  assert.match((await noThreshold.json()).error, /尚未設定行情逾時門檻/);
});

test('market Durable Object caps concurrent browser connections', async () => {
  const feed = new MarketFeed({ getWebSockets: () => Array.from({ length: 2 }, () => ({})) }, { MARKET_MAX_CLIENTS: '2' });
  const response = await feed.fetch(new Request('https://market.example/stream', {
    headers: { Upgrade: 'websocket' },
  }));
  assert.equal(response.status, 429);
  assert.match((await response.json()).error, /連線人數已滿/);
});
