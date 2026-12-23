/**
 * 日历的部件（v4.1）：七天列头上的活山水、每天顶上的「当日事」、案头、月历，以及今日页上的「这七天」。
 *
 * 从前手札、锦囊、志向各占一幅画卷，看日历要先挑画、再展开。现在按“有没有日子”来住：
 * 定了几点的在时间轴上；定了哪天的在当天顶上；还没定的在案头，拖到哪天就定在哪天；志向按周、月挂在案头。
 * 纯标记，不碰状态；同样的数据永远画出同样的山。
 */
import { DAY, HOUR, beijingDay, clamp, dayStart, weekStartOf } from './life-core.js';
import { festivalName, lunarDate, publicHoliday, solarTerm } from './almanac.js';
import { wordMarkup } from './calendar.js';
import { dayItems } from './day-plan.js';
import { GOAL_HORIZONS, SLOTS, periodKeyFor, weekDayItems } from './xieyi-scroll.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const OFFSET = 8 * HOUR;
const BUSY = new Set(['routine', 'work', 'temporary', 'appointment']);
const WEEK = ['一', '二', '三', '四', '五', '六', '日'];
const dateOf = ms => new Date(ms + OFFSET).getUTCDate();
const weekdayOf = ms => (new Date(ms + OFFSET).getUTCDay() + 6) % 7;
const monthOf = ms => new Date(ms + OFFSET).getUTCMonth() + 1;
const clock = ms => new Date(ms + OFFSET).toISOString().slice(11, 16);
const hoursText = hours => (hours >= 10 ? String(Math.round(hours)) : String(Number(hours.toFixed(1))));

/** 自己记的日子（倒数日）写在列头和月历上，比农历日更要紧。由 agent.js 接上，这里不碰存储。 */
let marksOn = () => [];
export const setDayMarks = find => { marksOn = find || (() => []); };
/** 列头与月历格子里的那个小字：过节写节名，交节的日子写节气，初一写月份，其余写农历日。放假、调休的日子再带一个「休」或「班」。 */
export function dayWord(day) {
  const { off = '', about = '' } = publicHoliday(day) || {};
  const term = solarTerm(day);
  const mark = marksOn(day).map(item => item.title).join('、');
  if (mark) return { text: esc(mark.length > 6 ? `${mark.slice(0, 5)}…` : mark), strong: true, mark: true, off, about: esc(off ? `${mark}；${about}` : mark) };
  const name = festivalName(day) || (term.isToday ? term.name : '');
  if (name) return { text: name, strong: true, off, about };
  const lunar = lunarDate(day);
  if (!lunar) return off ? { text: '', off, about } : null;
  return { off, about, text: lunar.endsWith('初一') ? lunar.slice(0, -2) : lunar.slice(-2) };
}

// ---- 活山水：七天就是七座山 --------------------------------------------------------------------------
/** 每天被占了几个小时（重叠只算一次）。 */
export function busyHours(items, start) {
  return WEEK.map((_, index) => {
    const from = start + index * DAY; const to = from + DAY;
    const spans = items.filter(item => BUSY.has(item.type) && item.end > from && item.start < to)
      .map(item => [Math.max(item.start, from), Math.min(item.end, to)]).sort((a, b) => a[0] - b[0]);
    let sum = 0; let cursor = from;
    for (const [a, b] of spans) { if (b > cursor) { sum += b - Math.max(a, cursor); cursor = b; } }
    return sum / HOUR;
  });
}
const hash = n => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const noise = x => { const i = Math.floor(x); const f = x - i; const u = f * f * (3 - 2 * f); return hash(i) * (1 - u) + hash(i + 1) * u; };
const crag = (x, seed) => (noise(x / 46 + seed) - 0.5) * 1.1 + (noise(x / 17 + seed * 3) - 0.5) * 0.55 + (noise(x / 6.5 + seed * 7) - 0.5) * 0.26;
const RW = 1200;
const RH = 150;
/** 列头的山脊：峰在每天的正中，高低是这天被占的小时数；远山取前后两天的势，只作衬托。 */
export function ridgeProfile(hours, weights = hours.map(() => 1)) {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let edge = 0;
  const centres = weights.map(weight => { const x = (edge + weight / 2) / total * RW; edge += weight; return x; });
  const full = Math.max(8, ...hours);
  const peaks = hours.map((hour, index) => ({ x: centres[index], w: weights[index] / total * RW, h: 14 + 104 * Math.pow(clamp(hour / full), 0.82) }));
  const height = (x, { lift = 1, shift = 0, wide = 1, seed = 1 } = {}) => {
    let sum = 0;
    for (const peak of peaks) { const d = Math.abs(x - peak.x - shift) / (peak.w * 0.4 * wide); sum = Math.max(sum, peak.h * Math.exp(-Math.pow(d, 1.7))) + 0.18 * peak.h * Math.exp(-d * d * 0.6); }
    const tall = sum * lift * 0.86;
    return tall + crag(x, seed) * (4 + tall * 0.2);
  };
  return { peaks, height, centres };
}
export function ridgeMarkup({ items, start, now, conflicts = [], weights }) {
  const hours = busyHours(items, start);
  const { peaks, height } = ridgeProfile(hours, weights);
  const line = options => { const out = []; for (let x = 0; x <= RW; x += 5) out.push([x, RH - 14 - Math.max(0, height(x, options))]); return out; };
  const path = points => `M0 ${RH}L${points.map(([x, y]) => `${x} ${y.toFixed(1)}`).join('L')}L${RW} ${RH}Z`;
  const near = line({ seed: 2 });
  const stroke = `M${near.map(([x, y]) => `${x} ${y.toFixed(1)}`).join('L')}`;
  // 皴：从山脊往下披的短笔，只落在有山的地方
  const folds = [];
  peaks.forEach((peak, index) => {
    const n = Math.round(peak.h / 6.5);
    for (let k = 0; k < n; k += 1) {
      const t = (hash(index * 31 + k * 7.3) - 0.5) * 1.05; const x = peak.x + t * peak.w * 0.8;
      const y = RH - 14 - Math.max(0, height(x, { seed: 2 })); const long = (0.22 + hash(index * 17 + k * 3.1) * 0.36) * (RH - 14 - y);
      if (long < 5) continue;
      const lean = t * 26;
      folds.push(`<path d="M${x.toFixed(1)} ${(y + 2).toFixed(1)}q${(lean * 0.25).toFixed(1)} ${(long * 0.45).toFixed(1)} ${lean.toFixed(1)} ${long.toFixed(1)}" stroke-width="${(0.8 + hash(k + index * 5) * 1.5).toFixed(1)}" opacity="${(0.12 + hash(k * 2.7 + index) * 0.26).toFixed(2)}"/>`);
    }
  });
  // 山脚的松：几点浓墨
  const pines = [];
  for (let k = 0; k < 26; k += 1) { const x = 20 + hash(k * 9.7) * (RW - 40); const y = RH - 14 - Math.max(0, height(x, { seed: 2 })); if (y > RH - 22) continue; pines.push(`<path d="M${x.toFixed(1)} ${(y + 3).toFixed(1)}l-2.6-6 1.2.4-1.9-4.6 1.2.3 2.1-5.4 2.1 5.4 1.2-.3-1.9 4.6 1.2-.4z" opacity="${(0.35 + hash(k) * 0.4).toFixed(2)}"/>`); }
  const left = index => (peaks[index].x / RW * 100).toFixed(2);
  const top = index => clamp((RH - 14 - peaks[index].h) / RH, 0.06, 0.9);
  const today = Math.floor((now - start) / DAY);
  const sun = today >= 0 && today < 7 ? `<i class="cr-sun" style="--x:${left(today)}%;--y:${(Math.max(0.02, top(today) - 0.3) * 100).toFixed(1)}%"></i>` : '';
  const stars = WEEK.map((_, index) => { const n = items.filter(item => item.type === 'deadline' && item.start >= start + index * DAY && item.start < start + (index + 1) * DAY).length; return n ? `<i class="cr-star" style="--x:${left(index)}%;--y:${(top(index) * 100).toFixed(1)}%">${'<b></b>'.repeat(Math.min(3, n))}</i>` : ''; }).join('');
  const bleeds = WEEK.map((_, index) => (conflicts.some(conflict => conflict.start && Date.parse(conflict.start) >= start + index * DAY && Date.parse(conflict.start) < start + (index + 1) * DAY) ? `<i class="cr-bleed" style="--x:${left(index)}%;--y:${(top(index) * 100 + 12).toFixed(1)}%"></i>` : '')).join('');
  const label = `这一周的山水，峰越高这天越满：${hours.map((hour, index) => `周${WEEK[index]} ${hoursText(hour)} 小时`).join('，')}`;
  return `<div class="cal-ridge" role="img" aria-label="${label}">
      <svg viewBox="0 0 ${RW} ${RH}" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="crFar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7d9aa6" stop-opacity=".42"/><stop offset="1" stop-color="#c9d5d3" stop-opacity="0"/></linearGradient>
          <linearGradient id="crMid" x1="0" y1="0" x2="0" y2="1"><stop offset=".1" stop-color="#4f7383" stop-opacity=".5"/><stop offset="1" stop-color="#b9c9c9" stop-opacity="0"/></linearGradient>
          <linearGradient id="crNear" x1="0" y1="0" x2="0" y2="1"><stop offset=".12" stop-color="#1f3f52" stop-opacity=".82"/><stop offset=".62" stop-color="#5b7d8a" stop-opacity=".34"/><stop offset="1" stop-color="#dfe3da" stop-opacity="0"/></linearGradient>
        </defs>
        <path d="${path(line({ lift: 0.9, shift: 74, wide: 1.5, seed: 11 }))}" fill="url(#crFar)"/>
        <path d="${path(line({ lift: 0.78, shift: -46, wide: 1.22, seed: 5 }))}" fill="url(#crMid)"/>
        <path d="${path(near)}" fill="url(#crNear)"/>
        <g fill="none" stroke="#14303f" stroke-linecap="round">${folds.join('')}</g>
        <path d="${stroke}" fill="none" stroke="#14303f" stroke-width="1.3" opacity=".5"/>
        <g fill="#16303d">${pines.join('')}</g>
      </svg>${bleeds}${sun}${stars}</div>`;
}

// ---- 当日事：定了哪天、没定几点 ------------------------------------------------------------------------
/** 从一周的当日事里取出某天的条目，带上时段字。 */
export function alldayEntries(week, day) {
  const slots = week.byDay.get(beijingDay(day));
  if (!slots) return [];
  return SLOTS.flatMap(slot => (slots.get(slot.key) || []).map(entry => ({ ...entry, slot: slot.key, char: slot.name })));
}
export function alldayMarkup({ entries, day, openId = '', limit = 4, expanded = false, slot = '' }) {
  const shown = expanded ? entries : entries.slice(0, limit);
  const rows = shown.map(entry => {
    const kind = entry.fromTask ? 'task' : 'note';
    const toggle = entry.fromTask ? `data-xy-task-toggle="${esc(entry.id)}"` : `data-xy-note-toggle="${esc(entry.id)}"`;
    const more = entry.fromTask && !entry.done ? `<button type="button" class="ca-more" data-ca-open="${esc(entry.id)}" aria-expanded="${openId === entry.id}" aria-label="「${esc(entry.title)}」：定几点、改时段或删去">⋯</button>` : '';
    return `<li class="ca-item is-${entry.slot}${entry.done ? ' is-done' : ''}${entry.scheduled ? ' is-scheduled' : ''}" data-drag="${kind}:${esc(entry.id)}" data-drag-title="${esc(entry.title)}"><button type="button" class="ca-check" ${toggle} aria-pressed="${entry.done}" title="${entry.done ? '改回没做' : '做完了'}"><i>${entry.done ? '成' : entry.char}</i></button><span title="${esc(entry.title)}">${esc(entry.title)}</span>${more}</li>`;
  }).join('');
  const rest = entries.length - shown.length;
  return `${rows ? `<ul>${rows}</ul>` : ''}${rest > 0 ? `<button type="button" class="ca-rest" data-ca-expand="${beijingDay(day)}">还有 ${rest} 件</button>` : ''}<form class="ca-add" data-ca-add="${beijingDay(day)}"${slot ? ` data-ca-slot-to="${slot}"` : ''}><input name="title" type="text" maxlength="120" autocomplete="off" enterkeyhint="done" placeholder="＋" aria-label="${monthOf(day)}月${dateOf(day)}日${slot ? SLOTS.find(item => item.key === slot).name : ''}加一件，不用定几点"></form>`;
}
/** 一件当日事的小菜单：换时段、补用时、删去。 */
export function alldayMenu(entry) {
  const minutes = [[30, '30 分'], [60, '1 小时'], [90, '1.5 小时'], [120, '2 小时']];
  return `<div class="ca-menu" role="dialog" aria-label="${esc(entry.title)}"><strong>${esc(entry.title)}</strong>
    <p>放在一天的哪一段</p><div class="ca-row">${SLOTS.map(slot => `<button type="button" data-ca-slot="${esc(entry.id)}:${slot.key}" aria-pressed="${entry.slot === slot.key}">${slot.name}<small>${slot.gloss}</small></button>`).join('')}</div>
    <p>要占多久？填了就替你排进时间轴</p><div class="ca-row">${minutes.map(([value, name]) => `<button type="button" data-xy-upgrade="${esc(entry.id)}:${value}" aria-pressed="${entry.estimateMinutes === value}">${name}</button>`).join('')}</div>
    <div class="ca-foot">${entry.estimateMinutes ? `<button type="button" class="text-button" data-xy-upgrade="${esc(entry.id)}:0">不占时间了</button>` : ''}<button type="button" class="text-button" data-ca-shelve="${esc(entry.id)}">先放回案头</button><button type="button" class="text-button danger-text" data-xy-task-del="${esc(entry.id)}">删去</button></div></div>`;
}

// ---- 四时：七天共用晨、午、晡、暮四条横带，看一周的节奏 ----------------------------------------------------
/** 时间轴上的事按开始时刻归进四段；早于六点的归晨。 */
export const slotOf = hour => (hour < 12 ? 'chen' : hour < 13.5 ? 'wu' : hour < 18 ? 'bu' : 'mu');
export function quarterMarkup({ items, entriesOf, ledger = [], start, now, openId = '', headNote = dayWord }) {
  const today = Math.floor((now - start) / DAY);
  const days = WEEK.map((_, index) => start + index * DAY);
  const hour = ((now + OFFSET) % DAY) / HOUR;
  const state = index => (index === today ? ' is-today' : index < today ? ' is-past' : '');
  const heads = days.map((day, index) => { const word = headNote(day); return `<div class="qt-head${state(index)}"><b>${dateOf(day)}</b><span>周${WEEK[index]}${wordMarkup(word, 'text')}</span>${wordMarkup(word, 'mark')}</div>`; }).join('');
  const entries = days.map(day => entriesOf(day));
  const bands = SLOTS.map(slot => {
    const cells = days.map((day, index) => {
      const fixed = items.filter(item => item.type !== 'free' && item.start >= day && item.start < day + DAY && slotOf((item.start - day) / HOUR) === slot.key).sort((a, b) => a.start - b.start);
      const rows = fixed.map(item => `<li class="qt-${item.type}"><button type="button" data-cal-item="${esc(item.id)}" data-cal-layer="${item.type === 'routine' ? 'routine' : ['temporary', 'appointment', 'start'].includes(item.type) ? 'event' : 'task'}"><time>${item.type === 'deadline' ? '截止 ' : ''}${clock(item.start)}</time>${esc(item.title)}</button></li>`).join('');
      const own = entries[index].filter(entry => entry.slot === slot.key);
      const picked = openId && own.find(entry => entry.id === openId);
      const here = index === today && slotOf(hour) === slot.key;
      return `<div class="qt-cell${state(index)}${here ? ' is-here' : ''}" data-drop-day="${beijingDay(day)}" data-drop-slot="${slot.key}">${rows ? `<ul class="qt-fixed">${rows}</ul>` : ''}${alldayMarkup({ entries: own, day, openId, expanded: true, slot: slot.key })}${picked ? alldayMenu(picked) : ''}</div>`;
    }).join('');
    return `<div class="qt-band is-${slot.key}"><div class="qt-name"><b>${slot.name}</b><small>${slot.gloss}</small></div>${cells}</div>`;
  }).join('');
  const most = Math.max(60, ...ledger.map(day => day.study + day.move));
  const minutes = value => (value >= 60 ? `${Number((value / 60).toFixed(1))} 小时` : `${value} 分`);
  const foot = days.map((day, index) => { const entry = ledger.find(row => row.date === beijingDay(day)) || { study: 0, move: 0 }; const all = entry.study + entry.move; return `<div class="qt-log${state(index)}">${all ? `<i aria-hidden="true"><b style="width:${(entry.study / most * 100).toFixed(1)}%"></b><b class="is-move" style="width:${(entry.move / most * 100).toFixed(1)}%"></b></i><span>${[entry.study && `学 ${minutes(entry.study)}`, entry.move && `练 ${minutes(entry.move)}`].filter(Boolean).join(' · ')}</span>` : ''}</div>`; }).join('');
  return `<div class="qt"><div class="qt-heads"><i aria-hidden="true"></i>${heads}</div>${bands}<div class="qt-foot"><a href="#/focus">学与练</a>${foot}</div></div>`;
}

// ---- 案头：本周（月）志，和还没定哪天的事 ------------------------------------------------------------------
export function deskMarkup({ xieyi, start, horizon = 'week', loose = [], openId = '', today }) {
  const name = GOAL_HORIZONS.find(item => item.key === horizon);
  const key = periodKeyFor(horizon, start);
  const goals = (xieyi.goals || []).filter(goal => goal.horizon === horizon && goal.periodKey === key);
  const done = goals.filter(goal => goal.done).length;
  const goalRows = goals.map(goal => `<li class="dk-goal${goal.done ? ' is-done' : ''}" ${goal.done ? '' : `data-drag="goal:${esc(goal.id)}" data-drag-title="${esc(goal.title)}"`}><button type="button" class="dk-check" data-xy-goal-toggle="${esc(goal.id)}" aria-pressed="${Boolean(goal.done)}" aria-label="${goal.done ? '改回未成' : '已成'}：${esc(goal.title)}"><i>${goal.done ? '成' : ''}</i></button><span>${esc(goal.title)}</span></li>`).join('');
  const days = [['今天', today], ['明天', today + DAY], ['周末', weekStartOf(today) + 5 * DAY + (today > weekStartOf(today) + 5 * DAY ? 7 * DAY : 0)]];
  const rows = loose.map(item => `<li class="dk-loose${openId === item.ref ? ' is-open' : ''}" data-drag="${esc(item.ref)}" data-drag-title="${esc(item.title)}"><button type="button" class="dk-name" data-dk-open="${esc(item.ref)}" aria-expanded="${openId === item.ref}"><i aria-hidden="true"></i><span>${esc(item.title)}</span></button>${openId === item.ref ? `<div class="dk-when" role="group" aria-label="定在哪天">${days.map(([word, day]) => `<button type="button" data-dk-put="${esc(item.ref)}|${beijingDay(day)}">${word}</button>`).join('')}<label>选日子<input type="date" data-dk-date="${esc(item.ref)}" aria-label="给「${esc(item.title)}」选日子"></label></div>` : ''}</li>`).join('');
  return `<div class="cal-aside-head"><h3>案头</h3><button type="button" class="cal-aside-close" data-cal-desk aria-label="收起案头">×</button></div>
    <section class="dk-part" aria-label="${name.name}"><header><h4>${name.name}${goals.length ? `<small>${done} / ${goals.length}</small>` : ''}</h4><a href="#/goals">青云</a></header>
      ${goalRows ? `<ul>${goalRows}</ul>` : `<p class="dk-empty">还没立${name.name}。一两条就够，议事时会替它留时间。</p>`}
      <form class="dk-add" data-xy-goal-form><input type="hidden" name="horizon" value="${horizon}"><input type="hidden" name="periodKey" value="${esc(key)}"><input name="title" type="text" maxlength="80" autocomplete="off" placeholder="＋ 立一条${name.name}" aria-label="立一条${name.name}"></form></section>
    <section class="dk-part" aria-label="还没定哪天"><header><h4>还没定哪天${loose.length ? `<small>${loose.length}</small>` : ''}</h4><a href="#/notes">锦囊</a></header>
      <form class="dk-add" data-dk-add><input name="title" type="text" maxlength="120" autocomplete="off" placeholder="＋ 先记下，日子以后再说" aria-label="先记下，日子以后再说"></form>
      ${rows ? `<p class="dk-hint">拖到哪天，就定在哪天。</p><ul>${rows}</ul>` : '<p class="dk-empty">没有悬着的事。</p>'}</section>`;
}

// ---- 月历 ---------------------------------------------------------------------------------------------
export const monthStartOf = ms => { const d = new Date(ms + OFFSET); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - OFFSET; };
export const shiftMonth = (ms, step) => { const d = new Date(monthStartOf(ms) + OFFSET); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + step, 1) - OFFSET; };
const CN_MONTH = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'];
/** 月历直接读本机清单，不等计算服务；自动排的落笔段只在周视图里有。 */
export function monthModel({ snapshot, xieyi, month, now }) {
  const first = monthStartOf(month); const next = shiftMonth(month, 1);
  const from = weekStartOf(first); const weeks = Math.ceil((next - from) / (7 * DAY));
  const days = [];
  for (let week = 0; week < weeks; week += 1) {
    const base = from + week * 7 * DAY; const light = weekDayItems(snapshot, xieyi, base);
    for (let index = 0; index < 7; index += 1) {
      const day = base + index * DAY; const items = dayItems({ snapshot, day });
      days.push({ day, items, light: alldayEntries(light, day).filter(entry => !entry.done || day <= now), hours: busyHours(items, day)[0], inside: day >= first && day < next });
    }
  }
  return { first, days, today: dayStart(now) };
}
export function monthMarkup({ first, days, today }, { limit = 3 } = {}) {
  const most = Math.max(6, ...days.filter(day => day.inside).map(day => day.hours));
  const cells = days.map(({ day, items, light, hours, inside }) => {
    const word = dayWord(day);
    const classes = items.filter(item => item.type === 'routine');
    const events = items.filter(item => ['temporary', 'appointment', 'start'].includes(item.type));
    const dues = items.filter(item => item.type === 'deadline');
    const rows = [
      ...dues.map(item => `<li class="mo-due" title="${esc(`${item.title} · 截止 ${clock(item.start)}`)}"><i aria-hidden="true"></i>${esc(item.title)}</li>`),
      ...events.map(item => `<li class="mo-${item.type}" title="${esc(`${item.title} · ${clock(item.start)}`)}"><time>${clock(item.start)}</time>${esc(item.title)}</li>`),
      ...light.map(entry => `<li class="mo-light${entry.done ? ' is-done' : ''}" ${entry.done ? '' : `data-drag="${entry.fromTask ? 'task' : 'note'}:${esc(entry.id)}" data-drag-title="${esc(entry.title)}"`} title="${esc(entry.title)}">${esc(entry.title)}</li>`),
    ];
    const shown = rows.length > limit + 1 ? rows.slice(0, limit) : rows;
    const about = [`${monthOf(day)}月${dateOf(day)}日`, word?.about, classes.length && `${classes.length} 处底色`, events.length && `${events.length} 件安排`, dues.length && `${dues.length} 个截止`, light.length && `${light.length} 件当日事`].filter(Boolean).join('，');
    return `<div class="mo-day${inside ? '' : ' is-out'}${word?.off === 'rest' ? ' is-rest' : ''}${day === today ? ' is-today' : day < today ? ' is-past' : ''}" data-drop-day="${beijingDay(day)}" style="--ink:${(inside ? clamp(hours / most) : 0).toFixed(2)}"><button type="button" class="mo-open" data-mo-day="${beijingDay(day)}" aria-label="${esc(about)}，打开这一周"><b>${dateOf(day)}</b>${wordMarkup(word)}</button>${shown.length ? `<ul>${shown.join('')}</ul>` : ''}${rows.length > shown.length ? `<small class="mo-rest">还有 ${rows.length - shown.length} 件</small>` : ''}${classes.length ? `<small class="mo-class">${classes.length} 节 · ${hoursText(classes.reduce((sum, item) => sum + (item.end - item.start) / HOUR, 0))} 小时</small>` : ''}</div>`;
  }).join('');
  const date = new Date(first + OFFSET);
  const busiest = days.filter(day => day.inside && day.hours > 0).sort((a, b) => b.hours - a.hours)[0];
  const dues = days.filter(day => day.inside).reduce((sum, day) => sum + day.items.filter(item => item.type === 'deadline').length, 0);
  return { title: `${date.getUTCFullYear()} 年 ${CN_MONTH[date.getUTCMonth()]}月`, note: [dues ? `${dues} 个截止` : '', busiest ? `最满的是 ${dateOf(busiest.day)} 日` : ''].filter(Boolean).join(' · ') || '还空着',
    html: `<div class="mo" style="--weeks:${days.length / 7}"><div class="mo-head" aria-hidden="true">${WEEK.map(name => `<span>${name}</span>`).join('')}</div><div class="mo-grid">${cells}</div><p class="mo-key">墨越浓，那天定下的事越多。自动排的落笔段只画在周视图里。</p></div>` };
}

// ---- 今日页上的「这七天」 ----------------------------------------------------------------------------------
const STRIP_FROM = 7; const STRIP_TO = 24;
export function weekStripMarkup({ now, days }) {
  const span = STRIP_TO - STRIP_FROM;
  const today = dayStart(now);
  const cells = days.map(({ day, items, light }, index) => {
    const word = dayWord(day); const name = index === 0 ? '今天' : `周${WEEK[weekdayOf(day)]}`;
    const blocks = items.filter(item => BUSY.has(item.type)).map(item => {
      const a = clamp((Math.max(item.start, day) - day) / HOUR, STRIP_FROM, STRIP_TO); const b = clamp((Math.min(item.end, day + DAY) - day) / HOUR, STRIP_FROM, STRIP_TO);
      return b > a ? `<i class="ws-${item.type}" style="top:${((a - STRIP_FROM) / span * 100).toFixed(2)}%;height:${((b - a) / span * 100).toFixed(2)}%"></i>` : '';
    }).join('');
    const dues = items.filter(item => item.type === 'deadline');
    const events = items.filter(item => ['temporary', 'appointment'].includes(item.type));
    const classes = items.filter(item => item.type === 'routine').length;
    const lead = dues[0] ? `交 ${dues[0].title}` : events[0] ? events[0].title : light[0]?.title || (classes ? `${classes} 节课` : '空着');
    const rest = dues.length + events.length + light.length - 1;
    const needle = day === today ? `<u style="top:${(clamp(((now - day) / HOUR - STRIP_FROM) / span) * 100).toFixed(2)}%"></u>` : '';
    return `<li><a href="#/calendar" data-ws-day="${beijingDay(day)}" class="${day === today ? 'is-today' : day < today ? 'is-past' : ''}"${day === today ? ' aria-current="date"' : ''} aria-label="${name} ${dateOf(day)}日：${word?.about ? `${word.about}，` : ''}${classes} 节课，${events.length} 件安排，${dues.length} 个截止，${light.length} 件当日事"><span class="ws-date"><small>${name}</small><b>${dateOf(day)}</b>${wordMarkup(word)}</span><span class="ws-bar" aria-hidden="true">${blocks}${needle}</span><span class="ws-lead${dues[0] ? ' is-due' : ''}">${esc(lead)}</span><span class="ws-rest">${rest > 0 ? `另 ${rest} 件` : ''}</span></a></li>`;
  }).join('');
  return `<section class="ws" aria-labelledby="wsTitle"><header><h2 id="wsTitle">这七天</h2><a class="lf-link" href="#/calendar">打开日历</a></header><ol>${cells}</ol></section>`;
}

// ---- 赏画 ---------------------------------------------------------------------------------------------
export function paintingMarkup({ art, items, start, conflicts = 0 }) {
  const hours = busyHours(items, start);
  const total = hours.reduce((sum, hour) => sum + hour, 0);
  const top = hours.indexOf(Math.max(...hours));
  const dues = items.filter(item => item.type === 'deadline').length;
  const drops = items.filter(item => item.type === 'temporary').length;
  const line = total ? [`最高的一座是周${WEEK[top]}，${hoursText(hours[top])} 小时`, dues ? `${dues} 颗金星是截止` : '', drops ? `${drops} 滴浓墨是突发` : '', conflicts ? `${conflicts} 处朱晕是撞在一起的事` : ''].filter(Boolean).join('；') : '这一周还没有山，是一片留白';
  return `<figure class="paint-scroll"><i class="paint-rod" aria-hidden="true"></i><div class="paint-paper">${art}</div><i class="paint-rod is-right" aria-hidden="true"></i></figure>
    <p class="paint-line"><b>${monthOf(start)}月${dateOf(start)}日这一周</b><span>${line}。</span><button type="button" class="paint-close" data-paint-close>合上</button></p>`;
}
