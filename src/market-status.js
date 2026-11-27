const parseTimestamp = (value) => {
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : null;
  if (typeof value === 'number') return Number.isFinite(new Date(value).getTime()) ? value : null;
  if (typeof value !== 'string' || value.trim() === '') return null;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : null;
};

const formatTimestamp = (timestamp) => new Intl.DateTimeFormat('zh-TW', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
}).format(new Date(timestamp));

const unknownStatus = (source = '') => ({
  kind: 'unknown',
  label: '行情時間未確認',
  detail: '目前無法確認資料時間，請勿將此報價視為最新行情。',
  source,
  sourceTimestamp: null,
});

export function describeMarketStatus({
  mode = 'demo',
  source = '',
  sourceTimestamp = null,
  receivedTimestamp = null,
  staleAfterMs = 0,
  maxFutureSkewMs = 60_000,
  now = Date.now(),
} = {}) {
  if (mode === 'demo') {
    return {
      kind: 'demo',
      label: '示意行情',
      detail: '固定示意資料，非即時行情。',
      source: source || '本機示意資料',
      sourceTimestamp: null,
    };
  }

  const quoteTime = parseTimestamp(sourceTimestamp);
  const receivedAt = parseTimestamp(receivedTimestamp);
  if (mode === 'unavailable') {
    return {
      kind: 'error',
      label: '行情服務中斷',
      detail: receivedAt === null ? '暫時無法取得最新報價。' : `暫時無法取得最新報價；最後收到資料 ${formatTimestamp(receivedAt)}。`,
      source,
      sourceTimestamp: quoteTime,
    };
  }

  if (!['live', 'delayed'].includes(mode)) return unknownStatus(source);

  const freshnessWindow = Number.isFinite(staleAfterMs) && staleAfterMs > 0 ? staleAfterMs : 0;
  const futureSkewWindow = Number.isFinite(maxFutureSkewMs) && maxFutureSkewMs >= 0 ? maxFutureSkewMs : 0;
  if (quoteTime === null || !Number.isFinite(now) || (freshnessWindow > 0 && receivedAt === null)
    || quoteTime > now + futureSkewWindow
    || (receivedAt !== null && receivedAt > now + futureSkewWindow)) {
    return unknownStatus(source);
  }

  if (freshnessWindow > 0 && now - receivedAt > freshnessWindow) {
    return {
      kind: 'stale',
      label: '行情更新中斷',
      detail: `最後收到資料 ${formatTimestamp(receivedAt)}；畫面報價可能已過期。`,
      source,
      sourceTimestamp: quoteTime,
    };
  }

  return {
    kind: mode,
    label: mode === 'live' ? '即時行情' : '延遲行情',
    detail: `${mode === 'delayed' ? '延遲資料時間' : '資料時間'} ${formatTimestamp(quoteTime)}${source ? ` · 來源 ${source}` : ''}`,
    source,
    sourceTimestamp: quoteTime,
  };
}
