import test from 'node:test';
import assert from 'node:assert/strict';
import { DAY, HOUR, MINUTE, dayStart, emptyLife, putRecord, setSetting, settingsOf } from '../life-core.js';
import { energyCurve, estimateLife } from '../life-state.js';
import { auditDraft, convene, dualityGap, equilibrium, holdCouncil, minutesOfCouncil, scarcity, settleArrears, slotsFromFree, voices, weighOffer } from '../council.js';

const NOW = Date.parse('2026-12-14T07:30:00+08:00');
let seed = 11;
const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };

test('two offices, two slots: the market lands on the hand-solved optimum', () => {
  // 甲只在第一段有用、乙两段一样好、声量相同。手算：乙拿走第二段全部，第一段价格更高时乙不进；c=60,60
  // 甲得 60、乙得 60，两段同价 p=1/60，乙不愿换。
  const slots = [{ capacity: 60 }, { capacity: 60 }];
  const solved = equilibrium(slots, [{ id: 'a', budget: 1, fit: [1, 0.0001] }, { id: 'b', budget: 1, fit: [1, 1] }], { tolerance: 1e-6, maxRounds: 200000 });
  assert.ok(solved.gap <= 1e-6);
  assert.ok(Math.abs(solved.x[0][0] - 60) < 1 && Math.abs(solved.x[1][1] - 60) < 1);
});

test('with a single slot the split is proportional to voice', () => {
  const solved = equilibrium([{ capacity: 120 }], [{ id: 'a', budget: 3, fit: [0.7] }, { id: 'b', budget: 1, fit: [1] }]);
  assert.ok(Math.abs(solved.x[0][0] - 90) < 1e-6 && Math.abs(solved.x[1][0] - 30) < 1e-6);
});

test('random markets: capacity is exact, the certificate is non-negative and no perturbation beats it', () => {
  for (let trial = 0; trial < 25; trial += 1) {
    const slots = Array.from({ length: 3 + Math.floor(rand() * 9) }, () => ({ capacity: 20 + Math.floor(rand() * 180) }));
    const bidders = Array.from({ length: 2 + Math.floor(rand() * 5) }, (_, i) => ({ id: `o${i}`, budget: 1 + rand() * 8, fit: slots.map(() => 0.05 + rand()) }));
    const { x, prices, utility, gap } = equilibrium(slots, bidders, { tolerance: 1e-5, maxRounds: 60000 });
    assert.ok(gap >= 0 && gap <= 1e-3, `gap ${gap}`);
    slots.forEach((slot, j) => assert.ok(Math.abs(x.reduce((sum, row) => sum + row[j], 0) - slot.capacity) < 1e-6));
    assert.ok(Math.abs(dualityGap(bidders, prices, utility) - gap) < 1e-9);
    // 随便挪一点时间给别人，加权对数效用不会变好（超过证书允许的误差）
    const value = table => bidders.reduce((sum, bidder, i) => sum + bidder.budget * Math.log(table[i].reduce((s, v, j) => s + bidder.fit[j] * v, 0)), 0);
    const total = bidders.reduce((sum, bidder) => sum + bidder.budget, 0); const best = value(x);
    for (let k = 0; k < 40; k += 1) {
      const table = x.map(row => [...row]); const j = Math.floor(rand() * slots.length); const from = Math.floor(rand() * bidders.length); const to = Math.floor(rand() * bidders.length);
      const move = table[from][j] * rand(); table[from][j] -= move; table[to][j] += move;
      assert.ok(value(table) <= best + gap * total + 1e-9);
    }
  }
});

test('an office that has enough yields the rest, and nothing is lost', () => {
  const slots = slotsFromFree([{ start: NOW, end: NOW + 5 * HOUR }, { start: NOW + DAY, end: NOW + DAY + 5 * HOUR }], { from: NOW, to: NOW + 3 * DAY, reserve: 0.4 });
  const table = slots.reduce((sum, slot) => sum + slot.capacity, 0);
  const result = convene({ slots, offices: [{ id: 'cai', budget: 9, need: 20, fit: () => 1 }, { id: 'xue', budget: 1, need: 100000, fit: () => 1 }] });
  const got = Object.fromEntries(result.offices.map(row => [row.id, row.minutes]));
  assert.ok(got.cai <= 20 * 1.03, `cai ${got.cai}`);
  assert.ok(got.xue >= table - 22);
  assert.ok(result.yielded.cai > 8);
  const relaxed = convene({ slots, offices: [{ id: 'shen', budget: 2, need: 40, fit: () => 1 }] });
  assert.ok(Math.abs(relaxed.idle + relaxed.offices[0].minutes - table) < 1);
  assert.ok(relaxed.offices[0].minutes <= 41 && relaxed.offices[0].minutes >= 30);
});

test('voice rises with neglect, with the integral bounded; unknown is neutral, not zero', () => {
  const states = [{ id: 'shen', score: 0.1 }, { id: 'xin', score: null }, { id: 'xue', score: 1 }];
  const weights = { shen: 2, xin: 2, xue: 2 };
  const loud = voices({ states, weights });
  assert.ok(loud.shen.value > loud.xin.value && loud.xin.value > loud.xue.value);
  let arrears = {};
  for (let week = 0; week < 40; week += 1) arrears = settleArrears(arrears, states);
  assert.ok(arrears.shen <= 1.5 && arrears.shen > 1);
  assert.equal(arrears.xin, 0);
  assert.equal(arrears.xue, 0);
  assert.ok(voices({ states, weights, arrears }).shen.value <= 2 * (1 + 1.4 + 0.75) + 1e-9);
});

// ---- 从真实形状的数据走完整条链 ----
function week() {
  const free = [];
  for (let day = dayStart(NOW); day < dayStart(NOW) + 7 * DAY; day += DAY) free.push({ start: Math.max(NOW, day + 8 * HOUR), end: day + 11 * HOUR }, { start: day + 14 * HOUR, end: day + 17 * HOUR }, { start: day + 19 * HOUR, end: day + 22 * HOUR });
  return free;
}
function person() {
  let life = emptyLife('t');
  const add = (kind, at, data, id) => { [life] = putRecord(life, { kind, at, data, ...(id ? { id } : {}) }, NOW); };
  for (let i = 0; i < 5; i += 1) add('sleep', dayStart(NOW) - i * DAY + 7 * HOUR, { minutes: 330, from: dayStart(NOW) - i * DAY + 1.5 * HOUR, to: dayStart(NOW) - i * DAY + 7 * HOUR });
  add('move', NOW - DAY, { activity: '跑步', minutes: 30, km: 5 });
  add('mood', NOW - HOUR, { score: 3 });
  add('person', NOW, { name: '妈妈', cadence: 7, lastSeen: '2026-12-01' });
  add('expense', NOW - HOUR, { amount: 12, category: '餐饮', note: '早饭' });
  life = setSetting(life, 'monthBudget', 1800, NOW);
  return life;
}
const XIEYI = { goals: [{ id: 'g1', title: '三维视觉入门', done: false }], logs: [{ kind: 'study', title: '看三维视觉课', date: '2026-12-10', minutes: 60 }] };
const SNAPSHOT = { tasks: [{ id: 't1', title: '控制作业', status: 'active', deadline_at: '2026-12-18T20:00:00+08:00', estimate_minutes: null }] };

test('a full council seats every block inside free time and leaves the reserve alone', () => {
  const life = person(); const free = week(); const settings = settingsOf(life);
  const states = estimateLife({ life, snapshot: SNAPSHOT, xieyi: XIEYI, freeMinutes: 3780, now: NOW });
  const council = holdCouncil({ states, settings, free, curve: energyCurve(life, NOW), now: NOW });
  assert.deepEqual(council.problems, []);
  assert.ok(council.blocks.length >= 6, `${council.blocks.length} blocks`);
  assert.ok(council.gap <= 1e-3);
  const offices = new Set(council.blocks.map(block => block.office));
  for (const id of ['xue', 'shen', 'qin', 'zhi']) assert.ok(offices.has(id), `${id} seated`);
  assert.ok(council.blocks.some(block => block.title === '联系妈妈'));
  assert.ok(council.blocks.reduce((sum, block) => sum + block.minutes, 0) <= council.open * 0.6 + 1);
  assert.match(minutesOfCouncil(council, id => id).lead, /留白/);
});

test('the independent audit catches a block that a broken planner might produce', () => {
  const free = [{ start: NOW + HOUR, end: NOW + 3 * HOUR }];
  const block = (start, minutes) => ({ title: 'x', start, end: start + minutes * MINUTE, minutes });
  const context = { free, now: NOW, reserve: 0.4, from: NOW, to: NOW + DAY };
  assert.deepEqual(auditDraft([block(NOW + HOUR, 60)], context), []);
  assert.ok(auditDraft([block(NOW - HOUR, 30)], context).length >= 1);
  assert.ok(auditDraft([block(NOW + 2.5 * HOUR, 60)], context).length >= 1);
  assert.ok(auditDraft([block(NOW + HOUR, 60), block(NOW + 1.5 * HOUR, 60)], context).length >= 1);
  assert.ok(auditDraft([block(NOW + HOUR, 110)], context).includes('动用了留白'));
});

test('weighing an offer names who pays for it, in minutes and in money', () => {
  const life = person(); const free = week(); const settings = settingsOf(life);
  const states = estimateLife({ life, snapshot: SNAPSHOT, xieyi: XIEYI, freeMinutes: 3780, now: NOW });
  const curve = energyCurve(life, NOW);
  const day = dayStart(NOW) + 5 * DAY;
  const timed = weighOffer({ states, settings, free, curve, now: NOW, offer: { title: '周末团建', start: day + 9 * HOUR, end: day + 21 * HOUR, cost: 200 }, book: states.find(state => state.id === 'cai').book });
  assert.equal(timed.minutes, 720);
  assert.equal(timed.clash, 720 - 120 - 180 - 120);
  assert.equal(timed.wallet.left, 1800 - 12 - 200);
  assert.ok(timed.after.table < timed.before.table);
  assert.equal(timed.after.problems.length, 0);
  assert.ok(timed.after.blocks.every(block => block.end <= day + 9 * HOUR || block.start >= day + 21 * HOUR));
  const heavy = weighOffer({ states, settings, free, curve, now: NOW, offer: { title: '帮忙做展板', minutes: 2900 } });
  assert.ok(heavy.squeezed.length > 0);
  // 不大的事往往谁也没挤到，但留白确实变薄了——这也要说出来
  const light = weighOffer({ states, settings, free, curve, now: NOW, offer: { title: '听讲座', minutes: 120 } });
  assert.equal(light.squeezed.length, 0);
  assert.ok(light.blank.before - light.blank.after >= 100);
  assert.ok(heavy.squeezed.every(row => row.lost > 0));
});

test('the same office is spread over the week when nobody else wants the time', () => {
  const life = person(); const free = week(); const settings = settingsOf(life);
  const states = estimateLife({ life, snapshot: null, xieyi: XIEYI, freeMinutes: 3780, now: NOW });
  const council = holdCouncil({ states, settings, free, curve: energyCurve(life, NOW), now: NOW });
  const days = council.blocks.filter(block => block.office === 'shen').map(block => Math.floor((block.start + 8 * HOUR) / DAY));
  assert.ok(days.length >= 2, `${days.length} 段`);
  for (let i = 1; i < days.length && days.length <= 3; i += 1) assert.ok(days[i] - days[i - 1] >= 2, `隔开：${days}`);
  assert.deepEqual(council.problems, []);
});

test('what an office won is actually seated when there is room', () => {
  const life = person(); const free = week(); const settings = settingsOf(life);
  const states = estimateLife({ life, snapshot: null, xieyi: XIEYI, freeMinutes: 3780, now: NOW });
  const council = holdCouncil({ states, settings, free, curve: energyCurve(life, NOW), now: NOW });
  assert.ok(council.idle > 300, '宽裕的一周');
  for (const row of council.offices) {
    const seated = council.blocks.filter(block => block.office === row.id).reduce((sum, block) => sum + block.minutes, 0);
    assert.ok(seated >= row.minutes * 0.75, `${row.id} 议得 ${Math.round(row.minutes)}，坐下 ${seated}`);
    assert.ok(seated <= row.minutes + 15, `${row.id} 没有多拿`);
  }
  assert.deepEqual(auditDraft(council.blocks, { free, now: NOW, reserve: settings.reserve, from: council.from, to: council.to }), []);
});

test('the wording only claims what the numbers show', () => {
  const voice = (base, deficit) => ({ base, deficit, integral: 0, value: base * (1 + 1.4 * deficit) });
  const slots = [{ day: dayStart(NOW), period: 'chen' }, { day: dayStart(NOW), period: 'mu' }];
  const council = { slots, offices: [{ id: 'shen', minutes: 80 }, { id: 'xue', minutes: 60 }], voices: { shen: voice(3, 0.6), xue: voice(3, 0.1) }, prices: [1, 1], idle: 600, open: 1000, table: 600 };
  const flat = minutesOfCouncil(council, id => id).lines.join('');
  assert.match(flat, /眼下它亏欠得最多/); assert.doesNotMatch(flat, /看得最重|最抢手/); assert.match(flat, /时间宽裕/);
  assert.match(minutesOfCouncil({ ...council, prices: [1, 2.5], idle: 0 }, id => id).lines.join(''), /最冷清时段的 2\.5 倍/);
  assert.deepEqual(scarcity({ prices: [1, 1], idle: 600 }).tone, [0, 0]);
  assert.ok(scarcity({ prices: [1, 2], idle: 0 }).tone[1] > 0.9);
});

test('no free time, no council: it says so instead of inventing a slot', () => {
  const life = person(); const states = estimateLife({ life, now: NOW });
  const council = holdCouncil({ states, settings: settingsOf(life), free: [], now: NOW });
  assert.equal(council.blocks.length, 0);
  assert.match(minutesOfCouncil(council, id => id).lead, /没有能上桌/);
});
