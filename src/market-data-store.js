import { describeMarketStatus } from './market-status.js';

const isPositiveInteger = (value) => Number.isSafeInteger(value) && value > 0;
const isTimestamp = (value) => {
  if (value instanceof Date) return Number.isFinite(value.getTime());
  if (typeof value === 'number') return Number.isFinite(new Date(value).getTime());
  return typeof value === 'string' && value.trim() !== '' && Number.isFinite(Date.parse(value));
};

function validateQuoteUpdate(quote) {
  if (!quote || typeof quote !== 'object' || typeof quote.symbol !== 'string' || !quote.symbol.trim()
    || !isPositiveInteger(quote.priceCents)
    || (quote.previousCloseCents !== undefined && !isPositiveInteger(quote.previousCloseCents))) {
    throw new TypeError('行情更新必須包含股票代號與有效的正整數價格（新台幣分）。');
  }
}

export function createMarketDataStore({ quotes = [], status = { mode: 'demo', source: '本機固定示意資料' } } = {}) {
  if (!Array.isArray(quotes)) throw new TypeError('初始行情必須是陣列。');

  let quoteMap = new Map(quotes.map((quote) => [quote.symbol, Object.freeze({ ...quote })]));
  let marketStatus = Object.freeze({ ...status });
  const listeners = new Set();

  const emit = () => {
    const snapshot = Object.freeze({ quotes: getQuotes(), status: marketStatus });
    for (const listener of listeners) listener(snapshot);
  };

  function getQuotes() {
    return [...quoteMap.values()];
  }

  return Object.freeze({
    getQuotes,
    getQuote(symbol) {
      return quoteMap.get(symbol);
    },
    getStatus(now = Date.now()) {
      return describeMarketStatus({ ...marketStatus, now });
    },
    subscribe(listener) {
      if (typeof listener !== 'function') throw new TypeError('行情訂閱者必須是函式。');
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    updateSnapshot(snapshot) {
      if (!snapshot || !Array.isArray(snapshot.quotes) || snapshot.quotes.length === 0) {
        throw new TypeError('行情快照必須包含至少一筆股票報價。');
      }
      if (!['live', 'delayed'].includes(snapshot.mode) || typeof snapshot.source !== 'string' || !snapshot.source.trim()
        || !isTimestamp(snapshot.sourceTimestamp) || !isTimestamp(snapshot.receivedTimestamp)
        || !Number.isFinite(snapshot.staleAfterMs) || snapshot.staleAfterMs <= 0) {
        throw new TypeError('行情快照缺少有效的來源、資料時間、接收時間或逾時門檻。');
      }

      const nextQuotes = new Map(quoteMap);
      const seen = new Set();
      for (const update of snapshot.quotes) {
        validateQuoteUpdate(update);
        if (seen.has(update.symbol)) throw new TypeError(`行情快照重複包含 ${update.symbol}。`);
        seen.add(update.symbol);
        const previous = nextQuotes.get(update.symbol);
        if (!previous) throw new TypeError(`行情快照包含未知股票 ${update.symbol}。`);
        nextQuotes.set(update.symbol, Object.freeze({
          ...previous,
          ...update,
          previousCloseCents: update.previousCloseCents ?? previous.previousCloseCents,
        }));
      }

      quoteMap = nextQuotes;
      marketStatus = Object.freeze({
        mode: snapshot.mode,
        source: snapshot.source,
        sourceTimestamp: snapshot.sourceTimestamp,
        receivedTimestamp: snapshot.receivedTimestamp,
        staleAfterMs: snapshot.staleAfterMs,
      });
      emit();
      return true;
    },
    markUnavailable() {
      marketStatus = Object.freeze({
        mode: 'unavailable',
        source: marketStatus.source ?? '',
        receivedTimestamp: marketStatus.receivedTimestamp ?? null,
      });
      emit();
    },
  });
}
