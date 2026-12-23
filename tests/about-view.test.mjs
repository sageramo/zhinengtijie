import test from 'node:test';
import assert from 'node:assert/strict';
import { aboutMarkup, commonWindow } from '../about-view.js';
import { normalizeProfile } from '../sice-agent.js';

test('作息：各天不同会说明，墨条读得出时段', () => {
  const day = { start: '08:00', end: '23:00' };
  assert.equal(commonWindow([day, day, day, day, day, day, day], [0, 1, 2, 3, 4]).mixed, false);
  assert.equal(commonWindow([day, day, null, day, day, day, day], [0, 1, 2, 3, 4]).mixed, true);
  assert.equal(commonWindow(null, [0]).on, false);
  const html = aboutMarkup({ profile: normalizeProfile({ major: '智能科学与技术', memory_facts: [{ id: 'm1', text: '早上推导' }] }), rhythm: { focusWindows: [{ weekdays: [1, 2, 3, 4, 5], start: '19:00', end: '21:00' }], lowWindows: [] }, windows: Array(7).fill(day), plan: '<a href="#/courses">虚构入口</a>' });
  assert.match(html, /早上推导/); assert.match(html, /data-sice-profile-form/); assert.match(html, /href="#\/courses"/);
  assert.match(html, /平日：起居 08:00 到 23:00，专注 19:00 到 21:00/);
});
