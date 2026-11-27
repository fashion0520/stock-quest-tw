import test from 'node:test';
import assert from 'node:assert/strict';
import { renderMarketStatus } from '../src/market-status-view.js';

function makeContainer() {
  const values = new Map();
  return {
    className: '',
    label: { textContent: '' },
    detail: { textContent: '' },
    querySelector(selector) { return selector.endsWith('label') ? this.label : this.detail; },
    setAttribute(name, value) { values.set(name, value); },
    getAttribute(name) { return values.get(name); },
  };
}

test('market status view renders injectable provider state as inert text', () => {
  const container = makeContainer();
  const source = '<行情來源>';
  const result = renderMarketStatus(container, {
    mode: 'live', source, sourceTimestamp: Date.UTC(2026, 0, 2, 3, 4, 5),
  });

  assert.equal(result.kind, 'live');
  assert.equal(container.className, 'market-status status-live');
  assert.equal(container.label.textContent, '即時行情');
  assert.match(container.detail.textContent, /<行情來源>/);
  assert.equal(container.getAttribute('aria-label'), `${result.label}。${result.detail}`);
  assert.equal(renderMarketStatus(null, { mode: 'demo' }), null);
});
