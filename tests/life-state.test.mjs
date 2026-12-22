import test from 'node:test';
import assert from 'node:assert/strict';
import { DAY, HOUR, dayStart, dropRecord, emptyLife, putRecord, recordsOf, setSetting } from '../life-core.js';
import { energyCurve, estimateLife, habits, kinship, ledger, nights, related, sleepDebt } from '../life-state.js';

const NOW = Date.parse('2026-12-15T10:00:00+08:00');
const fill = rows => rows.reduce((life, [kind, at, data, id]) => putRecord(life, { kind, at, data, ...(id ? { id } : {}) }, NOW)[0], emptyLife('t'));
const slept = (minutesList, wake = 7) => minutesList.map((minutes, i) => { const to = dayStart(NOW) - (minutesList.length - 1 - i) * DAY + wake * HOUR; return ['sleep', to, { minutes, from: to - minutes * 60000, to }]; });

test('nothing recorded means unknown in every office, never zero', () => {
  const states = estimateLife({ life: emptyLife('t'), now: NOW });
  assert.equal(states.length, 6);
  for (const state of states) { assert.equal(state.score, null, state.id); assert.ok(state.ask, state.id); assert.ok(state.headline, state.id); }
});

test('sleep debt accumulates, fades, and is repaid by longer nights', () => {
  const debt = list => sleepDebt(nights(fill(slept(list)), NOW), 480, NOW);
  assert.equal(debt([480, 480, 480]), 0);
  assert.equal(debt([360]), 120);
  assert.ok(debt([360, 360]) > debt([360]));
  assert.ok(debt([360, 600]) < debt([360, 480]));
  assert.ok(debt([360, 480, 480, 480]) < 60);
  assert.equal(sleepDebt([], 480, NOW), null);
});

test('the energy curve wakes with you, dips after lunch, sinks at night, and short sleep lowers it', () => {
  const rested = energyCurve(fill(slept([480, 480, 480])), NOW);
  const tired = energyCurve(fill(slept([270, 270, 270])), NOW);
  assert.equal(rested.points.length, 97);
  for (const point of rested.points) assert.ok(point.mean >= 0 && point.mean <= 1);
  assert.ok(rested.at(3) < 0.1 && rested.at(10) > 0.4);
  assert.ok(rested.at(23.5) < rested.at(10));
  assert.ok(rested.dip.mean < rested.peak.mean);
  assert.ok(rested.peak.hour - rested.wake >= 1.5 && rested.peak.hour - rested.wake <= 4, `清醒的峰在上午：醒后 ${rested.peak.hour - rested.wake} 小时`);
  assert.ok(rested.dip.hour - rested.wake >= 5.5 && rested.dip.hour - rested.wake <= 7.5, `低谷在午后：醒后 ${rested.dip.hour - rested.wake} 小时`);
  const mean = curve => curve.points.filter(point => point.hour >= 9 && point.hour <= 21).reduce((sum, point) => sum + point.mean, 0);
  assert.ok(mean(tired) < mean(rested));
  assert.ok(energyCurve(emptyLife('t'), NOW).band > rested.band);
});

test('what you report pulls the estimate toward you and narrows the band', () => {
  const base = fill(slept([480, 480]));
  const before = energyCurve(base, NOW);
  let life = base;
  for (const hour of [9, 9.5, 10]) [life] = putRecord(life, { kind: 'energy', at: dayStart(NOW) + hour * HOUR, data: { score: 1 } }, NOW);
  const after = energyCurve(life, NOW);
  assert.ok(after.at(10) < before.at(10));
  assert.ok(after.band < before.band);
  assert.equal(after.observations, 3);
});

test('kinship cools to one half exactly at the wished cadence, and birthdays wrap the year', () => {
  const life = fill([['person', NOW, { name: '妈妈', cadence: 7, lastSeen: '2026-12-08', birthday: '01-05' }, 'lr-m'], ['person', NOW, { name: '阿岩', cadence: 30 }, 'lr-y'], ['contact', NOW - HOUR, { person: '阿岩', way: '吃饭' }]]);
  const [mum, friend] = kinship(life, NOW);
  assert.equal(mum.name, '妈妈');
  assert.ok(Math.abs(mum.warmth - 0.5) < 1e-9 && mum.overdue);
  assert.equal(mum.birthdayIn, 21);
  assert.equal(friend.days, 0);
  assert.equal(friend.warmth, 1);
});

test('the ledger sets fixed bills aside until they are paid', () => {
  let life = fill([['expense', dayStart(NOW) - 3 * DAY, { amount: 400, category: '日用', note: '超市' }], ['expense', NOW, { amount: 30, category: '餐饮', note: '午饭' }], ['expense', dayStart(NOW) - 40 * DAY, { amount: 999, category: '其他', note: '上个月' }], ['bill', NOW, { name: '话费', amount: 50, day: 20 }], ['bill', NOW, { name: '网费', amount: 60, day: 3 }]]);
  life = setSetting(life, 'monthBudget', 1850, NOW);
  const book = ledger(life, NOW);
  assert.equal(book.spent, 430);
  assert.equal(book.reserved, 50); // 网费 3 号已过，不再预留
  assert.equal(book.left, 1370);
  assert.equal(book.daysLeft, 17);
  assert.ok(Math.abs(book.perDay - 1400 / 17) < 1e-9);
  assert.ok(Math.abs(book.allowance - (1400 / 17 - 30)) < 1e-9);
  [life] = putRecord(life, { kind: 'expense', at: NOW, data: { amount: 50, category: '通讯', note: '交了话费' } }, NOW);
  assert.equal(ledger(life, NOW).reserved, 0);
  assert.equal(ledger(setSetting(life, 'monthBudget', null, NOW + 1), NOW).left, null);
});

test('habit strength grows with practice and survives one missed day', () => {
  let life = fill([['routine', NOW, { name: '背单词', perWeek: 7 }, 'lr-r']]);
  for (let i = 20; i >= 0; i -= 1) if (i !== 5) [life] = putRecord(life, { kind: 'habit', at: NOW - i * DAY, data: { routine: 'lr-r' } }, NOW);
  const [habit] = habits(life, NOW);
  assert.ok(habit.done && habit.strength > 0.7 && habit.strength <= 1);
  assert.equal(habit.recent.filter(Boolean).length, 13);
  const today = recordsOf(life, 'habit').at(-1);
  assert.equal(habits(dropRecord(life, today.id, NOW), NOW)[0].done, false);
});

test('study and aspiration read the existing workbench data', () => {
  const snapshot = { tasks: [{ id: 'a', title: '控制作业', status: 'active', deadline_at: '2026-12-18T20:00:00+08:00', estimate_minutes: 120 }, { id: 'b', title: '旧作业', status: 'active', deadline_at: '2026-12-10T20:00:00+08:00' }, { id: 'c', title: '已交', status: 'done', deadline_at: '2026-12-16T20:00:00+08:00' }] };
  const xieyi = { goals: [{ id: 'g', title: '三维视觉', done: false }], logs: [{ kind: 'study', title: '三维视觉课', date: '2026-12-14', minutes: 90 }] };
  const by = Object.fromEntries(estimateLife({ life: emptyLife('t'), snapshot, xieyi, freeMinutes: 1200, now: NOW }).map(state => [state.id, state]));
  assert.equal(by.xue.late.length, 1);
  assert.equal(by.xue.due.length, 1);
  assert.equal(by.zhi.minutes, 90);
  assert.ok(by.zhi.score > 0 && by.zhi.score < 1);
  assert.ok(related('三维视觉', '看三维课') && !related('三维视觉', '背单词'));
});
