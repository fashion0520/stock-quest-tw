import { normalizeFugleAggregate } from '../../src/fugle-market-adapter.js';

const FUGLE_WEBSOCKET_URL = 'wss://api.fugle.tw/marketdata/v1.0/stock/streaming';
const SYMBOLS = Object.freeze(['2330', '2317', '2603', '2454', '2881', '1301']);
const DEFAULT_MAX_CLIENTS = 100;
const jsonResponse = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
});

export async function routeMarketRequest(request, env) {
  const url = new URL(request.url);
  if (url.pathname === '/health' && request.method === 'GET') {
    const staleAfterMs = Number(env.MARKET_STALE_AFTER_MS);
    const configured = env.PUBLIC_RETRANSMISSION_LICENSE_CONFIRMED === 'true'
      && Boolean(env.FUGLE_API_KEY)
      && Boolean(env.MARKET_FEED)
      && Boolean(env.ALLOWED_ORIGIN)
      && Number.isFinite(staleAfterMs)
      && staleAfterMs > 0;
    return jsonResponse({ service: 'stock-quest-market-feed', configured });
  }
  if (url.pathname !== '/stream') return jsonResponse({ error: '找不到這個行情服務路徑。' }, 404);
  if (request.method !== 'GET') return jsonResponse({ error: '行情串流只接受 GET。' }, 405);
  if (request.headers.get('Origin') !== env.ALLOWED_ORIGIN) return jsonResponse({ error: '來源網站不在允許清單。' }, 403);
  if (env.PUBLIC_RETRANSMISSION_LICENSE_CONFIRMED !== 'true') {
    return jsonResponse({ error: '公開行情尚未完成授權確認。' }, 503);
  }
  if (!env.FUGLE_API_KEY) return jsonResponse({ error: '行情來源尚未設定。' }, 503);
  const staleAfterMs = Number(env.MARKET_STALE_AFTER_MS);
  if (!Number.isFinite(staleAfterMs) || staleAfterMs <= 0) {
    return jsonResponse({ error: '尚未設定行情逾時門檻。' }, 503);
  }
  if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
    return jsonResponse({ error: '請以 WebSocket 連線。' }, 426);
  }
  if (!env.MARKET_FEED) return jsonResponse({ error: '行情代理服務尚未部署完成。' }, 503);

  const id = env.MARKET_FEED.idFromName('tw-stock-quotes');
  return env.MARKET_FEED.get(id).fetch(request);
}

export default { fetch: routeMarketRequest };

export class MarketFeed {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.upstream = null;
    this.retryCount = 0;
    this.retryScheduled = false;
    this.latestBySymbol = new Map();
  }

  async fetch(request) {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return jsonResponse({ error: '請以 WebSocket 連線。' }, 426);
    }
    const maxClientsValue = Number(this.env.MARKET_MAX_CLIENTS);
    const maxClients = Number.isSafeInteger(maxClientsValue) && maxClientsValue > 0 ? maxClientsValue : DEFAULT_MAX_CLIENTS;
    if (this.state.getWebSockets().length >= maxClients) {
      return jsonResponse({ error: '行情連線人數已滿，請稍後重試。' }, 429);
    }
    const pair = new WebSocketPair();
    this.state.acceptWebSocket(pair[1]);
    this.send(pair[1], { type: 'status', mode: 'unavailable', source: 'Fugle' });
    for (const snapshot of this.latestBySymbol.values()) this.send(pair[1], { type: 'quote', data: snapshot });
    this.connectUpstream();
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  webSocketMessage() {
    // Browser clients cannot select symbols or send provider commands.
  }

  webSocketClose() {
    this.closeIfUnused();
  }

  webSocketError() {
    this.closeIfUnused();
  }

  async alarm() {
    this.retryScheduled = false;
    if (this.state.getWebSockets().length > 0) this.connectUpstream();
  }

  connectUpstream() {
    if (this.upstream && this.upstream.readyState < WebSocket.CLOSING) return;
    this.retryScheduled = false;
    let socket;
    try {
      socket = new WebSocket(FUGLE_WEBSOCKET_URL);
    } catch {
      this.handleDisconnect();
      return;
    }
    this.upstream = socket;
    socket.addEventListener('open', () => {
      socket.send(JSON.stringify({ event: 'auth', data: { apikey: this.env.FUGLE_API_KEY } }));
    });
    socket.addEventListener('message', (event) => this.handleProviderMessage(socket, event.data));
    socket.addEventListener('close', () => this.handleDisconnect(socket));
    socket.addEventListener('error', () => {
      try { socket.close(); } catch { this.handleDisconnect(socket); }
    });
  }

  handleProviderMessage(socket, raw) {
    let message;
    try {
      message = JSON.parse(String(raw));
    } catch {
      this.broadcast({ type: 'status', mode: 'unavailable', source: 'Fugle' });
      return;
    }

    if (message.event === 'authenticated') {
      for (const symbol of SYMBOLS) {
        socket.send(JSON.stringify({ event: 'subscribe', data: { channel: 'aggregates', symbol } }));
      }
      return;
    }
    if (message.event === 'heartbeat') return;
    if (message.event === 'error') {
      this.broadcast({ type: 'status', mode: 'unavailable', source: 'Fugle' });
      try { socket.close(); } catch { this.handleDisconnect(socket); }
      return;
    }
    if (message.event !== 'data' || message.channel !== 'aggregates') return;

    try {
      const snapshot = normalizeFugleAggregate(message, {
        receivedTimestamp: Date.now(),
        staleAfterMs: Number(this.env.MARKET_STALE_AFTER_MS),
      });
      this.retryCount = 0;
      this.latestBySymbol.set(snapshot.quotes[0].symbol, snapshot);
      this.broadcast({ type: 'quote', data: snapshot });
    } catch {
      this.broadcast({ type: 'status', mode: 'unavailable', source: 'Fugle' });
    }
  }

  handleDisconnect(socket = this.upstream) {
    if (socket && this.upstream !== socket) return;
    this.upstream = null;
    this.broadcast({ type: 'status', mode: 'unavailable', source: 'Fugle' });
    this.scheduleRetry();
  }

  scheduleRetry() {
    if (this.retryScheduled || this.state.getWebSockets().length === 0) return;
    this.retryScheduled = true;
    const delayMs = Math.min(1_000 * (2 ** this.retryCount), 60_000);
    this.retryCount = Math.min(this.retryCount + 1, 6);
    this.state.storage.setAlarm(Date.now() + delayMs).catch(() => { this.retryScheduled = false; });
  }

  closeIfUnused() {
    if (this.state.getWebSockets().length > 0) return;
    this.state.storage.deleteAlarm().catch(() => {});
    this.retryScheduled = false;
    if (this.upstream) {
      const socket = this.upstream;
      this.upstream = null;
      try { socket.close(); } catch { /* The upstream is already closed. */ }
    }
  }

  broadcast(message) {
    for (const socket of this.state.getWebSockets()) this.send(socket, message);
  }

  send(socket, message) {
    if (socket.readyState !== WebSocket.OPEN) return;
    try { socket.send(JSON.stringify(message)); } catch { /* A disconnected browser will reconnect. */ }
  }
}
