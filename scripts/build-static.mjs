import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const output = path.join(root, 'public');
const base = 'https://webcast.amemv.com/magic/api/v4/MjQ3ODgxNjM0ODQ3/ranklist/MjQ3ODgxNjM0ODQ0/';

async function fetchData(endpoint) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch(base + endpoint, {
        signal: AbortSignal.timeout(15_000),
      });
      const body = await response.json();
      if (!response.ok || (body.statusCode ?? body.status_code) !== 0) {
        throw new Error(`${response.status}: ${body.message ?? 'request failed'}`);
      }
      return JSON.parse(body.data || '{}');
    } catch (error) {
      if (attempt === 3) throw error;
      await new Promise(resolve => setTimeout(resolve, attempt * 700));
    }
  }
}

async function sumContributors(member) {
  const seen = new Set();
  let cents = 0;
  let pages = 0;
  let duplicates = 0;
  let more = true;
  while (more && pages < 100) {
    const data = await fetchData(
      `contributor_list?page_num=${++pages}&page_size=200&member=${encodeURIComponent(member)}`,
    );
    const list = data.rank_list || [];
    for (const item of list) {
      const contributor = item.rank_info?.member;
      if (seen.has(contributor)) {
        duplicates++;
        continue;
      }
      seen.add(contributor);
      cents += Math.round(Number(item.rank_info?.score || 0) * 100);
    }
    more = Boolean(data.has_more);
    if (more && list.length === 0) throw new Error('贡献者分页返回空结果');
  }
  return {
    value: cents / 100,
    count: seen.size,
    pages,
    duplicates,
    complete: !more && duplicates === 0,
    updatedAt: new Date().toISOString(),
  };
}

const pages = await Promise.all([1, 2].map(page => fetchData(
  `list?page_num=${page}&page_size=50&contributor_count=3&guest_count=1&aid=1128`,
)));
const rankings = pages.flatMap(data => data.rank_list || []).map(item => ({
  rank: item.rank_info.rank,
  name: item.rank_info.element_info.nick_name,
  member: item.rank_info.member,
  officialScore: item.extra?.blurInfo?.score_show?.blur_type === 2 ? null : item.rank_info.score,
  display: item.extra?.blurInfo?.score_show?.blur_score || '',
})).sort((a, b) => a.rank - b.rank);
if (rankings.length !== 100) throw new Error(`榜单仅返回 ${rankings.length} 条`);

const updatedAt = new Date().toISOString();
const hidden = rankings.filter(item => item.officialScore === null);
const estimates = new Map();
const errors = [];
let cursor = 0;
let done = 0;
async function worker() {
  while (cursor < hidden.length) {
    const item = hidden[cursor++];
    try {
      estimates.set(item.member, await sumContributors(item.member));
    } catch (error) {
      errors.push(`${item.name} 贡献计算失败：${error.message}`);
    }
    done++;
  }
}
await Promise.all(Array.from({ length: 3 }, () => worker()));

const result = {
  refreshIntervalMs: 300_000,
  updatedAt,
  estimateCycleAt: new Date().toISOString(),
  cycle: { running: false, done, total: hidden.length },
  errors: errors.slice(0, 5),
  rows: rankings.map(({ member, ...item }) => ({
    ...item,
    contribution: item.officialScore === null ? estimates.get(member) || null : null,
  })),
};

await mkdir(output, { recursive: true });
await Promise.all(['index.html', 'style.css', 'app.js'].map(file =>
  copyFile(path.join(root, file), path.join(output, file)),
));
await writeFile(path.join(output, 'leaderboard.json'), JSON.stringify(result), 'utf8');
console.log(`Built ${result.rows.length} ranks, ${estimates.size}/${hidden.length} contribution totals`);
if (errors.length) console.warn(errors.join('\n'));
