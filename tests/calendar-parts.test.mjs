// 日历的零件：列头的山、四时、案头、月历，以及拖拽落在几点。都是纯函数，不需要浏览器。
import test from 'node:test';
import assert from 'node:assert/strict';
import { busyHours, ridgeProfile, ridgeMarkup, alldayEntries, alldayMarkup, alldayMenu, quarterMarkup, slotOf, deskMarkup, monthModel, monthMarkup, monthStartOf, shiftMonth, paintingMarkup } from '../calendar-parts.js';
import { JSDOM } from 'jsdom';
import { createCalendarDrag, snapTime } from '../calendar-drag.js';
import { hourLight } from '../ink-fluid.js';
import { isPinned, ownDeadline, dayItems } from '../day-plan.js';
import { addGoal, normalizeXieyiState, periodKeyFor, weekDayItems } from '../xieyi-scroll.js';
import { addPersonalTask, addTask, createTimeSnapshot } from '../time-state.js';

const HOUR = 3600000; const DAY = 24 * HOUR;
const monday = Date.parse('2026-12-21T00:00:00+08:00');
const at = (day, hour) => monday + day * DAY + hour * HOUR;
const block = (type, day, from, to, title = '事') => ({ type, id: `${type}-${day}-${from}`, title, start: at(day, from), end: at(day, to) });

test('a day is as full as the hours it holds: overlaps count once, a night that crosses midnight is split, 留白 is not work', () => {
  const hours = busyHours([block('routine', 0, 8, 10), block('temporary', 0, 9, 11), block('free', 0, 12, 20), block('work', 1, 23, 26), block('deadline', 3, 12, 12)], monday);
  assert.deepEqual(hours, [3, 1, 2, 0, 0, 0, 0]);
});

test('the hills on the heads: seven peaks in the middle of their own columns, the fullest day the highest, an empty day flat', () => {
  const { peaks, height } = ridgeProfile([2, 8, 0, 4, 0, 0, 0]);
  assert.equal(peaks.length, 7);
  assert.ok(peaks[1].h > peaks[3].h && peaks[3].h > peaks[0].h && peaks[0].h > peaks[2].h);
  assert.ok(height(peaks[1].x) > height(peaks[5].x) + 40);
  // a crowded day takes a wider column; its peak moves with it
  const wide = ridgeProfile([2, 8, 0, 4, 0, 0, 0], [1, 2, 1, 1, 1, 1, 1]);
  assert.equal(Math.round(wide.peaks[1].x), Math.round(1200 * 2 / 8));
  const busy = Array(7).fill(13);
  for (let x = 0; x <= 1200; x += 5) assert.ok(ridgeProfile(busy).height(x) < 150, 'never out of the top of the picture');
});

test('the same week always draws the same hills, says them in words, and marks today, 截止 and 叠墨', () => {
  const items = [block('routine', 0, 8, 12), { type: 'deadline', id: 'd', title: '报告', start: at(4, 18), end: at(4, 18) }];
  const options = { items, start: monday, now: at(1, 9), conflicts: [{ start: '2026-12-21T09:00:00+08:00' }] };
  const html = ridgeMarkup(options);
  assert.equal(ridgeMarkup(options), html);
  assert.match(html, /aria-label="[^"]*周一 4 小时，周二 0 小时/);
  assert.equal((html.match(/class="cr-sun"/g) || []).length, 1);
  assert.equal((html.match(/class="cr-star"/g) || []).length, 1);
  assert.equal((html.match(/class="cr-bleed"/g) || []).length, 1);
  assert.doesNotMatch(html, /NaN|undefined/);
  assert.doesNotMatch(ridgeMarkup({ ...options, now: at(9, 9) }), /cr-sun/, 'no sun over a week that is not this one');
});

test('当日事: titles are escaped, the rest is one press away, and each part of the day writes into itself', () => {
  let snapshot = createTimeSnapshot({ referenceTime: '2026-12-21T08:00:00+08:00' });
  for (const title of ['<b>一</b>', '二', '三', '四', '五', '六']) snapshot = addPersonalTask(snapshot, { title, day: '2026-12-22', slot: 'chen' });
  const entries = alldayEntries(weekDayItems(snapshot, normalizeXieyiState({}), monday), at(1, 0));
  assert.equal(entries.length, 6);
  const html = alldayMarkup({ entries, day: at(1, 0), limit: 4, slot: 'chen' });
  assert.doesNotMatch(html, /<b>一<\/b>/);
  assert.equal((html.match(/class="ca-item/g) || []).length, 4);
  assert.match(html, /data-ca-expand="2026-12-22">还有 2 件/);
  assert.match(html, /data-ca-add="2026-12-22" data-ca-slot-to="chen"/);
  assert.equal((alldayMarkup({ entries, day: at(1, 0), expanded: true }).match(/class="ca-item/g) || []).length, 6);
  const menu = alldayMenu(entries[0]);
  assert.equal((menu.match(/data-ca-slot="/g) || []).length, 4);
  assert.match(menu, /:chen" aria-pressed="true"/);
  assert.doesNotMatch(menu, /不占时间了/, 'only offered when it has a length');
});

test('四时: a class at 11:30 is 晨, 12:00 午, 13:30 晡, 18:00 暮; every day has a cell in every band to drop on', () => {
  assert.deepEqual([5, 11.5, 12, 13.4, 13.5, 17.9, 18, 23].map(slotOf), ['chen', 'chen', 'wu', 'wu', 'bu', 'bu', 'mu', 'mu']);
  const html = quarterMarkup({ items: [block('routine', 0, 8, 10, '高数'), block('free', 0, 10, 12)], entriesOf: () => [], ledger: [{ date: '2026-12-21', study: 90, leisure: 30 }], start: monday, now: at(1, 14) });
  assert.equal((html.match(/data-drop-slot="/g) || []).length, 28);
  assert.equal((html.match(/is-here/g) || []).length, 1, 'just one 此刻');
  assert.match(html, /is-chen[\s\S]*?高数/);
  assert.doesNotMatch(html, /qt-free/);
  assert.match(html, /学 1\.5 小时/);
  assert.doesNotMatch(html, /NaN|undefined/);
});

test('案头: this week\'s 志 and the things without a day; 「周末」 is the coming Saturday, also when today is Sunday', () => {
  let xieyi = addGoal(normalizeXieyiState({}), { horizon: 'week', periodKey: periodKeyFor('week', monday), title: '读完一篇 <VLA>' });
  xieyi = addGoal(xieyi, { horizon: 'month', periodKey: periodKeyFor('month', monday), title: '月志一条' });
  const desk = today => deskMarkup({ xieyi, start: monday, loose: [{ ref: 'task:t1', title: '补眼镜' }], openId: 'task:t1', today });
  const html = desk(at(1, 0));
  assert.match(html, /读完一篇 &lt;VLA&gt;/);
  assert.doesNotMatch(html, /月志一条/);
  assert.match(html, /data-drag="goal:/);
  assert.match(html, /data-dk-put="task:t1\|2026-12-26"/);
  assert.match(desk(at(5, 0)), /data-dk-put="task:t1\|2026-12-26"/, 'on Saturday it is today');
  assert.match(desk(at(6, 0)), /data-dk-put="task:t1\|2027-01-02"/, 'on Sunday it is next Saturday');
  assert.match(deskMarkup({ xieyi, start: monday, horizon: 'month', today: monday }), /月志一条/);
});

test('月历: whole weeks around the month, each item on its own day, the fuller the darker', () => {
  assert.equal(monthStartOf(at(1, 9)), Date.parse('2026-12-01T00:00:00+08:00'));
  assert.equal(shiftMonth(at(1, 9), 1), Date.parse('2027-01-01T00:00:00+08:00'));
  assert.equal(shiftMonth(Date.parse('2026-03-31T12:00:00+08:00'), -1), Date.parse('2026-02-01T00:00:00+08:00'), 'the 31st does not skip a month');
  let snapshot = createTimeSnapshot({ referenceTime: '2026-12-21T08:00:00+08:00' });
  snapshot = addPersonalTask(snapshot, { title: '买菜', day: '2026-12-31' });
  snapshot = addTask(snapshot, { title: '交报告', layer: 'personal', deadline_at: '2026-12-25T18:00:00+08:00', estimate_minutes: 60 });
  const model = monthModel({ snapshot, xieyi: normalizeXieyiState({}), month: at(1, 9), now: at(1, 9) });
  assert.equal(model.days.length % 7, 0);
  assert.equal(model.days.filter(day => day.inside).length, 31);
  const { title, note, html } = monthMarkup(model);
  assert.equal(title, '2026 年 十二月');
  assert.match(note, /1 个截止/);
  const cell = day => html.split('data-drop-day="').find(part => part.startsWith(day));
  assert.match(cell('2026-12-31'), /买菜/);
  assert.match(cell('2026-12-25'), /mo-due[\s\S]*交报告/);
  assert.doesNotMatch(cell('2026-12-31'), /mo-due/, 'the end of a rough day is not a deadline');
  assert.equal((html.match(/ is-today/g) || []).length, 1);
});

test('赏画 says what the picture means in one line', () => {
  assert.match(paintingMarkup({ art: '<svg/>', items: [block('routine', 2, 8, 12)], start: monday, conflicts: 1 }), /最高的一座是周三，4 小时；1 处朱晕/);
  assert.match(paintingMarkup({ art: '<svg/>', items: [], start: monday }), /还没有山/);
});

test('dropping on the time axis: the nearest quarter below the pointer, and always inside the hours on screen', () => {
  const column = { top: 100, height: 840, from: at(0, 8), span: 14 * HOUR }; // 一小时六十像素
  const drop = (y, minutes = 60) => (snapTime({ y, ...column, minutes }) - monday) / HOUR;
  assert.equal(drop(100), 8);
  assert.equal(drop(100 + 2 * 60 + 14), 10);
  assert.equal(drop(100 + 2 * 60 + 15), 10.25);
  assert.equal(drop(-500), 8);
  assert.equal(drop(5000), 21, 'an hour-long thing ends by 22:00');
  assert.equal(drop(5000, 120), 20);
  assert.equal(drop(5000, 6000), 8, 'longer than the day starts at the top');
});

test('where you let go is where it lands: not the last move, not another finger, and Esc lands nowhere', () => {
  const { window } = new JSDOM('<main><p data-drag="task:t1">事</p><div class="is-desk"></div><section data-drop-day="2026-12-22"></section><section data-drop-day="2026-12-23" data-drop-slot="mu"></section></main>');
  const doc = window.document; const host = doc.querySelector('main'); const drops = [];
  const [source, desk, tuesday, wednesday] = host.children;
  window.requestAnimationFrame = () => 0; window.cancelAnimationFrame = () => {};
  doc.elementFromPoint = x => (x < 100 ? source : x < 200 ? desk : x < 300 ? tuesday : x < 400 ? wednesday : null);
  createCalendarDrag({ hosts: [host], onDrop: (ref, to) => drops.push([ref, to]), doc, win: window });
  const fire = (node, type, x, pointerId = 1) => { const event = new window.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: 5 }); Object.assign(event, { pointerType: 'mouse', pointerId }); node.dispatchEvent(event); };
  fire(source, 'pointerdown', 10); fire(doc, 'pointermove', 250); fire(doc, 'pointermove', 350, 2); fire(doc, 'pointerup', 350, 2);
  assert.deepEqual(drops, [], 'a second finger neither moves nor ends it');
  fire(doc, 'pointerup', 150);
  assert.deepEqual(drops, [['task:t1', { desk: true }]]);
  fire(source, 'pointerdown', 10); fire(doc, 'pointermove', 250); fire(doc, 'pointerup', 350);
  assert.deepEqual(drops[1], ['task:t1', { day: '2026-12-23', slot: 'mu' }]);
  fire(source, 'pointerdown', 10); fire(doc, 'pointermove', 250); fire(doc, 'pointerup', 900);
  fire(source, 'pointerdown', 10); fire(doc, 'pointermove', 250); doc.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' })); fire(doc, 'pointerup', 250);
  fire(source, 'pointerdown', 10); fire(doc, 'pointermove', 13); fire(doc, 'pointerup', 13);
  assert.equal(drops.length, 2, 'let go outside, Esc, or a plain click: nothing moves');
  assert.equal(doc.querySelector('.drag-ghost, .is-lifted, .is-drop, .drop-mark'), null);
});

test('钉住的事只画一块：it has a start and an end, so its end is no deadline; a real deadline is known as one', () => {
  let snapshot = createTimeSnapshot({ referenceTime: '2026-12-21T08:00:00+08:00' });
  snapshot = addPersonalTask(snapshot, { title: '钉住', day: '2026-12-22', estimate_minutes: 60 });
  const pinned = { ...snapshot.tasks[0], earliest_start_at: '2026-12-22T10:00:00+08:00', deadline_at: '2026-12-22T11:00:00+08:00' };
  const rough = snapshot.tasks[0];
  const due = { ...rough, earliest_start_at: null, deadline_at: '2026-12-25T18:00:00+08:00' };
  assert.deepEqual([pinned, rough, due].map(isPinned), [true, false, false]);
  assert.deepEqual([pinned, rough, due].map(ownDeadline), [null, null, Date.parse(due.deadline_at)]);
  const drawn = dayItems({ snapshot: { ...snapshot, tasks: [pinned] }, day: at(1, 0) });
  assert.deepEqual(drawn.map(item => [item.type, item.start]), [['work', at(1, 10)]]);
});

test('登录页的天光随时辰走，一整天都有颜色、不跳变', () => {
  const seen = Array.from({ length: 96 }, (_, k) => hourLight(k / 4));
  for (const light of seen) assert.doesNotMatch(JSON.stringify(light), /null|NaN/);
  assert.notDeepEqual(seen[12], seen[48], '三更和正午不是同一种光');
});
