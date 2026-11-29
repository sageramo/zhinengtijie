import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createProfile,
  normalizeProfile,
  computeLocalFeedback,
  localDecomposeGoal,
  localSimulateScenarios,
  localWeeklyReport,
  accountMenuMarkup,
  sicePageMarkup,
} from '../sice-agent.js';

const OFFSET = 8 * 3600000;
const MON_ISO = '2026-11-23T00:00:00+08:00';
const MON_MS = Date.parse(MON_ISO);

function sampleCalendarResult() {
  return {
    definition: { free_time: 'defined' },
    layers: {
      free: [
        { start: '2026-11-23T14:00:00+08:00', end: '2026-11-23T17:00:00+08:00' },
        { start: '2026-11-24T14:00:00+08:00', end: '2026-11-24T18:00:00+08:00' },
      ],
      work: [
        { start: '2026-11-24T15:00:00+08:00', end: '2026-11-24T16:00:00+08:00' },
      ],
    },
    conflicts: [],
  };
}

test('normalizeProfile sanitizes bounds and tags', () => {
  const def = createProfile();
  assert.deepEqual(def.primary_goals, []);
  const norm = normalizeProfile({
    major: ' 智能科学与技术 ',
    grade: '大三',
    primary_goals: [' 多智能体论文 ', '', '多智能体论文', '六级'],
    interests: ['具身智能', '机器人竞赛'],
    preferred_focus_slots: ['chen', 'invalid', 'bu'],
    memory_facts: [{ text: '上午做推导任务' }, { text: '   ' }],
  });
  assert.equal(norm.major, '智能科学与技术');
  assert.deepEqual(norm.primary_goals, ['多智能体论文', '六级']);
  assert.deepEqual(norm.interests, ['具身智能', '机器人竞赛']);
  assert.deepEqual(norm.preferred_focus_slots, ['chen', 'bu']);
  assert.equal(norm.memory_facts.length, 1);
  assert.equal(norm.memory_facts[0].text, '上午做推导任务');
});

test('computeLocalFeedback calculates real study minutes, alignment, optimism bias, and overdue warnings', () => {
  const now = MON_MS + 3600000;
  const today = new Date(now + OFFSET).toISOString().slice(0, 10);
  const snapshot = {
    tasks: [
      { id: 't1', title: '完成论文推导', status: 'completed', deadline_at: '2026-11-25T20:00:00+08:00' },
      { id: 't2', title: '实验报告', status: 'active', deadline_at: '2026-11-22T20:00:00+08:00' },
    ],
  };
  const xieyiState = {
    goals: [{ id: 'g1', horizon: 'month', title: '论文推导', done: false }],
    logs: [
      { id: 'l1', date: today, kind: 'study', minutes: 90, title: '论文推导精读' },
      { id: 'l2', date: today, kind: 'leisure', minutes: 30, title: '散步' },
    ],
  };
  const calibration = [{ estimated_minutes: 60, actual_minutes: 90 }];
  const fb = computeLocalFeedback({ snapshot, xieyiState, calibration, now });
  assert.equal(fb.study_7d_minutes, 90);
  assert.equal(fb.leisure_7d_minutes, 30);
  assert.equal(fb.overdue_tasks, 1);
  assert.equal(fb.optimism_factor, 1.5);
  assert.equal(fb.goal_alignment_pct, 100);
  assert.ok(fb.adaptive_recommendations.some(r => r.code === 'optimism_bias'));
  assert.ok(fb.adaptive_recommendations.some(r => r.code === 'overdue_tasks'));
});

test('localDecomposeGoal enforces real free-time capacity and catches physical overload', () => {
  const result = sampleCalendarResult(); // 3h + 3h = 6h = 360m free
  const ok = localDecomposeGoal({ goalTitle: '复现实验脚本', horizon: 'month', weeklyHours: 4, result, start: MON_MS, now: MON_MS });
  assert.equal(ok.feasible, true);
  assert.equal(ok.weekly_available_minutes, 360);
  assert.equal(ok.milestones.length, 4);
  assert.match(ok.verdict, /物理时间可行/);

  const overload = localDecomposeGoal({ goalTitle: '同时准备三项竞赛', horizon: 'month', weeklyHours: 10, result, start: MON_MS, now: MON_MS });
  assert.equal(overload.feasible, false);
  assert.match(overload.verdict, /物理时间过载/);
});

test('localSimulateScenarios and localWeeklyReport summarize opportunity costs cleanly', () => {
  const sim = localSimulateScenarios({
    scenarios: [
      { title: '竞赛冲刺', weekly_hours: 5 },
      { title: '论文精读', weekly_hours: 10 },
    ],
    result: sampleCalendarResult(),
    start: MON_MS,
    now: MON_MS,
  });
  assert.equal(sim.baseline.available_minutes, 360);
  assert.equal(sim.results[0].feasible, true);
  assert.equal(sim.results[0].remaining_free_minutes, 60);
  assert.equal(sim.results[1].feasible, false);
  assert.equal(sim.results[1].pressure_level, '超载');

  const rep = localWeeklyReport({ xieyiState: { logs: [] }, start: MON_MS, now: MON_MS });
  assert.match(rep.title, /司序周报/);
  assert.match(rep.markdown, /# 司序周报/);
});

test('accountMenuMarkup and 3-layer sicePageMarkup render header account popover, brief strip, drawers, and decision tools', () => {
  const guestClosed = accountMenuMarkup({ auth: null, open: false });
  assert.match(guestClosed, /登录 \/ 同步/);
  assert.doesNotMatch(guestClosed, /id="accountPopover"/);

  const guestOpen = accountMenuMarkup({ auth: null, open: true, mode: 'register' });
  assert.match(guestOpen, /注册并同步上云/);

  const signedOpen = accountMenuMarkup({ auth: { user: { email: 'test@edu.cn', display_name: '阿墨' } }, syncStatus: '云端已同步', open: true });
  assert.match(signedOpen, /阿墨/);
  assert.match(signedOpen, /云端已同步/);

  const goalsHtml = sicePageMarkup({
    activeTool: 'goals',
    goals: [{ id: 'g1', title: '完成论文初稿' }],
    decomposition: localDecomposeGoal({ goalTitle: '完成论文初稿', weeklyHours: 4, result: sampleCalendarResult(), start: MON_MS, now: MON_MS }),
  });
  assert.match(goalsHtml, /司策 · 参谋与推演/);
  assert.match(goalsHtml, /画像与订阅设置/);
  assert.match(goalsHtml, /一键落入青云之志并排进手札/);
  assert.doesNotMatch(goalsHtml, /data-sice-profile-form/);

  const drawersHtml = sicePageMarkup({
    activeTool: 'simulate',
    settingsOpen: true,
    inboxOpen: true,
    profile: normalizeProfile({ major: '智能科学与技术', memory_facts: [{ id: 'm1', text: '早上推导' }] }),
    inbox: [{ id: 'i1', kind: 'opportunity', title: '具身智能竞赛通知', summary: '匹配关键词', status: 'unread', created_at: '2026-11-29' }],
    subscriptions: [{ id: 's1', name: '学院公告', url: 'https://example.edu.cn/rss', keywords: ['科研'] }],
    simulation: localSimulateScenarios({ scenarios: [{ title: 'A', weekly_hours: 2 }, { title: 'B', weekly_hours: 8 }], result: sampleCalendarResult(), start: MON_MS, now: MON_MS }),
  });
  assert.match(drawersHtml, /data-sice-profile-form/);
  assert.match(drawersHtml, /具身智能竞赛通知/);
  assert.match(drawersHtml, /学院公告/);
  assert.match(drawersHtml, /定为青云之志/);
});

test('司策 does not fake certainty offline: no calendar → 待核 with — for free time, and no 100% alignment on an empty ledger (.111)', () => {
  const sim = localSimulateScenarios({ scenarios: [{ title: 'A', weekly_hours: 6 }, { title: 'B', weekly_hours: 4 }], result: null, start: MON_MS, now: MON_MS });
  assert.equal(sim.results[0].offline, true);
  assert.equal(sim.results[0].pressure_level, '待核');
  const html = sicePageMarkup({ activeTool: 'simulate', simulation: sim });
  assert.match(html, /class="sc-pressure is-idle">待核</);
  assert.match(html, /<em>余留白<\/em><strong>—<\/strong>/);
  const blank = sicePageMarkup({});
  assert.match(blank, /<em>志向对齐<\/em><strong class="is-accent">—<\/strong>/);
  assert.match(blank, /class="sc-seal" aria-hidden="true">批</);
});
