import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchRankings, sumContributors, toPublicRows, FOCUS_MEMBER } from '../data-source.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const output = path.join(root, 'public');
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
    } catch (error) {
      errors.push(`${item.name} 贡献计算失败：${error.message}`);
    }
    done++;
  }
}
await Promise.all(Array.from({ length: 4 }, () => worker()));

const result = {
  refreshIntervalMs: 300_000,
  updatedAt,
  estimateCycleAt: new Date().toISOString(),
  cycle: { running: false, done, total: tracked.length },
  errors: errors.slice(0, 5),
  rows: toPublicRows(rankings, estimates),
};

await mkdir(output, { recursive: true });
await Promise.all(['index.html', 'style.css', 'app.js', 'comparison.js', 'money.js'].map(file =>
  copyFile(path.join(root, file), path.join(output, file)),
));
await writeFile(path.join(output, 'leaderboard.json'), JSON.stringify(result), 'utf8');
console.log(`Built ${result.rows.length} ranks, ${Object.keys(estimates).length}/${tracked.length} contribution totals`);
if (errors.length) console.warn(errors.join('\n'));
