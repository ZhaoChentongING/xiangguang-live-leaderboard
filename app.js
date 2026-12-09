import { compareWithFocus, displayScore, isFocus, referenceOrderingConflicts } from './comparison.js';
import { formatRmb, formatModelRmb } from './money.js';

const rowsNode = document.getElementById('rows');
const searchNode = document.getElementById('search');
let current = { rows: [], updatedAt: null, cycle: { running: false, done: 0, total: 0 } };

const number = value => Number(value).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const time = iso => iso ? new Date(iso).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '等待数据';
const basisLabel = basis => basis === 'official' ? '官方分数折算' : basis === 'model' ? '模型估算' : '公开合计参考';
const amount = (value, basis, signed = false) => basis === 'model' ? formatModelRmb(value,signed) : formatRmb(value,signed);
const modelRange = estimate => `${formatModelRmb(estimate.lower)}—${formatModelRmb(estimate.upper)}`;

function make(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined) node.textContent = value;
  return node;
}

function renderRows() {
  const query = searchNode.value.trim().normalize('NFKC').toLowerCase();
  const rows = current.rows.filter(row => row.rank <= 20 && row.name.normalize('NFKC').toLowerCase().includes(query));
  const conflictedRanks = new Set(referenceOrderingConflicts(current.rows).map(item => item.higherRank));
  rowsNode.replaceChildren();
  if (!rows.length) {
    rowsNode.append(make('p', 'empty', current.rows.length ? '没有找到这位主播' : '正在加载榜单…'));
    return;
  }
  const fragment = document.createDocumentFragment();
  for (const row of rows) {
    const card = make('article', `rank-row ${row.rank <= 3 ? `top top-${row.rank}` : ''}`);
    if (isFocus(row)) card.classList.add('focus-row');
    if (conflictedRanks.has(row.rank)) card.classList.add('value-conflict');
    const rank = make('div', 'rank', row.rank <= 3 ? `0${row.rank}` : String(row.rank).padStart(2, '0'));
    const name = make('div', 'anchor-name', row.name);
    const info = make('div', 'anchor-info');
    info.append(name);
    if (isFocus(row)) info.append(make('span', 'focus-row-label', '特别关注'));

    const isOfficial = Number.isFinite(row.officialScore);
    const modeled = !isOfficial && Number.isFinite(row.revenueEstimate?.value);
    const value = displayScore(row);
    const score = make('div', 'score');
    score.append(make('strong', '', value === undefined ? '计算中…' : `${isOfficial ? '' : '约 '}${modeled ? formatModelRmb(value) : formatRmb(value)}`));
    score.append(make('span', isOfficial ? 'tag tag-official' : 'tag tag-estimate', isOfficial ? '官方分数折算' : modeled ? '模型估算' : '公开合计参考'));
    if (value !== undefined) {
      const count = !isOfficial && row.contribution?.count ? ` · 可见 ${row.contribution.count} 人` : '';
      score.append(make('small', 'source-score', `${isOfficial ? '官方声浪值' : '当次公开贡献'} ${number(isOfficial ? value : row.contribution?.value)}${count}`));
    }
    if (modeled) {
      score.append(make('small','model-range',`候选范围 ${modelRange(row.revenueEstimate)}`));
      const recorded = row.revenueEstimate.recorded;
      score.append(make('small','source-score',`历史已记录 ${formatRmb(recorded.value)} · ${recorded.count} 人`));
    }
    if (!isOfficial && !modeled) score.append(make('small', 'source-warning', `模型计算中 · 官方仅显示 ${row.display || '未公开'}`));
    if (conflictedRanks.has(row.rank)) score.append(make('small', 'source-warning conflict-note', '公开合计低于后位主播，官方总额待核实'));
    if (!isOfficial && row.contribution?.updatedAt) {
      const suffix = row.contribution.complete ? '' : ' · 数据波动';
      score.append(make('small', '', `${time(row.contribution.updatedAt)} 更新${suffix}`));
    }
    card.append(rank, info, score);
    fragment.append(card);
  }
  rowsNode.append(fragment);
}

function renderNextGap(target, comparison) {
  const name = document.getElementById('next-name');
  const value = document.getElementById('next-difference');
  const status = document.getElementById('next-state');
  const updated = document.getElementById('next-updated');
  updated.textContent = '';
  if (!target || !comparison) {
    name.textContent = !target ? '等待尹妹的排名数据' : target.rank === 20
      ? '第 21 名不在当前前 20 名数据中' : '下一名的数据尚未返回';
    value.textContent = '—';
    status.textContent = '暂无法计算';
    return;
  }
  const { row, difference, differenceRange, estimated, incomplete, basis } = comparison;
  name.textContent = `官方第 ${row.rank} 名 · ${row.name}`;
  value.textContent = difference === null ? '等待计算' : `${estimated ? '约 ' : ''}${amount(difference,basis,true)}`;
  const label = basisLabel(basis);
  status.textContent = difference === null ? '双方可比较数据尚未齐全'
    : `${label}${difference > 0 ? '高于下一名' : difference < 0 ? '低于下一名' : '相同'}${incomplete ? ' · 采集有波动' : ''}`;
  updated.textContent = basis === 'official' ? `官方分数 · ${time(current.updatedAt)} 更新`
    : `尹妹 ${time(target.contribution?.updatedAt)} · 对方 ${time(row.contribution?.updatedAt)}`;
  if (differenceRange) updated.textContent += ` · 候选差额 ${formatModelRmb(differenceRange.lower)}—${formatModelRmb(differenceRange.upper)}`;
}

function renderFocus() {
  const { target, comparisons, nextComparison } = compareWithFocus(current.rows);
  renderNextGap(target, nextComparison);
  const gaps = document.getElementById('focus-gaps');
  const state = document.getElementById('focus-state');
  gaps.replaceChildren();
  if (!target) {
    document.getElementById('focus-heading').textContent = '𝑇.尹妹';
    document.getElementById('focus-rank').textContent = '—';
    document.getElementById('focus-score').textContent = '—';
    document.getElementById('focus-score-label').textContent = '人民币等值（估算）';
    document.getElementById('focus-source').textContent = '';
    document.getElementById('focus-updated').textContent = '—';
    state.textContent = current.rows.length ? '尹妹当前未在前 20 名，暂时没有可比较数据。' : '等待榜单数据…';
    return;
  }
  const official = target.officialScore !== null && Number.isFinite(target.officialScore);
  const modeled = !official && Number.isFinite(target.revenueEstimate?.value);
  const value = displayScore(target);
  document.getElementById('focus-heading').textContent = target.name;
  document.getElementById('focus-rank').textContent = `第 ${target.rank} 名`;
  document.getElementById('focus-score').textContent = value === undefined ? '计算中…' : `${official ? '' : '约 '}${modeled ? formatModelRmb(value) : formatRmb(value)}`;
  document.getElementById('focus-score-label').textContent = official ? '官方分数折算' : modeled ? '累计贡献金额估算' : '公开合计参考（元）';
  document.getElementById('focus-source').textContent = value === undefined ? '' : modeled
    ? `候选范围 ${modelRange(target.revenueEstimate)} · 历史已记录 ${formatRmb(target.revenueEstimate.recorded.value)}`
    : `${official ? '官方声浪值' : '公开贡献合计'} ${number(value)}`;
  document.getElementById('focus-updated').textContent = time(official ? current.updatedAt : target.contribution?.updatedAt);
  state.textContent = comparisons.length
    ? `当前有 ${comparisons.length} 位主播排在尹妹前面。`
    : '尹妹当前排名第一，前方没有主播。';
  if (modeled) state.textContent += ' 差额同样采用模型估算，候选范围可能重叠。';
  else if (comparisons.some(item => item.estimated) || nextComparison?.estimated) state.textContent += ' 参考差额来自公开列表，官方排名分差未知。';
  if (target.contribution?.error && !official) state.textContent += ' 尹妹贡献合计刷新失败，显示上次结果。';
  for (const comparison of comparisons) {
    const { row, basis, difference, incomplete } = comparison;
    const tr = make('tr');
    tr.append(make('td', 'gap-rank', String(row.rank).padStart(2, '0')));
    const anchor = make('td', 'gap-anchor');
    anchor.append(make('span', '', row.name));
    const timestamps = basis === 'official' ? time(current.updatedAt) : `${time(row.contribution?.updatedAt)} / ${time(target.contribution?.updatedAt)}`;
    anchor.append(make('small', '', `${basisLabel(basis)} · ${timestamps}`));
    const gap = make('td', `gap-value${difference !== null && difference < 0 ? ' gap-negative' : ''}`);
    const signedValue = difference === null ? '等待计算' : `${comparison.estimated ? '约 ' : ''}${amount(difference,basis,true)}`;
    gap.append(make('strong', '', signedValue));
    if (comparison.differenceRange) gap.append(make('small','',`候选 ${formatModelRmb(comparison.differenceRange.lower)}—${formatModelRmb(comparison.differenceRange.upper)}`));
    if (incomplete && difference !== null) gap.append(make('small', '', '采集有波动'));
    tr.append(anchor, gap);
    gaps.append(tr);
  }
}

function render() {
  const total = current.total;
  document.getElementById('total-revenue').textContent = total ? `约 ${formatModelRmb(total.value)}` : '模型计算中…';
  document.getElementById('total-range').textContent = total ? `候选模型范围 ${modelRange(total)}` : '等待前 20 名采集完成';
  document.getElementById('rank-updated').textContent = time(current.updatedAt);
  document.getElementById('total-count').textContent = String(current.rows.length || '—');
  document.getElementById('direct-count').textContent = String(current.rows.filter(row => Number.isFinite(row.officialScore)).length);
  document.getElementById('estimated-count').textContent = String(current.rows.filter(row => Number.isFinite(row.revenueEstimate?.value)).length);
  document.getElementById('estimate-status').textContent = current.cycle.running
    ? `${current.cycle.done} / ${current.cycle.total} 位已更新`
    : current.estimateCycleAt ? `${time(current.estimateCycleAt)} 完成` : '准备计算';
  const error = current.errors?.[0];
  const age = current.updatedAt ? Date.now() - new Date(current.updatedAt).getTime() : 0;
  const stale = age > Math.max(180_000, 2 * (current.refreshIntervalMs || 300_000));
  document.getElementById('status-text').textContent = error || (stale ? '数据暂未刷新，请留意更新时间' : current.updatedAt ? '榜单已连接' : '正在连接榜单');
  document.getElementById('refresh-note').textContent = current.refreshIntervalMs === 60_000
    ? '官方排名每分钟更新 · 贡献合计每分钟发起一轮，耗时以各项时间为准'
    : '云端约每 5 分钟更新 · 页面每分钟检查';
  const conflicts = referenceOrderingConflicts(current.rows);
  const warning = document.getElementById('rank-warning');
  warning.hidden = conflicts.length === 0;
  warning.textContent = conflicts.length
    ? '当前公开合计金额的大小顺序与官方排名不同。官方总分被隐藏，公开列表可能不完整，参考金额不能用于验证或重排官方名次。'
    : '';
  renderFocus();
  renderRows();
}

async function poll() {
  try {
    const response = await fetch(`./leaderboard.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!response.ok) throw new Error('读取失败');
    current = await response.json();
    render();
  } catch {
    document.getElementById('status-text').textContent = '连接中断，正在重试';
  }
}

searchNode.addEventListener('input', renderRows);
document.getElementById('share-button').addEventListener('click', async event => {
  try {
    await navigator.clipboard.writeText(location.href);
    event.currentTarget.textContent = '链接已复制 ✓';
    setTimeout(() => { event.currentTarget.textContent = '复制此页链接 ↗'; }, 1800);
  } catch {
    event.currentTarget.textContent = '请复制地址栏链接';
  }
});

void poll();
setInterval(poll, 60_000);
