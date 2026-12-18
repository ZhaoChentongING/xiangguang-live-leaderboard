import { compareWithFocus, displayScore, historicalRecord, historicalTotal, isFocus, referenceOrderingConflicts } from './comparison.js?v=history1';
import { formatRmb, formatModelRmb } from './money.js';

const rowsNode = document.getElementById('rows');
const searchNode = document.getElementById('search');
let current = { rows: [], updatedAt: null, cycle: { running: false, done: 0, total: 0 } };

const number = value => Number(value).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const dated = iso => dateFormat.format(new Date(iso));
const time = iso => iso ? new Date(iso).toLocaleTimeString('zh-CN', {
  timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
}) : '等待数据';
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
    if (value === undefined) {
      const record = historicalRecord(row);
      score.append(make('strong', '', record ? formatModelRmb(record.value) : '暂无金额'));
      score.append(make('span', 'tag tag-estimate', record ? '历史记录' : '明细缺失'));
      if (record) score.append(make('small', 'source-warning', `截至 ${dated(record.updatedAt)} · ${record.count} 人`));
      score.append(make('small', 'source-score', `官方仅显示 ${row.display || '未公开'}`));
      card.append(rank, info, score);
      fragment.append(card);
      continue;
    }
    score.append(make('strong', '', `${isOfficial ? '' : '约 '}${modeled ? formatModelRmb(value) : formatRmb(value)}`));
    score.append(make('span', isOfficial ? 'tag tag-official' : 'tag tag-estimate', isOfficial ? '官方分数折算' : modeled ? '模型估算' : '公开合计参考'));
    const count = !isOfficial && row.contribution?.count ? ` · 可见 ${row.contribution.count} 人` : '';
    score.append(make('small', 'source-score', `${isOfficial ? '官方声浪值' : '当次公开贡献'} ${number(isOfficial ? value : row.contribution?.value)}${count}`));
    if (modeled) {
      score.append(make('small','model-range',`候选范围 ${modelRange(row.revenueEstimate)}`));
      const recorded = row.revenueEstimate.recorded;
      score.append(make('small','source-score',`历史已记录 ${formatRmb(recorded.value)} · ${recorded.count} 人`));
    }
    if (!isOfficial && !modeled) score.append(make('small', 'source-warning', `模型计算中 · 官方仅显示 ${row.display || '未公开'}`));
    if (conflictedRanks.has(row.rank)) score.append(make('small', 'source-warning conflict-note', '公开合计低于后位主播，官方总额待核实'));
    if (!isOfficial && row.contribution?.updatedAt) {
      const suffix = row.contribution.complete ? '' : ' · 数据波动';
      score.append(make('small', '', `${dated(modeled ? row.revenueEstimate.updatedAt : row.contribution.updatedAt)} 更新${suffix}`));
    }
    card.append(rank, info, score);
    fragment.append(card);
  }
  rowsNode.append(fragment);
}

function makeGapCard(target, comparison, next = false) {
  const card = make('section','next-gap');
  const content = make('div','next-gap-content');
  const heading = make('h3','',next ? '与下一名的参考差额' : '与前方主播的参考差额');
  heading.id = next ? 'next-gap-heading' : `ahead-gap-heading-${comparison.row.rank}`;
  card.setAttribute('aria-labelledby',heading.id);
  const name = make('p');
  const updated = make('small');
  const metric = make('div','next-gap-value');
  const value = make('strong');
  const status = make('span');
  if (next) {
    name.id = 'next-name'; updated.id = 'next-updated';
    value.id = 'next-difference'; status.id = 'next-state';
  }
  content.append(heading,name,updated);
  metric.append(value,status);
  card.append(content,metric);
  if (!target || !comparison) {
    name.textContent = !target ? '等待尹妹的排名数据' : target.rank === 20
      ? '第 21 名不在当前前 20 名数据中' : '下一名的数据尚未返回';
    value.textContent = '—';
    status.textContent = '暂无法计算';
    return card;
  }
  const { row, difference, differenceRange, estimated, incomplete, basis } = comparison;
  name.textContent = `官方第 ${row.rank} 名 · ${row.name}`;
  if (difference === null) {
    value.textContent = '暂无法计算';
    status.textContent = '缺少同期明细';
    const record = historicalRecord(row);
    updated.textContent = record ? `对方历史记录 ${formatModelRmb(record.value)} · ${dated(record.updatedAt)}` : '';
    return card;
  }
  value.textContent = `${estimated ? '约 ' : ''}${amount(difference,basis,true)}`;
  const label = basisLabel(basis);
  const relationship = next
    ? difference > 0 ? '高于下一名' : difference < 0 ? '低于下一名' : '相同'
    : difference > 0 ? '低于前方主播' : difference < 0 ? '高于前方主播' : '相同';
  status.textContent = `${label}${relationship}${incomplete ? ' · 采集有波动' : ''}`;
  const sampledAt = row => basis === 'model' ? row.revenueEstimate?.updatedAt : row.contribution?.updatedAt;
  updated.textContent = basis === 'official' ? `官方分数 · ${time(current.updatedAt)} 更新`
    : `尹妹 ${time(sampledAt(target))} · 对方 ${time(sampledAt(row))}`;
  if (differenceRange) updated.textContent += ` · 候选差额 ${formatModelRmb(differenceRange.lower)}—${formatModelRmb(differenceRange.upper)}`;
  return card;
}

function renderThresholds() {
  const pair = current.focusThresholds;
  const valid = pair && Number.isSafeInteger(pair.yinlang800) && Number.isSafeInteger(pair.yinlang1000)
    && pair.yinlang800 >= pair.yinlang1000 && pair.yinlang1000 > 0 && Number.isFinite(Date.parse(pair.updatedAt));
  const stale = valid && Date.now() - Date.parse(pair.updatedAt) > Math.max(180_000, 2 * current.refreshIntervalMs);
  document.getElementById('threshold-status').textContent = !valid ? '暂无同期记录'
    : pair.historical || stale ? '历史记录 · 非实时' : '本轮采集';
  for (const rank of [800, 1000]) {
    const units = valid ? pair[`yinlang${rank}`] : null;
    const prefix = `threshold-${rank}-`;
    document.getElementById(prefix + 'cny').textContent = valid ? formatRmb(units / 100) : '—';
    document.getElementById(prefix + 'score').textContent = valid ? `${number(units / 100)} 声浪值` : '—';
    document.getElementById(prefix + 'yinlang').textContent = valid ? `${units.toLocaleString('zh-CN')} 音浪等值` : '—';
  }
  document.getElementById('threshold-gap').textContent = valid ? formatRmb((pair.yinlang800 - pair.yinlang1000) / 100) : '—';
  document.getElementById('threshold-time').textContent = valid ? `北京时间 ${dated(pair.updatedAt)}` : '';
}

function renderFocus() {
  renderThresholds();
  const { target, comparisons, nextComparison } = compareWithFocus(current.rows);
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
    gaps.append(makeGapCard(null,null,true));
    return;
  }
  const official = target.officialScore !== null && Number.isFinite(target.officialScore);
  const modeled = !official && Number.isFinite(target.revenueEstimate?.value);
  const value = displayScore(target);
  const record = historicalRecord(target);
  document.getElementById('focus-heading').textContent = target.name;
  document.getElementById('focus-rank').textContent = `第 ${target.rank} 名`;
  document.getElementById('focus-score').textContent = record ? formatModelRmb(record.value)
    : value === undefined ? '暂无金额' : `${official ? '' : '约 '}${modeled ? formatModelRmb(value) : formatRmb(value)}`;
  document.getElementById('focus-score-label').textContent = record ? '历史公开记录 · 非实时'
    : official ? '官方分数折算' : modeled ? '累计贡献金额估算' : '公开合计参考（元）';
  document.getElementById('focus-source').textContent = record ? `截至 ${dated(record.updatedAt)} · 已记录 ${record.count} 人`
    : value === undefined ? '暂无公开明细' : modeled
    ? `候选范围 ${modelRange(target.revenueEstimate)} · 历史已记录 ${formatRmb(target.revenueEstimate.recorded.value)}`
    : `${official ? '官方声浪值' : '公开贡献合计'} ${number(value)}`;
  const sourceAt = record?.updatedAt || (official ? current.updatedAt : modeled ? target.revenueEstimate.updatedAt : target.contribution?.updatedAt);
  document.getElementById('focus-updated').textContent = sourceAt && (value !== undefined || record) ? dated(sourceAt) : '—';
  state.textContent = comparisons.length
    ? `当前有 ${comparisons.length} 位主播排在尹妹前面。`
    : '尹妹当前排名第一，前方没有主播。';
  if (value === undefined) state.textContent += ' 暂无最新贡献明细，历史记录不用于计算当前差额。';
  else if (modeled) state.textContent += ' 差额同样采用模型估算，候选范围可能重叠。';
  else if (comparisons.some(item => item.estimated) || nextComparison?.estimated) state.textContent += ' 参考差额来自公开列表，官方排名分差未知。';
  for (const comparison of comparisons) gaps.append(makeGapCard(target,comparison));
  gaps.append(makeGapCard(target,nextComparison,true));
}

function render() {
  const total = current.total;
  const history = historicalTotal(current.rows);
  const recordedCount = current.rows.filter(historicalRecord).length;
  const missing = current.rows.filter(row => displayScore(row) === undefined).length;
  const pending = !current.estimateCycleAt && !total;
  const message = document.getElementById('data-note');
  message.classList.toggle('missing', missing > 0 && !pending);
  message.textContent = pending ? '正在核对官方排名和公开贡献明细…'
    : missing ? `${missing} 位主播暂缺最新贡献明细。排名按抖音原榜展示，历史金额仅供参考，不能用于判断当前名次或分差。`
    : '排名来自抖音原榜。金额按公开贡献和历史记录估算，所有时间均为北京时间。';
  document.getElementById('total-label').textContent = history ? '当前前 20 名 · 历史公开记录合计'
    : total ? '前 20 名合计 · 模型估算' : '前 20 名合计';
  document.getElementById('total-revenue').textContent = total ? `约 ${formatModelRmb(total.value)}`
    : history ? formatModelRmb(history.value) : pending ? '正在加载…' : '暂无法估算';
  document.getElementById('total-range').textContent = total ? `候选模型范围 ${modelRange(total)}`
    : history ? `最后记录于北京时间 ${dated(history.firstAt)} 至 ${dated(history.lastAt)}`
    : pending ? '正在采集公开贡献' : '缺少可用于合计的同期估算';
  document.getElementById('total-note').textContent = history ? '仅合计历次可见的去重记录，未补算缺失贡献，不代表当前流水。金额按人民币礼物面值折算。'
    : '金额按人民币礼物面值折算。候选范围反映模型差异，实际值可能超出。';
  document.getElementById('rank-updated').textContent = current.updatedAt ? dated(current.updatedAt) : '等待数据';
  document.getElementById('total-count').textContent = String(current.rows.length || '—');
  document.getElementById('direct-count').textContent = String(current.rows.filter(row => Number.isFinite(row.officialScore)).length);
  document.getElementById('estimate-label').textContent = recordedCount ? '显示历史记录' : '已形成金额估算';
  document.getElementById('estimated-count').textContent = String(recordedCount || current.rows.filter(row => Number.isFinite(row.revenueEstimate?.value)).length);
  document.getElementById('estimate-status').textContent = !pending && missing ? '明细暂缺'
    : current.cycle.running ? `${current.cycle.done} / ${current.cycle.total} 位已检查`
    : current.estimateCycleAt ? `${time(current.estimateCycleAt)} 完成` : '准备计算';
  const error = current.errors?.find(text => text.startsWith('榜单刷新失败'));
  const age = current.updatedAt ? Date.now() - new Date(current.updatedAt).getTime() : 0;
  const stale = age > Math.max(180_000, 2 * (current.refreshIntervalMs || 300_000));
  document.getElementById('status-text').textContent = (error || stale) ? '排名待刷新'
    : !pending && missing ? '金额待更新' : current.updatedAt ? '榜单已连接' : '正在连接榜单';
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
    if (location.hash === '#yinmei-thresholds' && !initialAnchorShown && current.focusThresholds) {
      initialAnchorShown = true;
      document.getElementById('yinmei-thresholds').scrollIntoView({ block: 'start' });
    }
  } catch {
    document.getElementById('status-text').textContent = '连接中断，正在重试';
  } finally {
    // Free instances may be serving requests before the first scan finishes.
    setTimeout(poll, current.estimateCycleAt ? 60_000 : 5_000);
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

let initialAnchorShown = false;
void poll();
