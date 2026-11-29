import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createProfile,
  normalizeProfile,
  computeLocalFeedback,
  localDecomposeGoal,
  localSimulateScenarios,
  localWeeklyReport,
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

test('sicePageMarkup renders guest/signed banners and all four functional tabs', () => {
  for (const tab of ['inbox', 'memory', 'goals', 'simulate']) {
    const html = sicePageMarkup({
      activeTab: tab,
      auth: tab === 'inbox' ? null : { user: { email: 'test@edu.cn', display_name: '阿墨' } },
      profile: normalizeProfile({ major: '智能科学与技术', memory_facts: [{ id: 'm1', text: '早上推导' }] }),
      inbox: [{ id: 'i1', kind: 'opportunity', title: '具身智能竞赛通知', summary: '匹配关键词', status: 'unread', created_at: '2026-11-29' }],
      subscriptions: [{ id: 's1', name: '学院公告', url: 'https://example.edu.cn/rss', keywords: ['科研'] }],
      goals: [{ id: 'g1', title: '完成论文初稿' }],
      decomposition: localDecomposeGoal({ goalTitle: '完成论文初稿', weeklyHours: 4, result: sampleCalendarResult(), start: MON_MS, now: MON_MS }),
      simulation: localSimulateScenarios({ scenarios: [{ title: 'A', weekly_hours: 2 }, { title: 'B', weekly_hours: 8 }], result: sampleCalendarResult(), start: MON_MS, now: MON_MS }),
    });
    assert.match(html, /司策 · 记忆、推演与主动代理/);
    if (tab === 'inbox') assert.match(html, /具身智能竞赛通知/);
    if (tab === 'memory') assert.match(html, /上午|早上推导/);
    if (tab === 'goals') assert.match(html, /一键落入青云之志并排进手札/);
    if (tab === 'simulate') assert.match(html, /定为青云之志/);
  }
});
