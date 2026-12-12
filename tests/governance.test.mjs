import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HARD_GATES,
  computeLocalInterruptionCost,
  detectDroppedThreads,
  droppedThreadsCardMarkup,
  evaluateLocalInterruptionGate,
  governanceSideCardMarkup,
  normalizeGovernance,
  recordTrustOutcome,
  setTrustLevelLocal,
  trustSummary,
} from '../governance.js';

const DAY = 86400000;
const WED_CLASS_MS = Date.parse('2026-11-25T10:30:00+08:00');
const WED_FREE_MS = Date.parse('2026-11-25T15:00:00+08:00');

test('computeLocalInterruptionCost and evaluateLocalInterruptionGate enforce Quiet Path and <=45m override', () => {
  const snapshot = {
    daily_window: [{ weekdays: [1, 2, 3, 4, 5, 6, 7], start: '08:00', end: '23:00' }],
    routines: [{ title: '复杂网络课', weekdays: [3], start: '10:00', end: '11:40', from: '2026-11-01' }],
  };
  const during = computeLocalInterruptionCost({ snapshot, focus: {}, now: WED_CLASS_MS });
  assert.ok(during.cost >= 75);

  const opp = evaluateLocalInterruptionGate({ kind: 'opportunity', score: 65, snapshot, focus: {}, governance: { quiet_mode: 'balanced' }, now: WED_CLASS_MS });
  assert.equal(opp.decision, 'defer_to_digest');

  const urgent = evaluateLocalInterruptionGate({ kind: 'reminder', minutesLeft: 30, snapshot, focus: {}, governance: { quiet_mode: 'strict' }, now: WED_CLASS_MS });
  assert.equal(urgent.decision, 'interrupt');

  const strictLow = evaluateLocalInterruptionGate({ kind: 'opportunity', score: 25, snapshot, focus: {}, governance: { quiet_mode: 'strict' }, now: WED_FREE_MS });
  const openLow = evaluateLocalInterruptionGate({ kind: 'opportunity', score: 25, snapshot, focus: {}, governance: { quiet_mode: 'open' }, now: WED_FREE_MS });
  assert.equal(openLow.decision, 'interrupt');
  assert.notEqual(strictLow.decision, 'interrupt');
});

test('trust ladder unlocks L2 at >=5 accepts, demotes on undo, and keeps HARD_GATES locked', () => {
  let gov = normalizeGovernance({});
  gov = setTrustLevelLocal(gov, 'light_todo', 2);
  assert.equal(gov.trust.categories.light_todo.level, 1, 'cannot jump to L2 prematurely');

  for (let i = 0; i < 5; i += 1) gov = recordTrustOutcome(gov, 'light_todo', 'accept');
  assert.equal(trustSummary(gov).categories.light_todo.eligible_l2, true);
  gov = setTrustLevelLocal(gov, 'light_todo', 2);
  assert.equal(gov.trust.categories.light_todo.level, 2);

  gov = recordTrustOutcome(gov, 'light_todo', 'undo');
  assert.equal(gov.trust.categories.light_todo.level, 1);
  assert.deepEqual(trustSummary(gov).hard_gates, HARD_GATES);
});

test('detectDroppedThreads and markup surface unfinished in-app threads and audit/trust controls', () => {
  const now = Date.parse('2026-11-29T16:00:00+08:00');
  const snapshot = {
    tasks: [{ id: 't1', title: '交实验签名表', status: 'active', deadline_at: null, created_at: '2026-11-24T10:00:00+08:00', notes: [] }],
  };
  const xieyi = {
    goals: [{ id: 'g1', title: '多智能体论文', done: false }],
    notes: [{ id: 'n1', date: '2026-11-27', slot: 'chen', title: '发组会邮件', done: false }],
    wishes: [{ id: 'w1', title: '多智能体论文实验对比', kind: 'note', status: 'open', createdAt: now - 2 * DAY }],
  };
  const inbox = [
    { id: 'i1', kind: 'opportunity', status: 'unread', title: '机器人竞赛报名', payload: { suggested_task: { deadline_at: '2026-11-30T18:00:00+08:00' } } },
  ];
  const threads = detectDroppedThreads({ snapshot, xieyi, inbox, now });
  assert.deepEqual(new Set(threads.map(t => t.kind)), new Set(['urgent_catch', 'stale_handnote', 'pending_meta', 'dormant_wish']));

  const tHtml = droppedThreadsCardMarkup({ threads });
  assert.match(tHtml, /本周悬空的 4 个线头/);
  assert.match(tHtml, /顺延明天/);

  const gHtml = governanceSideCardMarkup({
    governance: { quiet_mode: 'strict', muted_keywords: ['招生'], filtered_audit: [{ id: 'fa1', title: '后勤维修', source_name: '公告栏', score: 0, reason: '未匹配个人方向' }] },
    gate: { cost: 75, state_label: '深度专注 / 休息中', reasons: ['正在「高数」'] },
    auth: null,
  });
  assert.match(gHtml, /C\(t\) = 75/);
  assert.match(gHtml, /后勤维修/);
  assert.match(gHtml, /这条该推给我/);
  assert.match(gHtml, /永久人工门控红线/);
});

test('detectDroppedThreads detects migrated personal tasks dated in the past 1-7 days', () => {
  const now = Date.parse('2026-11-29T16:00:00+08:00');
  const snapshot = {
    tasks: [{
      id: 'pt-1',
      title: '核对实验经费报销单',
      status: 'active',
      earliest_start_at: '2026-11-27T06:00:00+08:00',
      deadline_at: '2026-11-27T12:00:00+08:00',
      notes: ['个人任务'],
    }],
  };
  const threads = detectDroppedThreads({ snapshot, xieyi: { slots: { 'pt-1': 'chen' } }, inbox: [], now });
  assert.equal(threads.length, 1);
  assert.equal(threads[0].kind, 'stale_handnote');
  assert.equal(threads[0].ref_id, 'pt-1');
});

// 第一阶段稳定性修复改了这条契约：.151 在周一 00:00 把上周的线头整批丢掉（Codex 实测：上周未勾的手札周一凌晨“消失”）。
// 现在本周仍从周一 00:00 起算，但上周未勾的手札归入「上周未竟」(carried)，待书与草堂拾遗跨周连续计龄。
test('detectDroppedThreads: the week starts Monday 00:00 Beijing time, earlier unfinished notes fold into 上周未竟, 待书 and 草堂 ages run across weeks', () => {
  const monNow = Date.parse('2026-12-07T15:30:00+08:00');
  const prevSnapshot = {
    tasks: [
      { id: 'old-meta', title: '上周缺截止任务', status: 'active', deadline_at: null, created_at: '2026-12-04T10:00:00+08:00', notes: [] },
      { id: 'old-pt', title: '上周日个人任务', status: 'active', earliest_start_at: '2026-12-06T09:00:00+08:00', deadline_at: '2026-12-06T12:00:00+08:00', notes: ['个人'] },
    ],
  };
  const prevXieyi = {
    goals: [{ id: 'g1', title: '信号与系统期末复习', done: false }],
    notes: [{ id: 'old-n', date: '2026-12-06', slot: 'chen', title: '周日未勾手札', done: false }],
    wishes: [
      { id: 'old-w1', title: 'cpp期末项目', kind: 'note', status: 'open', createdAt: Date.parse('2026-11-30T10:00:00+08:00') },
      { id: 'old-w2', title: '信号与系统期末复习笔记', kind: 'note', status: 'open', createdAt: Date.parse('2026-12-05T10:00:00+08:00') },
    ],
    slots: { 'old-pt': 'chen' },
  };
  const inbox = [
    { id: 'up-1', kind: 'opportunity', status: 'unread', title: '本周即将截止机会', payload: { suggested_task: { deadline_at: '2026-12-08T18:00:00+08:00' } } },
  ];

  const monThreads = detectDroppedThreads({ snapshot: prevSnapshot, xieyi: prevXieyi, inbox, now: monNow });
  const current = monThreads.filter(t => !t.carried).map(t => t.ref_id);
  const carried = monThreads.filter(t => t.carried).map(t => t.ref_id);
  assert.equal(current[0], 'up-1', '48h 机会窗口照旧滚动，排在最前');
  assert.deepEqual(current, ['up-1'], '本周只剩 48h 滚动窗口里的待收');
  assert.deepEqual(new Set(carried), new Set(['old-pt', 'old-n', 'old-meta', 'old-w1', 'old-w2']), '上周未勾的手札、搁置的待书、久置的草堂都进上周未竟，没有消失');
  assert.equal(monThreads.find(t => t.ref_id === 'old-w1').age_days, 7, '草堂年龄跨周连续');
  assert.ok(monThreads.every(t => t.bucket === (t.carried ? 'carryover' : 'this_week')));
  assert.ok(monThreads.find(t => t.ref_id === 'old-n').reason.startsWith('上周未竟'));

  const sunNow = Date.parse('2026-12-13T16:00:00+08:00');
  const mixedSnapshot = {
    tasks: [
      ...prevSnapshot.tasks,
      { id: 'cur-meta', title: '本周周二缺截止任务', status: 'active', deadline_at: null, created_at: '2026-12-08T10:00:00+08:00', notes: [] },
    ],
  };
  const mixedXieyi = {
    ...prevXieyi,
    notes: [...prevXieyi.notes, { id: 'cur-n', date: '2026-12-10', slot: 'chen', title: '周四未勾手札', done: false }],
    wishes: [
      { id: 'prev-edge-w', title: '上周最后时刻拾遗', kind: 'note', status: 'open', createdAt: Date.parse('2026-12-06T23:59:00+08:00') },
      { id: 'cur-w', title: '周一新建拾遗', kind: 'note', status: 'open', createdAt: Date.parse('2026-12-07T00:00:00+08:00') },
    ],
  };
  const sunThreads = detectDroppedThreads({ snapshot: mixedSnapshot, xieyi: mixedXieyi, inbox: [], now: sunNow });
  assert.deepEqual(new Set(sunThreads.filter(t => !t.carried).map(t => t.ref_id)), new Set(['cur-meta', 'cur-n', 'cur-w']));
  assert.deepEqual(new Set(sunThreads.filter(t => t.carried).map(t => t.ref_id)), new Set(['old-pt', 'old-n', 'old-meta', 'prev-edge-w']));
});

test('待书 age comes from xieyi.itemMeta: an exact created_at says 已, a legacy first_seen_at says 至少, nothing is invented', async () => {
  const { stampNewItems, stampUnseen } = await import('../item-meta.js');
  const now = Date.parse('2026-12-12T12:00:00+08:00');
  const task = id => ({ id, title: id, status: 'active', deadline_at: null, notes: [] });
  const snapshot = { tasks: [task('fresh'), task('legacy'), task('unknown')] };
  let meta = stampNewItems({}, { tasks: [task('legacy'), task('unknown')] }, snapshot, { now: now - 3 * 86400000 });
  meta = stampUnseen({ ...meta, legacy: undefined }, { tasks: [task('legacy')] }, { now: now - 4 * 86400000 });
  const threads = detectDroppedThreads({ snapshot, xieyi: { itemMeta: meta }, now });
  const byId = Object.fromEntries(threads.map(t => [t.ref_id, t.reason]));
  assert.match(byId.fresh, /^已在「待书」搁置 3 天/);
  assert.match(byId.legacy, /^至少已在「待书」搁置 4 天/);
  assert.equal(byId.unknown, undefined, '没有任何时间记录的不臆造年龄');
});

test('拾遗清点 card folds 上周未竟 under a details and counts only this week in the heading', () => {
  const html = droppedThreadsCardMarkup({ threads: [
    { id: 'a', kind: 'stale_handnote', ref_id: 'a', title: '本周', reason: 'x', actions: [] },
    { id: 'b', kind: 'stale_handnote', ref_id: 'b', title: '上周', reason: '上周未竟 · x', actions: [], carried: true },
  ] });
  assert.match(html, /本周悬空的 1 个线头/);
  assert.match(html, /<details class="gov-carried"><summary>上周未竟 · 1 条<\/summary>/);
});

// 与后端共用的固定时钟样例（Neon-第一阶段接口契约.md 3.3）：三端同测。
test('contract 3.3 sample 1: an unfinished note dated Sunday 12-13 moves to 上周未竟 at Monday 00:00', () => {
  const xieyi = { notes: [{ id: 'n', date: '2026-12-13', slot: 'chen', title: '周日手札', done: false }] };
  assert.deepEqual(detectDroppedThreads({ xieyi, now: Date.parse('2026-12-13T23:59:00+08:00') }), [], '当天未过不算');
  const mon = detectDroppedThreads({ xieyi, now: Date.parse('2026-12-14T00:00:00+08:00') });
  assert.deepEqual(mon.map(t => [t.ref_id, t.bucket]), [['n', 'carryover']]);
  const twoWeeks = detectDroppedThreads({ xieyi, now: Date.parse('2026-12-21T09:00:00+08:00') });
  assert.deepEqual(twoWeeks, [], '再早一周的不再主动泛起（记录仍在 xieyi.notes 里）');
  assert.equal(xieyi.notes.length, 1);
});

test('contract 3.3 sample 2: a 草堂 wish from Wednesday 12-09 shows up on Monday 12-14 10:00 with age_days 5, not on Sunday', () => {
  const xieyi = { wishes: [{ id: 'w', title: '学剪辑', kind: 'note', status: 'open', createdAt: Date.parse('2026-12-09T10:00:00+08:00') }] };
  assert.deepEqual(detectDroppedThreads({ xieyi, now: Date.parse('2026-12-13T18:00:00+08:00') }), []);
  const mon = detectDroppedThreads({ xieyi, now: Date.parse('2026-12-14T10:00:00+08:00') });
  assert.deepEqual(mon.map(t => [t.ref_id, t.bucket, t.age_days]), [['w', 'carryover', 5]]);
});

test('contract 3.3 sample 3: an unread opportunity 40h from its deadline stays in this_week across Monday 00:00; 48h 待书 boundary is exact', async () => {
  const inbox = [{ id: 'op', kind: 'opportunity', status: 'unread', title: '报名', payload: { suggested_task: { deadline_at: '2027-01-05T16:00:00+08:00' } } }];
  const mon = detectDroppedThreads({ inbox, now: Date.parse('2027-01-04T00:00:00+08:00') });
  assert.deepEqual(mon.map(t => [t.ref_id, t.bucket]), [['op', 'this_week']]);
  const { stampNewItems } = await import('../item-meta.js');
  const created = Date.parse('2026-12-10T09:00:00+08:00');
  const task = { id: 't', title: '缺截止', status: 'active', deadline_at: null, notes: [] };
  const meta = stampNewItems({}, { tasks: [] }, { tasks: [task] }, { now: created });
  const at = ms => detectDroppedThreads({ snapshot: { tasks: [task] }, xieyi: { itemMeta: meta }, now: ms }).length;
  assert.equal(at(created + 48 * 3600000 - 60000), 0, '47 小时 59 分不触发');
  assert.equal(at(created + 48 * 3600000), 1, '48 小时整触发');
});
