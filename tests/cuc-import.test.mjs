import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { mergeCucCliIntoSnapshot, parseCucCliPayload } from '../cuc-import.js';
import { createTimeSnapshot, TIME_STORAGE_KEY } from '../time-state.js';

const BUNDLE = {
  current: { termStart: '2026-08-31', week: { number: 14, weekday: 4, date: '2026-12-03' } },
  timetable: {
    periods: [
      { index: 1, start: '08:00', end: '08:45' },
      { index: 2, start: '08:50', end: '09:35' },
    ],
    slots: [
      { key: 's1', courseName: '信号与系统', weekday: 2, startPeriod: 1, endPeriod: 2, weeks: [1, 2, 3, 5], location: '主楼204' },
    ],
  },
  todos: {
    items: [
      { id: 101, courseName: '信号与系统', title: '卷积作业', endTime: '2026-12-09 23:59:00', isLocked: false },
      { id: 102, courseName: '高等数学', title: '过期作业', endTime: '2026-11-01 23:59:00', isLocked: true },
    ],
  },
  exams: {
    items: [
      { id: 501, courseName: '信号与系统', title: '期末机考', startTime: '2026-12-20T09:00:00+08:00', endTime: '2026-12-20T11:00:00+08:00', location: '机房3', isClosed: false },
    ],
  },
};

test('parseCucCliPayload converts timetable routines with skip dates, lms todos with null estimate, and exams', () => {
  const parsed = parseCucCliPayload(BUNDLE);
  assert.equal(parsed.routines.length, 1);
  assert.equal(parsed.routines[0].start, '08:00');
  assert.equal(parsed.routines[0].end, '09:35');
  assert.deepEqual(parsed.routines[0].skip_dates, ['2026-09-22']); // week 4 Tuesday
  assert.equal(parsed.tasks.length, 1);
  assert.equal(parsed.tasks[0].id, 'cuc-lms-101');
  assert.equal(parsed.tasks[0].estimate_minutes, null);
  assert.equal(parsed.events.length, 1);
  assert.equal(parsed.events[0].id, 'cuc-exam-501');
  assert.equal(parsed.summary.skipped.length, 1);
});

test('mergeCucCliIntoSnapshot is idempotent and preserves completed state and user estimate', () => {
  const base = createTimeSnapshot({ referenceTime: '2026-12-03T18:00:00+08:00' });
  const parsed1 = parseCucCliPayload(BUNDLE);
  const first = mergeCucCliIntoSnapshot(base, parsed1);
  assert.equal(first.stats.added.routines, 1);
  assert.equal(first.stats.added.tasks, 1);

  // User completes the LMS task and sets custom estimate + manual routine skip
  first.snapshot.tasks[0].status = 'completed';
  first.snapshot.tasks[0].estimate_minutes = 60;
  first.snapshot.routines[0].skip_dates.push('2026-10-06');

  const second = mergeCucCliIntoSnapshot(first.snapshot, parseCucCliPayload(BUNDLE));
  assert.equal(second.stats.added.tasks, 0);
  assert.equal(second.stats.updated.tasks, 1);
  assert.equal(second.snapshot.tasks[0].status, 'completed');
  assert.equal(second.snapshot.tasks[0].estimate_minutes, 60);
  assert.ok(second.snapshot.routines[0].skip_dates.includes('2026-10-06'));
  assert.equal(second.snapshot.routines_confirmed, true);
  assert.equal(TIME_STORAGE_KEY, 'sixu.time-snapshot.v3');
});

test('cuc_sync_bridge.mjs supports --from-file --dry-run cleanly without calling external binary', () => {
  const tmpFile = path.join(os.tmpdir(), `cuc-bridge-test-${Date.now()}.json`);
  fs.writeFileSync(tmpFile, JSON.stringify(BUNDLE), 'utf8');
  try {
    const out = execFileSync(process.execPath, ['scripts/cuc_sync_bridge.mjs', '--from-file', tmpFile, '--dry-run'], {
      cwd: path.resolve(import.meta.dirname, '..'),
      encoding: 'utf8',
    });
    assert.match(out, /课表底色 1 段/);
    assert.match(out, /畅课作业 1 项/);
    assert.match(out, /考试 1 场/);
  } finally {
    fs.rmSync(tmpFile, { force: true });
  }
});
