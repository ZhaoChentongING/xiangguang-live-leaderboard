import assert from 'node:assert/strict';
import test from 'node:test';
import { compareWithFocus } from '../comparison.js';
import { toPublicRows } from '../data-source.mjs';

const contribution = value => ({ value, complete: true, updatedAt: '2026-12-02T00:00:00Z' });

test('compares only higher official ranks and keeps negative contribution differences', () => {
  const result = compareWithFocus([
    { rank: 1, officialScore: null, contribution: contribution(100.12) },
    { rank: 2, officialScore: null, contribution: contribution(89.98) },
    { rank: 3, isFocus: true, officialScore: null, contribution: contribution(90.03) },
    { rank: 4, officialScore: null, contribution: contribution(1_000) },
  ]);
  assert.deepEqual(result.comparisons.map(item => item.row.rank), [1, 2]);
  assert.deepEqual(result.comparisons.map(item => item.difference), [10.09, -0.05]);
});

test('never subtracts an official score from a contribution total', () => {
  const result = compareWithFocus([
    { rank: 1, officialScore: 100, contribution: contribution(102.5) },
    { rank: 2, isFocus: true, officialScore: null, contribution: contribution(90) },
  ]);
  assert.equal(result.comparisons[0].basis, 'contribution');
  assert.equal(result.comparisons[0].difference, 12.5);
});

test('missing comparison inputs stay unknown and incomplete totals are flagged', () => {
  const result = compareWithFocus([
    { rank: 1, officialScore: null, contribution: null },
    { rank: 2, officialScore: null, contribution: { value: 95, complete: false } },
    { rank: 3, isFocus: true, officialScore: null, contribution: contribution(90) },
  ]);
  assert.equal(result.comparisons[0].difference, null);
  assert.equal(result.comparisons[1].difference, 5);
  assert.equal(result.comparisons[1].incomplete, true);
});

test('uses official scores when both are available, including zero', () => {
  const result = compareWithFocus([
    { rank: 1, officialScore: 0.15 },
    { rank: 2, isFocus: true, officialScore: 0 },
  ]);
  assert.equal(result.comparisons[0].basis, 'official');
  assert.equal(result.comparisons[0].difference, 0.15);
});

test('handles first place and a focus account outside the top 20', () => {
  assert.equal(compareWithFocus([{ rank: 1, isFocus: true }]).comparisons.length, 0);
  assert.equal(compareWithFocus([{ rank: 1, name: '尹妹' }]).target, null);
});

test('identifies the focus account by ID after renaming and limits output to top 20', () => {
  const rows = toPublicRows([
    { rank: 1, member: '123', name: '尹妹' },
    { rank: 2, member: '4116213147109048', name: '新的昵称' },
    { rank: 21, member: '456', name: '榜外' },
  ], {});
  assert.equal(rows.length, 2);
  assert.equal(rows[0].isFocus, false);
  assert.equal(rows[1].isFocus, true);
});
