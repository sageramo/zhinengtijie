// 青云：志向是一座山，走到哪、颜色染到哪
import test from 'node:test';
import assert from 'node:assert/strict';
import { addStep, arrange, boardMarkup, currentKeys, investedOf, progressOf, sceneMarkup, sortGoals, trail } from '../peaks.js';
import { normalizeXieyiState, periodKeyFor } from '../xieyi-scroll.js';

const at = text => Date.parse(`${text}+08:00`);
const NOW = at('2026-12-23T12:00:00'); const KEYS = currentKeys(NOW);
const steps = (...done) => done.map((on, i) => ({ id: `s${i}`, title: `第${i}步`, done: on, taskId: null, minutes: 0 }));
const goal = (id, horizon, more = {}) => ({ id, horizon, periodKey: KEYS[horizon], title: `虚构志向${id}`, done: false, steps: [], hours: 0, ...more });
const coverOf = (html, id) => Number(html.match(new RegExp(`data-pk="${id}"[^>]*--c:([\\d.]+)`))[1]);

test('一周里哪一刻算，都落在同一周；一月还在上一年的秋季学期', () => {
  for (const day of ['2026-12-21T00:00:00', '2026-12-23T12:00:00', '2026-12-27T23:59:00']) assert.equal(periodKeyFor('week', at(day)), periodKeyFor('week', at('2026-12-21T00:00:00')), day);
  assert.equal(periodKeyFor('week', at('2027-01-07T20:00:00')), periodKeyFor('week', at('2027-01-04T00:00:00')));
  assert.notEqual(periodKeyFor('week', at('2027-01-10T23:59:00')), periodKeyFor('week', at('2027-01-11T00:01:00')));
  assert.equal(periodKeyFor('term', at('2027-01-13T12:00:00')), '2026-秋', '十二月立的学期志，一月还在');
  assert.equal(periodKeyFor('term', at('2027-03-10T12:00:00')), '2027-春');
});

test('走一步，颜色往上一截；全走完到顶，没拆步的只有山脚一抹', () => {
  const html = sceneMarkup({ now: NOW, goals: [goal('a', 'term'), goal('b', 'month', { steps: steps(true, false, false, false) }), goal('c', 'month', { steps: steps(true, true, true, false) }), goal('d', 'week', { done: true })] });
  assert.ok(coverOf(html, 'a') < coverOf(html, 'b') && coverOf(html, 'b') < coverOf(html, 'c') && coverOf(html, 'c') < 1 && coverOf(html, 'd') > 1);
  assert.match(html, /虚构志向b，走了 1 步，共 4 步/); assert.match(html, /虚构志向d<i>成<\/i>|成<\/i>/);
  assert.match(html, /下一步：<b>第1步<\/b>/, '先说近处的那一步');
});

test('放进日历的一步跟着那件事走：事做完了，就算走过', () => {
  const own = goal('a', 'week', { steps: [{ id: 's', title: '虚构', done: false, taskId: 't1', minutes: 60 }, ...steps(false)] });
  assert.equal(progressOf(own, new Map([['t1', { done: false }]])).walked, 0);
  assert.equal(progressOf(own, new Map([['t1', { done: true }]])).walked, 1);
  assert.equal(investedOf(own, [{ kind: 'study', taskId: 't1', title: '别的', minutes: 30 }, { kind: 'study', title: '虚构志向a 第二遍', minutes: 20 }, { kind: 'study', title: '无关', minutes: 90 }]), 50);
});

test('学期志最高、周志最矮；山不出画，相邻的不是同一座', () => {
  const many = [goal('1', 'term'), goal('2', 'term'), goal('3', 'month'), goal('4', 'month'), goal('5', 'month'), goal('6', 'week'), goal('7', 'week'), goal('8', 'week')];
  const row = arrange(many); const tall = kind => row.filter(peak => peak.goal.horizon === kind).map(peak => peak.tall);
  assert.ok(Math.min(...tall('term')) > Math.max(...tall('month')) && Math.min(...tall('month')) > Math.max(...tall('week')));
  for (const peak of row) { assert.ok(peak.tall <= 0.9); assert.ok(peak.x - peak.wide / 2 > -0.05 && peak.x + peak.wide / 2 < 1.05, `${peak.x}`); }
  row.forEach((peak, i) => { if (i) assert.notEqual(peak.art, row[i - 1].art); });
  const path = trail([[0, 1], [0.5, 0.5], [0.2, 0]]); assert.deepEqual(path.at(1), [0.2, 0]); assert.deepEqual(path.at(0), [0, 1]);
});

test('过了期没走完的不会悄悄消失：问接着走还是放下；登过的另放一处', () => {
  const goals = [goal('a', 'week'), goal('b', 'week', { periodKey: '2026-W40', steps: steps(true, false) }), goal('c', 'term', { periodKey: '2026-春', done: true }), goal('d', 'term', { periodKey: '2025-秋' })];
  const sorted = sortGoals(goals, NOW);
  assert.deepEqual([sorted.now, sorted.stale, sorted.climbed].map(list => list.map(item => item.id).join('')), ['a', 'bd', 'c']);
  const html = boardMarkup({ goals, now: NOW, picked: 'a' });
  assert.match(html, /有 2 条过了日子还没走完/); assert.match(html, /data-pk-carry="b"/); assert.match(html, /从前登过的 1 座/);
});

test('题目原样显示，不当成标签；没有志向时画里留三座淡山，点了就能立', () => {
  const html = sceneMarkup({ now: NOW, goals: [goal('x', 'week', { title: '<img src=x>' })] }) + boardMarkup({ goals: [goal('x', 'week', { title: '<img src=x>' })], picked: 'x', now: NOW });
  assert.doesNotMatch(html, /<img src=x>/);
  assert.equal((sceneMarkup({ now: NOW }).match(/data-pk-seed=/g) || []).length, 3);
});

test('旧的志向没有步骤，读进来补成空的；步骤存取不走样', () => {
  const state = normalizeXieyiState({ goals: [{ id: 'a', horizon: 'week', periodKey: 'k', title: '虚构' }] });
  assert.deepEqual([state.goals[0].steps, state.goals[0].hours], [[], 0]);
  const next = normalizeXieyiState(addStep(state, 'a', '  第一步  ', { minutes: 45 })); assert.equal(next.goals[0].steps[0].title, '第一步'); assert.equal(next.goals[0].steps[0].minutes, 45);
  assert.deepEqual(normalizeXieyiState(next).goals, next.goals); assert.equal(addStep(state, 'a', '   '), state);
});
