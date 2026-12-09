export function isFocus(row) {
  return row.isFocus === true;
}

function available(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

export function displayScore(row) {
  return available(row.officialScore) ? row.officialScore
    : available(row.revenueEstimate?.value) ? row.revenueEstimate.value : row.contribution?.value;
}

export function referenceOrderingConflicts(rows) {
  const sorted = [...rows].sort((a, b) => a.rank - b.rank);
  const conflicts = [];
  for (let i = 1; i < sorted.length; i++) {
    const higher = sorted[i - 1];
    const lower = sorted[i];
    const a = displayScore(higher);
    const b = displayScore(lower);
    if (higher.officialScore === null && lower.officialScore === null && available(a) && available(b) && a < b) {
      conflicts.push({ higherRank: higher.rank, lowerRank: lower.rank });
    }
  }
  return conflicts;
}

function comparePair(row, target, focusFirst = false) {
  const official = available(row.officialScore) && available(target.officialScore);
  const modeled = !official && available(row.revenueEstimate?.value) && available(target.revenueEstimate?.value);
  const basis = official ? 'official' : modeled ? 'model' : 'contribution';
  const otherValue = official ? row.officialScore : modeled ? row.revenueEstimate.value : row.contribution?.value;
  const targetValue = official ? target.officialScore : modeled ? target.revenueEstimate.value : target.contribution?.value;
  const difference = available(otherValue) && available(targetValue)
    ? (focusFirst
      ? Math.round(targetValue * 100) - Math.round(otherValue * 100)
      : Math.round(otherValue * 100) - Math.round(targetValue * 100)) / 100
    : null;
  const incomplete = !official && (
    row.contribution?.complete !== true || target.contribution?.complete !== true ||
    Boolean(row.contribution?.error || target.contribution?.error)
  );
  const differenceRange = modeled ? {
    lower: Math.max(0, focusFirst ? target.revenueEstimate.lower-row.revenueEstimate.upper : row.revenueEstimate.lower-target.revenueEstimate.upper),
    upper: Math.max(0, focusFirst ? target.revenueEstimate.upper-row.revenueEstimate.lower : row.revenueEstimate.upper-target.revenueEstimate.lower),
  } : null;
  return { row, basis, difference, differenceRange, incomplete, estimated: !official };
}

export function compareWithFocus(rows) {
  const target = rows.find(isFocus);
  if (!target) return { target: null, comparisons: [], nextComparison: null };
  const comparisons = rows.filter(row => row.rank < target.rank)
    .sort((a, b) => a.rank - b.rank).map(row => comparePair(row, target));
  const nextRow = rows.find(row => row.rank === target.rank + 1);
  const nextComparison = nextRow ? comparePair(nextRow, target, true) : null;
  return { target, comparisons, nextComparison };
}
