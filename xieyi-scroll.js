/**
 * 写意 · 四时手卷（周/月/学期志 + 晨/午/晡/暮轻记）与学休账卷（砚耕 / 闲暇）。
 * 纯状态变换 + 宣纸水墨 HTML 片段渲染，不绑定 DOM，可独立单测。
 */
import { normalizeWishes } from './woyou.js';
import { isRoughPersonalBounds } from './time-state.js';

const DAY = 86400000;
const HOUR = 3600000;
const MINUTE = 60000;
const OFFSET = 8 * HOUR;

export const XIEYI_STORAGE_KEY = 'sixu.xieyi.v1';

export const SLOTS = [
  { key: 'chen', name: '晨', gloss: '上午', startHour: 6, endHour: 12 },
  { key: 'wu', name: '午', gloss: '中午', startHour: 12, endHour: 13.5 },
  { key: 'bu', name: '晡', gloss: '下午', startHour: 13.5, endHour: 18 },
  { key: 'mu', name: '暮', gloss: '晚间', startHour: 18, endHour: 24 },
];

export const GOAL_HORIZONS = [
  { key: 'week', name: '周志', gloss: '本周目标' },
  { key: 'month', name: '月志', gloss: '本月目标' },
  { key: 'term', name: '学期志', gloss: '本学期目标' },
];

export const TIERS = [
  { key: 'all', name: '全部' },
  { key: 'timed', name: '定时' },
  { key: 'deadline', name: '定期限' },
  { key: 'day', name: '定日' },
  { key: 'pending', name: '待定' },
];

export const SLOT_NAMES = Object.fromEntries(SLOTS.map(s => [s.key, `${s.name} · ${s.gloss}`]));

const SLOT_KEYS = new Set(SLOTS.map(s => s.key));
const HORIZON_KEYS = new Set(GOAL_HORIZONS.map(h => h.key));
const WEEKDAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const localDateObj = ms => new Date(ms + OFFSET);
const dateStr = ms => localDateObj(ms).toISOString().slice(0, 10);
const shortDate = ymd => {
  const [, m, d] = ymd.split('-').map(Number);
  return `${m}月${d}日`;
};
const minutesLabel = value => {
  const total = Math.max(0, Math.round(value));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (!h) return `${m}分`;
  return m ? `${h}小时${m}分` : `${h}小时`;
};
const newId = prefix => `${prefix}-${globalThis.crypto?.randomUUID?.().replace(/-/g, '').slice(0, 10) || `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`}`;

export function inferSlotFromText(text) {
  const s = String(text || '');
  if (/早上|清晨|今早|明早|上午|早间|早起/.test(s)) return 'chen';
  if (/中午|正午|午间|午饭后/.test(s)) return 'wu';
  if (/下午|午后|傍晚前/.test(s)) return 'bu';
  if (/今晚|明晚|晚上|夜间|晚间|夜里|睡前|傍晚/.test(s)) return 'mu';
  return null;
}

/** Map a Beijing ISO timestamp into the four classical periods: 晨 / 午 / 晡 / 暮. */
export function slotFromTimestamp(iso) {
  const ms = Date.parse(iso || '');
  if (!Number.isFinite(ms)) return null;
  const d = localDateObj(ms);
  const h = d.getUTCHours() + d.getUTCMinutes() / 60;
  if (h < 12) return 'chen';
  if (h < 13.5) return 'wu';
  if (h < 18) return 'bu';
  return 'mu';
}

const isPersonalTask = task => Array.isArray(task?.notes) && task.notes.includes('个人任务');
const hasTaskClock = task => isPersonalTask(task) && Boolean(task?.deadline_at)
  && !isRoughPersonalBounds(task);
const taskDay = task => {
  const iso = task?.earliest_start_at || task?.deadline_at;
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return '';
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? dateStr(ms) : iso.slice(0, 10);
};
const taskSelectOption = task => {
  const tier = itemTier(task, 'task');
  const title = escapeHTML(task.title);
  if (tier === 'day') {
    const day = taskDay(task);
    return `<option value="${escapeHTML(task.id)}">点墨 · ${title}${day ? `（${shortDate(day)}）` : ''}</option>`;
  }
  if (tier === 'pending') return `<option value="${escapeHTML(task.id)}">拾遗 · ${title}</option>`;
  return `<option value="${escapeHTML(task.id)}">落笔 · ${title}${task.estimate_minutes ? `（${task.estimate_minutes}分）` : ''}</option>`;
};

/**
 * 统一事项池的四档精度判定：定时 / 定期限 / 定日 / 待定。
 * 工笔与写意从此一处各自取数，再无双份清单歧义。
 */
export function itemTier(item, kind = 'task') {
  if (!item) return 'pending';
  if (kind === 'event' || item.deadline_at === undefined) {
    return item.start_at && item.end_at ? 'timed' : 'pending';
  }
  if (!item.deadline_at && !item.earliest_start_at) return 'pending';
  if (hasTaskClock(item)) return 'timed';
  if (isPersonalTask(item) && item.estimate_minutes === null) return 'day';
  return 'deadline';
}

export function createXieyiState() {
  return { version: 2, mode: 'gongbi', goalTab: 'week', goals: [], slots: {}, notes: [], logs: [], wishes: [] };
}

export function normalizeXieyiState(raw) {
  const base = createXieyiState();
  if (!raw || typeof raw !== 'object') return base;
  if (['gongbi', 'xieyi', 'xingyun', 'woyou'].includes(raw.mode)) base.mode = raw.mode;
  if (raw.mode === 'yuanshan' || raw.mode === 'beichen') base.mode = 'xingyun'; // the page's names in .102 / .103
  if (HORIZON_KEYS.has(raw.goalTab)) base.goalTab = raw.goalTab;
  if (raw.slots && typeof raw.slots === 'object' && !Array.isArray(raw.slots)) {
    const cleanSlots = {};
    for (const [tid, slot] of Object.entries(raw.slots).slice(-600)) {
      if (tid && SLOT_KEYS.has(slot)) cleanSlots[String(tid)] = slot;
    }
    base.slots = cleanSlots;
  }
  if (Array.isArray(raw.goals)) {
    base.goals = raw.goals
      .filter(g => g && typeof g.title === 'string' && g.title.trim() && HORIZON_KEYS.has(g.horizon) && typeof g.periodKey === 'string')
      .slice(-120)
      .map(g => ({
        id: String(g.id || newId('xg')),
        horizon: g.horizon,
        periodKey: g.periodKey.slice(0, 24),
        title: g.title.trim().slice(0, 80),
        done: Boolean(g.done),
      }));
  }
  if (Array.isArray(raw.notes)) {
    base.notes = raw.notes
      .filter(n => n && typeof n.title === 'string' && n.title.trim() && DATE_RE.test(n.date || '') && SLOT_KEYS.has(n.slot))
      .slice(-400)
      .map(n => ({
        id: String(n.id || newId('xn')),
        date: n.date,
        slot: n.slot,
        title: n.title.trim().slice(0, 120),
        done: Boolean(n.done),
        goalId: n.goalId ? String(n.goalId) : null,
        promotedTaskId: n.promotedTaskId ? String(n.promotedTaskId) : null,
      }));
  }
  base.wishes = normalizeWishes(raw.wishes); // 卧游 · 心向往之（.122）
  if (Array.isArray(raw.logs)) {
    base.logs = raw.logs
      .filter(l => l && (l.kind === 'study' || l.kind === 'leisure') && Number.isFinite(Number(l.minutes)) && Number(l.minutes) >= 1 && DATE_RE.test(l.date || ''))
      .slice(-500)
      .map(l => ({
        id: String(l.id || newId('xl')),
        kind: l.kind,
        title: (typeof l.title === 'string' && l.title.trim() ? l.title.trim() : (l.kind === 'study' ? '专注砚耕' : '留白休歇')).slice(0, 80),
        minutes: Math.min(720, Math.max(1, Math.round(Number(l.minutes)))),
        date: l.date,
        taskId: l.taskId ? String(l.taskId) : null,
        source: l.source === 'focus' ? 'focus' : 'manual',
        at: Number.isFinite(Number(l.at)) ? Number(l.at) : Date.now(),
      }));
  }
  return base;
}

export function setTaskSlot(state, taskId, slot) {
  if (!taskId || !SLOT_KEYS.has(slot)) return state;
  return { ...state, slots: { ...(state.slots || {}), [String(taskId)]: slot } };
}

export function removeTaskSlot(state, taskId) {
  if (!taskId || !state.slots?.[taskId]) return state;
  const nextSlots = { ...state.slots };
  delete nextSlots[taskId];
  return { ...state, slots: nextSlots };
}

/**
 * 一次性把旧版独立存储的写意四时笔记迁移成「定日」个人任务，保留晨/午/晡/暮时段并清空旧 notes。
 */
export function migrateLegacyNotes(xieyiState, snapshot, addPersonalTaskFn, updateTaskFn) {
  const legacy = xieyiState?.notes || [];
  if (!legacy.length) return { xieyi: xieyiState, snapshot, migrated: false };
  let nextSnap = snapshot;
  let nextXieyi = { ...xieyiState, slots: { ...(xieyiState.slots || {}) } };
  const existingIds = new Set((nextSnap?.tasks || []).map(t => t.id));
  for (const note of legacy) {
    if (note.promotedTaskId && existingIds.has(note.promotedTaskId)) {
      nextXieyi.slots[note.promotedTaskId] = note.slot;
      continue;
    }
    if (typeof addPersonalTaskFn !== 'function') continue;
    nextSnap = addPersonalTaskFn(nextSnap, { title: note.title, day: note.date, estimate_minutes: null });
    const created = nextSnap.tasks[nextSnap.tasks.length - 1];
    if (note.done && typeof updateTaskFn === 'function') {
      nextSnap = updateTaskFn(nextSnap, created.id, { status: 'completed' });
    }
    nextXieyi.slots[created.id] = note.slot;
    existingIds.add(created.id);
  }
  nextXieyi.notes = [];
  return { xieyi: normalizeXieyiState(nextXieyi), snapshot: nextSnap, migrated: true };
}

export function readXieyi(storage) {
  try {
    const raw = storage?.getItem?.(XIEYI_STORAGE_KEY);
    return raw ? normalizeXieyiState(JSON.parse(raw)) : createXieyiState();
  } catch {
    return createXieyiState();
  }
}

export function writeXieyi(storage, state) {
  try {
    storage?.setItem?.(XIEYI_STORAGE_KEY, JSON.stringify(normalizeXieyiState(state)));
  } catch {
    /* keep in memory when storage unavailable */
  }
}

export function periodKeyFor(horizon, weekStartMs) {
  const thursday = localDateObj(weekStartMs + 3 * DAY);
  const year = thursday.getUTCFullYear();
  if (horizon === 'week') {
    const jan1 = Date.UTC(year, 0, 1);
    const weekNo = Math.floor((thursday.getTime() - jan1) / (7 * DAY)) + 1;
    return `${year}-W${String(weekNo).padStart(2, '0')}`;
  }
  if (horizon === 'month') {
    const month = String(thursday.getUTCMonth() + 1).padStart(2, '0');
    return `${year}-${month}`;
  }
  const m = thursday.getUTCMonth() + 1;
  return `${year}-${m >= 2 && m <= 7 ? '春' : '秋'}`;
}

export function setScrollMode(state, mode) {
  const page = mode === 'yuanshan' || mode === 'beichen' ? 'xingyun' : mode;
  return ['gongbi', 'xieyi', 'xingyun', 'woyou'].includes(page) ? { ...state, mode: page } : state;
}

export function setGoalTab(state, goalTab) {
  return HORIZON_KEYS.has(goalTab) ? { ...state, goalTab } : state;
}

export function addGoal(state, { horizon, periodKey, title }) {
  const clean = typeof title === 'string' ? title.trim().slice(0, 80) : '';
  if (!HORIZON_KEYS.has(horizon) || !periodKey || !clean) throw new Error('目标名称不能为空');
  return {
    ...state,
    goals: [...state.goals, { id: newId('xg'), horizon, periodKey: String(periodKey), title: clean, done: false }],
  };
}

export function toggleGoal(state, id) {
  return { ...state, goals: state.goals.map(g => (g.id === id ? { ...g, done: !g.done } : g)) };
}

export function removeGoal(state, id) {
  return { ...state, goals: state.goals.filter(g => g.id !== id) };
}

export function addNote(state, { date, slot, title, goalId = null }) {
  const clean = typeof title === 'string' ? title.trim().slice(0, 120) : '';
  if (!DATE_RE.test(date || '') || !SLOT_KEYS.has(slot) || !clean) throw new Error('请写下要做的事');
  return {
    ...state,
    notes: [...state.notes, { id: newId('xn'), date, slot, title: clean, done: false, goalId: goalId || null, promotedTaskId: null }],
  };
}

export function toggleNote(state, id) {
  return { ...state, notes: state.notes.map(n => (n.id === id ? { ...n, done: !n.done } : n)) };
}

export function removeNote(state, id) {
  return { ...state, notes: state.notes.filter(n => n.id !== id) };
}

export function markNotePromoted(state, id, taskId) {
  return { ...state, notes: state.notes.map(n => (n.id === id ? { ...n, promotedTaskId: taskId } : n)) };
}

export function addTimeLog(state, { kind, title, minutes, date, taskId = null, source = 'manual', at = Date.now() }) {
  if (kind !== 'study' && kind !== 'leisure') throw new Error('类型只能是砚耕或闲暇');
  const mins = Math.round(Number(minutes));
  if (!Number.isFinite(mins) || mins < 1 || mins > 720) throw new Error('时长需在 1 到 720 分钟之间');
  if (!DATE_RE.test(date || '')) throw new Error('日期无效');
  const cleanTitle = typeof title === 'string' && title.trim()
    ? title.trim().slice(0, 80)
    : (kind === 'study' ? '专注砚耕' : '留白休歇');
  return {
    ...state,
    logs: [...state.logs, { id: newId('xl'), kind, title: cleanTitle, minutes: mins, date, taskId: taskId || null, source: source === 'focus' ? 'focus' : 'manual', at }],
  };
}

export function removeTimeLog(state, id) {
  return { ...state, logs: state.logs.filter(l => l.id !== id) };
}

function overlapMinutes(aStart, aEnd, bStart, bEnd) {
  return Math.max(0, Math.round((Math.min(aEnd, bEnd) - Math.max(aStart, bStart)) / MINUTE));
}

function subtractSpans(baseSpans, busySpans) {
  let out = baseSpans.filter(([s, e]) => e > s);
  for (const [bs, be] of busySpans) {
    if (be <= bs) continue;
    const next = [];
    for (const [s, e] of out) {
      if (be <= s || bs >= e) { next.push([s, e]); continue; }
      if (bs > s) next.push([s, bs]);
      if (be < e) next.push([be, e]);
    }
    out = next;
  }
  return out;
}

/**
 * 从四层工笔结果投影单个四时格的真实余留白与已有底色/突发提示。
 */
export function slotSummary(result, dayStartMs, slot) {
  const s = dayStartMs + slot.startHour * HOUR;
  const e = dayStartMs + slot.endHour * HOUR;
  const busyItems = [];
  if (!result?.layers) {
    return { freeMinutes: null, busyItems, density: 'is-unknown', label: '' };
  }
  const pushBusy = (layer, list) => {
    for (const item of list || []) {
      const is = Date.parse(item.start);
      const ie = Date.parse(item.end);
      if (Number.isFinite(is) && Number.isFinite(ie) && ie > s && is < e) {
        busyItems.push({ id: item.task_id || item.id || '', layer, title: item.title || '事项', start: is, end: ie });
      }
    }
  };
  pushBusy('routine', result.layers.routine);
  pushBusy('temporary', result.layers.temporary);
  pushBusy('appointment', result.layers.appointment);
  pushBusy('work', result.layers.work);
  busyItems.sort((a, b) => a.start - b.start);

  if (result.definition?.free_time !== 'defined') {
    return { freeMinutes: null, busyItems, density: 'is-unknown', label: '' };
  }
  const rawFree = (result.layers.free || [])
    .map(f => [Math.max(s, Date.parse(f.start)), Math.min(e, Date.parse(f.end))])
    .filter(([fs, fe]) => fe > fs);
  const workSpans = (result.layers.work || [])
    .map(w => [Date.parse(w.start), Date.parse(w.end)])
    .filter(([ws, we]) => we > ws);
  const remainSpans = subtractSpans(rawFree, workSpans);
  const freeMinutes = remainSpans.reduce((sum, [rs, re]) => sum + overlapMinutes(rs, re, s, e), 0);

  let density = 'is-open';
  let label = `余留白 ${minutesLabel(freeMinutes)}`;
  if (freeMinutes <= 15) {
    density = 'is-full';
    label = busyItems.some(b => b.layer === 'routine') ? '底色已满' : '余暇极少';
  } else if (freeMinutes < 90) {
    density = 'is-tight';
    const hasRoutine = busyItems.some(b => b.layer === 'routine');
    label = hasRoutine ? `有底色 · 余 ${minutesLabel(freeMinutes)}` : `余 ${minutesLabel(freeMinutes)}`;
  }
  return { freeMinutes, busyItems, density, label };
}

/** 汇总指定周次 [start, start + 7d) 内的砚耕、闲暇与计划落笔。 */
export function weeklyLedgerStats(state, result, weekStartMs) {
  const days = Array.from({ length: 7 }, (_, idx) => {
    const ymd = dateStr(weekStartMs + idx * DAY);
    return { date: ymd, weekday: WEEKDAYS[idx], study: 0, leisure: 0 };
  });
  const byDate = new Map(days.map(d => [d.date, d]));
  const inWeekLogs = [];
  for (const log of state.logs || []) {
    const bucket = byDate.get(log.date);
    if (!bucket) continue;
    if (log.kind === 'study') bucket.study += log.minutes;
    else bucket.leisure += log.minutes;
    inWeekLogs.push(log);
  }
  const studyMinutes = days.reduce((s, d) => s + d.study, 0);
  const leisureMinutes = days.reduce((s, d) => s + d.leisure, 0);
  const weekEndMs = weekStartMs + 7 * DAY;
  const plannedWorkMinutes = (result?.layers?.work || []).reduce((sum, w) => {
    const ws = Date.parse(w.start);
    const we = Date.parse(w.end);
    if (!Number.isFinite(ws) || !Number.isFinite(we)) return sum;
    return sum + overlapMinutes(ws, we, weekStartMs, weekEndMs);
  }, 0);
  const recentLogs = [...inWeekLogs].sort((a, b) => b.at - a.at).slice(0, 8);
  return { studyMinutes, leisureMinutes, plannedWorkMinutes, daily: days, recentLogs };
}

/**
 * 渲染「本周学休账卷」（嵌于解析画卷侧栏与案头伴读抽屉的宋元账帖卡片）。
 */
export function ledgerMarkup({ state, result, start, now = Date.now(), snapshot = null, compact = false } = {}) {
  const stats = weeklyLedgerStats(state, result, start);
  const totalLogged = stats.studyMinutes + stats.leisureMinutes;
  const studyPct = totalLogged ? Math.round((stats.studyMinutes / totalLogged) * 100) : 0;
  const leisurePct = totalLogged ? 100 - studyPct : 0;
  const maxDay = Math.max(60, ...stats.daily.map(d => Math.max(d.study, d.leisure)));
  const todayYmd = dateStr(now);
  const weekStartYmd = stats.daily[0].date;
  const defaultDate = stats.daily.some(d => d.date === todayYmd) ? todayYmd : weekStartYmd;
  const activeTasks = (snapshot?.tasks || []).filter(t => t.status === 'active');

  const bars = stats.daily.map(d => {
    const sh = d.study ? Math.max(6, Math.round((d.study / maxDay) * 100)) : 0;
    const lh = d.leisure ? Math.max(6, Math.round((d.leisure / maxDay) * 100)) : 0;
    return `<div class="xy-daybar${d.date === todayYmd ? ' is-today' : ''}" title="${d.weekday}：砚耕 ${minutesLabel(d.study)} · 闲暇 ${minutesLabel(d.leisure)}"><div class="xy-cols"><i class="xy-col is-study" style="height:${sh}%"></i><i class="xy-col is-leisure" style="height:${lh}%"></i></div><span>${d.weekday.replace('周', '')}</span></div>`;
  }).join('');

  const taskOptions = activeTasks.length
    ? `<select name="taskId" class="xy-log-task" aria-label="关联事项（可选）"><option value="">不关联特定事项</option>${activeTasks.map(taskSelectOption).join('')}</select>`
    : '';

  const shownLogs = compact ? stats.recentLogs.slice(0, 5) : stats.recentLogs;
  const recentList = shownLogs.length
    ? `<ul class="xy-log-list">${shownLogs.map(log => `<li class="xy-log-item is-${log.kind}"><i class="xy-log-dot" aria-hidden="true"></i><span class="xy-log-title">${escapeHTML(log.title)}</span><b>${minutesLabel(log.minutes)} · ${shortDate(log.date)}</b><button type="button" class="xy-del" data-xy-log-del="${escapeHTML(log.id)}" aria-label="删去此笔记录">×</button></li>`).join('')}</ul>`
    : '<p class="xy-empty-hint">本周尚未落账，专注或手动记一笔后会显于此处。</p>';

  return `<section class="xy-ledger${compact ? ' is-compact' : ''}" aria-label="本周学休账卷">
    <header class="xy-ledger-head">
      <div><p class="xy-ledger-eyebrow">本周学休账卷</p><h3>砚耕与闲暇</h3></div>
      ${totalLogged ? `<span class="xy-ratio-pill">砚耕 ${studyPct}% · 闲暇 ${leisurePct}%</span>` : '<span class="xy-ratio-pill is-idle">待记</span>'}
    </header>
    <div class="xy-kpis">
      <span class="is-study"><em>砚耕（学）</em><strong>${minutesLabel(stats.studyMinutes)}</strong></span>
      <span class="is-leisure"><em>闲暇（休）</em><strong>${minutesLabel(stats.leisureMinutes)}</strong></span>
      <span class="is-plan"><em>计划落笔</em><strong>${minutesLabel(stats.plannedWorkMinutes)}</strong></span>
    </div>
    <div class="xy-ratio" aria-label="砚耕与闲暇比例">
      <div class="xy-ratio-track"><i class="is-study" style="width:${totalLogged ? studyPct : 50}%"></i><i class="is-leisure" style="width:${totalLogged ? leisurePct : 50}%"></i></div>
    </div>
    <div class="xy-chart" aria-label="本周七日学休柱图">${bars}</div>
    ${recentList}
    <details class="xy-log-fold">
      <summary>+ 手记一笔学休</summary>
      <form class="xy-log-form" data-xy-log-form>
        <div class="xy-log-row">
          <select name="kind" aria-label="记录类型"><option value="study">砚耕（学习）</option><option value="leisure">闲暇（休歇）</option></select>
          <input name="date" type="date" value="${defaultDate}" aria-label="日期" required>
        </div>
        <input name="title" type="text" maxlength="80" placeholder="做了什么（如：高数刷题 / 听歌散步）">
        <div class="xy-log-dur">
          <div class="xy-presets" role="group" aria-label="常用时长">
            <button type="button" data-xy-log-preset="25">25分</button>
            <button type="button" data-xy-log-preset="45">45分</button>
            <button type="button" data-xy-log-preset="60">1小时</button>
            <button type="button" data-xy-log-preset="90">1.5小时</button>
          </div>
          <label class="xy-min-input"><input name="minutes" type="number" min="1" max="720" value="45" required><span>分</span></label>
          <button type="submit" class="primary-button xy-log-submit">记入</button>
        </div>
        ${taskOptions}
      </form>
    </details>
  </section>`;
}

/** 返回本周学休合计的一句简短摘要，放在画卷底部页码旁。 */
export function weeklyLedgerBrief(state, weekStartMs) {
  const stats = weeklyLedgerStats(state, null, weekStartMs);
  if (!stats.studyMinutes && !stats.leisureMinutes) return '';
  return `本周 砚耕 ${minutesLabel(stats.studyMinutes)} · 闲暇 ${minutesLabel(stats.leisureMinutes)}`;
}

function smoothCurvePath(points, baseY) {
  if (!points.length) return '';
  let d = `M${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = Math.min(baseY, Math.max(8, p1.y + (p2.y - p0.y) / 6));
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = Math.min(baseY, Math.max(8, p2.y - (p3.y - p1.y) / 6));
    d += ` C${c1x.toFixed(1)} ${c1y.toFixed(1)} ${c2x.toFixed(1)} ${c2y.toFixed(1)} ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

/**
 * 渲染画卷右侧「专注曲线」面板：七日平滑双曲线（砚耕专注实线 + 闲暇休歇虚线）、峰值摘要与快速手记。
 */
export function focusCurveMarkup({ state, result, start, now = Date.now(), snapshot = null } = {}) {
  const stats = weeklyLedgerStats(state, result, start);
  const totalLogged = stats.studyMinutes + stats.leisureMinutes;
  const studyPct = totalLogged ? Math.round((stats.studyMinutes / totalLogged) * 100) : 0;
  const leisurePct = totalLogged ? 100 - studyPct : 0;
  const todayYmd = dateStr(now);
  const defaultDate = stats.daily.some(d => d.date === todayYmd) ? todayYmd : stats.daily[0].date;

  const W = 312;
  const H = 148;
  const PAD_L = 22;
  const PAD_R = 16;
  const PAD_T = 20;
  const BASE_Y = 122;
  const PLOT_H = BASE_Y - PAD_T;
  const stepX = (W - PAD_L - PAD_R) / 6;
  const maxMin = Math.max(60, ...stats.daily.map(d => Math.max(d.study, d.leisure)));
  const yOf = val => BASE_Y - (val / maxMin) * PLOT_H;

  const studyPts = stats.daily.map((d, i) => ({ x: PAD_L + i * stepX, y: yOf(d.study), v: d.study, wd: d.weekday, today: d.date === todayYmd }));
  const leisurePts = stats.daily.map((d, i) => ({ x: PAD_L + i * stepX, y: yOf(d.leisure), v: d.leisure, wd: d.weekday }));
  const studyLine = smoothCurvePath(studyPts, BASE_Y);
  const studyArea = studyLine ? `${studyLine} L${studyPts.at(-1).x.toFixed(1)} ${BASE_Y} L${studyPts[0].x.toFixed(1)} ${BASE_Y} Z` : '';
  const leisureLine = smoothCurvePath(leisurePts, BASE_Y);

  const gridLines = [0, 0.5, 1].map(r => {
    const y = (BASE_Y - r * PLOT_H).toFixed(1);
    const val = Math.round(r * maxMin);
    return `<line x1="${PAD_L}" y1="${y}" x2="${W - PAD_R}" y2="${y}" class="fc-grid"/>${r > 0 ? `<text x="${PAD_L - 4}" y="${Number(y) + 3}" class="fc-ytick">${val}</text>` : ''}`;
  }).join('');

  const todayIdx = stats.daily.findIndex(d => d.date === todayYmd);
  const todayGuide = todayIdx >= 0
    ? `<line x1="${(PAD_L + todayIdx * stepX).toFixed(1)}" y1="${PAD_T - 6}" x2="${(PAD_L + todayIdx * stepX).toFixed(1)}" y2="${BASE_Y}" class="fc-today-line"/>`
    : '';

  const peakStudy = studyPts.reduce((best, p) => (p.v > best.v ? p : best), { v: 0 });
  const dots = studyPts.filter(p => p.v > 0).map(p =>
    `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${p === peakStudy ? 4 : 3}" class="fc-dot is-study"><title>${p.wd} 砚耕 ${minutesLabel(p.v)}</title></circle>`
  ).join('') + leisurePts.filter(p => p.v > 0).map(p =>
    `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="2.8" class="fc-dot is-leisure"><title>${p.wd} 闲暇 ${minutesLabel(p.v)}</title></circle>`
  ).join('');
  const peakLabel = peakStudy.v > 0
    ? `<text x="${peakStudy.x.toFixed(1)}" y="${Math.max(11, peakStudy.y - 7).toFixed(1)}" class="fc-peak">${minutesLabel(peakStudy.v)}</text>`
    : '';
  const xLabels = stats.daily.map((d, i) =>
    `<text x="${(PAD_L + i * stepX).toFixed(1)}" y="${H - 6}" class="fc-xtick${d.date === todayYmd ? ' is-today' : ''}">${d.weekday.replace('周', '')}</text>`
  ).join('');

  const svg = `<svg class="fc-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="本周七日专注与休歇曲线">
    <defs><linearGradient id="fcStudyGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#24465c" stop-opacity=".22"/><stop offset="1" stop-color="#24465c" stop-opacity=".01"/></linearGradient></defs>
    ${gridLines}${todayGuide}
    ${studyArea ? `<path d="${studyArea}" fill="url(#fcStudyGrad)"/>` : ''}
    ${leisureLine ? `<path d="${leisureLine}" class="fc-line is-leisure"/>` : ''}
    ${studyLine ? `<path d="${studyLine}" class="fc-line is-study"/>` : ''}
    ${dots}${peakLabel}${xLabels}
  </svg>`;

  const peakDay = stats.daily.reduce((best, d) => (d.study > best.study ? d : best), { study: 0, weekday: '—' });
  const activeDays = stats.daily.filter(d => d.study > 0).length || 1;
  const avgStudy = Math.round(stats.studyMinutes / activeDays);
  const recentLogs = stats.recentLogs.slice(0, 6);
  const logList = recentLogs.length
    ? `<ul class="xy-log-list">${recentLogs.map(log => `<li class="xy-log-item is-${log.kind}"><i class="xy-log-dot" aria-hidden="true"></i><span class="xy-log-title">${escapeHTML(log.title)}</span><b>${minutesLabel(log.minutes)} · ${shortDate(log.date)}</b><button type="button" class="xy-del" data-xy-log-del="${escapeHTML(log.id)}" aria-label="删去此笔记录">×</button></li>`).join('')}</ul>`
    : '<p class="xy-empty-hint">开启「案头伴读」满 1 分钟记账或下方手记，七日专注曲线会随之起伏。</p>';
  const activeTasks = (snapshot?.tasks || []).filter(t => t.status === 'active');
  const taskOptions = activeTasks.length
    ? `<select name="taskId" class="xy-log-task" aria-label="关联事项（可选）"><option value="">不关联特定事项</option>${activeTasks.map(taskSelectOption).join('')}</select>`
    : '';

  return `<section class="focus-curve-panel" aria-label="专注曲线">
    <header class="xy-ledger-head">
      <div><p class="xy-ledger-eyebrow">七日学休</p><h3>专注曲线</h3></div>
      ${totalLogged ? `<span class="xy-ratio-pill">专注 ${studyPct}% · 休歇 ${leisurePct}%</span>` : '<span class="xy-ratio-pill is-idle">待记</span>'}
    </header>
    <div class="fc-legend"><span><i class="is-study"></i>砚耕专注</span><span><i class="is-leisure"></i>闲暇休歇</span></div>
    ${svg}
    <div class="fc-kpis">
      <div><em>本周砚耕</em><strong class="is-study">${minutesLabel(stats.studyMinutes)}</strong></div>
      <div><em>本周闲暇</em><strong class="is-leisure">${minutesLabel(stats.leisureMinutes)}</strong></div>
      <div><em>日均专注</em><strong>${stats.studyMinutes ? minutesLabel(avgStudy) : '0分'}</strong></div>
      <div><em>峰值日</em><strong>${peakDay.study ? `${peakDay.weekday.replace('周', '周')}` : '—'}</strong></div>
    </div>
    ${logList}
    <details class="xy-log-fold">
      <summary>+ 手记一笔学休</summary>
      <form class="xy-log-form" data-xy-log-form>
        <div class="xy-log-row">
          <select name="kind" aria-label="记录类型"><option value="study">砚耕（专注）</option><option value="leisure">闲暇（休歇）</option></select>
          <input name="date" type="date" value="${defaultDate}" aria-label="日期" required>
        </div>
        <input name="title" type="text" maxlength="80" placeholder="做了什么（如：算法推导 / 散步听雨）">
        <div class="xy-log-dur">
          <div class="xy-presets" role="group" aria-label="常用时长">
            <button type="button" data-xy-log-preset="25">25分</button>
            <button type="button" data-xy-log-preset="45">45分</button>
            <button type="button" data-xy-log-preset="60">1小时</button>
          </div>
          <label class="xy-min-input"><input name="minutes" type="number" min="1" max="720" value="45" required><span>分</span></label>
          <button type="submit" class="primary-button xy-log-submit">记入</button>
        </div>
        ${taskOptions}
      </form>
    </details>
  </section>`;
}

/**
 * 将统一事项池投影到手札卷四时格与行云页的待定队列。
 * 互为表里：个人任务无论是否填预计用时都留在手札卷对应时段中，有预计用时则同步排入时序卷。
 */
export function weekDayItems(snapshot, state, weekStartMs) {
  const days = Array.from({ length: 7 }, (_, idx) => dateStr(weekStartMs + idx * DAY));
  const daySet = new Set(days);
  const byDay = new Map(days.map(d => [d, new Map(SLOTS.map(s => [s.key, []]))]));
  const pendingTasks = [];
  for (const task of snapshot?.tasks || []) {
    if (task.status === 'cancelled') continue;
    const tier = itemTier(task, 'task');
    if (tier === 'pending' && task.status === 'active') {
      pendingTasks.push(task);
      continue;
    }
    if (!isPersonalTask(task)) continue;
    const ymd = taskDay(task);
    if (!daySet.has(ymd)) continue;
    const slotKey = SLOT_KEYS.has(state?.slots?.[task.id])
      ? state.slots[task.id]
      : (inferSlotFromText(task.title) || slotFromTimestamp(task.earliest_start_at || task.deadline_at) || 'bu');
    byDay.get(ymd).get(slotKey).push({
      id: task.id,
      title: task.title,
      done: task.status === 'completed',
      fromTask: true,
      estimateMinutes: task.estimate_minutes ?? null,
      scheduled: task.estimate_minutes !== null,
    });
  }
  for (const note of state?.notes || []) {
    if (!daySet.has(note.date)) continue;
    const slotKey = SLOT_KEYS.has(note.slot) ? note.slot : 'bu';
    byDay.get(note.date).get(slotKey).push({
      id: note.id,
      title: note.title,
      done: Boolean(note.done),
      fromTask: false,
      promotedTaskId: note.promotedTaskId,
    });
  }
  return { byDay, pendingTasks };
}


function weekWaveMarkup(byDay, days, todayYmd) {
  const W = 700;
  const H = 76;
  const base = H - 14;
  const col = W / 7;
  const pts = [];
  const dots = [];
  days.forEach((ms, d) => {
    const ymd = dateStr(ms);
    SLOTS.forEach((slot, k) => {
      const entries = byDay.get(ymd)?.get(slot.key) || [];
      const x = col * d + col * (0.14 + k * 0.24);
      const y = base - Math.min(4, entries.length) * 11 - (entries.length ? 4 : 0);
      pts.push({ x, y });
      entries.filter(e => e.done).slice(0, 3).forEach((_, j) => dots.push(`<circle cx="${x.toFixed(1)}" cy="${(y - 6 - j * 7).toFixed(1)}" r="3" class="xy-wave-done"/>`));
    });
  });
  const all = [{ x: 0, y: base }, ...pts, { x: W, y: base }];
  const line = smoothCurvePath(all, base);
  const todayIdx = days.findIndex(ms => dateStr(ms) === todayYmd);
  const today = todayIdx >= 0 ? `<rect x="${(col * todayIdx + 2).toFixed(1)}" y="2" width="${(col - 4).toFixed(1)}" height="${H - 4}" rx="10" class="xy-wave-today"/>` : '';
  const seps = Array.from({ length: 6 }, (_, i) => `<line x1="${(col * (i + 1)).toFixed(1)}" y1="10" x2="${(col * (i + 1)).toFixed(1)}" y2="${base}" class="xy-wave-sep"/>`).join('');
  const count = pts.filter(p => p.y < base).length;
  return `<div class="xy-wave" aria-label="七日烟波：本周 ${count} 个时段有记">
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id="xyWaveFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3d7f73" stop-opacity=".34"/><stop offset="1" stop-color="#3d7f73" stop-opacity="0"/></linearGradient></defs>
      ${today}${seps}
      <path d="${line} L${W} ${base} L0 ${base} Z" fill="url(#xyWaveFill)"/>
      <path d="${line}" class="xy-wave-line"/>
      <line x1="0" y1="${base}" x2="${W}" y2="${base}" class="xy-wave-ground"/>
      ${dots.join('')}
    </svg>
  </div>`;
}

const DUR_PRESETS = [
  [15, '15分'],
  [30, '30分'],
  [45, '45分'],
  [60, '1小时'],
  [90, '1.5小时'],
  [120, '2小时'],
];

/**
 * 渲染「手札 · 四时手卷」：七日烟波 + 七日四时格 + 每日底部学休账条（志向在画卷第三页「行云」）。
 */
export function xieyiBoardMarkup({ state, result, start, now = Date.now(), snapshot = null, openLogDate = '', openDurTaskId = '' } = {}) {
  const days = Array.from({ length: 7 }, (_, idx) => start + idx * DAY);
  const todayYmd = dateStr(now);
  const weekStartYmd = dateStr(start);
  const targetDropDate = days.some(ms => dateStr(ms) === todayYmd) ? todayYmd : weekStartYmd;
  const ledgerStats = weeklyLedgerStats(state, result, start);
  const logsByDay = new Map(ledgerStats.daily.map(d => [d.date, d]));
  const { byDay, pendingTasks } = weekDayItems(snapshot, state, start);


  const dayColumns = days.map((dayMs, idx) => {
    const ymd = dateStr(dayMs);
    const isToday = ymd === todayYmd;
    const slotCards = SLOTS.map(slot => {
      const info = slotSummary(result, dayMs, slot);
      const entries = byDay.get(ymd)?.get(slot.key) || [];
      const entryIds = new Set(entries.map(e => e.id));
      const busyOnly = info.busyItems.filter(item => !item.id || !entryIds.has(item.id));
      const fixedTags = busyOnly.slice(0, 3).map(item => `<span class="xy-ref-tag is-${item.layer}">${escapeHTML(item.title)}</span>`).join('');
      const moreFixed = busyOnly.length > 3 ? `<span class="xy-ref-more">+${busyOnly.length - 3}</span>` : '';
      const itemRows = entries.map(entry => {
        const toggleAttr = entry.fromTask ? `data-xy-task-toggle="${escapeHTML(entry.id)}"` : `data-xy-note-toggle="${escapeHTML(entry.id)}"`;
        const delAttr = entry.fromTask ? `data-xy-task-del="${escapeHTML(entry.id)}"` : `data-xy-note-del="${escapeHTML(entry.id)}"`;
        const isDurOpen = entry.fromTask && !entry.done && openDurTaskId === entry.id;
        let ops = '';
        if (entry.fromTask && !entry.done) {
          ops = entry.estimateMinutes !== null
            ? `<button type="button" class="xy-time-badge${isDurOpen ? ' is-open' : ''}" data-xy-dur-toggle="${escapeHTML(entry.id)}" aria-expanded="${isDurOpen}" title="已同步排入时序卷，点此调整用时或撤回">${minutesLabel(entry.estimateMinutes)}</button>`
            : `<button type="button" class="xy-time-btn${isDurOpen ? ' is-open' : ''}" data-xy-dur-toggle="${escapeHTML(entry.id)}" aria-expanded="${isDurOpen}" aria-label="选填用时并排入时序卷" title="选填用时排入时序卷（可不填）"><svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 4.6V8l2.2 1.4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg></button>`;
        } else if (!entry.fromTask) {
          ops = entry.promotedTaskId ? '<em class="xy-promoted">已入时序卷</em>' : `<button type="button" class="xy-promote" data-xy-promote="${escapeHTML(entry.id)}">入时序卷</button>`;
        }
        const durPop = isDurOpen
          ? `<div class="xy-dur-pop">
              <p class="xy-dur-hint">排入时序卷「${slot.name}·${slot.gloss}」时段</p>
              <div class="xy-dur-presets" role="group" aria-label="快捷时长">${DUR_PRESETS.map(([mins, label]) => `<button type="button" data-xy-upgrade="${escapeHTML(entry.id)}:${mins}" aria-pressed="${entry.estimateMinutes === mins}">${label}</button>`).join('')}</div>
              <form class="xy-dur-custom" data-xy-dur-form="${escapeHTML(entry.id)}"><input name="minutes" type="number" min="5" max="720" step="5" value="${entry.estimateMinutes ?? 45}" aria-label="自定义分钟数" required><span>分</span><button type="submit">排入</button></form>
              ${entry.estimateMinutes !== null ? `<button type="button" class="xy-dur-clear" data-xy-upgrade="${escapeHTML(entry.id)}:0">撤回为轻记（仅留手札卷）</button>` : ''}
            </div>`
          : '';
        return `<li class="xy-note${entry.done ? ' is-done' : ''}${entry.estimateMinutes !== null ? ' is-scheduled' : ''}">
          <div class="xy-note-main">
            <button type="button" class="xy-note-check" ${toggleAttr} aria-pressed="${entry.done}"><i class="xy-seal">${entry.done ? '成' : ''}</i><span>${escapeHTML(entry.title)}</span></button>
            <span class="xy-note-ops">${ops}<button type="button" class="xy-del" ${delAttr} aria-label="删去此项">×</button></span>
          </div>
          ${durPop}
        </li>`;
      }).join('');
      return `<div class="xy-slot xy-slot-${slot.key}">
        <div class="xy-slot-head">
          <span class="xy-slot-name"><strong>${slot.name}</strong><small>${slot.gloss}</small></span>
        </div>
        ${fixedTags ? `<div class="xy-refs" aria-label="已有底色与突发">${fixedTags}${moreFixed}</div>` : ''}
        ${itemRows ? `<ul class="xy-notes">${itemRows}</ul>` : ''}
        <form class="xy-add-form" data-xy-add-form>
          <input type="hidden" name="date" value="${ymd}">
          <input type="hidden" name="slot" value="${slot.key}">
          <input name="title" type="text" maxlength="120" aria-label="${WEEKDAYS[idx]} ${slot.name}（${slot.gloss}）新增安排" placeholder="＋ 记一笔">
        </form>
      </div>`;
    }).join('');

    const dl = logsByDay.get(ymd) || { study: 0, leisure: 0 };
    const dlTotal = dl.study + dl.leisure;
    const dlStudyPct = dlTotal ? Math.round((dl.study / dlTotal) * 100) : 0;
    const dlLeisurePct = dlTotal ? 100 - dlStudyPct : 0;
    const isLogOpen = openLogDate === ymd;
    const dayLogs = (state.logs || []).filter(l => l.date === ymd).sort((a, b) => b.at - a.at);
    const dayLogLabel = dlTotal
      ? `${dl.study ? `学 ${minutesLabel(dl.study)}` : ''}${dl.study && dl.leisure ? ' · ' : ''}${dl.leisure ? `休 ${minutesLabel(dl.leisure)}` : ''}`
      : '记学休';
    const dayLogPop = isLogOpen
      ? `<div class="xy-day-log-pop">
          ${dayLogs.length ? `<ul class="xy-day-log-list">${dayLogs.map(log => `<li class="is-${log.kind}"><i aria-hidden="true"></i><span>${escapeHTML(log.title)}</span><b>${minutesLabel(log.minutes)}</b><button type="button" class="xy-del" data-xy-log-del="${escapeHTML(log.id)}" aria-label="删去记录">×</button></li>`).join('')}</ul>` : ''}
          <form class="xy-day-log-form" data-xy-log-form>
            <input type="hidden" name="date" value="${ymd}">
            <div class="xy-day-log-row">
              <select name="kind" aria-label="类型"><option value="study">砚耕</option><option value="leisure">闲暇</option></select>
              <label class="xy-min-input"><input name="minutes" type="number" min="1" max="720" value="45" required><span>分</span></label>
            </div>
            <input name="title" type="text" maxlength="80" placeholder="做了什么（可选）">
            <div class="xy-day-log-foot">
              <div class="xy-presets" role="group" aria-label="常用时长">
                <button type="button" data-xy-log-preset="25">25</button>
                <button type="button" data-xy-log-preset="45">45</button>
                <button type="button" data-xy-log-preset="60">60</button>
              </div>
              <button type="submit" class="xy-day-log-save">记入</button>
            </div>
          </form>
        </div>`
      : '';

    return `<article class="xy-day${isToday ? ' is-today' : ''}" aria-label="${shortDate(ymd)} ${WEEKDAYS[idx]}">
      <header class="xy-day-head"><strong>${WEEKDAYS[idx].replace('周', '')}</strong><span>${shortDate(ymd)}</span>${isToday ? '<em class="xy-today-seal">今</em>' : ''}</header>
      <div class="xy-slots">${slotCards}</div>
      <footer class="xy-day-ledger${isLogOpen ? ' is-open' : ''}">
        <div class="xy-day-bar" aria-hidden="true"><i class="is-study" style="width:${dlStudyPct}%"></i><i class="is-leisure" style="width:${dlLeisurePct}%"></i></div>
        <button type="button" class="xy-day-log-btn" data-xy-day-log-toggle="${ymd}" aria-expanded="${isLogOpen}">${escapeHTML(dayLogLabel)}</button>
        ${dayLogPop}
      </footer>
    </article>`;
  }).join('');

  return `<div class="xy-layout is-solo">
    <div class="xy-main">
      ${weekWaveMarkup(byDay, days, todayYmd)}
      <div class="xy-grid" aria-label="手札卷 · 四时轻记">${dayColumns}</div>
    </div>
  </div>`;
}

// ==== 观澜 · 专注与学休（.99）=======================================================================
// 一页独立的「专注曲线」（.108 起为七日涟漪）：一片平水，每天一处涟漪，砚耕越久圈越阔、圈越多；
// 闲暇是涟漪下晕开的赭色暖光；上周同日以虚线圈对照。右侧「四周墨痕」每天一突发，看近二十八天哪些天动了笔。
// 时序是山、手札是竹与烟水、青云之志是云，观澜是水，四页各有其象。

const GL_W = 1200;
const GL_H = 440;

function weekDaily(state, weekStartMs) {
  return weeklyLedgerStats(state, null, weekStartMs).daily;
}

function longestStudySitting(state, weekStartMs) {
  const days = new Set(Array.from({ length: 7 }, (_, i) => dateStr(weekStartMs + i * DAY)));
  return (state.logs || []).filter(l => l.kind === 'study' && days.has(l.date)).reduce((best, l) => Math.max(best, l.minutes), 0);
}

function studyStreak(state, nowMs) {
  const studied = new Set((state.logs || []).filter(l => l.kind === 'study' && l.minutes > 0).map(l => l.date));
  let streak = 0;
  for (let ms = nowMs; studied.has(dateStr(ms)); ms -= DAY) streak += 1;
  return streak;
}

// ==== 观澜 .133：观澜是司序的主场——「此刻」先告诉你现在能专注多久、做哪件，再开香；香炉里一炷一炷攒着本周的专注；
// 「今日一线」把专注放回一天的日程里看；「宜静时辰」从近四周的香里找出你最容易入定的时辰。
const BEIJING = 8 * 3600000;
const hourOf = ms => ((ms + BEIJING) % DAY) / 3600000;
const SHICHEN = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];
const shichenOf = h => SHICHEN[Math.floor(((h + 1) % 24) / 2)];
const clockOf = ms => new Date(ms + BEIJING).toISOString().slice(11, 16);
/** 一笔香的起止：伴读记的香，at 是收香那一刻；手记的没有时刻，不进时间轴与时辰。 */
function sessionSpan(log) {
  if (log.source !== 'focus' || !Number.isFinite(Number(log.at))) return null;
  const end = Number(log.at);
  return { start: end - log.minutes * 60000, end, minutes: log.minutes };
}

/** 香炉：本周伴读里收的每一炷香插一根，越新越靠前；今天焚过的那根还冒着烟。 */
function censerMarkup(state, start, now) {
  const week = (state.logs || []).filter(l => l.kind === 'study' && l.date >= dateStr(start) && l.date <= dateStr(start + 6 * DAY));
  const n = week.length;
  const shown = Math.min(n, 21);
  const todayYmd = dateStr(now);
  const lit = week.some(l => l.date === todayYmd);
  const sticks = Array.from({ length: shown }, (_, i) => {
    const t = shown === 1 ? 0.5 : i / (shown - 1);
    const x = 58 + t * 84 + ((i * 37) % 7) - 3;
    const h = 46 + ((i * 53) % 19);
    const lean = ((i * 29) % 9) - 4;
    return `<line x1="${x.toFixed(1)}" y1="118" x2="${(x + lean * 0.6).toFixed(1)}" y2="${118 - h}" class="gl-stick"/><circle cx="${(x + lean * 0.6).toFixed(1)}" cy="${118 - h}" r="1.6" class="gl-ember"/>`;
  }).join('');
  const smoke = lit && shown ? '<path class="gl-smoke" d="M100 54c-6-8 6-14 0-22s6-14 0-22"/><path class="gl-smoke is-2" d="M106 60c-5-7 5-12 0-19s5-12 0-19"/>' : '';
  return `<figure class="gl-censer" aria-label="香炉：本周已焚 ${n} 炷">
    <svg viewBox="0 0 200 170" aria-hidden="true">
      ${smoke}
      ${sticks}
      <ellipse cx="100" cy="118" rx="62" ry="10" class="gl-censer-ash"/>
      <path d="M38 118c0 26 20 34 62 34s62-8 62-34" class="gl-censer-bowl"/>
      <path d="M30 118h140" class="gl-censer-rim"/>
      <path d="M26 112c-10 0-12 14 2 14M174 112c10 0 12 14-2 14" class="gl-censer-ear"/>
      <path d="M62 150l-6 14M100 152v14M138 150l6 14" class="gl-censer-leg"/>
    </svg>
    <figcaption>${n ? `本周已焚 <b>${n}</b> 炷${n > shown ? `（炉中插 ${shown} 炷）` : ''}` : '炉中尚空，焚一炷便插一根'}</figcaption>
  </figure>`;
}

/** 今日一线：06:00–24:00，灰是课与约定，青是排好的落笔，朱是今天焚过的香，一道细线是此刻。 */
function todayLineMarkup(state, dayItems, now) {
  const dayStart = Date.parse(`${dateStr(now)}T00:00:00+08:00`);
  const from = dayStart + 6 * 3600000;
  const to = dayStart + DAY;
  const pct = ms => `${(((Math.min(to, Math.max(from, ms)) - from) / (to - from)) * 100).toFixed(2)}%`;
  const width = (a, b) => `${(((Math.min(to, b) - Math.max(from, a)) / (to - from)) * 100).toFixed(2)}%`;
  const blocks = (dayItems || []).filter(it => ['routine', 'appointment', 'temporary', 'work'].includes(it.type) && it.end > from && it.start < to)
    .map(it => `<i class="gl-line-block is-${it.type === 'work' ? 'work' : 'fixed'}" style="left:${pct(it.start)};width:${width(it.start, it.end)}" title="${escapeHTML(`${it.title} ${clockOf(it.start)}–${clockOf(it.end)}`)}"></i>`).join('');
  const todayYmd = dateStr(now);
  const spans = (state.logs || []).filter(l => l.kind === 'study' && l.date === todayYmd).map(sessionSpan).filter(Boolean);
  const incense = spans.filter(sp => sp.end > from && sp.start < to)
    .map(sp => `<i class="gl-line-incense" style="left:${pct(sp.start)};width:${width(sp.start, sp.end)}" title="专注 ${clockOf(sp.start)}–${clockOf(sp.end)} · ${minutesLabel(sp.minutes)}"></i>`).join('');
  const ticks = [6, 9, 12, 15, 18, 21, 24].map(h => `<span style="left:${(((h - 6) / 18) * 100).toFixed(2)}%">${h === 24 ? '24' : String(h).padStart(2, '0')}</span>`).join('');
  const nowMark = now >= from && now < to ? `<i class="gl-line-now" style="left:${pct(now)}"><b>${clockOf(now)}</b></i>` : '';
  const focused = spans.reduce((a, sp) => a + sp.minutes, 0);
  return `<section class="gx-card gl-today" aria-label="今日一线">
    <header class="gx-card-head"><div><p class="gl-eyebrow">今 日 一 线</p><h3>${focused ? `今天已专注 ${minutesLabel(focused)}` : '今天还没焚香'}</h3></div>
      <ul class="gl-legend"><li class="is-fixed">课与约定</li><li class="is-work">排好的落笔</li><li class="is-incense">焚过的香</li></ul></header>
    <div class="gl-line"><div class="gl-line-track">${blocks}${incense}${nowMark}</div><div class="gl-line-ticks">${ticks}</div></div>
    ${dayItems ? '' : '<p class="gl-line-note">连上计算服务后，这里会把今天的课与落笔一并画出。</p>'}
  </section>`;
}

/** 宜静时辰：近 28 天伴读收的香，按十二时辰累计；最长的那一格就是你最容易入定的时辰。 */
function hoursMarkup(state, now) {
  const since = now - 28 * DAY;
  const bins = Array(12).fill(0);
  let total = 0;
  for (const log of state.logs || []) {
    if (log.kind !== 'study') continue;
    const sp = sessionSpan(log);
    if (!sp || sp.end < since) continue;
    const mid = hourOf((sp.start + sp.end) / 2);
    bins[Math.floor(((mid + 1) % 24) / 2)] += sp.minutes;
    total += sp.minutes;
  }
  const order = [3, 4, 5, 6, 7, 8, 9, 10, 11, 0]; // 卯（5–7 时）到子时，丑寅夜深不列
  const max = Math.max(1, ...order.map(i => bins[i]));
  const best = order.reduce((b, i) => (bins[i] > bins[b] ? i : b), order[0]);
  const range = i => { const s = (i * 2 + 23) % 24; return `${s}–${(s + 2) % 24 || 24} 时`; };
  const bars = order.map(i => `<li class="${i === best && total ? 'is-best' : ''}" title="${SHICHEN[i]}时（${range(i)}）· ${minutesLabel(bins[i])}"><i style="height:${Math.max(4, (bins[i] / max) * 100).toFixed(0)}%"></i><span>${SHICHEN[i]}</span></li>`).join('');
  return `<section class="gx-card gl-hours" aria-label="宜静时辰">
    <header class="gx-card-head"><div><p class="gl-eyebrow">宜 静 时 辰</p><h3>${total >= 60 ? `你在${SHICHEN[best]}时（${range(best)}）最容易入定` : '焚满一小时，便看得出你的时辰'}</h3></div></header>
    <ol class="gl-hours-bars">${bars}</ol>
    <p class="gl-hours-note">按近四周案头伴读收的香统计${total ? `，共 ${minutesLabel(total)}` : ''}；手记的学休没有时刻，不计入。${total >= 60 ? `排要紧的事时，尽量放进${SHICHEN[best]}时。` : ''}</p>
  </section>`;
}

export function guanlanMarkup({ state, now = Date.now(), weekStart, scene = 'day', sceneSrc = '', snapshot = null, suggestion = null, dayItems = null, taskChoices = [], selectedTask = '' } = {}) {
  const start = weekStart;
  const daily = weekDaily(state, start);
  const last = weekDaily(state, start - 7 * DAY);
  const todayYmd = dateStr(now);
  const todayIdx = daily.findIndex(d => d.date === todayYmd);
  const study = daily.map(d => d.study);
  const leisure = daily.map(d => d.leisure);
  const studyTotal = study.reduce((a, b) => a + b, 0);
  const leisureTotal = leisure.reduce((a, b) => a + b, 0);
  const lastTotal = last.reduce((a, d) => a + d.study, 0);
  const empty = studyTotal + leisureTotal === 0;
  const max = Math.max(60, ...study, ...last.map(d => d.study), ...leisure);

  const x0 = 150;
  const step = (GL_W - 300) / 6;
  const HORIZON = 112;  // 远水与天的交界
  const WATER = 258;    // 涟漪的圆心所在
  // 圈的大小只看砚耕时长（开方，免得一天独大）；圈数随时长增多，像一炷香落进水里荡开的澜。
  const R = v => (v > 0 ? 24 + Math.sqrt(v / max) * 74 : 0);
  const ringsFor = v => Math.min(7, Math.max(2, Math.round(v / 20)));
  const ripple = (cx, v, cls, i) => {
    const r = R(v);
    const n = ringsFor(v);
    const rings = Array.from({ length: n }, (_, k) => {
      const rx = (r * (k + 1)) / n;
      return `<ellipse cx="${cx.toFixed(1)}" cy="${WATER}" rx="${rx.toFixed(1)}" ry="${(rx * 0.3).toFixed(1)}" style="stroke-width:${Math.max(0.7, 2.2 - k * 0.22).toFixed(2)};opacity:${(0.92 - (k / n) * 0.62).toFixed(2)}"/>`;
    }).join('');
    return `<g class="gl-ripple ${cls}" style="--i:${i}">${rings}<ellipse cx="${cx.toFixed(1)}" cy="${WATER}" rx="3.2" ry="1.6" class="gl-ripple-core"/></g>`;
  };
  // 无记录时，水面只留几圈极淡的示意澜，等第一炷香。
  const shown = empty ? [0, 30, 0, 50, 0, 25, 0] : study;
  const ripples = shown.map((v, i) => (v > 0 ? ripple(x0 + i * step, v, empty ? 'is-empty' : (i === todayIdx ? 'is-today' : ''), i) : '')).join('');
  const ghosts = lastTotal ? last.map((d, i) => (d.study > 0 ? `<ellipse cx="${(x0 + i * step).toFixed(1)}" cy="${WATER}" rx="${R(d.study).toFixed(1)}" ry="${(R(d.study) * 0.3).toFixed(1)}" class="gl-ghost-ring"/>` : '')).join('') : '';
  // 闲暇：涟漪下一团晕开的赭色暖光。
  const leisureMax = Math.max(45, ...leisure);
  const warmth = leisure.map((v, i) => {
    if (!(v > 0)) return '';
    const rx = 16 + Math.sqrt(v / leisureMax) * 52;
    return `<ellipse cx="${(x0 + i * step).toFixed(1)}" cy="${WATER + 4}" rx="${rx.toFixed(1)}" ry="${(rx * 0.32).toFixed(1)}" class="gl-warm"/>`;
  }).join('');
  // 水纹：越近水越疏、越远越密的细横线，微有起伏（马远《水图》的平水画法）。
  const waterLines = Array.from({ length: 20 }, (_, j) => {
    const t = j / 19;
    const y = HORIZON + 4 + Math.pow(t, 1.5) * (GL_H - 92 - HORIZON);
    const amp = 0.6 + t * 1.8;
    let d = '';
    for (let x = 30; x <= GL_W - 30; x += 12) d += `${d ? 'L' : 'M'}${x} ${(y + Math.sin(x * (0.018 + j * 0.0011) + j * 1.3) * amp).toFixed(1)}`;
    return `<path d="${d}" class="gl-water-line" style="opacity:${(0.35 + t * 0.4).toFixed(2)}"/>`;
  }).join('');

  const peakIdx = study.reduce((best, v, i) => (v > study[best] ? i : best), 0);
  const peakX = x0 + peakIdx * step;
  const peakSeal = !empty && study[peakIdx] > 0
    ? `<g class="gl-peak-seal" transform="translate(${peakX.toFixed(1)} ${(WATER - R(study[peakIdx]) * 0.3 - 26).toFixed(1)})"><rect x="-38" y="-15" width="76" height="26" rx="3"/><text y="3">${minutesLabel(study[peakIdx])}</text></g>`
    : '';
  const dayVal = d => (d.study || d.leisure ? `${d.study ? `学 ${minutesLabel(d.study)}` : ''}${d.study && d.leisure ? ' · ' : ''}${d.leisure ? `休 ${minutesLabel(d.leisure)}` : ''}` : '—');
  const dayLabels = daily.map((d, i) => `<g class="gl-day${i === todayIdx ? ' is-today' : ''}"><text x="${(x0 + i * step).toFixed(1)}" y="${GL_H - 40}" class="gl-day-name">${d.weekday.replace('周', '')}</text><text x="${(x0 + i * step).toFixed(1)}" y="${GL_H - 16}" class="gl-day-val">${dayVal(d)}</text></g>`).join('');
  const summary = `本周七日砚耕：${daily.map(d => `${d.weekday}${minutesLabel(d.study)}`).join('，')}；闲暇共${minutesLabel(leisureTotal)}。`;

  const hero = `<svg class="gl-panorama" viewBox="0 40 ${GL_W} ${GL_H - 40}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${escapeHTML(summary)}">
    <defs>
      <linearGradient id="glSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4eee2"/><stop offset="1" stop-color="#ece9df"/></linearGradient>
      <linearGradient id="glWater" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#dfe7e3"/><stop offset=".55" stop-color="#ebece3"/><stop offset="1" stop-color="#f3ecdd"/></linearGradient>
      <filter id="glSoft" x="-50%" y="-200%" width="200%" height="500%"><feGaussianBlur stdDeviation="9"/></filter>
      <filter id="glPaper" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".8" numOctaves="2" seed="5"/><feColorMatrix values="0 0 0 0 .4  0 0 0 0 .36  0 0 0 0 .28  0 0 0 .05 0"/></filter>
    </defs>
    <rect width="${GL_W}" height="${GL_H}" fill="url(#glSky)"/>
    <rect y="${HORIZON}" width="${GL_W}" height="${GL_H - HORIZON - 64}" fill="url(#glWater)" class="gl-front${empty ? ' is-empty' : ''}"/>
    <ellipse cx="${GL_W / 2}" cy="${HORIZON + 2}" rx="${GL_W * 0.46}" ry="10" class="gl-haze" filter="url(#glSoft)"/>
    ${waterLines}
    <g filter="url(#glSoft)">${warmth}</g>
    ${ghosts}
    ${ripples}
    ${peakSeal}
    ${dayLabels}
    ${empty ? `<text x="${GL_W / 2}" y="${HORIZON - 34}" class="gl-empty-note">开一炷香，水面自起微澜</text>` : ''}
    <rect width="${GL_W}" height="${GL_H}" filter="url(#glPaper)" pointer-events="none"/>
  </svg>`;

  // 四周墨痕：近二十八天每天一突发，墨越大越浓砚耕越久；看的是「哪些天动了笔」，与上面的七日涟漪不重复。
  const RW = 520;
  const RH = 262;
  const RX0 = 104;
  const RSTEP = (RW - 132) / 6;
  const weeks = [3, 2, 1, 0].map(k => ({ k, start: start - k * 7 * DAY }));
  const weekRows = weeks.map(w => ({ ...w, days: weekDaily(state, w.start) }));
  const rmax = Math.max(60, ...weekRows.flatMap(w => w.days.map(d => d.study)));
  const rows = weekRows.map((w, r) => {
    const cy = 34 + r * 52;
    const total = w.days.reduce((a, d) => a + d.study, 0);
    const [, m, dd] = dateStr(w.start).split('-').map(Number);
    const dots = w.days.map((d, i) => {
      const cx = RX0 + i * RSTEP;
      const isToday = d.date === todayYmd;
      if (!(d.study > 0)) return `<circle cx="${cx.toFixed(1)}" cy="${cy}" r="3" class="gl-ink is-blank${isToday ? ' is-today' : ''}"/>`;
      const f = Math.sqrt(d.study / rmax);
      return `<circle cx="${cx.toFixed(1)}" cy="${cy}" r="${(5 + f * 15).toFixed(1)}" class="gl-ink${isToday ? ' is-today' : ''}" style="opacity:${(0.32 + f * 0.68).toFixed(2)}"><title>${d.weekday} ${minutesLabel(d.study)}</title></circle>`;
    }).join('');
    return `<g class="gl-ink-row${w.k === 0 ? ' is-current' : ''}">
      <text x="6" y="${cy - 3}" class="gl-ridge-week">${w.k === 0 ? '本周' : `${m}月${dd}日起`}</text>
      <text x="6" y="${cy + 14}" class="gl-ridge-total">${minutesLabel(total)}</text>
      <line x1="${RX0 - 16}" y1="${cy}" x2="${RX0 + 6 * RSTEP + 16}" y2="${cy}" class="gl-ink-rule"/>
      ${dots}
    </g>`;
  }).join('');
  const ridgeDays = WEEKDAYS.map((name, i) => `<text x="${(RX0 + i * RSTEP).toFixed(1)}" y="${RH - 20}" class="gl-ridge-day">${name.replace('周', '')}</text>`).join('');
  const ridgeline = `<svg class="gl-ridgeline gl-inkgrid" viewBox="0 0 ${RW} ${RH}" role="img" aria-label="近四周每日砚耕墨痕">${rows}${ridgeDays}</svg>`;

  const activeDays = study.filter(v => v > 0).length;
  const avg = activeDays ? Math.round(studyTotal / activeDays) : 0;
  const longest = longestStudySitting(state, start);
  const streak = studyStreak(state, now);
  const pct = studyTotal + leisureTotal ? Math.round((studyTotal / (studyTotal + leisureTotal)) * 100) : 0;
  const delta = lastTotal ? Math.round(((studyTotal - lastTotal) / lastTotal) * 100) : null;
  const headline = empty
    ? '<h2 class="gl-title">这一周的水，还很平静</h2><p class="gl-sub">在案头焚一炷香，或手记一笔学休，水面便随你的专注荡开涟漪。</p>'
    : `<h2 class="gl-title">本周砚耕 <b>${minutesLabel(studyTotal)}</b></h2><p class="gl-sub">闲暇 ${minutesLabel(leisureTotal)} · 专注占 ${pct}%${study[peakIdx] ? ` · 澜最阔在${daily[peakIdx].weekday}` : ''}${delta !== null ? ` · 较上周${delta >= 0 ? '增' : '减'} ${Math.abs(delta)}%` : ''}</p>`;

  const presets = [25, 45, 60].map(min => `<button type="button" class="gl-preset" data-open-companion="${min}">${min} 分</button>`).join('');
  const todayLine = todayIdx >= 0 ? `今日砚耕 ${minutesLabel(daily[todayIdx].study)} · 闲暇 ${minutesLabel(daily[todayIdx].leisure)}` : '';
  const incense = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 21c-3.3 0-5-2-5-4.4 0-2.7 2.4-3.7 2.4-6.4 2 1.1 2.7 2.6 2.6 4.1 1-.8 1.5-2.2 1.3-4.1 2.4 1.6 3.7 3.8 3.7 6.4 0 2.4-1.7 4.4-5 4.4z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>';
  // 此刻：司序看着今天的日程替你挑好时长与事项（suggestGapSession），你只需确认、开香。
  const sug = suggestion || { kind: 'open', minutes: 45 };
  const rec = sug.minutes || 45;
  const nowLine = sug.kind === 'before_fixed'
    ? `距「${escapeHTML(sug.nextTitle)}」（${escapeHTML(sug.nextClock)}）还有 <b>${sug.gapMinutes}</b> 分钟`
    : sug.kind === 'active_work'
      ? `正排着「${escapeHTML(sug.taskTitle)}」，到 ${escapeHTML(sug.nextClock)} 还有 <b>${sug.gapMinutes}</b> 分钟`
      : '此刻留白充裕';
  const nowSub = sug.kind === 'before_fixed'
    ? `宜焚一炷 ${rec} 分钟的香，留 ${sug.cushion} 分钟收书转场。`
    : sug.kind === 'active_work' ? `就做这件，焚一炷 ${rec} 分钟。` : '挑一件要紧的事，焚一炷香。';
  const choices = taskChoices.length
    ? `<label class="gl-now-task"><span>这一炷做</span><select data-gl-task aria-label="这一炷香做什么">${['<option value="">随心，不关联事项</option>', ...taskChoices.map(c => `<option value="${escapeHTML(c.value)}"${c.value === selectedTask ? ' selected' : ''}>${escapeHTML(c.label)}</option>`)].join('')}</select></label>`
    : '';
  const durs = [...new Set([rec, 25, 45, 60])].slice(0, 4).map(min => `<button type="button" class="gl-preset${min === rec ? ' is-rec' : ''}" data-open-companion="${min}">${min} 分${min === rec ? '<small>宜</small>' : ''}</button>`).join('');
  const desk = `<section class="gl-desk is-${escapeHTML(scene)} gl-now" aria-label="此刻 · 案头伴读">
    <div class="gl-desk-body">
      <p class="gl-eyebrow">此 刻 · 案 头 伴 读</p>
      <h3 class="gl-now-line">${nowLine}</h3>
      <p class="gl-desk-note">${nowSub}</p>
      ${choices}
      <div class="gl-desk-actions"><button type="button" class="gl-desk-open" data-open-companion="${rec}">${incense}开一炷香</button>${durs}</div>
      ${todayLine ? `<p class="gl-desk-today">${todayLine}</p>` : ''}
    </div>
    ${censerMarkup(state, start, now)}
  </section>`;

  const kpis = `<ul class="gl-kpis" aria-label="本周学休要点">
    <li><em>日均专注</em><strong>${avg ? minutesLabel(avg) : '—'}</strong><span>${activeDays} 天有砚耕</span></li>
    <li><em>最阔之澜</em><strong>${study[peakIdx] ? daily[peakIdx].weekday : '—'}</strong><span>${study[peakIdx] ? minutesLabel(study[peakIdx]) : '尚无'}</span></li>
    <li><em>最长一炷</em><strong>${longest ? minutesLabel(longest) : '—'}</strong><span>单次专注</span></li>
    <li><em>连续砚耕</em><strong>${streak ? `${streak} 天` : '—'}</strong><span>截至今日</span></li>
  </ul>`;

  const recent = weeklyLedgerStats(state, null, start).recentLogs.slice(0, 8);
  const logList = recent.length
    ? `<ul class="xy-log-list gl-log-list">${recent.map(log => `<li class="xy-log-item is-${log.kind}"><i class="xy-log-dot" aria-hidden="true"></i><span class="xy-log-title">${escapeHTML(log.title)}</span><b>${minutesLabel(log.minutes)} · ${shortDate(log.date)}</b><button type="button" class="xy-del" data-xy-log-del="${escapeHTML(log.id)}" aria-label="删去此笔记录">×</button></li>`).join('')}</ul>`
    : '<p class="xy-empty-hint">本周尚未落账。案头伴读满 1 分钟可收香记账，也可在下方手记一笔。</p>';
  const activeTasks = (snapshot?.tasks || []).filter(t => t.status === 'active');
  const taskOptions = activeTasks.length
    ? `<select name="taskId" class="xy-log-task" aria-label="关联事项（可选）"><option value="">不关联特定事项</option>${activeTasks.map(taskSelectOption).join('')}</select>`
    : '';
  const defaultDate = todayIdx >= 0 ? todayYmd : daily[0].date;
  const journal = `<section class="gx-card gl-journal" aria-label="学休手记">
    <header class="gx-card-head"><div><p class="gl-eyebrow">学 休 手 记</p><h3>这一周的每一炷香</h3></div></header>
    ${logList}
    <form class="xy-log-form gl-log-form" data-xy-log-form>
      <div class="xy-log-row">
        <select name="kind" aria-label="记录类型"><option value="study">砚耕（专注）</option><option value="leisure">闲暇（休歇）</option></select>
        <input name="date" type="date" value="${defaultDate}" aria-label="日期" required>
        <input name="title" type="text" maxlength="80" placeholder="做了什么（如：算法推导 / 散步听雨）">
      </div>
      <div class="xy-log-dur">
        <div class="xy-presets" role="group" aria-label="常用时长"><button type="button" data-xy-log-preset="25">25分</button><button type="button" data-xy-log-preset="45">45分</button><button type="button" data-xy-log-preset="60">1小时</button></div>
        <label class="xy-min-input"><input name="minutes" type="number" min="1" max="720" value="45" required><span>分</span></label>
        ${taskOptions}
        <button type="submit" class="primary-button xy-log-submit">记入</button>
      </div>
    </form>
  </section>`;

  // .124 版式：一行页头（一句话 + 四个数），下面两行各两张纸——先「做」（焚香）再「看」（七日之澜），先「记」（手记）再「回看」（四周墨痕）。
  return `<div class="guanlan gx${empty ? ' is-empty' : ''}">
    <header class="gl-hero gx-head" aria-labelledby="glHeading">
      <div><p class="gl-eyebrow">观 澜 · 专 注 与 学 休</p><div id="glHeading" class="gl-headline">${headline}</div></div>
      ${empty ? '' : kpis}
    </header>
    ${desk}
    <div class="gx-row is-day">
      ${todayLineMarkup(state, dayItems, now)}
      ${hoursMarkup(state, now)}
    </div>
    <div class="gx-row is-act">
      <section class="gx-card gx-week" aria-label="七日之澜">
        <header class="gx-card-head"><div><p class="gl-eyebrow">七 日 之 澜</p><h3>每天的专注，荡成一圈澜</h3></div>
          <ul class="gl-legend" aria-label="图例"><li class="is-peak">圈越阔，砚耕越久</li><li class="is-refl">暖晕 · 闲暇</li>${lastTotal ? '<li class="is-ghost">虚圈 · 上周同日</li>' : ''}</ul></header>
        <div class="gl-stage">${hero}</div>
      </section>
      <section class="gx-card gl-trend" aria-label="四周墨痕">
        <header class="gx-card-head"><div><p class="gl-eyebrow">四 周 墨 痕</p><h3>${lastTotal || studyTotal ? '近四周哪天动了笔' : '近四周还没有记录'}</h3></div></header>
        ${ridgeline}
      </section>
    </div>
    ${journal}
  </div>`;
}

// ==== 行云 · 画卷第三页（.104）====================================================================
// 山水、烟水都在地上，志向在其上：一片天，三层祥云。学期志是最高最远的云，月志居中，周志是低而近的云；
// 每条志向一朵如意云头，未成者白云勾青线，已成者染作霞云、钤一点朱。三层云的中心自左下而右上（青云直上），
// 层内按云数铺开。天色、云海与三朵云都是绢本设色的画（assets/xingyun-*.webp、yun-*.webp），代码只定位置与数量。封面与卷面共用这片天（卷面在云下题写志名），卷面下方三栏题写、勾成、删改，另列「待定 · 未落哪天」。

const YUN_W = 1000;
const YUN_H = 420;
const YUN_LAYERS = [
  // .125 起铺在一幅画上：左边是崖与松亭，三层云都让到右侧的天里（中心仍自左下而右上）
  { key: 'week', name: '周志', label: '低云', y: 300, scale: 1.18, max: 6, center: 0.5, spread: 0.46 },
  { key: 'month', name: '月志', label: '中云', y: 196, scale: 0.96, max: 5, center: 0.62, spread: 0.42 },
  { key: 'term', name: '学期志', label: '高云', y: 100, scale: 0.78, max: 4, center: 0.76, spread: 0.32 },
];

function goalsFor(state, horizon, start) {
  const key = periodKeyFor(horizon, start);
  return (state.goals || []).filter(g => g.horizon === horizon && g.periodKey === key);
}

/** 一层云的横向落点：以本层中心铺开（三层中心自左下而右上，「青云直上」），云多则铺得更宽，始终留在画内。 */
function yunXs(layer, n) {
  if (n <= 1) return [layer.center * YUN_W];
  const width = Math.min(0.58, Math.max(layer.spread, n * 0.19 * layer.scale)); // 0.30–0.88 之间，不压左边的崖
  let lo = layer.center - width / 2;
  lo = Math.min(Math.max(lo, 0.3), 0.88 - width);
  return Array.from({ length: n }, (_, i) => (lo + (width * i) / (n - 1)) * YUN_W);
}

// 一朵如意祥云：绢本设色的云图（assets/yun-*.webp，2000×667，透明底，云朝右、云气尾在左），
// 以云身中心为原点放置。未成者白云勾石青，已成者霞云勾赭金。
const YUN_ART = {
  open1: { src: './assets/yun-open-1.webp', cx: 1296, cy: 335, k: 1 },
  open2: { src: './assets/yun-open-2.webp', cx: 1110, cy: 375, k: 0.84 },
  done: { src: './assets/yun-done-1.webp', cx: 1300, cy: 335, k: 1 },
};
const YUN_UNIT = 0.122; // 云图 1px 合画面多少单位（云身约 160 单位宽）
function yunCloud(x, y, s, cls, id, art) {
  const a = YUN_ART[art];
  const u = YUN_UNIT * a.k;
  return `<g class="yun-cloud ${cls}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${s.toFixed(2)})">
    <image class="yun-art" href="${a.src}" x="${(-a.cx * u).toFixed(1)}" y="${(-a.cy * u).toFixed(1)}" width="${(2000 * u).toFixed(1)}" height="${(667 * u).toFixed(1)}"/>
  </g>`;
}

export function xingyunSceneMarkup({ state, start, now = Date.now(), id = 'yun', titles = false } = {}) {
  const clouds = [];
  const labels = [];
  [...YUN_LAYERS].reverse().forEach(layer => { // 远云先画，近云压在上面
    const goals = goalsFor(state, layer.key, start).slice(0, layer.max);
    if (!goals.length) {
      clouds.push(yunCloud(layer.center * YUN_W, layer.y, layer.scale, `is-ghost is-${layer.key}`, id, 'open1'));
      return;
    }
    const xs = yunXs(layer, goals.length);
    goals.forEach((g, i) => {
      const x = xs[i];
      const y = layer.y + (goals.length > 1 ? (i % 2 ? -9 : 7) * layer.scale : 0);
      const art = g.done ? 'done' : goals.length <= 4 && i % 2 ? 'open2' : 'open1';
      clouds.push(yunCloud(x, y, layer.scale, `${g.done ? 'is-done' : 'is-open'} is-${layer.key}`, id, art));
      if (g.done) clouds.push(`<circle cx="${(x + 32 * layer.scale).toFixed(1)}" cy="${(y - 24 * layer.scale).toFixed(1)}" r="${(4.5 * layer.scale + 1).toFixed(1)}" class="yun-seal"/>`);
      if (titles) {
        const gap = goals.length > 1 ? xs[1] - xs[0] : 400;
        const text = String(g.title || '').slice(0, Math.max(6, Math.floor(gap / 15)));
        labels.push(`<text x="${(x + 4).toFixed(1)}" y="${(y + 44 * layer.scale + 8).toFixed(1)}" class="yun-title is-${layer.key}${g.done ? ' is-done' : ''}">${escapeHTML(text)}</text>`);
      }
    });
  });
  const all = YUN_LAYERS.flatMap(layer => goalsFor(state, layer.key, start));
  const done = all.filter(g => g.done).length;
  const summary = `行云：周志、月志、学期志共 ${all.length} 条，已成 ${done} 条。`;
  return `<svg class="xingyun" viewBox="0 0 ${YUN_W} ${YUN_H}" preserveAspectRatio="xMidYMid meet" overflow="visible" role="img" aria-label="${escapeHTML(summary)}">
    <defs>
      <linearGradient id="${id}-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a9c6c0"/><stop offset=".5" stop-color="#e6dcc4"/><stop offset="1" stop-color="#f0d3a0"/></linearGradient>
      <filter id="${id}-soft" x="-50%" y="-200%" width="200%" height="500%"><feGaussianBlur stdDeviation="6"/></filter>
    </defs>
    <rect x="${-YUN_W}" y="-60" width="${YUN_W * 3}" height="${YUN_H + 120}" fill="#f3ecdd"/>
    <image class="yun-scene" href="./assets/xingyun-scene.webp" width="${YUN_W}" height="${YUN_H}" preserveAspectRatio="xMidYMid slice"/>
    <g class="yun-clouds">${clouds.join('')}</g>
    ${labels.join('')}
    <g class="ss-seal is-xingyun" transform="translate(${YUN_W - 58} 26)"><rect width="30" height="44" rx="3"/><text x="15" y="19">行</text><text x="15" y="37">云</text></g>
  </svg>`;
}

export function xingyunCoverMeta(state, start) {
  const all = YUN_LAYERS.flatMap(ring => goalsFor(state, ring.key, start));
  if (!all.length) return '';
  return `${all.filter(g => g.done).length} / ${all.length} 已成`;
}

export function xingyunBoardMarkup({ state, start, now = Date.now(), snapshot = null, planHtml = '' } = {}) {
  const todayYmd = dateStr(now);
  const targetDropDate = Array.from({ length: 7 }, (_, i) => dateStr(start + i * DAY)).includes(todayYmd) ? todayYmd : dateStr(start);
  const columns = YUN_LAYERS.map(layer => {
    const horizon = GOAL_HORIZONS.find(h => h.key === layer.key);
    const pKey = periodKeyFor(layer.key, start);
    const goals = goalsFor(state, layer.key, start);
    const done = goals.filter(g => g.done).length;
    const pct = goals.length ? Math.round((done / goals.length) * 100) : 0;
    const list = goals.length
      ? `<ul class="xy-goal-list">${goals.map(g => `<li class="xy-goal-chip${g.done ? ' is-done' : ''}">
          <button type="button" class="xy-goal-check" data-xy-goal-toggle="${escapeHTML(g.id)}" aria-pressed="${g.done}"><i class="xy-seal">${g.done ? '成' : ''}</i><span>${escapeHTML(g.title)}</span></button>
          <span class="xy-goal-ops">${layer.key === 'week' ? `<button type="button" class="xy-goal-drop" data-xy-goal-drop="${escapeHTML(g.id)}" title="落入 ${shortDate(targetDropDate)} 晡（下午）">落今日</button>` : ''}<button type="button" class="xy-del" data-xy-goal-del="${escapeHTML(g.id)}" aria-label="删除目标">×</button></span>
        </li>`).join('')}</ul>`
      : `<p class="xy-empty-hint">${escapeHTML(horizon.name)}尚未题写</p>`;
    return `<section class="ys-col is-${layer.key}" aria-label="${escapeHTML(horizon.name)}">
      <header class="ys-col-head"><div><p class="ys-col-name">${escapeHTML(horizon.name)} · ${layer.label}</p><small>${escapeHTML(horizon.gloss)} · ${escapeHTML(pKey)}</small></div><p class="ys-col-count"><b>${done}</b><span>/ ${goals.length}</span></p></header>
      <i class="xy-colo-bar"><b style="width:${pct}%"></b></i>
      ${list}
      <form class="xy-goal-form" data-xy-goal-form>
        <input type="hidden" name="horizon" value="${layer.key}">
        <input type="hidden" name="periodKey" value="${escapeHTML(pKey)}">
        <input name="title" type="text" maxlength="80" aria-label="题写${escapeHTML(horizon.name)}" placeholder="＋ 题${escapeHTML(horizon.name)}" required>
        <button type="submit">立志</button>
      </form>
    </section>`;
  }).join('');
  // 「待定 · 未落哪天」已搬到草堂拾遗（.124）：没定哪天的事是备忘，不是目标。
  return `<div class="ys-board">
    <section class="ys-hero" aria-label="行云 · 三层云">${xingyunSceneMarkup({ state, start, now, id: 'yun-board-hero', titles: true })}</section>
    <div class="ys-columns">${columns}</div>
    ${planHtml}
  </div>`;
}
