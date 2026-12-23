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
  guanlanMarkup,
  ringOf,
  xingyunBoardMarkup,
  xingyunSceneMarkup,
  inferSlotFromText,
  itemTier,
  markNotePromoted,
  migrateLegacyNotes,
  normalizeXieyiState,
  periodKeyFor,
  removeGoal,
  removeNote,
  removeTaskSlot,
  removeTimeLog,
  setGoalTab,
  setTaskSlot,
  toggleGoal,
  toggleNote,
  weekDayItems,
  weeklyLedgerStats,
} from '../xieyi-scroll.js';
import { createTimeSnapshot, addPersonalTask, updateTask } from '../time-state.js';
import { calendarMarkup } from '../calendar.js';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/calendar-v3.json', import.meta.url), 'utf8'));
const MONDAY = Date.parse('2026-11-09T00:00:00+08:00');
const DAY = 86400000;

test('xieyi state lifecycle manages goals, four-slot rough notes, and study logs', () => {
  let state = createXieyiState();
  assert.equal(SLOTS.map(s => s.name).join(''), '晨午晡暮');
  assert.equal(GOAL_HORIZONS.map(h => h.name).join('/'), '周志/月志/学期志');
  assert.equal(periodKeyFor('week', MONDAY), '2026-W46');
  assert.equal(periodKeyFor('month', MONDAY), '2026-11');
  assert.equal(periodKeyFor('term', MONDAY), '2026-秋');

  state = setGoalTab(state, 'month');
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
  assert.throws(() => addTimeLog(state, { kind: 'leisure', title: '散步听歌', minutes: 25, date: '2026-11-10' }), /只记专注/, 'rest is no longer written down');
  state = { ...state, logs: [...state.logs, { id: 'xl-old', kind: 'leisure', title: '散步听歌', minutes: 25, date: '2026-11-10', taskId: null, source: 'manual', at: 1 }] };
  const stats = weeklyLedgerStats(state, fixture.result, MONDAY, [{ id: 'lr-1', activity: '跑步', minutes: 30, date: '2026-11-10', at: 2 }, { id: 'lr-2', activity: '其他', minutes: 20, date: '2026-11-17', at: 3 }]);
  assert.equal(stats.studyMinutes, 50);
  assert.equal(stats.moveMinutes, 30, 'only exercise of this week counts, old rest does not');
  assert.equal(stats.plannedWorkMinutes, 120);
  assert.equal(stats.daily[1].study, 50);
  assert.equal(stats.daily[1].move, 30);
  assert.deepEqual(stats.recentLogs.map(log => [log.kind, log.title]).sort(), [['leisure', '散步听歌'], ['move', '跑步'], ['study', '相机标定阅读']], 'old rest stays on the list');

  const normalized = normalizeXieyiState(JSON.parse(JSON.stringify(state)));
  assert.deepEqual(normalized.goals, state.goals);
  assert.deepEqual(normalized.notes, state.notes);
  assert.deepEqual(normalized.logs, state.logs);

  state = removeTimeLog(state, state.logs[0].id);
  state = removeNote(state, nid);
  state = removeGoal(state, gid);
  assert.deepEqual([state.goals.length, state.notes.length, state.logs.length], [0, 0, 1]);
});

test('当日事: which day, which part of the day, and never the ones without a day; old notes move into the same list', () => {
  let state = createXieyiState();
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

  // One list for the top of each day, 四时 and 月: everything set for a day, under its part of the day.
  const week = weekDayItems(snap, state, MONDAY);
  const wednesday = week.byDay.get('2026-11-11');
  assert.deepEqual(wednesday.get('bu').map(entry => entry.title), ['整理摄影社报名资料']);
  assert.deepEqual(wednesday.get('wu').map(entry => [entry.title, entry.estimateMinutes]), [['午间背单词', 45]]);
  // 待定 (no day yet) is not in the week, and since .124 not on 青云 either: it waits on 案头 and in 拾遗
  assert.doesNotMatch(JSON.stringify([...week.byDay].map(([day, slots]) => [day, [...slots]])), /待定文献整理/);
  assert.doesNotMatch(xingyunBoardMarkup({ state, start: MONDAY, now: MONDAY + DAY, snapshot: snap }), /ys-pending|待定文献整理/);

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

  // 观澜: the week's 砚耕 as ripples on calm water, 锻炼 as a lantern, last week as dashed rings, four weeks as an ink grid
  const gl = guanlanMarkup({ state, now: MONDAY + DAY, weekStart: MONDAY, snapshot: fixture.snapshot });
  const water = JSON.parse(gl.match(/data-lake="([^"]*)"/)[1].replace(/&quot;/g, '"'));
  const rings = (Array.isArray(water) ? water : water.days).map(day => day.ring > 0);
  assert.deepEqual(rings, [false, false, true, false, false, false, false], 'one ring, on the day with 砚耕');
  assert.equal((gl.match(/class="gw-ring"/g) || []).length, 1, 'the same ring is there without WebGL');
  assert.equal((gl.match(/data-lake-day/g) || []).length, 7);
  assert.equal((gl.match(/class="gl-ink[ "]/g) || []).length, 28, '二十八天墨痕');
  assert.match(gl, /class="gl-ridgeline gl-inkgrid"/);
  assert.match(gl, /本周七日砚耕：[^"]*周三45分/, 'the water is described in words too');
  assert.match(gl, /class="gw-key">[\s\S]*?href="#\/study"/, 'sitting down happens on 伴读, one link away');
  assert.doesNotMatch(gl, /data-open-companion|gl-desk|gl-censer/);
  assert.doesNotMatch(gl, /NaN|undefined/);
  const blank = guanlanMarkup({ state: normalizeXieyiState({}), now: MONDAY + DAY, weekStart: MONDAY });
  assert.match(gl, /这一周还没记锻炼/);
  assert.doesNotMatch(gl, /闲暇|休歇|<i>休<\/i>/);
  const active = guanlanMarkup({ state, now: MONDAY + DAY, weekStart: MONDAY, moves: [{ id: 'lr-1', activity: '游泳', minutes: 40, date: '2026-11-09', at: MONDAY }], moveTarget: 150 });
  const lamps = JSON.parse(active.match(/data-lake="([^"]*)"/)[1].replace(/&quot;/g, '"')).map(day => day.lamp > 0);
  assert.deepEqual(lamps, [true, false, false, false, false, false, false], 'a lantern on the day with exercise');
  assert.match(active, /锻炼 40分，这一周还差 1小时50分/);
  assert.match(active, /<i>练<\/i><b>40分<\/b>/);
  assert.match(active, /游泳<\/span>[\s\S]*?data-gl-move-del="lr-1"/);
  assert.match(active, /<select name="activity"[^>]*><option>跑步<\/option>/);
  assert.match(blank, /焚一炷香[^<]*水面便随你的专注荡开涟漪/);
  assert.doesNotMatch(blank, /class="gw-ring"/, 'no focus, no ring');
  assert.doesNotMatch(blank, /群峰|山势/);
  assert.match(blank, /还很平静/);
  assert.doesNotMatch(blank, /潮/);
  assert.doesNotMatch(blank, /NaN|undefined/);
});

test('the more you focus the wider the ring, but never past its own day (√, so one long day cannot flatten the rest)', () => {
  assert.equal(ringOf(0, 300), 0);
  assert.ok(Math.abs(ringOf(300, 300) - 0.98) < 1e-9);
  assert.ok(ringOf(25, 60) < ringOf(45, 60) && ringOf(45, 60) < ringOf(60, 60));
  assert.equal(ringOf(20, 20), ringOf(20, 60), 'a quiet week is not blown up to look busy');
  assert.ok(ringOf(75, 300) > ringOf(300, 300) / 2, 'a quarter of the time still reads as more than half the ring');
});

test('青云 spreads three layers of clouds: 学期志 high, 月志 middle, 周志 low (.104)', () => {
  const MON = Date.parse('2026-11-23T00:00:00+08:00');
  // one cloud per goal, done ones 霞 with a 朱 dot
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
  // what an older version stored still reads
  assert.equal(normalizeXieyiState({ mode: 'beichen' }).mode, 'xingyun');
  const page = xingyunBoardMarkup({ state: ys, start: MON, now: MON + DAY, snapshot: { tasks: [] } });
  assert.deepEqual([...page.matchAll(/class="ys-col is-(\w+)"/g)].map(m => m[1]), ['week', 'month', 'term']);
  assert.doesNotMatch(page, /待定 · 未落哪天/);
});

test('观澜 looks back only: 宜静时辰 finds the best 时辰, and today shows just the timed sessions (.133)', () => {
  const now = Date.parse('2026-11-11T14:00:00+08:00');
  const start = Date.parse('2026-11-09T00:00:00+08:00');
  let st = normalizeXieyiState({});
  // three focus sessions ending at 15:00 (未时 is 13–15, 申时 15–17: mid 14:15 → 未时) and one manual log
  for (const day of ['2026-11-09', '2026-11-10', '2026-11-11']) st = addTimeLog(st, { kind: 'study', title: '论文', minutes: 90, date: day, source: 'focus', at: Date.parse(`${day}T15:00:00+08:00`) });
  st = addTimeLog(st, { kind: 'study', title: '手记', minutes: 30, date: '2026-11-11' });
  const html = guanlanMarkup({ state: st, now, weekStart: start });
  assert.match(html, /你在未时（13–15 时）最容易入定/);
  assert.equal((html.match(/class="gl-line-incense"/g) || []).length, 1, 'today: only the timed session is on the line');
  assert.match(html, /今天已专注 1小时30分|今天已专注 1 小时 30 分|今天已专注/);
  assert.doesNotMatch(html, /NaN|undefined/);
});
