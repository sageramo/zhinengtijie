import test from 'node:test';
import assert from 'node:assert/strict';
import { formatClock, resolveScene, sceneMix, suggestGapSession } from '../companion.js';

const T = iso => Date.parse(iso);

test('formatClock, resolveScene and sceneMix cover day, dusk and night', () => {
  assert.equal(formatClock(2705), '45:05');
  assert.equal(formatClock(0), '00:00');
  assert.equal(resolveScene('auto', T('2026-11-28T14:00:00+08:00')), 'day');
  assert.equal(resolveScene('auto', T('2026-11-28T17:30:00+08:00')), 'dusk');
  assert.equal(resolveScene('auto', T('2026-11-28T21:00:00+08:00')), 'night');
  assert.equal(resolveScene('day', T('2026-11-28T23:00:00+08:00')), 'day');
  assert.ok(sceneMix('auto', T('2026-11-28T17:30:00+08:00')).dusk > 0.8);
  assert.equal(sceneMix('dusk', T('2026-11-28T14:00:00+08:00')).dusk, 1);
});

test('suggestGapSession computes gap-aware incense duration before upcoming course and during active work', () => {
  const calendarResult = {
    layers: {
      routine: [{ id: 'r1', title: '高等数学', start: '2026-11-28T15:00:00+08:00', end: '2026-11-28T16:40:00+08:00' }],
      temporary: [],
      appointment: [],
      work: [{ task_id: 't1', title: '课程报告', start: '2026-11-28T10:00:00+08:00', end: '2026-11-28T11:30:00+08:00' }],
    },
  };
  const duringWork = suggestGapSession(calendarResult, T('2026-11-28T10:42:00+08:00'));
  assert.equal(duringWork.kind, 'active_work');
  assert.equal(duringWork.minutes, 45);
  assert.equal(duringWork.taskId, 't1');

  const beforeClass = suggestGapSession(calendarResult, T('2026-11-28T14:12:00+08:00'));
  assert.equal(beforeClass.kind, 'before_fixed');
  assert.equal(beforeClass.minutes, 40);
  assert.equal(beforeClass.cushion, 8);
  assert.match(beforeClass.reason, /高等数学/);

  const openGap = suggestGapSession(null, T('2026-11-28T14:00:00+08:00'));
  assert.equal(openGap.kind, 'open');
  assert.equal(openGap.minutes, 45);
});
