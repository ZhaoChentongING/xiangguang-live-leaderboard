import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const ACTIVITY = '247881634847:247881634844';
export const FOCUS_MEMBER = '4116213147109048';
const thresholdSeed = JSON.parse(readFileSync(new URL('./focus-thresholds-seed.json', import.meta.url), 'utf8'));
export const HISTORY_URL = 'https://zhaochentonging.github.io/xiangguang-live-leaderboard/contributor-history.json';
export const RENDER_HISTORY_URL = 'https://xiangguang-live-leaderboard.onrender.com/contributor-history.json';

export function contributorKey(member, contributor) {
  return createHash('sha256').update(`${ACTIVITY}/${member}/${contributor}`).digest('hex').slice(0, 32);
}

export function emptyHistory() {
  return { version: 1, activity: ACTIVITY, anchors: {} };
}

// One hundredth of a point is one nominal 音浪. Never rank the union of old donors.
function validThresholds(pair) {
  return pair?.activity === ACTIVITY && pair.member === FOCUS_MEMBER &&
    Number.isSafeInteger(pair.observedAt) && pair.observedAt >= 1796097600000 &&
    pair.observedAt <= Date.now() + 300_000 &&
    Number.isSafeInteger(pair.yinlang800) && Number.isSafeInteger(pair.yinlang1000) &&
    pair.yinlang800 >= pair.yinlang1000 && pair.yinlang1000 > 0;
}

function scanThresholds(scan) {
  if (!scan?.complete || scan.error || scan.duplicates || !scan.contributors?.length) return null;
  const rows = scan.contributors.filter(row => [800, 1000].includes(Number(row.rank)));
  if (rows.length !== 2) return null;
  const a = rows.find(row => Number(row.rank) === 800);
  const b = rows.find(row => Number(row.rank) === 1000);
  if (!a || !b || a.key === b.key || !Number.isSafeInteger(a.observedAt) ||
      !Number.isSafeInteger(b.observedAt) || Math.abs(a.observedAt - b.observedAt) > 60_000) return null;
  const pair = { activity: ACTIVITY, member: FOCUS_MEMBER,
    observedAt: Math.max(a.observedAt, b.observedAt), yinlang800: a.cents, yinlang1000: b.cents };
  return validThresholds(pair) ? pair : null;
}

export function publicFocusThresholds(history, estimates) {
  const scan = scanThresholds(estimates[FOCUS_MEMBER]);
  const pair = [scan, history.focusThresholds, thresholdSeed].filter(validThresholds)
    .sort((a,b) => b.observedAt - a.observedAt)[0];
  if (!pair) return null;
  const { observedAt, yinlang800, yinlang1000 } = pair;
  return { updatedAt: new Date(observedAt).toISOString(), yinlang800, yinlang1000, historical: pair !== scan };
}

function validEntry(key, entry) {
  return /^[a-f0-9]{32}$/.test(key) && Array.isArray(entry) && entry.length === 2 &&
    Number.isSafeInteger(entry[0]) && entry[0] >= 0 &&
    Number.isSafeInteger(entry[1]) && entry[1] >= 1796097600000 && entry[1] <= Date.now() + 300_000;
}

export function mergeHistory(target, incoming) {
  if (incoming?.version !== 1 || incoming?.activity !== ACTIVITY || !incoming.anchors) {
    throw new Error('贡献历史的活动或版本不匹配');
  }
  for (const [member, source] of Object.entries(incoming.anchors)) {
    if (!/^\d+$/.test(member) || !source || typeof source !== 'object' || Array.isArray(source)) {
      throw new Error('贡献历史格式异常');
    }
    for (const [key, entry] of Object.entries(source)) {
      if (!validEntry(key, entry)) throw new Error('贡献历史记录格式异常');
    }
  }
  for (const [member, source] of Object.entries(incoming.anchors)) {
    const destination = target.anchors[member] ||= {};
    for (const [key, entry] of Object.entries(source)) {
      // Newer official observations replace older values, including decreases.
      if (!destination[key] || entry[1] > destination[key][1]) destination[key] = [...entry];
    }
  }
  const pair = incoming.focusThresholds;
  if (validThresholds(pair) && (!target.focusThresholds || pair.observedAt > target.focusThresholds.observedAt)) {
    const { activity, member, observedAt, yinlang800, yinlang1000 } = pair;
    target.focusThresholds = { activity, member, observedAt, yinlang800, yinlang1000 };
  }
  return target;
}

export function recordContributions(history, member, contribution) {
  const donors = {};
  for (const row of contribution.contributors || []) {
    donors[row.key] = [row.cents, row.observedAt];
  }
  const focusThresholds = member === FOCUS_MEMBER ? scanThresholds(contribution) : null;
  return mergeHistory(history, { version: 1, activity: ACTIVITY, anchors: { [member]: donors }, focusThresholds });
}

export function historySummary(history, member, contribution) {
  const donors = history.anchors[member] || {};
  const current = new Set((contribution?.contributors || []).map(row => row.key));
  let cents = 0;
  let absentCents = 0;
  let absentCount = 0;
  let oldest = Infinity;
  let latest = 0;
  for (const [key, entry] of Object.entries(donors)) {
    cents += entry[0];
    latest = Math.max(latest, entry[1]);
    if (!current.has(key)) {
      absentCents += entry[0];
      absentCount++;
      oldest = Math.min(oldest, entry[1]);
    }
  }
  return {
    value: cents / 100, count: Object.keys(donors).length,
    updatedAt: latest ? new Date(latest).toISOString() : null,
    absentValue: absentCents / 100, absentCount,
    oldestAbsentAt: Number.isFinite(oldest) ? new Date(oldest).toISOString() : null,
  };
}

export async function fetchHistory(url) {
  const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`历史读取 HTTP ${response.status}`);
  const data = await response.json();
  // Validate before callers merge anything into their live history.
  return mergeHistory(emptyHistory(), data);
}
