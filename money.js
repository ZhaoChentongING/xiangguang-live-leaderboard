// Activity rule: 1 声浪值 = 100 音浪 = 100 点赞 (likes capped at 100 声浪值).
// Source: https://v.douyin.com/UiPP3I4uGh4/
// Reference gift value: 10 音浪 ≈ CNY 1. Likes and contributor totals make
// this a nominal equivalent, not a measured payment or creator payout.
export const CNY_PER_SCORE = 10;

export function toCny(score) {
  if (typeof score !== 'number' || !Number.isFinite(score)) return null;
  return Math.round(score * 100) * CNY_PER_SCORE / 100;
}

const currency = new Intl.NumberFormat('zh-CN', {
  style: 'currency',
  currency: 'CNY',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatRmb(score, signed = false) {
  const amount = toCny(score);
  if (amount === null) return '—';
  if (!signed || amount === 0) return currency.format(amount);
  return `${amount > 0 ? '+' : '−'}${currency.format(Math.abs(amount))}`;
}

export function formatModelRmb(score, signed = false) {
  const amount = toCny(score);
  if (amount === null) return '—';
  const sign = signed && amount !== 0 ? amount > 0 ? '+' : '−' : amount < 0 ? '−' : '';
  return `${sign}${(Math.abs(amount)/10_000).toLocaleString('zh-CN',{ minimumFractionDigits:1,maximumFractionDigits:1 })} 万元`;
}
