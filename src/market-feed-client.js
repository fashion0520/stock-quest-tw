const MAX_RETRY_MS = 60_000;

export function connectMarketFeed(url, {
  onSnapshot,
  onUnavailable,
  WebSocketImpl = globalThis.WebSocket,
  setTimer = globalThis.setTimeout,
  clearTimer = globalThis.clearTimeout,
} = {}) {
  if (typeof url !== 'string' || !url.startsWith('wss://')) throw new TypeError('行情服務網址必須使用安全 WebSocket。');
  if (typeof onSnapshot !== 'function' || typeof onUnavailable !== 'function') {
    throw new TypeError('行情連線需要資料更新與中斷處理函式。');
  }
  if (typeof WebSocketImpl !== 'function') throw new TypeError('這個環境不支援 WebSocket。');

  let socket = null;
  let retryTimer = null;
  let retryCount = 0;
  let stopped = false;

  const scheduleReconnect = () => {
    if (stopped || retryTimer !== null) return;
    onUnavailable();
    retryTimer = setTimer(() => {
      retryTimer = null;
      open();
    }, Math.min(1_000 * (2 ** retryCount++), MAX_RETRY_MS));
  };

  const open = () => {
    if (stopped) return;
    try {
      socket = new WebSocketImpl(url);
    } catch {
      scheduleReconnect();
      return;
    }
    socket.addEventListener('message', (event) => {
      let message;
      try { message = JSON.parse(String(event.data)); } catch { return; }
      if (message.type === 'quote' && message.data) {
        retryCount = 0;
        onSnapshot(message.data);
      }
      if (message.type === 'status' && message.mode === 'unavailable') onUnavailable();
    });
    socket.addEventListener('close', scheduleReconnect);
    socket.addEventListener('error', () => socket.close());
  };

  open();
  return () => {
    stopped = true;
    if (retryTimer !== null) clearTimer(retryTimer);
    retryTimer = null;
    socket?.close();
    socket = null;
  };
}
