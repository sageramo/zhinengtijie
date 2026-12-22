import test from 'node:test';
import assert from 'node:assert/strict';
import { DAY, HOUR, MINUTE, dayStart } from '../life-core.js';
import { bedtime, closing, dayItems, dayLine, freeSpans, looseTasks, nowCard } from '../day-plan.js';

const DAY0 = dayStart(Date.parse('2026-12-22T09:00:00+08:00')); // 周二
const at = (hour, day = 0) => DAY0 + day * DAY + hour * HOUR;
const iso = ms => new Date(ms).toISOString();
const week = window => Array.from({ length: 7 }, () => window);
const routine = (extra = {}) => ({ id: 'r1', title: '机器人学', weekdays: [2], start: '10:00', end: '12:00', from: '2026-12-08', until: '2026-12-31', ...extra });

test('without the calendar service the day still comes together from the local list, in order', () => {
  const snapshot = { routines: [routine()], events: [{ id: 'e1', status: 'active', kind: 'appointment', title: '组会', start_at: iso(at(16)), end_at: iso(at(17.5)) }, { id: 'e2', status: 'cancelled', title: '取消的', start_at: iso(at(9)), end_at: iso(at(10)) }], tasks: [{ id: 't1', status: 'active', title: '交作业', deadline_at: iso(at(20)) }] };
  assert.deepEqual(dayItems({ snapshot, day: DAY0 }).map(item => [item.type, item.title]), [['routine', '机器人学'], ['appointment', '组会'], ['deadline', '交作业']]);
});
test('a course honours its skipped dates, its term and every-other-week pattern', () => {
  const has = extra => dayItems({ snapshot: { routines: [routine(extra)], events: [], tasks: [] }, day: DAY0 }).length === 1;
  assert.equal(has({}), true);
  assert.equal(has({ skip_dates: ['2026-12-22'] }), false);
  assert.equal(has({ until: '2026-12-21' }), false);
  assert.equal(has({ week_interval: 2 }), true, '12-08 起隔周，12-22 有课');
  assert.equal(has({ week_interval: 2, from: '2026-12-15' }), false, '12-15 起隔周，12-22 没课');
});
test('free time is the working window minus what is taken, and unknown stays unknown', () => {
  const snapshot = { daily_window: week({ start: '08:00', end: '23:00' }), routines: [routine()], events: [], tasks: [] };
  const { spans } = freeSpans({ snapshot, from: at(9), to: at(24) });
  assert.deepEqual(spans.map(span => [(span.start - DAY0) / HOUR, (span.end - DAY0) / HOUR]), [[9, 10], [12, 23]]);
  assert.equal(freeSpans({ snapshot: { ...snapshot, daily_window: null }, from: at(9), to: at(24) }).spans, null);
});
test('the card for this moment names one thing: what is on, what is next, or how long is free', () => {
  const items = [{ type: 'routine', title: '机器人学', start: at(10), end: at(12) }, { type: 'appointment', title: '组会', location: '主楼', start: at(16), end: at(17.5) }];
  assert.equal(nowCard({ items, now: at(11) }).kind, 'busy');
  assert.equal(nowCard({ items, now: at(11) }).left, 60);
  const soon = nowCard({ items, now: at(16) - 10 * MINUTE });
  assert.equal(soon.kind, 'soon'); assert.match(soon.line, /10 分钟后开始，在主楼/);
  const free = nowCard({ items, now: at(13), until: at(23) });
  assert.equal(free.kind, 'free'); assert.equal(free.left, 180);
});
test('no closing time set means no made-up number of free hours', () => {
  assert.equal(nowCard({ items: [], now: at(13), until: null }).title, '后面都空着');
  assert.equal(closing({ daily_window: null }, at(13)), null);
  assert.equal(closing({ daily_window: week({ start: '08:00', end: '23:00' }) }, at(13)), at(23));
  assert.equal(nowCard({ items: [], now: at(13), until: at(23) }).left, 600);
});
test('when energy is low the shorter task comes first; otherwise the nearer deadline', () => {
  const tasks = [{ id: 'long', estimate_minutes: 120 }, { id: 'short', estimate_minutes: 20 }];
  assert.equal(nowCard({ items: [], tasks, now: at(13), until: at(23), energy: 0.3 }).task.id, 'short');
  assert.equal(nowCard({ items: [], tasks, now: at(13), until: at(23), energy: 0.8 }).task.id, 'long');
});
test('bedtime counts back from tomorrow’s first thing, not from a fixed hour', () => {
  const early = bedtime({ first: { start: at(8, 1) }, need: 480, now: at(21) });
  const none = bedtime({ need: 480, now: at(21) });
  assert.equal(early.wake, at(7, 1)); assert.equal(early.bed, at(23) - 15 * MINUTE);
  assert.ok(none.bed > early.bed);
});
test('the line for the day counts only what is still ahead', () => {
  const items = [{ type: 'routine', title: '早课', start: at(8), end: at(10) }, { type: 'appointment', title: '组会', start: at(16), end: at(17) }];
  assert.match(dayLine({ items, now: at(12), curve: null }), /后面还有 1 段安排，共 1 小时/);
  assert.match(dayLine({ items, now: at(18), curve: null }), /都做完了/);
  assert.match(dayLine({ items: [...items, { type: 'work', title: '作业', start: at(21.7), end: at(23) }], now: at(21.5), curve: null }), /后面还有 1 段安排/, '九点以后也先看还剩什么');
  assert.match(dayLine({ items, now: at(21.5), curve: null }), /今天的 2 段安排都过去了/);
  assert.equal(looseTasks({ tasks: [] }, DAY0).length, 0);
});
