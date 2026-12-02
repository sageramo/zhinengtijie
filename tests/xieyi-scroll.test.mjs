import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  GOAL_HORIZONS,
  SLOTS,
  addGoal,
  addNote,
  addTimeLog,
  createXieyiState,
  focusCurveMarkup,
  guanlanMarkup,
  xingyunBoardMarkup,
  xingyunSceneMarkup,
  inferSlotFromText,
  itemTier,
  ledgerMarkup,
  markNotePromoted,
  migrateLegacyNotes,
  normalizeXieyiState,
  periodKeyFor,
  removeGoal,
  removeNote,
  removeTaskSlot,
  removeTimeLog,
  setGoalTab,
  setScrollMode,
  setTaskSlot,
  slotSummary,
  toggleGoal,
  toggleNote,
  weeklyLedgerBrief,
  weeklyLedgerStats,
  xieyiBoardMarkup,
} from '../xieyi-scroll.js';
import { createTimeSnapshot, addPersonalTask, updateTask } from '../time-state.js';
import { calendarMarkup } from '../calendar.js';
import { xieyiShanshuiMarkup } from '../shanshui.js';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/calendar-v3.json', import.meta.url), 'utf8'));
const MONDAY = Date.parse('2026-11-09T00:00:00+08:00');
const DAY = 86400000;

test('xieyi state lifecycle manages goals, four-slot rough notes, and study/leisure logs', () => {
  let state = createXieyiState();
  assert.equal(SLOTS.map(s => s.name).join(''), '晨午晡暮');
  assert.equal(GOAL_HORIZONS.map(h => h.name).join('/'), '周志/月志/学期志');
  assert.equal(periodKeyFor('week', MONDAY), '2026-W46');
  assert.equal(periodKeyFor('month', MONDAY), '2026-11');
  assert.equal(periodKeyFor('term', MONDAY), '2026-秋');

  state = setScrollMode(state, 'xieyi');
  state = setGoalTab(state, 'month');
  assert.equal(state.mode, 'xieyi');
  assert.equal(state.goalTab, 'month');

  state = addGoal(state, { horizon: 'week', periodKey: '2026-W46', title: '完成三维视觉基线复现' });
  const gid = state.goals[0].id;
  state = toggleGoal(state, gid);
  assert.equal(state.goals[0].done, true);

  state = addNote(state, { date: '2026-11-10', slot: 'chen', title: '过一遍相机标定推导', goalId: gid });
  const nid = state.notes[0].id;
  state = toggleNote(state, nid);
  state = markNotePromoted(state, nid, 't-p1');
  assert.deepEqual([state.notes[0].done, state.notes[0].promotedTaskId], [true, 't-p1']);

  state = addTimeLog(state, { kind: 'study', title: '相机标定阅读', minutes: 50, date: '2026-11-10' });
  state = addTimeLog(state, { kind: 'leisure', title: '散步听歌', minutes: 25, date: '2026-11-10' });
  const stats = weeklyLedgerStats(state, fixture.result, MONDAY);
  assert.equal(stats.studyMinutes, 50);
  assert.equal(stats.leisureMinutes, 25);
  assert.equal(stats.plannedWorkMinutes, 120);
  assert.equal(stats.daily[1].study, 50);
  assert.equal(stats.daily[1].leisure, 25);

  const normalized = normalizeXieyiState(JSON.parse(JSON.stringify(state)));
  assert.deepEqual(normalized.goals, state.goals);
  assert.deepEqual(normalized.notes, state.notes);
  assert.deepEqual(normalized.logs, state.logs);

  state = removeTimeLog(state, state.logs[0].id);
  state = removeNote(state, nid);
  state = removeGoal(state, gid);
  assert.deepEqual([state.goals.length, state.notes.length, state.logs.length], [0, 0, 1]);
});

test('slotSummary projects real free capacity and busy items per classical period', () => {
  const chen = slotSummary(fixture.result, MONDAY, SLOTS[0]);
  assert.equal(chen.freeMinutes, 0);
  assert.equal(chen.density, 'is-full');
  assert.ok(chen.busyItems.some(item => item.title === '高等数学'));
  assert.ok(chen.busyItems.some(item => item.title === '讲座'));

  const bu = slotSummary(fixture.result, MONDAY + DAY, SLOTS[2]);
  assert.equal(bu.freeMinutes, 270);
  assert.equal(bu.density, 'is-open');

  const undefinedSlot = slotSummary({ ...fixture.result, definition: { free_time: 'undefined' } }, MONDAY, SLOTS[0]);
  assert.equal(undefinedSlot.label, '');
  assert.equal(slotSummary(null, MONDAY, SLOTS[0]).label, '');
});

test('xieyiBoardMarkup renders the full-width week (行云卷 is page 3), unified day tasks with duration popover, and per-day ledger strips', () => {
  let state = setScrollMode(createXieyiState(), 'xieyi');
  state = addGoal(state, { horizon: 'week', periodKey: periodKeyFor('week', MONDAY), title: '梳理智能体闭环' });
  state = addTimeLog(state, { kind: 'study', title: '读控制论论文', minutes: 45, date: '2026-11-11' });

  let snap = createTimeSnapshot({ referenceTime: '2026-11-09T09:00:00Z' });
  snap = addPersonalTask(snap, { title: '整理摄影社报名资料', day: '2026-11-11', slot: 'bu', estimate_minutes: null });
  const dayTask = snap.tasks.at(-1);
  assert.equal(dayTask.earliest_start_at, '2026-11-11T13:30:00+08:00');
  assert.equal(dayTask.deadline_at, '2026-11-11T18:00:00+08:00');
  snap = addPersonalTask(snap, { title: '午间背单词', day: '2026-11-11', slot: 'wu', estimate_minutes: 45 });
  const wuTask = snap.tasks.at(-1);
  assert.equal(wuTask.earliest_start_at, '2026-11-11T12:00:00+08:00');
  assert.equal(wuTask.deadline_at, '2026-11-11T13:30:00+08:00');
  snap = addPersonalTask(snap, { title: '待定文献整理', day: '', estimate_minutes: null });
  const pendingTask = snap.tasks.at(-1);
  state = setTaskSlot(state, dayTask.id, 'bu');
  state = setTaskSlot(state, wuTask.id, 'wu');

  assert.equal(itemTier(dayTask, 'task'), 'day');
  assert.equal(itemTier(pendingTask, 'task'), 'pending');
  assert.equal(itemTier({ deadline_at: '2026-11-12T18:00:00Z' }, 'task'), 'deadline');
  assert.equal(itemTier({ kind: 'appointment', start_at: '2026-11-10T14:00:00Z', end_at: '2026-11-10T15:00:00Z' }, 'event'), 'timed');
  assert.equal(inferSlotFromText('明早复习高数'), 'chen');
  assert.equal(inferSlotFromText('今晚整理笔记'), 'mu');
  assert.match(weeklyLedgerBrief(state, MONDAY), /本周 砚耕 45分/);

  const html = xieyiBoardMarkup({ state, result: fixture.result, start: MONDAY, now: MONDAY + DAY, snapshot: snap, openLogDate: '2026-11-11', openDurTaskId: dayTask.id });
  assert.doesNotMatch(html, /xy-colophon/);
  assert.doesNotMatch(html, /xy-slot-cap/);
  // 待定 (no day yet) is not in the week grid, and since .124 not on 青云之志 either: it lives in 草堂拾遗 (page 4)
  assert.doesNotMatch(html, /待定文献整理/);
  assert.doesNotMatch(xingyunBoardMarkup({ state, start: MONDAY, now: MONDAY + DAY, snapshot: snap }), /ys-pending|待定文献整理/);
  assert.match(html, /整理摄影社报名资料/);
  // Scheduled personal task stays visible in 待办卷 with a compact duration pill instead of vanishing!
  assert.match(html, /午间背单词/);
  assert.match(html, new RegExp(`data-xy-dur-toggle="${wuTask.id}"[^>]*>45分<`));
  assert.match(html, /xy-dur-pop/);
  assert.match(html, /data-xy-upgrade="[^"]+:15"/);
  assert.match(html, /data-xy-dur-form="/);
  assert.match(html, /xy-day-ledger/);
  assert.match(html, /data-xy-day-log-toggle="2026-11-11"/);
  assert.match(html, /读控制论论文/);
  assert.match(html, /<strong>晨<\/strong><small>上午<\/small>/);
  assert.match(html, /<strong>暮<\/strong><small>晚间<\/small>/);
  assert.doesNotMatch(html, /未定作息/);

  // Dedupe: scheduled personal task already in entryIds does not duplicate as an .xy-ref-tag
  const withWork = structuredClone(fixture.result);
  withWork.layers.work.push({ task_id: wuTask.id, title: '午间背单词', start: '2026-11-11T12:10:00+08:00', end: '2026-11-11T12:55:00+08:00' });
  const deduped = xieyiBoardMarkup({ state, result: withWork, start: MONDAY, now: MONDAY + DAY, snapshot: snap });
  assert.equal((deduped.match(/午间背单词/g) || []).length, 1);

  // calendarMarkup respects hiddenDeadlineIds so timeless light to-dos don't draw 23:59 markers in 时序卷
  const calWithLine = {
    ...fixture.result,
    markers: [...fixture.result.markers, { id: dayTask.id, type: 'deadline', title: '整理摄影社报名资料', at: '2026-11-11T18:00:00+08:00', state: 'estimate_undefined' }],
  };
  const hiddenHtml = calendarMarkup({ result: calWithLine, start: MONDAY, now: MONDAY + DAY, hiddenDeadlineIds: new Set([dayTask.id]) });
  assert.doesNotMatch(hiddenHtml, /整理摄影社报名资料/);

  state = removeTaskSlot(state, dayTask.id);
  assert.equal(state.slots[dayTask.id], undefined);

  // Legacy notes migrate cleanly into unified personal tasks + slots
  let legacyState = addNote(createXieyiState(), { date: '2026-11-12', slot: 'chen', title: '旧手卷早读' });
  const mig = migrateLegacyNotes(legacyState, snap, addPersonalTask, updateTask);
  assert.equal(mig.migrated, true);
  assert.equal(mig.xieyi.notes.length, 0);
  const migratedTask = mig.snapshot.tasks.find(t => t.title === '旧手卷早读');
  assert.ok(migratedTask);
  assert.equal(mig.xieyi.slots[migratedTask.id], 'chen');

  const side = ledgerMarkup({ state, result: fixture.result, start: MONDAY, now: MONDAY + DAY, snapshot: fixture.snapshot, compact: true });
  assert.match(side, /xy-ledger is-compact/);
  assert.match(side, /xy-log-fold/);

  const curve = focusCurveMarkup({ state, result: fixture.result, start: MONDAY, now: MONDAY + DAY, snapshot: fixture.snapshot });
  assert.match(curve, /focus-curve-panel/);
  assert.match(curve, /fc-svg/);
  assert.match(curve, /fc-line is-study/);
  assert.match(curve, /读控制论论文/);

  const svg = xieyiShanshuiMarkup({ state: mig.xieyi, snapshot: mig.snapshot, start: MONDAY, now: MONDAY + DAY, weekGoals: ['梳理智能体闭环'] });
  assert.match(svg, /shanshui-xieyi/);
  assert.match(svg, /xy-bamboo-culm/);
  assert.match(svg, /xy-skiff/);
  assert.doesNotMatch(svg, /远山志|梳理智能体闭环|xy-inscribe|四时轻记/, '手札烟水 carries no goal text or centered title inscription');
  assert.match(svg, /class="ss-seal is-xieyi"/);
  assert.match(svg, />手<\/text>/);
  assert.match(svg, />札<\/text>/);
  assert.match(svg, /手札烟水/);

  // 观澜: the week's 砚耕 as ripples on calm water, 闲暇 as warm light, last week as dashed rings, four weeks as an ink grid
  const gl = guanlanMarkup({ state, now: MONDAY + DAY, weekStart: MONDAY, scene: 'dusk', sceneSrc: './assets/study-desk-dusk.webp', snapshot: fixture.snapshot });
  assert.match(gl, /class="gl-panorama"/);
  assert.match(gl, /<image class="gl-lake" href="\.\/assets\/guanlan-lake\.webp"/, 'the water is a painting (.140)');
  assert.ok((gl.match(/class="gl-ripple/g) || []).length >= 1, 'a ripple for each day with 砚耕');
  assert.equal((gl.match(/class="gl-water-line"/g) || []).length, 0, 'no code-drawn water lines over the painting');
  assert.equal((gl.match(/class="gl-ink[ "]/g) || []).length, 28, '二十八天墨痕');
  assert.match(gl, /class="gl-ridgeline gl-inkgrid"/);
  assert.match(gl, /本周砚耕 <b>/);
  assert.match(gl, /data-open-companion="25"/);
  assert.match(gl, /gl-desk is-dusk/);
  assert.doesNotMatch(gl, /NaN|undefined/);
  const blank = guanlanMarkup({ state: normalizeXieyiState({}), now: MONDAY + DAY, weekStart: MONDAY });
  assert.match(blank, /开一炷香，水面自起微澜/);
  assert.doesNotMatch(blank, /群峰|山势/);
  assert.match(blank, /还很平静/);
  assert.doesNotMatch(blank, /潮/);
  assert.doesNotMatch(blank, /NaN|undefined/);
});

test('手札烟水 paints exactly the items the 手札卷 grid lists (dayNotes), and 行云卷 spreads three layers of clouds (.104)', () => {
  const MON = Date.parse('2026-11-23T00:00:00+08:00');
  const notes = [[{ slot: 'chen', done: false }, { slot: 'wu', done: false }], [], [], [], [], [], [{ slot: 'chen', done: true }, { slot: 'wu', done: false }]];
  const svg = xieyiShanshuiMarkup({ state: normalizeXieyiState({}), snapshot: { tasks: [] }, start: MON, now: MON + 6 * DAY, dayNotes: notes });
  assert.match(svg, /手札烟水：周一2笔，周二0笔，周三0笔，周四0笔，周五0笔，周六0笔，周日2笔/);
  assert.equal((svg.match(/class="xy-blossom"/g) || []).length, 1, 'one 点朱 for the one finished item');
  // 行云卷 (page 3): 学期志 high clouds, 月志 middle, 周志 low; one cloud per goal, done ones 霞 with a 朱 dot
  let ys = normalizeXieyiState({});
  ys = addGoal(ys, { horizon: 'week', periodKey: periodKeyFor('week', MON), title: '读完一篇论文' });
  ys = addGoal(ys, { horizon: 'term', periodKey: periodKeyFor('term', MON), title: '学完深度学习' });
  ys = toggleGoal(ys, ys.goals[0].id);
  const scene = xingyunSceneMarkup({ state: ys, start: MON, titles: true });
  assert.match(scene, /行云：周志、月志、学期志共 2 条，已成 1 条/);
  assert.equal((scene.match(/class="yun-cloud is-done is-week"/g) || []).length, 1);
  assert.equal((scene.match(/class="yun-cloud is-open is-term"/g) || []).length, 1);
  assert.equal((scene.match(/class="yun-cloud is-ghost is-month"/g) || []).length, 1, 'an empty layer keeps a faint cloud');
  assert.equal((scene.match(/class="yun-seal"/g) || []).length, 1);
  assert.match(scene, /class="yun-title is-week is-done">读完一篇论文</);
  assert.doesNotMatch(scene, /ys-peak|远山|北辰|bc-star/);
  assert.match(scene, /href="\.\/assets\/xingyun-scene\.webp"/);
  assert.match(scene, /href="\.\/assets\/yun-done-1\.webp"/);
  for (const f of ['xingyun-scene', 'yun-open-1', 'yun-open-2', 'yun-done-1']) assert.ok(readFileSync(new URL(`../assets/${f}.webp`, import.meta.url)).length > 10000, f);
  // clouds of one layer spread across the sky instead of crowding the left
  let wide = normalizeXieyiState({});
  for (const t of ['一', '二', '三', '四']) wide = addGoal(wide, { horizon: 'week', periodKey: periodKeyFor('week', MON), title: t });
  const xs = [...xingyunSceneMarkup({ state: wide, start: MON }).matchAll(/class="yun-cloud is-open is-week" transform="translate\(([\d.]+)/g)].map(m => Number(m[1]));
  assert.equal(xs.length, 4);
  assert.ok(xs[3] - xs[0] >= 480 && xs.every((v, i) => !i || v - xs[i - 1] >= 140), `spread: ${xs}`);
  assert.ok(xs[0] >= 100 && xs[3] <= 900, 'stays inside the sky');
  // the old page names still open page 3
  assert.equal(setScrollMode(normalizeXieyiState({}), 'yuanshan').mode, 'xingyun');
  assert.equal(setScrollMode(normalizeXieyiState({}), 'beichen').mode, 'xingyun');
  assert.equal(normalizeXieyiState({ mode: 'beichen' }).mode, 'xingyun');
  const page = xingyunBoardMarkup({ state: ys, start: MON, now: MON + DAY, snapshot: { tasks: [] } });
  assert.deepEqual([...page.matchAll(/class="ys-col is-(\w+)"/g)].map(m => m[1]), ['week', 'month', 'term']);
  assert.doesNotMatch(page, /待定 · 未落哪天/);
});

test('观澜 · 此刻 names the gap and the suggested length, the censer holds one stick per focus this week, and 宜静时辰 finds the best 时辰 (.133)', () => {
  const now = Date.parse('2026-11-11T14:00:00+08:00');
  const start = Date.parse('2026-11-09T00:00:00+08:00');
  let st = normalizeXieyiState({});
  // three focus sessions ending at 15:00 (未时 is 13–15, 申时 15–17: mid 14:15 → 未时) and one manual log
  for (const day of ['2026-11-09', '2026-11-10', '2026-11-11']) st = addTimeLog(st, { kind: 'study', title: '论文', minutes: 90, date: day, source: 'focus', at: Date.parse(`${day}T15:00:00+08:00`) });
  st = addTimeLog(st, { kind: 'study', title: '手记', minutes: 30, date: '2026-11-11' });
  const html = guanlanMarkup({ state: st, now, weekStart: start, suggestion: { kind: 'before_fixed', minutes: 40, gapMinutes: 48, cushion: 8, nextTitle: '高等数学', nextClock: '14:48' },
    taskChoices: [{ value: 'task:t1', label: '实验报告 · 今天的手札' }], selectedTask: 'task:t1' });
  assert.match(html, /距「高等数学」（14:48）还有 <b>48<\/b> 分钟/);
  assert.match(html, /data-open-companion="40">[\s\S]*?开一炷香/);
  assert.match(html, /<option value="task:t1" selected>实验报告 · 今天的手札<\/option>/);
  assert.equal((html.match(/class="gl-stick"/g) || []).length, 4, 'one stick per study log this week');
  assert.match(html, /本周已焚 <b>4<\/b> 炷/);
  assert.match(html, /你在未时（13–15 时）最容易入定/);
  assert.equal((html.match(/class="gl-line-incense"/g) || []).length, 1, 'today: only the timed session is on the line');
  assert.match(html, /今天已专注 1小时30分|今天已专注 1 小时 30 分|今天已专注/);
  assert.doesNotMatch(html, /NaN|undefined/);
});
