import { contributorKey } from './history.mjs';

export const TOP_COUNT = 20;
export const REFRESH_INTERVAL_MS = 60_000;
export const FOCUS_MEMBER = '4116213147109048';

const base = 'https://webcast.amemv.com/magic/api/v4/MjQ3ODgxNjM0ODQ3/ranklist/MjQ3ODgxNjM0ODQ0/';

export function delay(ms) {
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
      return typeof body.data === 'string' ? JSON.parse(body.data) : body.data;
    } catch (error) {
      if (attempt === 3) throw error;
      await delay(600 * attempt);
    }
  }
}

export async function fetchRankings() {
  const data = await fetchData(
    `list?page_num=1&page_size=${TOP_COUNT}&contributor_count=0&guest_count=0&aid=1128`,
  );
  const rankings = (data?.rank_list || []).map(item => ({
    rank: item.rank_info.rank,
    name: item.rank_info.element_info.nick_name,
    member: String(item.rank_info.member),
    officialScore: Number(item.extra?.blurInfo?.score_show?.blur_type) === 2
      ? null : item.rank_info.score,
    display: item.extra?.blurInfo?.score_show?.blur_score || '',
  })).filter(item => item.rank >= 1 && item.rank <= TOP_COUNT).sort((a, b) => a.rank - b.rank);
  if (rankings.length !== TOP_COUNT || new Set(rankings.map(item => item.rank)).size !== TOP_COUNT) {
    throw new Error(`榜单没有完整返回前 ${TOP_COUNT} 名，保留上次结果`);
  }
  return rankings;
}

export async function sumContributors(member) {
  const seen = new Set();
  const contributors = [];
  let cents = 0;
  let pages = 0;
  let duplicates = 0;
  let more = true;
  while (more && pages < 100) {
    const data = await fetchData(
      `contributor_list?page_num=${++pages}&page_size=200&member=${encodeURIComponent(member)}`,
    );
    const list = data?.rank_list;
    // A success response can omit rank_list, even on the first or last page.
    if (!Array.isArray(list) || !list.length) throw new Error('暂未返回公开贡献明细');
    const observedAt = Date.now();
    for (const item of list) {
      const contributor = item.rank_info?.member;
      const score = item.rank_info?.score;
      if (!contributor || (typeof score !== 'number' && typeof score !== 'string') ||
          String(score).trim() === '' || !Number.isFinite(Number(score)) || Number(score) < 0 ||
          Number(item.extra?.blurInfo?.score_show?.blur_type) === 2) {
        throw new Error('贡献者分数格式异常');
      }
      if (seen.has(contributor)) {
        duplicates++;
        continue;
      }
      seen.add(contributor);
      const amount = Math.round(Number(score) * 100);
      cents += amount;
      contributors.push({ key: contributorKey(member, String(contributor)), cents: amount,
        rank: item.rank_info.rank, observedAt });
    }
    more = Boolean(data.has_more);
  }
  if (cents === 0) throw new Error('未取得有效的公开贡献分数');
  return {
    value: cents / 100,
    count: seen.size,
    pages,
    duplicates,
    // Paging through the public list cannot establish the hidden official total.
    complete: !more && duplicates === 0,
    totalVerified: false,
    possibleVisibilityLimit: seen.size >= 2000,
    updatedAt: new Date().toISOString(),
    contributors,
  };
}

export function toPublicRows(rankings, estimates, models = {}) {
  return rankings.filter(item => item.rank <= TOP_COUNT).map(({ member, ...item }) => ({
    ...item,
    isFocus: member === FOCUS_MEMBER,
    revenueEstimate: models[member] || null,
    contribution: estimates[member]?.count > 0 && estimates[member].value > 0 && !estimates[member].error ? {
      ...Object.fromEntries(Object.entries(estimates[member]).filter(([key]) => key !== 'contributors')),
      totalVerified: false,
      possibleVisibilityLimit: estimates[member].count >= 2000,
    } : null,
  }));
}
