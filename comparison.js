export function isFocus(row) {
  return row.isFocus === true;
}

function available(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

export function displayScore(row) {
  return available(row.officialScore) ? row.officialScore : row.contribution?.value;
}

export function compareWithFocus(rows) {
  const target = rows.find(isFocus);
  if (!target) return { target: null, comparisons: [] };
  const comparisons = rows.filter(row => row.rank < target.rank).sort((a, b) => a.rank - b.rank).map(row => {
    const official = available(row.officialScore) && available(target.officialScore);
    const basis = official ? 'official' : 'contribution';
    const otherValue = official ? row.officialScore : row.contribution?.value;
    const targetValue = official ? target.officialScore : target.contribution?.value;
    const difference = available(otherValue) && available(targetValue)
      ? (Math.round(otherValue * 100) - Math.round(targetValue * 100)) / 100
      : null;
    const incomplete = !official && (
      row.contribution?.complete !== true || target.contribution?.complete !== true ||
      Boolean(row.contribution?.error || target.contribution?.error)
    );
    return { row, basis, difference, incomplete };
  });
  return { target, comparisons };
}
