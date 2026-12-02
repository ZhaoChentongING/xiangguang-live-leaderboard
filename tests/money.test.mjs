import assert from 'node:assert/strict';
import test from 'node:test';
import { toCny, formatRmb } from '../money.js';

test('converts activity scores into nominal CNY, preserving cents', () => {
  assert.equal(toCny(1), 10);
  assert.equal(toCny(0.01), 0.1);
  assert.equal(toCny(95524.15), 955241.5);
  assert.equal(toCny(-0.05), -0.5);
});

test('formats score gaps with their sign and a currency symbol', () => {
  assert.match(formatRmb(5631.07, true), /^\+.*56,310\.70$/);
  assert.match(formatRmb(-0.05, true), /^−.*0\.50$/);
  assert.doesNotMatch(formatRmb(0, true), /^[+−]/);
});

test('unknown scores never become zero currency', () => {
  for (const missing of [null, undefined, NaN, Infinity, '100']) {
    assert.equal(toCny(missing), null);
    assert.equal(formatRmb(missing), '—');
  }
});
