import { describeMarketStatus } from './market-status.js';

export function renderMarketStatus(container, state) {
  if (!container) return null;

  const status = describeMarketStatus(state);
  container.className = `market-status status-${status.kind}`;
  container.querySelector('#market-status-label').textContent = status.label;
  container.querySelector('#market-status-detail').textContent = status.detail;
  container.setAttribute('aria-label', `${status.label}。${status.detail}`);
  return status;
}
