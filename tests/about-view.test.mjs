import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { aboutMarkup, answerMarkup, commonWindow, groupRows, lookUp } from '../about-view.js';
import { normalizeProfile } from '../sice-agent.js';

const { request, response } = JSON.parse(readFileSync(new URL('./fixtures/academic-v1.json', import.meta.url), 'utf8'));
const { plan } = request; const attempts = request.attempts; const none = request.substitutions || [];
const names = query => lookUp(plan, attempts, none, query).courses.map(course => course.title);

test('查课：课名、课程号、半句话都认得，查不到照实说', () => {
  assert.deepEqual(names('视觉文化过了吗？'), ['视觉文化']);
  assert.deepEqual(names(plan.courses[0].id).slice(0, 1), [plan.courses[0].title]);
  assert.equal(names('实践四选一').length, 4, '课程组名列出组里的课');
  assert.equal(lookUp(plan, attempts, none, '  '), null);
  assert.match(answerMarkup(plan, attempts, none, '<虚构课>'), /没有「&lt;虚构课&gt;」/);
});
test('“还缺什么”只列没有修读记录的课，必修排前', () => {
  const missing = lookUp(plan, attempts, none, '还缺什么');
  assert.ok(missing.total > 0 && missing.courses.every(course => course.status === 'none'));
  assert.ok(lookUp(plan, attempts, none, '在修什么').courses.every(course => course.status === 'in_progress'));
});
test('没核算过只数记录，核算过才写还缺几门', () => {
  assert.ok(groupRows(plan, attempts, none).every(row => !/还缺/.test(row.text)));
  assert.ok(groupRows(plan, attempts, none, response).some(row => row.state === 'gap' && /还缺/.test(row.text)));
});
test('作息：各天不同会说明，墨条读得出时段', () => {
  const day = { start: '08:00', end: '23:00' };
  assert.equal(commonWindow([day, day, day, day, day, day, day], [0, 1, 2, 3, 4]).mixed, false);
  assert.equal(commonWindow([day, day, null, day, day, day, day], [0, 1, 2, 3, 4]).mixed, true);
  assert.equal(commonWindow(null, [0]).on, false);
  const html = aboutMarkup({ profile: normalizeProfile({ major: '智能科学与技术', memory_facts: [{ id: 'm1', text: '早上推导' }] }), rhythm: { focusWindows: [{ weekdays: [1, 2, 3, 4, 5], start: '19:00', end: '21:00' }], lowWindows: [] }, windows: Array(7).fill(day), academic: { plan, attempts, substitutions: none } });
  assert.match(html, /早上推导/); assert.match(html, /data-sice-profile-form/); assert.match(html, /data-about-ask/);
  assert.match(html, /平日：起居 08:00 到 23:00，专注 19:00 到 21:00/);
});
