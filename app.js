const rowsNode = document.getElementById('rows');
const searchNode = document.getElementById('search');
let current = { rows: [], updatedAt: null, cycle: { running: false, done: 0, total: 0 } };

const number = value => Number(value).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const time = iso => iso ? new Date(iso).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '等待数据';

function make(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined) node.textContent = value;
  return node;
}

function renderRows() {
  const query = searchNode.value.trim().toLowerCase();
  const rows = current.rows.filter(row => row.name.toLowerCase().includes(query));
  rowsNode.replaceChildren();
  if (!rows.length) {
    rowsNode.append(make('p', 'empty', current.rows.length ? '没有找到这位主播' : '正在加载榜单…'));
    return;
  }
  const fragment = document.createDocumentFragment();
  for (const row of rows) {
    const card = make('article', `rank-row ${row.rank <= 3 ? `top top-${row.rank}` : ''}`);
    const rank = make('div', 'rank', row.rank <= 3 ? `0${row.rank}` : String(row.rank).padStart(2, '0'));
    const name = make('div', 'anchor-name', row.name);
    const info = make('div', 'anchor-info');
    info.append(name);

    const isOfficial = row.officialScore !== null;
    const value = isOfficial ? row.officialScore : row.contribution?.value;
    const score = make('div', 'score');
    score.append(make('strong', '', value === undefined ? '计算中…' : number(value)));
    score.append(make('span', isOfficial ? 'tag tag-official' : 'tag tag-estimate', isOfficial ? '官方分数' : '贡献合计'));
    if (!isOfficial && row.contribution?.updatedAt) {
      const suffix = row.contribution.complete ? '' : ' · 数据波动';
      score.append(make('small', '', `${time(row.contribution.updatedAt)} 更新${suffix}`));
    }
    card.append(rank, info, score);
    fragment.append(card);
  }
  rowsNode.append(fragment);
}

function render() {
  document.getElementById('rank-updated').textContent = time(current.updatedAt);
  document.getElementById('total-count').textContent = String(current.rows.length || '—');
  document.getElementById('direct-count').textContent = String(current.rows.filter(row => row.officialScore !== null).length || '—');
  document.getElementById('estimated-count').textContent = String(current.rows.filter(row => row.officialScore === null && row.contribution?.value !== undefined).length || '—');
  document.getElementById('estimate-status').textContent = current.cycle.running
    ? `${current.cycle.done} / ${current.cycle.total} 位已更新`
    : current.estimateCycleAt ? `${time(current.estimateCycleAt)} 完成` : '准备计算';
  const error = current.errors?.[0];
  document.getElementById('status-text').textContent = error || (current.updatedAt ? '榜单已连接' : '正在连接榜单');
  document.getElementById('refresh-note').textContent = current.refreshIntervalMs === 30_000
    ? '官方排名约每 30 秒更新 · 贡献合计逐项计算'
    : '云端约每 5 分钟更新 · 页面每 30 秒检查';
  renderRows();
}

async function poll() {
  try {
    const response = await fetch('./leaderboard.json', { cache: 'no-store' });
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
setInterval(poll, 30_000);
