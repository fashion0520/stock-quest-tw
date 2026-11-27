function normalizeProviderTime(value) {
  if (!Number.isSafeInteger(value) || value <= 0) return null;
  // Fugle WebSocket aggregate timestamps are Unix microseconds.
  const timestamp = Math.floor(value / 1_000);
  return Number.isFinite(new Date(timestamp).getTime()) ? timestamp : null;
}

function toCents(value, field) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new TypeError(`Fugle 行情缺少有效的 ${field}。`);
  }
  const cents = Math.round(value * 100);
  if (!Number.isSafeInteger(cents) || cents <= 0) throw new TypeError(`Fugle 行情的 ${field} 超出可用範圍。`);
  return cents;
}

export function normalizeFugleAggregate(payload, {
  receivedTimestamp = Date.now(),
  staleAfterMs,
} = {}) {
  let message = payload;
  if (typeof payload === 'string') {
    try {
      message = JSON.parse(payload);
    } catch {
      throw new TypeError('Fugle 行情訊息不是有效 JSON。');
    }
  }
  const data = message?.event === 'data' ? message.data : message;
  if (!data || typeof data.symbol !== 'string' || !data.symbol.trim()) {
    throw new TypeError('Fugle 行情訊息缺少股票代號。');
  }

  const sourceTimestamp = normalizeProviderTime(data.lastUpdated ?? data.lastTrade?.time ?? data.closeTime);
  if (!sourceTimestamp) throw new TypeError('Fugle 行情訊息缺少有效的來源資料時間。');
  if (!Number.isFinite(receivedTimestamp) || !Number.isFinite(staleAfterMs) || staleAfterMs <= 0) {
    throw new TypeError('請提供有效的接收時間和供應商過期門檻。');
  }

  const price = data.lastPrice ?? data.closePrice ?? data.previousClose;
  const quote = {
    symbol: data.symbol,
    priceCents: toCents(price, '最新價格'),
    isTrial: data.isTrial === true,
  };
  if (typeof data.previousClose === 'number' && data.previousClose > 0) {
    quote.previousCloseCents = toCents(data.previousClose, '前收價格');
  }

  return {
    mode: 'live',
    source: `Fugle${data.isTrial === true ? ' · 試撮' : ''}`,
    sourceTimestamp,
    receivedTimestamp,
    staleAfterMs,
    quotes: [quote],
  };
}
