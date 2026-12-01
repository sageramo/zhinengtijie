import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COMPANION_PRESETS,
  companionMarkup,
  companionWhisper,
  createSoundscape,
  formatClock,
  resolveScene,
  sceneMix,
  suggestGapSession,
} from '../companion.js';

const T = iso => Date.parse(iso);

test('formatClock, resolveScene, sceneMix, and companionWhisper cover study/leisure & 3-phase dusk states', () => {
  assert.equal(formatClock(2705), '45:05');
  assert.equal(formatClock(0), '00:00');
  assert.equal(resolveScene('auto', T('2026-11-28T14:00:00+08:00')), 'day');
  assert.equal(resolveScene('auto', T('2026-11-28T17:30:00+08:00')), 'dusk');
  assert.equal(resolveScene('auto', T('2026-11-28T21:00:00+08:00')), 'night');
  assert.equal(resolveScene('day', T('2026-11-28T23:00:00+08:00')), 'day');
  assert.ok(sceneMix('auto', T('2026-11-28T17:30:00+08:00')).dusk > 0.8);
  assert.equal(sceneMix('dusk', T('2026-11-28T14:00:00+08:00')).dusk, 1);
  assert.deepEqual(COMPANION_PRESETS.study, [15, 25, 45, 60]);
  assert.match(companionWhisper({ mode: 'study', progress: 0.5, running: true }), /窗外山静/);
  assert.match(companionWhisper({ mode: 'leisure', progress: 0.2, running: true }), /檐雨敲竹/);
  assert.match(companionWhisper({ mode: 'study', finished: true }), /砚耕/);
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

test('createSoundscape degrades safely without Web Audio and companionMarkup renders custom study art', () => {
  const sound = createSoundscape({});
  assert.equal(sound.isSupported(), false);
  sound.setChannel('rain', 0.5);
  sound.playChime();
  sound.stopAll();

  const html = companionMarkup({
    mode: 'study',
    resolvedScene: 'night',
    durationMinutes: 45,
    remainingSeconds: 2630,
    elapsedSeconds: 70,
    running: true,
    finished: false,
    suggestion: suggestGapSession(null),
    todayStats: { study: 45, leisure: 20 },
    soundSupported: false,
    ledgerOpen: true,
    ledgerHtml: '<section class="xy-ledger is-compact">账卷内容</section>',
  });
  assert.match(html, /study-desk-day\.webp/);
  assert.match(html, /study-desk-dusk\.webp/);
  assert.match(html, /study-desk-night\.webp/);
  assert.match(html, /data-cmp-scene="dusk"/);
  assert.match(html, /is-night/);
  assert.match(html, /依隙定香/);
  assert.match(html, /今日砚耕 <b>45<\/b> 分/);
  assert.match(html, /cmp-ledger-toggle/);
  assert.match(html, /cmp-ledger-drawer/);
  assert.match(html, /data-cmp-finish[^>]*>收香记账/);

  // Under 60s or already settled: finish button MUST be disabled so users cannot spam log entries
  const tooEarly = companionMarkup({ mode: 'leisure', elapsedSeconds: 5, finished: false });
  assert.match(tooEarly, /data-cmp-finish disabled/);
  const alreadyDone = companionMarkup({ mode: 'leisure', elapsedSeconds: 0, finished: true });
  assert.match(alreadyDone, /data-cmp-finish disabled/);
});

test('companionMarkup separates 落笔, 点墨 (with M月D日), and 拾遗 without 手卷 or duplicate notes (.138)', () => {
  const html = companionMarkup({
    activeTasks: [{ id: 'w1', title: '实验报告', estimate_minutes: 60 }],
    dianmoTasks: [{ id: 'd1', title: '健身', earliest_start_at: '2026-12-01T18:00:00+08:00' }],
    memoTasks: [{ id: 'm1', title: '买牙膏' }],
    todayNotes: [{ id: 'd1', title: '健身' }, { id: 'legacy1', title: '旧手札' }],
  });
  assert.match(html, />落笔 · 实验报告（60分）</);
  assert.match(html, />点墨 · 健身（12月1日）</);
  assert.match(html, />拾遗 · 买牙膏</);
  assert.doesNotMatch(html, /手卷 ·/);
  assert.equal((html.match(/健身/g) || []).length, 1, 'todayNotes duplicate of dianmoTasks is suppressed');
  assert.match(html, />点墨 · 旧手札</);
});
