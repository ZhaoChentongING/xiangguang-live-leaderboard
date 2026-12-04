import assert from 'node:assert/strict';
import test from 'node:test';
import { compareWithFocus, referenceOrderingConflicts } from '../comparison.js';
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

test('flags the reported rank 7/8 reference inversion without reordering official ranks', () => {
  const rows = [
    { rank: 7, name: '徐来', officialScore: null, contribution: contribution(83827.66) },
    { rank: 8, name: '六月', officialScore: null, contribution: contribution(97239.95) },
  ];
  assert.deepEqual(referenceOrderingConflicts(rows), [{ higherRank: 7, lowerRank: 8 }]);
  assert.deepEqual(rows.map(row => row.rank), [7, 8]);
});

test('completed public pagination still yields an estimated focus gap', () => {
  const rows = [
    { rank: 1, officialScore: null, contribution: contribution(120) },
    { rank: 2, isFocus: true, officialScore: null, contribution: contribution(100) },
  ];
  const comparison = compareWithFocus(rows).comparisons[0];
  assert.equal(comparison.incomplete, false);
  assert.equal(comparison.estimated, true);
  assert.equal(comparison.difference, 20);
});

test('cached public sums never claim to be verified official totals', () => {
  const rows = toPublicRows([
    { rank: 1, member: '123', officialScore: null },
  ], { '123': { value: 100, count: 2002, complete: true } });
  assert.equal(rows[0].contribution.complete, true);
  assert.equal(rows[0].contribution.totalVerified, false);
  assert.equal(rows[0].contribution.possibleVisibilityLimit, true);
});

test('selects the exact next official rank and computes focus minus next', () => {
  const rows = [
    { rank: 4, officialScore: null, contribution: contribution(100) },
    { rank: 3, name: '六月', officialScore: null, contribution: contribution(163000.23) },
    { rank: 1, officialScore: null, contribution: contribution(360678.67) },
    { rank: 2, isFocus: true, officialScore: null, contribution: contribution(199269.99) },
  ];
  const result = compareWithFocus(rows);
  assert.equal(result.nextComparison.row.rank, 3);
  assert.equal(result.nextComparison.difference, 36269.76);
  assert.equal(result.nextComparison.estimated, true);
  assert.deepEqual(result.comparisons.map(item => item.row.rank), [1]);
});

test('preserves a negative gap when the next ranked account has a higher public sum', () => {
  const next = compareWithFocus([
    { rank: 1, isFocus: true, officialScore: null, contribution: contribution(90) },
    { rank: 2, officialScore: null, contribution: contribution(100) },
  ]).nextComparison;
  assert.equal(next.difference, -10);
  assert.equal(next.estimated, true);
});

test('next-rank comparisons keep one score basis and retain unknown values', () => {
  const mixed = compareWithFocus([
    { rank: 1, isFocus: true, officialScore: null, contribution: contribution(90) },
    { rank: 2, officialScore: 80, contribution: contribution(85) },
  ]).nextComparison;
  assert.equal(mixed.basis, 'contribution');
  assert.equal(mixed.difference, 5);
  const missing = compareWithFocus([
    { rank: 1, isFocus: true, officialScore: null, contribution: contribution(90) },
    { rank: 2, officialScore: null, contribution: null },
  ]).nextComparison;
  assert.equal(missing.difference, null);
});

test('does not substitute a different rank when the immediate follower is missing', () => {
  assert.equal(compareWithFocus([
    { rank: 2, isFocus: true }, { rank: 4 },
  ]).nextComparison, null);
  assert.equal(compareWithFocus([{ rank: 20, isFocus: true }]).nextComparison, null);
  assert.equal(compareWithFocus([{ rank: 1 }]).nextComparison, null);
});
