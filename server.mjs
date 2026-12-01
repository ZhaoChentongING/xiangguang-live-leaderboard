import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(fileURLToPath(import.meta.url));
const base = 'https://webcast.amemv.com/magic/api/v4/MjQ3ODgxNjM0ODQ3/ranklist/MjQ3ODgxNjM0ODQ0/';
const port = Number(process.env.PORT || process.env.LEADERBOARD_PORT || 4173);
const host = process.env.PORT ? '0.0.0.0' : '127.0.0.1';
const officialIntervalMs = 30_000;
const contributionPauseMs = 90_000;
const pageSize = 200;
const workers = 3;
const cachePath = path.join(root, 'leaderboard-cache.json');

const state = {
  rankings: [],
  estimates: {},
  officialUpdatedAt: null,
  estimateCycleAt: null,
  cycle: { running: false, done: 0, total: 0 },
  errors: [],
};

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function fetchData(endpoint) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch(base + endpoint, {
        cache: 'no-store',
        signal: AbortSignal.timeout(15_000),
      });
      const body = await response.json();
      if (!response.ok || (body.statusCode ?? body.status_code) !== 0) {
        throw new Error(`${response.status}: ${body.message ?? 'request failed'}`);
      }
      return JSON.parse(body.data || '{}');
    } catch (error) {
      if (attempt === 3) throw error;
      await delay(600 * attempt);
    }
  }
}

function toCents(value) {
  return Math.round(Number(value || 0) * 100);
}

async function loadCache() {
  try {
    const old = JSON.parse(await readFile(cachePath, 'utf8'));
    state.rankings = old.rankings || [];
    state.estimates = old.estimates || {};
    state.officialUpdatedAt = old.officialUpdatedAt || null;
    state.estimateCycleAt = old.estimateCycleAt || null;
  } catch {
    // The first run starts with an empty cache.
  }
}

let saving = Promise.resolve();
function saveCache() {
  const snapshot = JSON.stringify({
    rankings: state.rankings,
    estimates: state.estimates,
    officialUpdatedAt: state.officialUpdatedAt,
    estimateCycleAt: state.estimateCycleAt,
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
    const pages = await Promise.all([1, 2].map(page => fetchData(
      `list?page_num=${page}&page_size=50&contributor_count=3&guest_count=1&aid=1128`,
    )));
    state.rankings = pages.flatMap(data => data.rank_list || []).map(item => ({
      rank: item.rank_info.rank,
      name: item.rank_info.element_info.nick_name,
      member: item.rank_info.member,
      officialScore: item.extra?.blurInfo?.score_show?.blur_type === 2 ? null : item.rank_info.score,
      display: item.extra?.blurInfo?.score_show?.blur_score || '',
    })).sort((a, b) => a.rank - b.rank);
    state.officialUpdatedAt = new Date().toISOString();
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

async function sumContributors(member) {
  let cents = 0;
  let pages = 0;
  let count = 0;
  let duplicates = 0;
  let more = true;
  const seen = new Set();
  while (more && pages < 100) {
    const data = await fetchData(
      `contributor_list?page_num=${++pages}&page_size=${pageSize}&member=${encodeURIComponent(member)}`,
    );
    const list = data.rank_list || [];
    for (const item of list) {
      const contributor = item.rank_info?.member;
      if (seen.has(contributor)) {
        duplicates++;
        continue;
      }
      seen.add(contributor);
      cents += toCents(item.rank_info?.score);
      count++;
    }
    more = Boolean(data.has_more);
    if (more && list.length === 0) throw new Error('贡献者分页返回空结果');
  }
  return { value: cents / 100, count, pages, duplicates, complete: !more && duplicates === 0, updatedAt: new Date().toISOString() };
}

async function refreshContributions() {
  const hidden = state.rankings.filter(item => item.officialScore === null);
  if (!hidden.length) return;
  state.cycle = { running: true, done: 0, total: hidden.length };
  let cursor = 0;
  async function worker() {
    while (cursor < hidden.length) {
      const item = hidden[cursor++];
      try {
        const estimate = await sumContributors(item.member);
        state.estimates[item.member] = estimate;
        if (estimate.duplicates) {
          console.warn(`${item.name}: ${estimate.duplicates} duplicate contributor rows`);
        }
      } catch (error) {
        console.error(`${item.name}: ${error.message}`);
        state.estimates[item.member] = {
          ...(state.estimates[item.member] || {}),
          error: error.message,
        };
      }
      state.cycle.done++;
      await saveCache();
    }
  }
  await Promise.all(Array.from({ length: workers }, () => worker()));
  state.estimateCycleAt = new Date().toISOString();
  state.cycle.running = false;
  await saveCache();
  console.log(`Contribution cycle done: ${state.cycle.done}/${state.cycle.total}`);
}

async function contributionLoop() {
  while (true) {
    if (!state.rankings.length) await refreshOfficial();
    try {
      await refreshContributions();
    } catch (error) {
      console.error('Contribution cycle failed:', error.message);
      state.cycle.running = false;
    }
    await delay(contributionPauseMs);
  }
}

function publicState() {
  return {
    refreshIntervalMs: officialIntervalMs,
    updatedAt: state.officialUpdatedAt,
    estimateCycleAt: state.estimateCycleAt,
    cycle: state.cycle,
    errors: state.errors,
    rows: state.rankings.map(({ rank, name, member, officialScore, display }) => ({
      rank,
      name,
      officialScore,
      display,
      contribution: officialScore === null ? state.estimates[member] || null : null,
    })),
  };
}

const assets = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
};

createServer(async (request, response) => {
  if (request.method !== 'GET') {
    response.writeHead(405).end();
    return;
  }
  const pathname = new URL(request.url, 'http://localhost').pathname;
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
});
