/**
 * 今天这一天（v4）：把算好的日历、本机清单和六司拼成“此刻该做什么”。
 * 算好的日历来自计算服务；服务还没醒、或没联网时，用本机清单自己排一份，只是少了自动排入的落笔段。
 * 纯函数。
 */
import { DAY, HOUR, MINUTE, beijingClock, beijingHour, dayStart, minutesText } from './life-core.js';
import { calendarItems, remainingCapacity } from './calendar.js';
import { isPersonal, isRoughPersonalBounds } from './time-state.js';

const OFFSET = 8 * HOUR;
const weekdayIndex = day => (new Date(day + OFFSET).getUTCDay() + 6) % 7; // 周一 0
const dateOf = day => new Date(day + OFFSET).toISOString().slice(0, 10);
const at = (day, clock) => Date.parse(`${dateOf(day)}T${clock}:00+08:00`);
const BUSY = new Set(['routine', 'temporary', 'appointment', 'work']);

/** 例行占用在某天的实例：按起止日期、隔周与停课日判断。 */
function routinesOn(snapshot, day) {
  const date = dateOf(day);
  return (snapshot?.routines || []).filter(routine => {
    if (!routine.weekdays?.includes(weekdayIndex(day) + 1) || routine.skip_dates?.includes(date)) return false;
    if (routine.from && date < routine.from) return false;
    if (routine.until && date > routine.until) return false;
    const interval = routine.week_interval || 1;
    if (interval > 1 && routine.from) { const first = dayStart(routine.from); const weeks = Math.round((day - weekdayIndex(day) * DAY - (first - weekdayIndex(first) * DAY)) / (7 * DAY)); if (weeks % interval) return false; }
    return true;
  }).map(routine => ({ type: 'routine', id: routine.id, title: routine.title, location: routine.location, start: at(day, routine.start), end: at(day, routine.end) }));
}
/** 某天要露面的事与截止，按时间排好。 */
export function dayItems({ result = null, snapshot = null, day }) {
  const end = day + DAY;
  let items;
  if (result) items = calendarItems(result).filter(item => item.type !== 'free' && item.start < end && (item.end > day || item.start >= day));
  else {
    items = routinesOn(snapshot, day);
    for (const event of snapshot?.events || []) {
      if (event.status !== 'active' || !event.start_at) continue;
      const start = Date.parse(event.start_at); const stop = event.end_at ? Date.parse(event.end_at) : start;
      if (start < end && stop >= day && (stop > day || start >= day)) items.push({ type: event.end_at ? (event.kind === 'appointment' ? 'appointment' : 'temporary') : 'start', id: event.id, title: event.title, location: event.location, start, end: stop });
    }
    for (const task of snapshot?.tasks || []) {
      const due = Date.parse(task.deadline_at || ''); const from = Date.parse(task.earliest_start_at || '');
      // 钉在一段时间里的个人任务：起止之间正好放下它，就是时间轴上的一块，不是截止
      if (task.status === 'active' && isPersonal(task) && !isRoughPersonalBounds(task) && task.estimate_minutes && due - from <= (task.estimate_minutes + 5) * MINUTE) { if (from < end && due > day) items.push({ type: 'work', id: task.id, title: task.title, start: from, end: due }); continue; }
      if (task.status === 'active' && due >= day && due < end) items.push({ type: 'deadline', id: task.id, title: task.title, start: due, end: due });
    }
  }
  // 只定了哪天、没定几点的个人任务，截止时刻是占位，不该钉在时间轴上
  const rough = new Set((snapshot?.tasks || []).filter(task => isPersonal(task) && isRoughPersonalBounds(task)).map(task => task.id));
  return items.filter(item => !(item.type === 'deadline' && rough.has(item.id))).sort((a, b) => a.start - b.start || b.end - a.end);
}
/** 钉在一段时间里的事：几点到几点都定了。 */
export const isPinned = task => Boolean(task?.earliest_start_at && task.deadline_at && task.estimate_minutes && Date.parse(task.deadline_at) - Date.parse(task.earliest_start_at) === task.estimate_minutes * 60000);
/** 这件事自己有个截止（不是「定在那天」「钉在几点」顺带写下的那种）：挪动它时只动开始，截止不能碰。 */
export const ownDeadline = task => (task?.deadline_at && !isPinned(task) && !isRoughPersonalBounds(task) ? Date.parse(task.deadline_at) : null);
/** 今天要做、没定几点的个人任务。 */
export const looseTasks = (snapshot, day) => (snapshot?.tasks || []).filter(task => task.status === 'active' && isPersonal(task) && isRoughPersonalBounds(task) && Date.parse(task.earliest_start_at || task.deadline_at || '') < day + DAY && Date.parse(task.deadline_at || task.earliest_start_at || '') >= day);
/** 七天以外、一年以内的截止：不催，但得看得见——大作业往往几周前就该开工。 */
export const deadlinesLater = (snapshot, now) => deadlinesAhead(snapshot, now, 366).filter(task => task.due > now + 7 * DAY);
export const deadlinesAhead = (snapshot, now, days = 7) => (snapshot?.tasks || []).filter(task => { const due = Date.parse(task.deadline_at || ''); return task.status === 'active' && due > now - 14 * DAY && due <= now + days * DAY && !(isPersonal(task) && isRoughPersonalBounds(task)); }).map(task => ({ ...task, due: Date.parse(task.deadline_at) })).sort((a, b) => a.due - b.due);

/** 空闲：优先用日历的；没有就用作息范围减去已占的。作息没定时如实返回 null。 */
export function freeSpans({ result = null, snapshot = null, from, to }) {
  const capacity = result ? remainingCapacity(result, from, to) : null;
  if (capacity) return { spans: capacity.slots.map(slot => ({ start: slot.start, end: slot.end })), source: 'calendar' };
  if (!snapshot?.daily_window) return { spans: null, source: null };
  const spans = [];
  for (let day = dayStart(from); day < to; day += DAY) {
    const window = snapshot.daily_window[weekdayIndex(day)]; if (!window) continue;
    let cursor = Math.max(from, at(day, window.start)); const stop = Math.min(to, at(day, window.end));
    for (const item of dayItems({ snapshot, day }).filter(entry => BUSY.has(entry.type))) {
      if (item.start > cursor && item.start - cursor >= 5 * MINUTE && cursor < stop) spans.push({ start: cursor, end: Math.min(item.start, stop) });
      cursor = Math.max(cursor, item.end);
    }
    if (stop - cursor >= 5 * MINUTE) spans.push({ start: cursor, end: stop });
  }
  return { spans, source: 'local' };
}

/** 今晚几点睡：从明天第一件事倒推，留一小时起床出门。 */
export function bedtime({ first = null, need = 480, now }) {
  const tomorrow = dayStart(now) + (beijingHour(now) < 5 ? 0 : DAY);
  const wake = Math.min(first ? first.start - HOUR : tomorrow + 8 * HOUR, tomorrow + 8.5 * HOUR);
  return { wake, bed: wake - need * MINUTE - 15 * MINUTE };
}

/** 此刻：正在做、马上要去、有空、或该睡了。每种都只给一个主动作。 */
/** 今天几点收工（铺纸里定的）；没定过返回 null。 */
export function closing(snapshot, now) {
  const window = snapshot?.daily_window?.[(new Date(now + 8 * HOUR).getUTCDay() + 6) % 7];
  if (!window?.end) return null;
  const [h, m] = window.end.split(':').map(Number);
  return dayStart(now) + h * HOUR + m * MINUTE;
}
export function nowCard({ items, tasks = [], first = null, need = 480, now, energy = null, until = null }) {
  const hour = beijingHour(now);
  const busy = items.find(item => BUSY.has(item.type) && item.start <= now && item.end > now);
  const next = items.find(item => (BUSY.has(item.type) || item.type === 'start') && item.start > now) || null;
  if (busy) return { kind: 'busy', item: busy, left: Math.round((busy.end - now) / MINUTE), next, title: busy.title, line: `还有 ${minutesText((busy.end - now) / MINUTE)}${next ? `，之后是 ${beijingClock(next.start)} 的${next.title}` : '，之后今天就没有安排了'}` };
  const night = bedtime({ first, need, now });
  if (hour >= 22.5 || hour < 5) {
    const late = now > night.bed;
    return { kind: 'night', next: first, title: late ? '该睡了' : `${beijingClock(night.bed)} 前躺下`, line: first ? `明天第一件是 ${beijingClock(first.start)} 的${first.title}${late ? '' : `，这样能睡满 ${minutesText(need)}`}` : late ? '明早没有安排，手机放远一点' : `明早没有安排，照样睡满 ${minutesText(need)}`, bed: night.bed };
  }
  const gap = next ? Math.round((next.start - now) / MINUTE) : null;
  if (gap !== null && gap < 25) return { kind: 'soon', item: next, left: gap, next, title: next.title, line: `${gap <= 1 ? '现在就' : `${gap} 分钟后`}开始${next.location ? `，在${next.location}` : ''}` };
  // 后面有事就数到那件事；没事就数到收工；没定过几点收工，就不报数字
  const known = gap !== null || until !== null;
  const room = gap ?? Math.max(0, Math.round(((until ?? dayStart(now) + 23 * HOUR) - now) / MINUTE));
  // 适合此刻的事：装得下的里面，截止最近的；精神低的时候先挑短的
  const fits = tasks.filter(task => !task.estimate_minutes || task.estimate_minutes <= room || room >= 45);
  const pick = energy !== null && energy < 0.42 ? [...fits].sort((a, b) => (a.estimate_minutes || 45) - (b.estimate_minutes || 45))[0] : fits[0];
  return { kind: 'free', next, left: room, task: pick || null, title: !known ? '后面都空着' : room > 0 ? `空着 ${minutesText(room)}` : '今天收工了', line: next ? `到 ${beijingClock(next.start)} 的${next.title}为止` : !known ? '今天没有别的定了时间的事' : room > 0 ? `到 ${beijingClock(until)} 收工，后面没有定了时间的事` : '定好的收工时间已经过了，剩下的归你自己' };
}

/** 一天的一句话：满不满、空在哪、什么时候最有精神。 */
export function dayLine({ items, now, curve, term = null }) {
  const busy = items.filter(item => BUSY.has(item.type));
  const rest = busy.filter(item => item.end > now);
  const due = items.filter(item => item.type === 'deadline' && item.start > now);
  const hour = beijingHour(now);
  const parts = [];
  if (hour >= 21 && !rest.length) parts.push(busy.length ? `今天的 ${busy.length} 段安排都过去了` : '今天没有固定的安排');
  else if (!rest.length) parts.push(busy.length ? '今天定了时间的事都做完了' : '今天没有固定的安排，时间都是你的');
  else {
    const minutes = rest.reduce((sum, item) => sum + (item.end - Math.max(item.start, now)) / MINUTE, 0);
    parts.push(`后面还有 ${rest.length} 段安排，共 ${minutesText(minutes)}`);
  }
  if (due.length) parts.push(`${beijingClock(due[0].start)} 有一件要交`);
  else if (curve && hour < curve.peak.hour - 0.5 && hour < 12) parts.push(`${clockOf(curve.peak.hour)} 前后精神最好，难的事放那时候`);
  else if (curve?.dip && hour >= 11 && hour < curve.dip.hour) parts.push(`${clockOf(curve.dip.hour)} 前后会犯困`);
  if (term?.isToday && parts.length < 2) parts.push(term.line.replace(/。$/, ''));
  return `${parts.join('；')}。`;
}
export const clockOf = hour => `${String(Math.floor(hour)).padStart(2, '0')}:${String(Math.round((hour % 1) * 60)).padStart(2, '0')}`;
