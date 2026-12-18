import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { delay, fetchRankings, sumContributors, toPublicRows, TOP_COUNT, REFRESH_INTERVAL_MS, FOCUS_MEMBER } from './data-source.mjs';
import { emptyHistory, mergeHistory, recordContributions, fetchHistory, HISTORY_URL, publicFocusThresholds } from './history.mjs';
import { estimateRankings } from './estimator.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || process.env.LEADERBOARD_PORT || 4173);
const host = process.env.PORT ? '0.0.0.0' : '127.0.0.1';
const officialIntervalMs = REFRESH_INTERVAL_MS;
const workers = 4;
const cachePath = process.env.LEADERBOARD_CACHE_PATH || path.join(root, 'leaderboard-cache.json');

const state = {
  rankings: [],
  estimates: {},
  officialUpdatedAt: null,
  estimateCycleAt: null,
  cycle: { running: false, done: 0, total: 0 },
  errors: [],
  history: emptyHistory(),
  model: { byMember: {}, aggregate: null },
};

function refreshModels() {
  state.model = estimateRankings(state.rankings,state.estimates,state.history);
}

async function loadCache() {
  try {
    const old = JSON.parse(await readFile(cachePath, 'utf8'));
    state.rankings = (old.rankings || []).filter(item => item.rank <= TOP_COUNT);
    // Only reuse dated history. Cached scans can be days old after a restart.
    state.officialUpdatedAt = old.officialUpdatedAt || null;
    if (old.history) mergeHistory(state.history,old.history);
  } catch {
    // The first run starts with an empty cache.
  }
  try {
    mergeHistory(state.history,JSON.parse(await readFile(path.join(root,'history-seed.json'),'utf8')));
  } catch (error) { console.error('History seed:',error.message); }
  await refreshRemoteHistory();
  refreshModels();
}

let historyLoading = false;
async function refreshRemoteHistory() {
  if (historyLoading) return;
  historyLoading = true;
  try {
    mergeHistory(state.history,await fetchHistory(HISTORY_URL));
    refreshModels();
  } catch (error) {
    console.warn('Remote history unavailable; retaining local history:',error.message);
  } finally { historyLoading = false; }
}

let saving = Promise.resolve();
function saveCache() {
  const snapshot = JSON.stringify({
    rankings: state.rankings,
    officialUpdatedAt: state.officialUpdatedAt,
    history: state.history,
  });
  saving = saving.then(() => writeFile(cachePath, snapshot, 'utf8')).catch(error => {
    console.error('Cache save failed:', error.message);
  });
  return saving;
}

let officialLoading = false;
async function refreshOfficial() {
  if (officialLoading) return;
  officialLoading = true;
  try {
    state.rankings = await fetchRankings();
    state.officialUpdatedAt = new Date().toISOString();
    refreshModels();
    state.errors = [];
    await saveCache();
    console.log(`Official ranks updated: ${state.rankings.length}`);
  } catch (error) {
    state.errors = [`榜单刷新失败：${error.message}`];
    console.error(state.errors[0]);
  } finally {
    officialLoading = false;
  }
}

async function refreshContributions() {
  const tracked = [...state.rankings].sort((a, b) =>
    Number(b.member === FOCUS_MEMBER) - Number(a.member === FOCUS_MEMBER) || a.rank - b.rank,
  );
  if (!tracked.length) return;
  state.cycle = { running: true, done: 0, total: tracked.length };
  const scans = {};
  let cursor = 0;
  async function worker() {
    while (cursor < tracked.length) {
      const item = tracked[cursor++];
      try {
        const estimate = await sumContributors(item.member);
        scans[item.member] = estimate;
        if (estimate.duplicates) {
          console.warn(`${item.name}: ${estimate.duplicates} duplicate contributor rows`);
        }
      } catch (error) {
        scans[item.member] = { error: error.message };
      }
      state.cycle.done++;
    }
  }
  await Promise.all(Array.from({ length: workers }, () => worker()));
  // Publish the batch together so gaps never mix two collection cycles.
  for (const [member, scan] of Object.entries(scans)) {
    if (!scan.error) recordContributions(state.history,member,scan);
  }
  state.estimates = scans;
  state.estimateCycleAt = new Date().toISOString();
  state.cycle.running = false;
  refreshModels();
  await saveCache();
  const failures = Object.values(scans).filter(scan => scan.error);
  console.log(`Contribution cycle: ${state.cycle.done - failures.length}/${state.cycle.total} valid`);
  if (failures.length) console.warn('Contribution data unavailable:', failures[0].error);
}

async function contributionLoop() {
  while (true) {
    const cycleStarted = Date.now();
    if (!state.rankings.length) await refreshOfficial();
    try {
      await refreshContributions();
    } catch (error) {
      console.error('Contribution cycle failed:', error.message);
      state.cycle.running = false;
    }
    await delay(Math.max(1_000, REFRESH_INTERVAL_MS - (Date.now() - cycleStarted)));
  }
}

function publicState() {
  return {
    refreshIntervalMs: officialIntervalMs,
    updatedAt: state.officialUpdatedAt,
    estimateCycleAt: state.estimateCycleAt,
    cycle: state.cycle,
    errors: state.errors,
    total: state.model.aggregate,
    focusThresholds: publicFocusThresholds(state.history, state.estimates),
    rows: toPublicRows(state.rankings, state.estimates, state.model.byMember),
  };
}

const assets = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/comparison.js': ['comparison.js', 'text/javascript; charset=utf-8'],
  '/money.js': ['money.js', 'text/javascript; charset=utf-8'],
};

createServer(async (request, response) => {
  if (request.method !== 'GET') {
    response.writeHead(405).end();
    return;
  }
  const pathname = new URL(request.url, 'http://localhost').pathname;
  if (pathname === '/contributor-history.json') {
    response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify(state.history));
    return;
  }
  if (pathname === '/api/leaderboard' || pathname === '/leaderboard.json') {
    response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify(publicState()));
    return;
  }
  if (!assets[pathname]) {
    response.writeHead(404).end('Not found');
    return;
  }
  try {
    const [file, type] = assets[pathname];
    response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    response.end(await readFile(path.join(root, file)));
  } catch {
    response.writeHead(500).end('Server error');
  }
}).listen(port, host, () => {
  console.log(`Leaderboard ready at http://${host}:${port}`);
  void loadCache().then(refreshOfficial).then(contributionLoop);
  setInterval(() => void refreshOfficial(), officialIntervalMs);
  setInterval(() => void refreshRemoteHistory().then(saveCache),300_000);
});
