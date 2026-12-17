import { historySummary } from './history.mjs';

const WINDOWS = [0.3, 0.5, 0.7];
const METHODS = ['exponential', 'power', 'lognormal'];
const FLOOR = 0.005;
const round = value => Math.round(value * 100) / 100;

// Acklam's inverse normal approximation. Probabilities here stay away from 0/1.
function inverseNormal(p) {
  const a = [-39.6968302866538, 220.946098424521, -275.928510446969, 138.357751867269, -30.6647980661472, 2.50662827745924];
  const b = [-54.4760987982241, 161.585836858041, -155.698979859887, 66.8013118877197, -13.2806815528857];
  const c = [-0.00778489400243029, -0.322396458041136, -2.40075827716184, -2.54973253934373, 4.37466414146497, 2.93816398269878];
  const d = [0.00778469570904146, 0.32246712907004, 2.445134137143, 3.75440866190742];
  if (p < 0.02425 || p > 0.97575) {
    const q = Math.sqrt(-2 * Math.log(Math.min(p, 1 - p)));
    const x = (((((c[0]*q+c[1])*q+c[2])*q+c[3])*q+c[4])*q+c[5]) /
      ((((d[0]*q+d[1])*q+d[2])*q+d[3])*q+1);
    return p < 0.5 ? x : -x;
  }
  const q = p - 0.5, r = q*q;
  return (((((a[0]*r+a[1])*r+a[2])*r+a[3])*r+a[4])*r+a[5])*q /
    (((((b[0]*r+b[1])*r+b[2])*r+b[3])*r+b[4])*r+1);
}

function normalCdf(x) {
  const z = Math.abs(x), t = 1/(1+0.2316419*z);
  // Evaluate the small tail directly to avoid cancellation in lognormal moments.
  const tail = Math.exp(-z*z/2)/Math.sqrt(2*Math.PI)*t*
    (0.319381530+t*(-0.356563782+t*(1.781477937+t*(-1.821255978+t*1.330274429))));
  return x < 0 ? tail : 1-tail;
}

function regression(xs, ys) {
  const xm = xs.reduce((a,b) => a+b, 0)/xs.length;
  const ym = ys.reduce((a,b) => a+b, 0)/ys.length;
  let numerator = 0, denominator = 0;
  for (let i = 0; i < xs.length; i++) {
    numerator += (xs[i]-xm)*(ys[i]-ym);
    denominator += (xs[i]-xm)**2;
  }
  if (!denominator) return null;
  const slope = numerator/denominator, intercept = ym-slope*xm;
  const error = xs.reduce((sum,x,i) => sum+(intercept+slope*x-ys[i])**2,0)/xs.length;
  return { slope, intercept, error };
}

export function fitTail(scores, method, window = 0.3) {
  const n = scores.length, threshold = scores.at(-1);
  if (n < 40 || threshold <= FLOOR || scores.some(value => !Number.isFinite(value) || value <= 0)) return null;
  const ranks = [];
  const begin = Math.max(10, Math.floor(n*window));
  for (let rank = begin; rank <= n; rank += Math.max(1,Math.floor((n-begin)/100))) ranks.push(rank);
  if (ranks.at(-1) !== n) ranks.push(n);
  const ys = ranks.map(rank => Math.log(scores[rank-1]));
  if (method === 'exponential' || method === 'power') {
    const fit = regression(method === 'power' ? ranks.map(Math.log) : ranks, ys);
    if (!fit || fit.slope >= 0) return null;
    const slope = -fit.slope;
    let missing, population;
    if (method === 'exponential') {
      population = n+Math.log(threshold/FLOOR)/slope;
      missing = (threshold-FLOOR)/slope;
    } else {
      population = n*(threshold/FLOOR)**(1/slope);
      if (population > 1e10) return null;
      missing = threshold*n*(Math.abs(slope-1)<1e-8 ? Math.log(population/n) : ((population/n)**(1-slope)-1)/(1-slope));
    }
    return { method, window, n, threshold, slope, population, missing, fitError: fit.error };
  }
  if (method !== 'lognormal') throw new Error(`Unknown tail model: ${method}`);
  let best = null;
  for (let index = 0; index <= 160; index++) {
    const population = n*Math.exp(Math.log(1.005)+index/160*(Math.log(1000)-Math.log(1.005)));
    const fit = regression(ranks.map(rank => inverseNormal(1-(rank-0.5)/population)),ys);
    if (!fit || fit.slope <= 0 || fit.slope > 15 || (best && fit.error >= best.fitError)) continue;
    const sigma = fit.slope;
    const mu = Math.log(threshold)-sigma*inverseNormal(1-n/population);
    const logFactor = Math.log(population)+mu+sigma*sigma/2;
    if (logFactor > 700) continue;
    const probability = normalCdf((Math.log(threshold)-mu-sigma*sigma)/sigma)-normalCdf((Math.log(FLOOR)-mu-sigma*sigma)/sigma);
    const missing = Math.exp(logFactor)*Math.max(0,probability);
    if (!Number.isFinite(missing)) continue;
    best = { method, window, n, threshold, population, missing, mu, sigma, fitError: fit.error, searchBoundary: index === 160 };
  }
  return best;
}

function predictScore(fit, rank) {
  if (fit.method === 'exponential') return fit.threshold*Math.exp(-fit.slope*(rank-fit.n));
  if (fit.method === 'power') return fit.threshold*(rank/fit.n)**-fit.slope;
  return rank >= fit.population ? 0 : Math.exp(fit.mu+fit.sigma*inverseNormal(1-rank/fit.population));
}

export function tailCandidates(contribution, recordedValue = contribution?.value) {
  if (!contribution?.complete || contribution.error || !contribution.contributors?.length) return [];
  const primary = contribution.contributors.filter(row => row.rank <= 2000).sort((a,b) => a.rank-b.rank);
  if (primary.length < 1980 || primary.at(-1).rank < 2000) return [];
  const scores = primary.map(row => row.cents/100);
  if (scores.some(value => value <= 0)) return [];
  const observed = contribution.value;
  const candidates = [];
  for (const method of METHODS) {
    for (const window of WINDOWS) {
      const blockErrors = [];
      const totalErrors = [];
      for (const fraction of [0.5,0.65,0.8]) {
        const cut = Math.floor(scores.length*fraction);
        const fit = fitTail(scores.slice(0,cut),method,window);
        if (!fit) break;
        const actual = scores.slice(cut).reduce((a,b) => a+b,0);
        let prediction = 0;
        for (let rank = cut+1; rank <= scores.length; rank++) prediction += predictScore(fit,rank);
        blockErrors.push(Math.abs(prediction-actual)/actual);
        totalErrors.push(Math.abs(prediction-actual)/observed);
      }
      if (totalErrors.length !== 3) continue;
      const fit = fitTail(scores,method,window);
      if (!fit) continue;
      // The model already predicts the entire missing tail. Historical records
      // are a floor for that tail, never an extra amount added on top of it.
      candidates.push({ value: round(Math.max(observed+fit.missing, recordedValue)), method, window,
        loss: totalErrors.reduce((a,b) => a+b,0)/3,
        blockError: blockErrors.reduce((a,b) => a+b,0)/3 });
    }
  }
  return candidates.sort((a,b) => a.loss-b.loss);
}

export function selectRankedCandidates(groups) {
  if (!groups.length || groups.some(group => !group.length)) return null;
  const forward = groups.map(group => group.map(() => Infinity));
  const previous = groups.map(group => group.map(() => -1));
  forward[0] = groups[0].map(candidate => candidate.loss);
  for (let i = 1; i < groups.length; i++) {
    for (let j = 0; j < groups[i].length; j++) {
      for (let k = 0; k < groups[i-1].length; k++) {
        if (groups[i-1][k].value < groups[i][j].value) continue;
        const loss = forward[i-1][k]+groups[i][j].loss;
        if (loss < forward[i][j]) { forward[i][j] = loss; previous[i][j] = k; }
      }
    }
  }
  let index = forward.at(-1).indexOf(Math.min(...forward.at(-1)));
  if (!Number.isFinite(forward.at(-1)[index])) return null;
  const selected = [];
  for (let i = groups.length-1; i >= 0; i--) { selected[i] = groups[i][index]; index = previous[i][index]; }
  const backward = groups.map(group => group.map(() => false));
  backward.at(-1).fill(true);
  for (let i = groups.length-2; i >= 0; i--) {
    for (let j = 0; j < groups[i].length; j++) {
      backward[i][j] = groups[i+1].some((candidate,k) => backward[i+1][k] && groups[i][j].value >= candidate.value);
    }
  }
  const ranges = groups.map((group,i) => {
    const viable = group.filter((_,j) => Number.isFinite(forward[i][j]) && backward[i][j]);
    return { lower: Math.min(...viable.map(candidate => candidate.value)), upper: Math.max(...viable.map(candidate => candidate.value)) };
  });
  // Sum extrema over entire feasible rank paths, rather than adding marginal extrema.
  function extremeTotal(sign) {
    let costs = groups[0].map(candidate => sign*candidate.value);
    for (let i = 1; i < groups.length; i++) {
      costs = groups[i].map(candidate => sign*candidate.value+Math.min(...groups[i-1].map((prior,k) => prior.value >= candidate.value ? costs[k] : Infinity)));
    }
    return sign*Math.min(...costs);
  }
  return { selected, ranges, lower: round(extremeTotal(1)), upper: round(extremeTotal(-1)) };
}

export function estimateRankings(rankings, contributions, history) {
  const sorted = [...rankings].sort((a,b) => a.rank-b.rank);
  const summaries = sorted.map(row => historySummary(history,row.member,contributions[row.member]));
  const groups = sorted.map((row,i) => Number.isFinite(row.officialScore)
    ? [{ value: row.officialScore, method: 'official', loss: 0, blockError: 0 }]
    : tailCandidates(contributions[row.member],summaries[i].value));
  const selection = selectRankedCandidates(groups);
  const byMember = {};
  for (let i = 0; i < sorted.length; i++) {
    const contribution = contributions[sorted[i].member];
    const candidate = selection?.selected[i];
    byMember[sorted[i].member] = {
      recorded: summaries[i],
      ...(candidate ? { value: candidate.value, ...selection.ranges[i], method: candidate.method,
        window: candidate.window, rankConstrained: true, forecastBlockError: candidate.blockError,
        official: candidate.method === 'official', totalVerified: candidate.method === 'official' } : {}),
      status: candidate ? 'estimated' : 'insufficient-model-data',
      updatedAt: contribution?.error || !contribution?.count ? null : contribution.updatedAt || null,
    };
  }
  return { byMember, aggregate: selection ? {
    value: round(selection.selected.reduce((sum,row) => sum+row.value,0)),
    lower: selection.lower, upper: selection.upper,
    count: sorted.length, totalVerified: false, rangeType: 'feasible-model-scenarios',
  } : null };
}
