import test from 'node:test';
import assert from 'node:assert/strict';
import { DAY, HOUR, absorb, beijingDay, cleanRecord, compact, createLifeStore, dayStart, dropRecord, emptyLife, isHlc, lifeScope, mergeRecords, nextHlc, parseLife, putRecord, recordsOf, restoreRecord, serializeLife, setSetting, settingsOf, weekStartOf } from '../life-core.js';

const NOW = Date.parse('2026-12-15T10:00:00+08:00');
let seed = 7;
const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const pick = list => list[Math.floor(rand() * list.length)];
/** 三台设备各写各的：同一批编号反复被新建、修改、删除。 */
function scramble(device, ids, steps) {
  let life = emptyLife(device);
  for (let i = 0; i < steps; i += 1) {
    const id = pick(ids); const at = NOW + Math.floor(rand() * 5000);
    life = rand() < 0.25 ? dropRecord(life, id, at) : putRecord(life, { id, kind: 'expense', at, data: { amount: 1 + Math.floor(rand() * 90), category: '餐饮', note: device } }, at)[0];
  }
  return life.records;
}
const canon = records => JSON.stringify(Object.keys(records).sort().map(id => records[id]));

test('merging satisfies commutativity, associativity and idempotence over random histories', () => {
  const ids = ['lr-a', 'lr-b', 'lr-c', 'lr-d', 'lr-e'];
  for (let round = 0; round < 60; round += 1) {
    const [a, b, c] = [scramble('aaa', ids, 12), scramble('bbb', ids, 12), scramble('ccc', ids, 12)];
    const merge = (x, y) => mergeRecords(x, y).records;
    assert.equal(canon(merge(a, b)), canon(merge(b, a)));
    assert.equal(canon(merge(merge(a, b), c)), canon(merge(a, merge(b, c))));
    assert.equal(canon(merge(a, a)), canon(a));
    assert.equal(mergeRecords(merge(a, b), b).changed, 0);
  }
});

test('a deleted record is not resurrected by an older edit arriving late', () => {
  let [phone, record] = putRecord(emptyLife('phone'), { id: 'lr-x', kind: 'mood', data: { score: 4 } }, NOW);
  let laptop = absorb(emptyLife('laptop'), [record]);
  laptop = dropRecord(laptop, 'lr-x', NOW + 1000);
  phone = absorb(phone, Object.values(laptop.records));
  assert.equal(recordsOf(phone, 'mood').length, 0);
  phone = absorb(phone, [record]);
  assert.equal(recordsOf(phone, 'mood').length, 0);
});

test('the logical clock keeps rising when the device clock falls back', () => {
  let clock = nextHlc('', NOW, 'aa');
  for (let i = 0; i < 40; i += 1) { const next = nextHlc(clock, NOW - i * HOUR, 'aa'); assert.ok(next > clock); assert.ok(isHlc(next)); clock = next; }
  // 见过别的设备更晚的时刻，自己接下来写的仍然更大
  const [, far] = putRecord(emptyLife('fast'), { id: 'lr-f', kind: 'mood', data: { score: 1 } }, NOW + DAY);
  const life = absorb(emptyLife('slow'), [far]);
  const [, mine] = putRecord(life, { id: 'lr-f', kind: 'mood', data: { score: 5 } }, NOW);
  assert.ok(mine.hlc > far.hlc);
});

test('records keep only known fields and reject half-filled entries whole', () => {
  const [, record] = putRecord(emptyLife('d'), { kind: 'expense', data: { amount: '18.5', category: '乱写', note: ' 午饭 ', evil: '<script>' } }, NOW);
  assert.deepEqual(record.data, { amount: 18.5, category: '其他', note: '午饭' });
  assert.throws(() => putRecord(emptyLife('d'), { kind: 'expense', data: { note: '没有金额' } }, NOW));
  assert.throws(() => putRecord(emptyLife('d'), { kind: 'constructor', data: {} }, NOW));
  assert.equal(cleanRecord({ id: '__proto__', hlc: record.hlc, kind: 'mood', at: NOW, data: { score: 3 } }), null);
  assert.equal(putRecord(emptyLife('d'), { kind: 'read', data: { title: 'x', url: 'javascript:alert(1)' } }, NOW)[1].data.url, '');
});

test('undo returns the earlier version, and removes what did not exist before', () => {
  let [life, first] = putRecord(emptyLife('d'), { id: 'lr-u', kind: 'mood', data: { score: 2 } }, NOW);
  [life] = putRecord(life, { id: 'lr-u', kind: 'mood', data: { score: 5 } }, NOW + 1);
  life = restoreRecord(life, 'lr-u', first, NOW + 2);
  assert.equal(recordsOf(life, 'mood')[0].data.score, 2);
  life = restoreRecord(life, 'lr-u', undefined, NOW + 3);
  assert.equal(recordsOf(life, 'mood').length, 0);
});

test('settings are one card per key, so two devices changing different keys do not collide', () => {
  const base = emptyLife('a');
  const a = setSetting(base, 'monthBudget', 1800, NOW);
  const b = setSetting(emptyLife('b'), 'weights', { shen: 5, xue: 99 }, NOW);
  const merged = settingsOf(absorb(a, Object.values(b.records)));
  assert.equal(merged.monthBudget, 1800);
  assert.equal(merged.weights.shen, 5);
  assert.equal(merged.weights.xue, 3); // 超范围回到默认
  assert.equal(settingsOf(setSetting(a, 'monthBudget', null, NOW + 5)).monthBudget, null);
  assert.throws(() => setSetting(base, 'sleepNeed', 9000));
  assert.throws(() => setSetting(base, 'nope', 1));
});

test('storage round-trips, keeps accounts apart and never overwrites what it cannot read', () => {
  const held = new Map();
  const storage = { getItem: key => held.get(key) ?? null, setItem: (key, value) => held.set(key, value) };
  const mine = createLifeStore({ storage, scope: 'user:1' });
  const [life] = putRecord(mine.read(), { kind: 'sleep', data: { minutes: 440 } }, NOW);
  assert.deepEqual(mine.write(life), { ok: true });
  assert.deepEqual(mine.read().records, life.records);
  assert.equal(Object.keys(createLifeStore({ storage, scope: 'guest' }).read().records).length, 0);
  held.set('sixu.life.v1:guest', '{broken');
  const guest = createLifeStore({ storage, scope: 'guest' });
  guest.write(putRecord(guest.read(), { kind: 'mood', data: { score: 3 } }, NOW)[0]);
  assert.equal(held.get('sixu.life.v1:guest:unreadable'), '{broken');
  assert.equal(recordsOf(guest.read(), 'mood').length, 1);
  const full = createLifeStore({ storage: { getItem: () => null, setItem: () => { throw new Error('QuotaExceeded'); } }, scope: 'guest' });
  assert.equal(full.write(life).ok, false);
  assert.equal(lifeScope({ user: { id: 9 } }), 'user:9');
  assert.equal(lifeScope(null), 'guest');
});

test('tombstones survive 200 days, then go; live records stay', () => {
  let [life] = putRecord(emptyLife('d'), { id: 'lr-k', kind: 'mood', data: { score: 3 } }, NOW);
  life = dropRecord(putRecord(life, { id: 'lr-z', kind: 'mood', data: { score: 3 } }, NOW)[0], 'lr-z', NOW + 1);
  assert.equal(Object.keys(compact(life, NOW + 100 * DAY).records).length, 2);
  assert.deepEqual(Object.keys(compact(life, NOW + 201 * DAY).records), ['lr-k']);
  assert.deepEqual(parseLife(serializeLife(life)).records, life.records);
  assert.throws(() => parseLife('{"schema":99}'));
});

test('days and weeks follow Beijing, whatever the machine timezone', () => {
  const late = Date.parse('2026-12-14T00:30:00+08:00'); // UTC 仍是 13 日
  assert.equal(beijingDay(late), '2026-12-14');
  assert.equal(beijingDay(dayStart(late)), '2026-12-14');
  assert.equal(beijingDay(weekStartOf(Date.parse('2026-12-20T23:30:00+08:00'))), '2026-12-14');
});
