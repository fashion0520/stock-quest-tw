import { createInitialPortfolio, PORTFOLIO_SCHEMA_VERSION, validatePortfolioState } from './trading-engine.js';

export const PORTFOLIO_STORAGE_KEY = 'stock-quest.portfolio.v1';

function getBrowserStorage() {
  try {
    return typeof globalThis.localStorage === 'undefined' ? null : globalThis.localStorage;
  } catch {
    return null;
  }
}

export function loadPortfolio(storage = getBrowserStorage()) {
  if (!storage) return { portfolio: createInitialPortfolio(), status: 'unavailable' };
  let raw;
  try {
    raw = storage.getItem(PORTFOLIO_STORAGE_KEY);
  } catch {
    return { portfolio: createInitialPortfolio(), status: 'unavailable' };
  }
  if (raw === null) return { portfolio: createInitialPortfolio(), status: 'fresh' };
  try {
    let portfolio = JSON.parse(raw);
    if ((portfolio?.schemaVersion === 1 || portfolio?.schemaVersion === 2) && Array.isArray(portfolio.holdings) && Array.isArray(portfolio.trades)) {
      portfolio = {
        ...portfolio,
        schemaVersion: PORTFOLIO_SCHEMA_VERSION,
        watchlist: portfolio.watchlist ?? ['2330', '2317', '2603'],
        learning: portfolio.learning ?? { xp: 0, completedTaskIds: [] },
      };
      validatePortfolioState(portfolio);
      try {
        storage.setItem(PORTFOLIO_STORAGE_KEY, JSON.stringify(portfolio));
        return { portfolio, status: 'migrated' };
      } catch {
        return { portfolio, status: 'migrated-unsaved' };
      }
    }
    validatePortfolioState(portfolio);
    return { portfolio, status: 'loaded' };
  } catch {
    return { portfolio: createInitialPortfolio(), status: 'recovered' };
  }
}

export function savePortfolio(portfolio, storage = getBrowserStorage()) {
  validatePortfolioState(portfolio);
  if (!storage) return false;
  try {
    storage.setItem(PORTFOLIO_STORAGE_KEY, JSON.stringify(portfolio));
    return true;
  } catch {
    return false;
  }
}

export function exportPortfolio(portfolio) {
  validatePortfolioState(portfolio);
  return JSON.stringify({
    format: 'stock-quest-portfolio',
    formatVersion: 1,
    exportedAt: new Date().toISOString(),
    portfolio,
  }, null, 2);
}

export function importPortfolio(raw, storage = getBrowserStorage()) {
  if (typeof raw !== 'string' || raw.length > 5_000_000) {
    return { imported: false, reason: '檔案內容無效或超過 5 MB。' };
  }
  try {
    const backup = JSON.parse(raw);
    if (!backup || backup.format !== 'stock-quest-portfolio' || backup.formatVersion !== 1) {
      return { imported: false, reason: '這不是支援的股市練功房備份檔。' };
    }
    validatePortfolioState(backup.portfolio);
    if (!storage) return { imported: false, reason: '瀏覽器儲存不可用，無法匯入。' };
    try {
      storage.setItem(PORTFOLIO_STORAGE_KEY, JSON.stringify(backup.portfolio));
      return { imported: true, portfolio: backup.portfolio };
    } catch {
      return { imported: false, reason: '瀏覽器無法保存資料，原帳戶未變更。' };
    }
  } catch {
    return { imported: false, reason: '備份檔格式錯誤或帳戶資料未通過驗證。' };
  }
}

export function resetPortfolio(storage = getBrowserStorage()) {
  const portfolio = createInitialPortfolio();
  return { portfolio, saved: savePortfolio(portfolio, storage) };
}


