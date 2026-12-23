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
  liangliMarkup,
  calibrationSummary,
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
  const fb = computeLocalFeedback({ snapshot, xieyiState, calibration, moves: [{ date: today, minutes: 20, activity: '跑步' }], now });
  assert.equal(fb.study_7d_minutes, 90);
  assert.equal(fb.move_7d_minutes, 20, 'exercise comes from 司身; old rest is not counted');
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
  assert.match(ok.verdict, /只空着约 6 小时，它要占去 67%。放得下/);
  assert.deepEqual(ok.milestones.map(item => item.week_offset), [0, 1, 2, 3].map(step => Math.round(step * Math.min(3, Math.floor((new Date(Date.UTC(new Date(MON_MS + 288e5).getUTCFullYear(), new Date(MON_MS + 288e5).getUTCMonth() + 1, 0)).getUTCDate() - new Date(MON_MS + 288e5).getUTCDate()) / 7)) / 3)), '月志不铺到下个月');
  assert.ok(localDecomposeGoal({ goalTitle: '过六级', horizon: 'week', weeklyHours: 4, result, start: MON_MS, now: MON_MS }).milestones.every(item => item.week_offset === 0), '周志都在本周');
  assert.match(localDecomposeGoal({ goalTitle: '过六级', weeklyHours: 4, now: MON_MS }).milestones[0].title, /^过六级 · 做一套摸摸底/);

  const overload = localDecomposeGoal({ goalTitle: '同时准备三项竞赛', horizon: 'month', weeklyHours: 10, result, start: MON_MS, now: MON_MS });
  assert.equal(overload.feasible, false);
  assert.match(overload.verdict, /还差 4 小时/);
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

test('accountMenuMarkup renders the header popover; sicePageMarkup is 省 (校准 · 提醒 · 消息 · 记得 · 巡检) and liangliMarkup carries the goal check (.115)', () => {
  const guestClosed = accountMenuMarkup({ auth: null, open: false });
  assert.match(guestClosed, /登录 \/ 同步/);
  assert.doesNotMatch(guestClosed, /id="accountPopover"/);

  assert.doesNotMatch(accountMenuMarkup({ auth: null, open: true }), /accountPopover|<form/, 'a guest is taken to the sign-in page, never shown a form up here');

  const signedOpen = accountMenuMarkup({ auth: { user: { email: 'test@edu.cn', display_name: '阿墨' } }, syncStatus: '云端已同步', open: true });
  assert.match(signedOpen, /阿墨/);
  assert.match(signedOpen, /云端已同步/);

  const page = sicePageMarkup({
    inbox: [
      { id: 'i1', kind: 'opportunity', title: '具身智能竞赛通知', summary: '匹配关键词', status: 'unread', created_at: '2026-11-29' },
      { id: 'i2', kind: 'deadline_alert', title: '实验报告', summary: '明天截止', status: 'dismissed', created_at: '2026-11-28' },
    ],
    subscriptions: [{ id: 's1', name: '学院公告', url: 'https://example.edu.cn/rss', keywords: ['科研'] }],
  });
  assert.match(page, /知己 · 复盘与提醒/);
  assert.match(page, /暂无新到/, 'the opportunity is not a 知己 message');
  assert.doesNotMatch(page, /具身智能竞赛通知/, 'opportunities live in 研墨 · 待收');
  assert.match(page, /筛到 1 条机会/);
  assert.match(page, /看过的 1 条/);
  assert.match(page, /回头看一眼，下周排得更准/);
  assert.match(page, /记下两次「预估 → 实际」/, 'the empty ruler says how to start');
  assert.doesNotMatch(page, /data-sice-profile-form|sc-rhythm/, '记忆与作息搬到页首的「关于你」');
  assert.match(page, /学院公告/);
  assert.doesNotMatch(page, /data-sice-goal-form|data-sice-sim-form|sc-brief/);

  const plan = liangliMarkup({
    goal: { id: 'g1', title: '完成论文初稿', hours: 4 },
    decomposition: localDecomposeGoal({ goalTitle: '完成论文初稿', weeklyHours: 4, result: sampleCalendarResult(), start: MON_MS, now: MON_MS }),
    simulation: localSimulateScenarios({ scenarios: [{ title: 'A', weekly_hours: 2 }, { title: 'B', weekly_hours: 8 }], result: sampleCalendarResult(), start: MON_MS, now: MON_MS }),
  });
  assert.match(plan, /data-pk-plan/);
  assert.match(plan, /<strong>列出提纲，定下要回答的问题<\/strong>/, '步骤在自己的山上不重复志向名');
  assert.match(plan, /data-pk-adopt="calendar">收下，并排进日历/);
  assert.equal((plan.match(/class="sc-sim-card"/g) || []).length, 2);
});

test('量力 does not fake certainty offline: no calendar → 待核 with — for free time (.111)', () => {
  const sim = localSimulateScenarios({ scenarios: [{ title: 'A', weekly_hours: 6 }, { title: 'B', weekly_hours: 4 }], result: null, start: MON_MS, now: MON_MS });
  assert.equal(sim.results[0].offline, true);
  assert.equal(sim.results[0].pressure_level, '待核');
  const html = liangliMarkup({ simulation: sim });
  assert.match(html, /class="sc-pressure is-idle">待核</);
  assert.match(html, /<em>余下留白<\/em><strong>—<\/strong>/);
});

test('省 · 校准 turns estimate-vs-actual pairs into a per-kind factor and a next estimate (.115)', () => {
  const calibration = [
    { kind: '写作', title: '实验报告', estimated_minutes: 60, actual_minutes: 90 },
    { kind: '写作', title: '读书心得', estimated_minutes: 30, actual_minutes: 40 },
    { kind: '作业', title: '电路习题', estimated_minutes: 60, actual_minutes: 45 },
  ];
  const sum = calibrationSummary(calibration, { 写作: [90, 40], 作业: [45] });
  assert.equal(sum.pairs, 3);
  assert.equal(sum.overall, 1.33);
  const writing = sum.kinds.find(k => k.kind === '写作');
  assert.equal(writing.factor, 1.42);
  assert.equal(writing.suggest, 60);
  assert.equal(sum.kinds.find(k => k.kind === '作业').factor, null, 'one pair is not enough for a factor');
  const html = sicePageMarkup({ calibration, memory: { 写作: [90, 40] } });
  assert.match(html, /你做事平均<b>比预想多花 33%<\/b>/);
  assert.match(html, /class="sc-ruler-row is-under">\s*<text[^>]*class="sc-ruler-kind">写作/);
  assert.match(html, /<b>写作<\/b>下次建议约 1 小时/);
  assert.match(html, /\+42%/);
});

test('alerts whose moment has passed drop out of the inbox (.124)', async () => {
  const { isStaleAlert } = await import('../sice-agent.js');
  const now = Date.parse('2026-12-01T12:00:00+08:00');
  assert.equal(isStaleAlert({ kind: 'deadline_alert', title: '已过截止：实验报告' }, now), true);
  assert.equal(isStaleAlert({ kind: 'deadline_alert', title: '48小时内截止：报名', payload: { deadline_at: '2026-12-01T10:00:00+08:00' } }, now), true);
  assert.equal(isStaleAlert({ kind: 'deadline_alert', title: '48小时内截止：报名', payload: { deadline_at: '2026-12-02T10:00:00+08:00' } }, now), false);
  assert.equal(isStaleAlert({ kind: 'reminder', title: '3 小时后开始', payload: { at: '2026-12-01T11:00:00+08:00' } }, now), true);
  const tasks = [{ id: 't1', status: 'active', deadline_at: '2026-12-02T18:00:00+08:00' }, { id: 't2', status: 'completed', deadline_at: '2026-12-02T18:00:00+08:00' }];
  assert.equal(isStaleAlert({ kind: 'deadline_alert', title: '48 小时内截止 · a', source_key: 'local-dl:t1' }, now, tasks), false);
  assert.equal(isStaleAlert({ kind: 'deadline_alert', title: '48 小时内截止 · b', source_key: 'local-dl:t2' }, now, tasks), true, 'done already');
  assert.equal(isStaleAlert({ kind: 'deadline_alert', title: '48 小时内截止 · c', source_key: 'local-dl:gone' }, now, tasks), true, 'deleted');
  assert.equal(isStaleAlert({ kind: 'weekly_report', title: '周报' }, now), false);
});

test('过了点的都不再算「要留意」：毫秒时刻的临近提醒、勾掉的事、昨天的预告；往期周报收进看过的', async () => {
  const { currentInbox } = await import('../sice-agent.js');
  const at = text => Date.parse(`${text}+08:00`);
  const now = at('2026-12-23T18:00:00');
  const item = (id, kind, title, created_at, payload = {}, status = 'unread') => ({ id, kind, title, created_at, payload, status });
  const tasks = [{ id: 'done', status: 'completed' }, { id: 'open', status: 'active' }];
  const shown = currentInbox([
    item('过了', 'reminder', '虚构作业 · 还有 1 小时 48 分截止', '2026-12-20T14:11:02+08:00', { target_id: 'open', at: at('2026-12-20T15:59:00') }),
    item('没过', 'reminder', '虚构作业 · 还有 50 分钟截止', '2026-12-23T17:50:00+08:00', { target_id: 'open', at: at('2026-12-23T18:40:00') }),
    item('勾掉', 'reminder', '虚构作业 · 还有 50 分钟截止', '2026-12-23T17:50:00+08:00', { target_id: 'done', at: at('2026-12-23T18:40:00') }),
    item('旧预告', 'daily_digest', '明日预告 · 12月12日 · 2 件', '2026-12-11T07:59:47+08:00'),
    item('今日', 'daily_digest', '今日安排 · 12月23日 · 2 件', '2026-12-23T07:00:00+08:00'),
    item('本周', 'weekly_report', '司序周报 · 12月21日 — 12月27日', '2026-12-20T16:34:51+00:00'),
    item('上周', 'weekly_report', '司序周报 · 12月14日 — 12月20日', '2026-12-14T02:59:31+00:00'),
    item('回头要的', 'weekly_report', '司序周报 · 12月14日 — 12月20日', '2026-12-23T09:00:00+00:00'),
  ], now, tasks);
  assert.deepEqual(shown.map(i => [i.id, i.status]), [['没过', 'unread'], ['今日', 'unread'], ['本周', 'unread'], ['上周', 'past'], ['回头要的', 'unread']]);
  const yearEnd = item('跨年', 'weekly_report', '司序周报 · 12月28日 — 1月3日', '2026-12-27T16:30:00+00:00');
  assert.deepEqual([at('2027-01-03T20:00:00'), at('2027-01-04T00:30:00')].map(time => currentInbox([yearEnd], time)[0].status), ['unread', 'past']);
});
