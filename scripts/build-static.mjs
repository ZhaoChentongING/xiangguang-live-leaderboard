import { copyFile, mkdir, writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchRankings, sumContributors, toPublicRows, FOCUS_MEMBER } from '../data-source.mjs';
import { emptyHistory, mergeHistory, recordContributions, fetchHistory, HISTORY_URL, RENDER_HISTORY_URL, publicFocusThresholds } from '../history.mjs';
import { estimateRankings } from '../estimator.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const output = path.join(root, 'public');
const history = emptyHistory();
mergeHistory(history,JSON.parse(await readFile(path.join(root,'history-seed.json'),'utf8')));
try {
  mergeHistory(history,JSON.parse(await readFile(path.join(root,'.history-cache.json'),'utf8')));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
const historyResults = await Promise.allSettled([HISTORY_URL,RENDER_HISTORY_URL].map(fetchHistory));
for (const result of historyResults) {
  if (result.status === 'fulfilled') mergeHistory(history,result.value);
  else console.warn('History source unavailable; using retained records:',result.reason.message);
}
const rankings = await fetchRankings();

const updatedAt = new Date().toISOString();
const tracked = [...rankings].sort((a, b) =>
  Number(b.member === FOCUS_MEMBER) - Number(a.member === FOCUS_MEMBER) || a.rank - b.rank,
);
const estimates = {};
const errors = [];
let cursor = 0;
let done = 0;
async function worker() {
  while (cursor < tracked.length) {
    const item = tracked[cursor++];
    try {
      estimates[item.member] = await sumContributors(item.member);
      recordContributions(history,item.member,estimates[item.member]);
    } catch (error) {
      errors.push(`${item.name} 贡献计算失败：${error.message}`);
    }
    done++;
  }
}
await Promise.all(Array.from({ length: 4 }, () => worker()));

const model = estimateRankings(rankings,estimates,history);
const result = {
  refreshIntervalMs: 300_000,
  updatedAt,
  estimateCycleAt: new Date().toISOString(),
  cycle: { running: false, done, total: tracked.length },
  errors: errors.slice(0, 5),
  total: model.aggregate,
  focusThresholds: publicFocusThresholds(history, estimates),
  rows: toPublicRows(rankings, estimates,model.byMember),
};

await mkdir(output, { recursive: true });
await Promise.all(['index.html', 'style.css', 'app.js', 'comparison.js', 'money.js'].map(file =>
  copyFile(path.join(root, file), path.join(output, file)),
));
await writeFile(path.join(output, 'leaderboard.json'), JSON.stringify(result), 'utf8');
await writeFile(path.join(output,'contributor-history.json'),JSON.stringify(history),'utf8');
await writeFile(path.join(root,'.history-cache.json'),JSON.stringify(history),'utf8');
console.log(`Built ${result.rows.length} ranks, ${Object.keys(estimates).length}/${tracked.length} contribution totals`);
if (errors.length) console.warn(errors.join('\n'));
