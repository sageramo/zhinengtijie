import test from 'node:test';
import assert from 'node:assert/strict';
import { beijingClock, beijingDay, emptyLife, putRecord } from '../life-core.js';
import { entryText, parseLife, readNumber } from '../life-parse.js';

const NOW = Date.parse('2026-12-15T21:00:00+08:00'); // 周二
const read = (text, life = null) => parseLife(text, { now: NOW, life });
const kinds = text => read(text).entries.map(entry => entry.kind).join(',');

test('Chinese numerals read the way people say them', () => {
  for (const [text, value] of [['二十三', 23], ['两百五', 250], ['一百零五', 105], ['一千二', 1200], ['一万二', 12000], ['十', 10], ['3.5', 3.5], ['半', 0.5]]) assert.equal(readNumber(text), value, text);
  for (const text of ['', '几', '三天', '百']) assert.equal(readNumber(text), null, text);
});

test('one breath becomes entries for four different offices', () => {
  const { entries, rest } = read('午饭23，和室友吃的，昨晚一点睡八点起，跑了5公里');
  const by = Object.fromEntries(entries.map(entry => [entry.kind, entry]));
  assert.equal(rest, '');
  assert.deepEqual([by.expense.data.amount, by.expense.data.category], [23, '餐饮']);
  assert.equal(by.contact.data.person, '室友');
  assert.equal(by.sleep.data.minutes, 420);
  assert.deepEqual([by.move.data.km, by.move.data.estimated], [5, true]);
  assert.equal(beijingDay(by.move.at), '2026-12-15'); // 「昨晚」只管睡觉，不把跑步带到昨天
});

test('anything about the future goes back to the planner word for word', () => {
  for (const text of ['明天下午三点开组会', '提醒我周五交作业', '周四前要交200块班费', '要不要买那个五百块的舵机？', '记得给妈妈打电话', '准备跑5公里']) {
    const result = read(text);
    assert.deepEqual(result.entries, [], text);
    assert.equal(result.rest, text);
  }
  const mixed = read('打车35，明天九点去医院');
  assert.equal(mixed.entries.length, 1);
  assert.equal(mixed.rest, '明天九点去医院');
});

test('a long notice is never mined for spending', () => {
  const notice = `各位同学：请于12月20日前缴纳体检费50元。${'详细安排见附件。'.repeat(4)}`;
  assert.deepEqual(read(notice), { entries: [], rest: notice });
});

test('numbers that are not money stay out of the ledger', () => {
  for (const text of ['看了30页书', '吃了3个包子', '上了2节课', '早饭8点吃的']) assert.ok(!kinds(text).includes('expense'), text);
  assert.equal(read('早饭八块五').entries[0].data.amount, 8.5);
  assert.equal(read('花了200买衣服').entries[0].data.note, '买衣服');
  assert.equal(read('和室友吃饭花了50').entries.find(entry => entry.kind === 'expense').data.note, '和室友吃饭');
  assert.equal(read('妈妈给我转了1500生活费').entries[0].kind, 'income');
});

test('sleep crosses midnight correctly and is filed under the day you woke', () => {
  const cases = [['昨晚十一点半睡，七点起', 450, '23:30'], ['十二点睡的，八点起床', 480, '00:00'], ['凌晨两点才睡，九点半起', 450, '02:00']];
  for (const [text, minutes, from] of cases) {
    const [entry] = read(text).entries;
    assert.equal(entry.data.minutes, minutes, text);
    assert.equal(beijingClock(entry.data.from), from, text);
    assert.equal(beijingDay(entry.at), '2026-12-15', text);
  }
  assert.equal(read('昨晚睡了六个半小时').entries[0].data.minutes, 390);
});

test('feelings are read with their negations', () => {
  assert.equal(read('今天很开心').entries[0].data.score, 5);
  assert.equal(read('不开心').entries[0].data.score, 2);
  assert.equal(read('不焦虑了').entries[0].data.score, 4);
  assert.equal(read('心情3分').entries[0].data.score, 3);
  assert.equal(read('困死了').entries[0].kind, 'energy');
});

test('past weekdays resolve backwards, and people and habits you saved are recognised', () => {
  assert.equal(beijingDay(read('周日花了200买衣服').entries[0].at), '2026-12-13');
  let life = emptyLife('d');
  [life] = putRecord(life, { kind: 'person', data: { name: '阿岩' } }, NOW);
  const [next, routine] = putRecord(life, { kind: 'routine', data: { name: '背单词' } }, NOW);
  assert.equal(read('和阿岩吃了火锅', next).entries[0].data.person, '阿岩');
  const habit = read('背单词打卡', next).entries[0];
  assert.deepEqual([habit.kind, habit.data.routine], ['habit', routine.id]);
});

test('every parsed entry can be stored and shown', () => {
  let life = emptyLife('d');
  for (const entry of read('午饭23，和妈妈视频了，昨晚一点睡八点起，跑了5公里，心情不错，精神4分，读了论文《Diffusion Policy》').entries) {
    if (entry.kind === 'study') continue;
    [life] = putRecord(life, entry, NOW);
    assert.ok(entryText(entry).length > 2);
  }
  assert.ok(Object.keys(life.records).length >= 7);
});

test('a sentence about your usual schedule is not logged as last night', () => {
  for (const text of ['我平时12点睡，8点起', '平时一点睡八点起', '我一般十二点睡七点起', '以后十一点睡七点起']) assert.deepEqual(read(text).entries, [], text);
  assert.equal(read('昨晚一点睡八点起').entries[0].kind, 'sleep');
});

test('a trailing duration belongs to the clause before it', () => {
  const paper = read('看了一篇 VLA 综述，四十分钟').entries;
  assert.deepEqual(paper.map(entry => [entry.kind, entry.data.title, entry.data.minutes]), [['read', 'VLA 综述', 40]]);
  const run = read('跑了三公里，二十五分钟').entries[0];
  assert.deepEqual([run.kind, run.data.km, run.data.minutes, Boolean(run.data.estimated)], ['move', 3, 25, false]);
  const study = read('复习了高数，两小时').entries[0];
  assert.deepEqual([study.kind, study.data.title, study.data.minutes], ['study', '高数', 120]);
  assert.equal(read('午饭23，半小时').entries[0].data.amount, 23);
});

test('every hint shown in the input box is understood', async () => {
  const { SAY_HINTS } = await import('../today-view.js');
  const forInk = ['明天下午三点到四点开组会', '这周还能接多少事']; // 要安排、要问的，由研墨接
  for (const hint of forInk) assert.ok(SAY_HINTS.includes(hint) && !read(hint).entries.length, hint);
  for (const hint of SAY_HINTS.filter(hint => !forInk.includes(hint))) { const { entries, rest } = read(hint); assert.ok(entries.length && !rest, `${hint} → ${rest}`); }
});
