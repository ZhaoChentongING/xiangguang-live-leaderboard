import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyHistory, contributorKey, recordContributions, mergeHistory, historySummary, FOCUS_MEMBER, publicFocusThresholds } from '../history.mjs';
import { toCny } from '../money.js';
import { fitTail, tailCandidates, selectRankedCandidates } from '../estimator.mjs';
import { toPublicRows } from '../data-source.mjs';
import { compareWithFocus } from '../comparison.js';

const timestamp = new Date('2026-12-09T12:00:00Z').getTime();
const donor = (id,cents,offset=0,rank=1) => ({ key: contributorKey('123',id), cents, observedAt: timestamp+offset, rank });

const capturedAt = Date.parse('2026-12-15T02:32:29.304Z');
function pairScan(when) {
  return {complete:true,contributors:[
    {...donor('low',30000,0,1000),observedAt:when},
    {...donor('high',45000,0,'800'),observedAt:when-1000},
  ]};
}

test('thresholds recover the archived pair in nominal units with the original timestamp', t => {
  t.mock.method(Date,'now',()=>capturedAt+3600000);
  const pair = publicFocusThresholds(emptyHistory(),{});
  assert.deepEqual(pair,{yinlang800:40311,yinlang1000:28895,updatedAt:new Date(capturedAt).toISOString(),historical:true});
  assert.equal(toCny(pair.yinlang800/100),4031.1);
  assert.equal(toCny(pair.yinlang1000/100),2889.5);
  assert.equal(toCny((pair.yinlang800-pair.yinlang1000)/100),1141.6);
});

test('thresholds use the focus ranks, survive a restart and never regress on older merges', t => {
  const when = capturedAt+120000;
  t.mock.method(Date,'now',()=>when);
  const history=emptyHistory();
  const scan=pairScan(when);
  recordContributions(history,'123',scan);
  assert.equal(publicFocusThresholds(history,{'123':scan}).yinlang800,40311);
  recordContributions(history,FOCUS_MEMBER,scan);
  const valid=publicFocusThresholds(history,{[FOCUS_MEMBER]:scan});
  assert.deepEqual(valid,{yinlang800:45000,yinlang1000:30000,updatedAt:new Date(when).toISOString(),historical:false});
  const restored=mergeHistory(emptyHistory(),JSON.parse(JSON.stringify(history)));
  recordContributions(restored,FOCUS_MEMBER,pairScan(when-60000));
  assert.deepEqual(publicFocusThresholds(restored,{}),{...valid,historical:true});
});

test('partial, duplicated, inconsistent and separated scans cannot replace a good pair', t => {
  const when = capturedAt+120000;
  t.mock.method(Date,'now',()=>when);
  const history=emptyHistory();
  const scan=pairScan(when);
  const [low,high]=scan.contributors;
  const prior=publicFocusThresholds(history,{});
  for (const bad of [
    {complete:false},{error:'no data'},{duplicates:1},{contributors:[]},
    {contributors:[low]},{contributors:[high]},{contributors:[low,high,high]},
    {contributors:[low,{...high,observedAt:when-61000}]},
    {contributors:[low,{...high,cents:100}]},{contributors:[high,{...low,cents:0}]},
  ]) {
    const candidate={...scan,...bad};
    recordContributions(history,FOCUS_MEMBER,candidate);
    assert.deepEqual(publicFocusThresholds(history,{[FOCUS_MEMBER]:candidate}),prior);
  }
});

test('history replaces cumulative scores, preserves absent people, and accepts official decreases', () => {
  const history = emptyHistory();
  recordContributions(history,'123',{ contributors:[donor('a',100),donor('b',200)] });
  const latest = { contributors:[donor('a',150,20),donor('c',300,20)] };
  recordContributions(history,'123',latest);
  assert.equal(historySummary(history,'123',latest).value,6.5);
  assert.equal(historySummary(history,'123',latest).absentValue,2);
  recordContributions(history,'123',{ contributors:[donor('a',20,30)] });
  recordContributions(history,'123',{ contributors:[donor('a',999,10)] });
  assert.equal(historySummary(history,'123',latest).value,5.2);
});

test('history sources are scoped to the activity and malformed merges leave retained data intact', () => {
  const history = emptyHistory();
  recordContributions(history,'123',{ contributors:[donor('a',100)] });
  const before = JSON.stringify(history);
  assert.throws(() => mergeHistory(history,{ ...emptyHistory(), activity:'other' }));
  assert.throws(() => mergeHistory(history,{ ...emptyHistory(), anchors:{ '123':{
    [contributorKey('123','b')]:[200,timestamp], invalid:[-1,timestamp],
  } } }));
  assert.equal(JSON.stringify(history),before);
  assert.notEqual(contributorKey('123','a'),contributorKey('456','a'));
});

test('public leaderboard does not contain contributor identities or per-person observation arrays', () => {
  const rows = toPublicRows([{ rank:1,member:'123',officialScore:null }],{
    '123':{ value:1,count:1,contributors:[donor('private-user-id',100)] },
  });
  assert.equal('contributors' in rows[0].contribution,false);
  assert.equal(JSON.stringify(rows).includes('private-user-id'),false);
});

test('exponential fit recovers the analytic missing tail of a known distribution', () => {
  const scores = Array.from({ length:2000 },(_,i) => 100*Math.exp(-0.001*(i+1)));
  const fit = fitTail(scores,'exponential',0.5);
  const actual = (scores.at(-1)-0.005)/0.001;
  assert.ok(Math.abs(fit.missing/actual-1)<1e-9);
  assert.ok(fitTail(scores,'lognormal').missing>0);
});

test('partial scans are not projected and historical tail recovery is never added twice', () => {
  const contributors = Array.from({ length:2000 },(_,i) => donor(String(i),Math.round(10000*Math.exp(-0.001*(i+1))),0,i+1));
  const value = contributors.reduce((sum,row) => sum+row.cents,0)/100;
  const contribution = { value,complete:true,contributors };
  assert.deepEqual(tailCandidates({ ...contribution,complete:false }),[]);
  assert.deepEqual(tailCandidates({ ...contribution,contributors:contributors.slice(0,1000) }),[]);
  const baseline = tailCandidates(contribution,value);
  const withHistory = tailCandidates(contribution,value+1);
  assert.ok(baseline.length>0);
  assert.deepEqual(withHistory.map(row => row.value),baseline.map(row => row.value));
  const knownFloor = value+1_000_000;
  assert.ok(tailCandidates(contribution,knownFloor).every(row => row.value===Math.round(knownFloor*100)/100));
});

test('rank selection chooses existing candidate amounts and total ranges match exhaustive feasible paths', () => {
  const groups = [
    [{ value:300,loss:4 },{ value:200,loss:0 }],
    [{ value:250,loss:0 },{ value:180,loss:1 }],
    [{ value:100,loss:0 },{ value:190,loss:0.5 }],
  ];
  const feasible = [];
  for (const a of groups[0]) for (const b of groups[1]) for (const c of groups[2]) {
    if (a.value>=b.value && b.value>=c.value) feasible.push({ values:[a.value,b.value,c.value],
      sum:a.value+b.value+c.value,loss:a.loss+b.loss+c.loss });
  }
  feasible.sort((a,b) => a.loss-b.loss);
  const result = selectRankedCandidates(groups);
  assert.deepEqual(result.selected.map(row => row.value),feasible[0].values);
  assert.equal(result.lower,Math.min(...feasible.map(row => row.sum)));
  assert.equal(result.upper,Math.max(...feasible.map(row => row.sum)));
  assert.equal(selectRankedCandidates([[{ value:1,loss:0 }],[{ value:2,loss:0 }]]),null);
  assert.equal(selectRankedCandidates([[]]),null);
});

test('focus gaps compare two model estimates together and retain the overlapping model range', () => {
  const rows = [
    { rank:1,isFocus:true,officialScore:null,contribution:{ value:90,complete:true },revenueEstimate:{ value:120,lower:100,upper:140 } },
    { rank:2,officialScore:null,contribution:{ value:100,complete:true },revenueEstimate:{ value:110,lower:105,upper:130 } },
  ];
  const result = compareWithFocus(rows).nextComparison;
  assert.equal(result.basis,'model');
  assert.equal(result.difference,10);
  assert.deepEqual(result.differenceRange,{ lower:0,upper:35 });
  delete rows[1].revenueEstimate;
  const fallback = compareWithFocus(rows).nextComparison;
  assert.equal(fallback.basis,'contribution');
  assert.equal(fallback.difference,-10);
});
