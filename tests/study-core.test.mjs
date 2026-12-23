// 伴读的里子：一坐怎么走、存着的怎么拿回来、一起坐过多少、送哪张笺。
import test from 'node:test';
import assert from 'node:assert/strict';
import { SEATS, SLIPS, begin, cleanPlan, emptySitting, follow, leftOf, lineFor, pause, phaseLength, progressOf, resume, reviveSitting, slipAt, slipsFor, spentOf, spoken, together } from '../study-core.js';

const MIN = 60000; const T0 = Date.parse('2026-12-23T14:00:00+08:00');

test('计时认钟不认滴答：隔多久看一眼，剩余都对得上；停下再接着，少的那段不算', () => {
  const sat = begin(emptySitting({ focus: 45, rest: 10, loops: 2 }), T0);
  assert.equal(leftOf(sat, T0 + 20 * MIN), 25 * MIN); assert.equal(spentOf(sat, T0 + 20 * MIN), 20 * MIN);
  assert.equal(leftOf(sat, T0 + 90 * MIN), 0, '过了点就是零，不会变成负数');
  const held = pause(sat, T0 + 20 * MIN); assert.equal(leftOf(held, T0 + 80 * MIN), 25 * MIN);
  const again = resume(held, T0 + 80 * MIN); assert.equal(again.until, T0 + 105 * MIN); assert.equal(progressOf(again, T0 + 80 * MIN).toFixed(3), (20 / 45).toFixed(3));
  assert.equal(resume(emptySitting(), T0).running, false, '没坐下就没有接着');
});

test('一坐的走法：专注 → 歇 → 第二轮 → 坐满；可以停在下一段门口等人', () => {
  let sat = begin(emptySitting({ focus: 25, rest: 5, loops: 2 }), T0);
  sat = follow(sat, T0 + 25 * MIN); assert.deepEqual([sat.phase, sat.round, sat.running, phaseLength(sat)], ['rest', 1, true, 5 * MIN]);
  const waiting = follow(sat, T0 + 30 * MIN, { flow: false }); assert.deepEqual([waiting.phase, waiting.round, waiting.running, waiting.left], ['focus', 2, false, 25 * MIN]);
  sat = follow(resume(waiting, T0 + 40 * MIN), T0 + 65 * MIN); assert.deepEqual([sat.phase, sat.running, sat.left], ['done', false, 0]);
  assert.equal(spentOf(sat, T0 + 99 * MIN), 0); assert.equal(progressOf(sat, T0), 1);
  const restFirst = begin({ ...emptySitting(), round: 0 }, T0, 'rest'); assert.equal(follow(restFirst, T0).round, 1, '先歇再坐，坐的是第一轮');
});

test('计划只收得下合理的数；三种坐法都在界内', () => {
  assert.deepEqual(cleanPlan({ focus: 999, rest: 0, loops: 'x' }), { focus: 120, rest: 1, loops: 2 }); assert.deepEqual(cleanPlan(null), { focus: 45, rest: 10, loops: 2 });
  for (const seat of SEATS) assert.deepEqual(cleanPlan(seat), { focus: seat.focus, rest: seat.rest, loops: seat.loops });
});

test('拿回存着的一坐：走着的接着走，过点的留给人确认，太久远或对不上的不要', () => {
  const sat = begin(emptySitting({ focus: 45 }), T0); const raw = JSON.stringify(sat);
  assert.equal(leftOf(reviveSitting(raw, T0 + 10 * MIN), T0 + 10 * MIN), 35 * MIN);
  const late = reviveSitting(raw, T0 + 60 * MIN); assert.equal(late.running, true); assert.equal(leftOf(late, T0 + 60 * MIN), 0);
  assert.equal(reviveSitting(raw, T0 + 8 * 60 * MIN), null, '到点后超过六小时，不再追问');
  assert.equal(reviveSitting({ ...sat, until: T0 + 500 * MIN }, T0), null, '剩得比一整段还长，是坏数据');
  assert.equal(reviveSitting('{', T0), null); assert.equal(reviveSitting({ phase: 'done' }, T0), null); assert.equal(reviveSitting({ ...pause(sat, T0), left: -1 }, T0), null);
  assert.equal(reviveSitting({ ...begin({ ...emptySitting(), round: 0 }, T0, 'rest') }, T0).round, 0, '先歇的那一段，刷新后还是第零轮');
});

test('一起坐过的日子只认伴读记下的专注；今天还没坐，连着的天数算到昨天', () => {
  const log = (date, minutes, extra = {}) => ({ kind: 'study', source: 'focus', date, minutes, ...extra });
  const logs = [log('2026-12-20', 25), log('2026-12-21', 45), log('2026-12-22', 45), log('2026-12-22', 60), log('2026-12-22', 30, { kind: 'leisure' }), log('2026-12-22', 90, { source: 'manual' }), log('2026-12-15', 45)];
  assert.deepEqual(together(logs, '2026-12-23'), { minutes: 220, today: 0, sittings: 5, days: 4, streak: 3 });
  assert.equal(together([...logs, log('2026-12-23', 25)], '2026-12-23').streak, 4); assert.equal(together(logs, '2026-12-25').streak, 0); assert.equal(together(undefined, '2026-12-25').sittings, 0);
});

test('笺：第几炷就是第几张，翻完从头；每张都有出处', () => {
  assert.equal(slipAt(0).no, 1); assert.equal(slipAt(SLIPS.length).line, SLIPS[0][0]); assert.equal(slipAt(SLIPS.length).no, SLIPS.length + 1);
  assert.equal(slipsFor(3).length, 3); assert.equal(slipsFor(500).length, SLIPS.length); assert.equal(new Set(SLIPS.map(slip => slip[0])).size, SLIPS.length);
  for (const [line, from] of SLIPS) { assert.ok(line.length > 6); assert.match(from, /《.+》/); }
});

test('她只说手上真有的事：没有下一件就不提，没坐过就不报时长', () => {
  const all = (cue, about) => Array.from({ length: 8 }, (_, seed) => lineFor(cue, { ...about, seed })).join('\n');
  assert.doesNotMatch(all('hello', { hour: 15 }), /undefined|null|NaN|「」|已经一起坐了/);
  assert.match(all('hello', { hour: 15, today: 90 }), /已经一起坐了 1 小时 30 分/); assert.match(all('hello', { hour: 15, next: { clock: '16:00', title: '组会' } }), /16:00 有「组会」/);
  assert.match(all('hello', { hour: 1 }), /这么晚/); assert.match(all('start', { title: '写综述', minutes: 45 }), /「写综述」/);
  for (const cue of ['start', 'half', 'tap', 'sip', 'pause', 'leave', 'away', 'resume', 'rest', 'back', 'done', 'tick', 'jot']) assert.doesNotMatch(all(cue, { minutes: 25, left: 3 }), /undefined|null|NaN|「」/, cue);
  assert.equal(spoken(60), '1 小时'); assert.equal(spoken(45), '45 分钟');
});
