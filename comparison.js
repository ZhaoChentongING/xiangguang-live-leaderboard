export function isFocus(row) {
  return row.isFocus === true;
}

function available(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function publicScore(row) {
  const scan = row.contribution;
  // Also handle cached snapshots published before empty scans were rejected.
  if (!scan?.error && scan?.count !== 0 && available(scan?.value) && scan.value > 0) return scan.value;
}

export function displayScore(row) {
  return available(row.officialScore) ? row.officialScore
    : available(row.revenueEstimate?.value) ? row.revenueEstimate.value : publicScore(row);
}

// Historical observations are for display only. They never enter live gap math.
export function historicalRecord(row) {
  const record = row.revenueEstimate?.recorded;
  if (available(displayScore(row)) || !record?.count || !available(record.value) ||
      record.value <= 0 || !Number.isFinite(Date.parse(record.updatedAt))) return null;
  return record;
}

export function historicalTotal(rows) {
  if (rows.length !== 20) return null;
  const records = rows.map(historicalRecord);
  if (records.some(record => !record)) return null;
  const times = records.map(record => Date.parse(record.updatedAt));
  const start = Math.min(...times);
  const end = Math.max(...times);
  if (end - start > 60_000) return null;
  return {
    value: records.reduce((sum, record) => sum + Math.round(record.value * 100), 0) / 100,
    firstAt: new Date(start).toISOString(), lastAt: new Date(end).toISOString(),
  };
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
  const otherValue = official ? row.officialScore : modeled ? row.revenueEstimate.value : publicScore(row);
  const targetValue = official ? target.officialScore : modeled ? target.revenueEstimate.value : publicScore(target);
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
