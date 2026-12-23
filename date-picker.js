/**
 * 日历上点日期，直接跳过去（v4.3）。
 *
 * 点左上角的日期，纸下翻出一张小月历：点哪天就到那一周（月历里就到那个月），点月份名可以按月、按年跳，
 * 也能直接打「3.8」「3月8日」「下周三」。放假与调休、有考试、有截止、有安排的日子都有记号，跳之前就看得见。
 * 小月历挂在 body 上，日历重画不会把它带走。
 */
import { DAY, HOUR, dayStart, weekStartOf } from './life-core.js';
import { festivalName, lunarDate, publicHoliday, solarTerm } from './almanac.js';

const OFFSET = 8 * HOUR;
const WEEK = ['一', '二', '三', '四', '五', '六', '日'];
const CN = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'];
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const parts = ms => { const d = new Date(ms + OFFSET); return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate() }; };
const make = (y, m, d = 1) => Date.UTC(y, m, d) - OFFSET;
export const monthOfDay = ms => { const { y, m } = parts(ms); return make(y, m); };
/** 往前或往后几个月，日子放不下就落在月底（1 月 31 日加一个月是 2 月 28 日）。 */
export function addMonths(ms, step) { const { y, m, d } = parts(ms); const last = parts(make(y, m + step + 1, 0)).d; return make(y, m + step, Math.min(d, last)); }

/**
 * 把手打的日期读成那一天的零点；读不懂返回 null，不猜。
 * 只写月日时，取离今天最近的那一个：十二月里打「3.8」是明年三月。
 */
export function readDate(text, now) {
  const raw = String(text || '').trim().replace(/\s+/g, ''); if (!raw) return null;
  const today = dayStart(now); const { y, m } = parts(today);
  const near = { 今天: 0, 明天: 1, 后天: 2, 大后天: 3, 昨天: -1, 前天: -2 }[raw]; if (near !== undefined) return today + near * DAY;
  const week = /^(上上|上|这|本|下下|下)?个?(?:周|星期|礼拜)([一二三四五六日天1-7])?$/.exec(raw);
  if (week) { const step = { 上上: -2, 上: -1, 下: 1, 下下: 2 }[week[1]] || 0; const at = week[2] ? ('一二三四五六日'.indexOf(week[2] === '天' ? '日' : week[2]) + 1 || Number(week[2])) - 1 : 0; return weekStartOf(today) + (step * 7 + at) * DAY; }
  const valid = (yy, mm, dd) => { const ms = make(yy, mm - 1, dd); const back = parts(ms); return back.y === yy && back.m === mm - 1 && back.d === dd ? ms : null; };
  const full = /^(\d{4})[-./年](\d{1,2})(?:[-./月](\d{1,2})日?|月)?$/.exec(raw) || /^(\d{4})(\d{2})(\d{2})$/.exec(raw);
  if (full) return valid(Number(full[1]), Number(full[2]), Number(full[3] || 1));
  const short = /^(\d{1,2})[-./月](\d{1,2})[日号]?$/.exec(raw) || /^(\d{1,2})()月$/.exec(raw);
  if (short) {
    const options = [y - 1, y, y + 1].map(yy => valid(yy, Number(short[1]), Number(short[2] || 1))).filter(ms => ms !== null);
    return options.sort((a, b) => Math.abs(a - today) - Math.abs(b - today) || b - a)[0] ?? null;
  }
  const only = /^(\d{1,2})[日号]$/.exec(raw); if (only) return valid(y, m + 1, Number(only[1]));
  return null;
}

/** 小月历的六行。marks(day) 返回 { exam, due, events }；没有就是空日子。 */
export function pickerModel({ month, now, marks = () => null }) {
  const first = monthOfDay(month); const from = weekStartOf(first); const today = dayStart(now); const { m } = parts(first);
  return Array.from({ length: 6 }, (_, row) => {
    const start = from + row * 7 * DAY;
    return { start, days: Array.from({ length: 7 }, (_, index) => {
      const day = start + index * DAY; const off = publicHoliday(day) || {}; const term = solarTerm(day); const feast = festivalName(day);
      return { day, date: parts(day).d, inside: parts(day).m === m, today: day === today, off: off.off || '', word: feast || (term.isToday ? term.name : ''), lunar: lunarDate(day), marks: marks(day) || {} };
    }) };
  }).filter(row => row.days.some(day => day.inside));
}

const ARROW = { prev: 'M15 5l-7 7 7 7', next: 'M9 5l7 7-7 7' };
const arrow = way => `<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><path d="${ARROW[way]}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const aboutDay = day => [day.word, day.off === 'rest' ? '放假' : day.off === 'work' ? '调休上班' : '', day.marks.exam && '有考试', day.marks.due && `${day.marks.due} 个截止`, day.marks.events && `${day.marks.events} 件安排`].filter(Boolean).join('，');
/** mode: days 是一个月，months 是一年。unit 是当前日历一屏多大（周或月），决定亮起来的是一行还是一个月。 */
export function pickerMarkup({ month, cursor, shown, unit = 'week', mode = 'days', now, marks, heat = () => 0, wrong = false }) {
  const { y, m } = parts(month); const here = parts(now);
  const head = (label, title) => `<header class="dp-head"><button type="button" data-dp-step="-1" aria-label="${mode === 'days' ? '上个月' : '上一年'}">${arrow('prev')}</button><button type="button" class="dp-title" data-dp-mode aria-label="${esc(title)}">${label}</button><button type="button" data-dp-step="1" aria-label="${mode === 'days' ? '下个月' : '下一年'}">${arrow('next')}</button></header>`;
  const foot = `<form class="dp-foot" data-dp-form><input name="date" autocomplete="off" enterkeyhint="go" placeholder="直接打：3.8、下周三" aria-label="直接打日期，如 3.8、2027-03-08、下周三"${wrong ? ' aria-invalid="true"' : ''}><button type="button" data-dp-today>今天</button></form>`;
  if (mode === 'months') {
    const cells = CN.map((name, index) => { const at = make(y, index); const weight = heat(at); const on = unit === 'month' ? at === monthOfDay(shown) : false;
      return `<button type="button" class="dp-month${on ? ' is-shown' : ''}${y === here.y && index === here.m ? ' is-today' : ''}" data-dp-month="${at}" tabindex="${at === monthOfDay(cursor) ? 0 : -1}"${on ? ' aria-current="true"' : ''}>${name}月${weight ? `<i style="--w:${Math.min(1, weight).toFixed(2)}" aria-hidden="true"></i>` : ''}</button>`; }).join('');
    return `${head(`${y} 年`, unit === 'month' ? `${y} 年` : `${y} 年，点按回到日子`)}<div class="dp-months" role="group" aria-label="${y} 年的十二个月">${cells}</div>${foot}`;
  }
  const rows = pickerModel({ month, now, marks }).map(row => {
    const on = unit === 'week' && row.start === weekStartOf(shown);
    return `<div class="dp-week${on ? ' is-shown' : ''}" role="row">${row.days.map(day => { const about = aboutDay(day); const dots = [day.marks.exam && 'exam', day.marks.due && 'due', day.marks.events && 'event'].filter(Boolean);
      return `<button type="button" role="gridcell" class="dp-day${day.inside ? '' : ' is-out'}${day.today ? ' is-today' : ''}${day.off === 'rest' ? ' is-rest' : day.off === 'work' ? ' is-work' : ''}" data-dp-day="${day.day}" tabindex="${day.day === cursor ? 0 : -1}" aria-label="${parts(day.day).m + 1}月${day.date}日${about ? `，${about}` : ''}"${day.today ? ' aria-current="date"' : ''}><b>${day.date}</b><small${day.word ? ' class="is-word"' : ''}>${esc((day.word || day.lunar.replace(/^.+月(?=.{2})/, '')).slice(0, 3))}</small>${dots.length ? `<span aria-hidden="true">${dots.map(kind => `<i class="is-${kind}"></i>`).join('')}</span>` : ''}</button>`; }).join('')}</div>`;
  }).join('');
  return `${head(`${y} 年 ${CN[m]}月`, `${y} 年 ${m + 1} 月，点按按月挑`)}<div class="dp-names" aria-hidden="true">${WEEK.map(name => `<span>${name}</span>`).join('')}</div><div class="dp-grid" role="grid" aria-label="${y} 年 ${m + 1} 月">${rows}</div>${foot}`;
}

/**
 * host: { shown() 正在看的那一天, unit() 'week' | 'month', marks(day), heat(month), pick(ms, unit) }。
 * 日历每次重画后调一次 sync()，让按钮的展开状态跟上。
 */
export function createDatePicker(host, { doc = document, clock = Date.now } = {}) {
  let box = null; let state = null;
  const win = doc.defaultView;
  const trigger = () => doc.querySelector('[data-cal-pick]');
  function sync() { trigger()?.setAttribute('aria-expanded', String(Boolean(state))); if (state) place(); }
  function place() {
    const button = trigger(); if (!button || !box) return;
    const rect = button.getBoundingClientRect(); const width = box.offsetWidth || 336;
    box.style.left = `${Math.max(10, Math.min(rect.left - 10, doc.documentElement.clientWidth - width - 10))}px`; box.style.top = `${Math.round(rect.bottom + 10)}px`;
  }
  function draw({ focus = false } = {}) {
    box.innerHTML = pickerMarkup({ ...state, shown: host.shown(), unit: host.unit(), now: clock(), marks: host.marks, heat: host.heat });
    place(); if (focus) box.querySelector('[tabindex="0"]')?.focus({ preventScroll: true });
  }
  function open() {
    if (!box) {
      box = doc.createElement('div'); box.className = 'dp'; box.id = 'calPicker'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', '跳到某一天'); doc.body.append(box);
      box.addEventListener('click', click); box.addEventListener('keydown', keys); box.addEventListener('submit', submit);
    }
    const shown = dayStart(host.shown()); const today = dayStart(clock()); const cursor = host.unit() === 'week' && weekStartOf(today) === weekStartOf(shown) ? today : shown;
    state = { month: monthOfDay(cursor), cursor, mode: host.unit() === 'month' ? 'months' : 'days', wrong: false };
    box.hidden = false; draw({ focus: true }); sync();
  }
  function close({ back = false } = {}) { if (!state) return; state = null; box.hidden = true; box.innerHTML = ''; sync(); if (back) trigger()?.focus({ preventScroll: true }); }
  function choose(ms, unit) { const next = unit || host.unit(); close(); host.pick(ms, next); trigger()?.focus({ preventScroll: true }); }
  function step(way) { state.cursor = addMonths(state.cursor, state.mode === 'days' ? way : way * 12); state.month = monthOfDay(state.cursor); draw(); }
  function click(event) {
    const button = event.target.closest('button'); if (!button) return; const { dpDay, dpMonth, dpStep } = button.dataset;
    if (dpDay) choose(Number(dpDay));
    else if (dpMonth) { if (host.unit() === 'month') choose(Number(dpMonth)); else { state = { ...state, month: Number(dpMonth), cursor: Number(dpMonth), mode: 'days' }; draw({ focus: true }); } }
    else if (dpStep) { step(Number(dpStep)); box.querySelector(`[data-dp-step="${dpStep}"]`)?.focus({ preventScroll: true }); }
    else if ('dpMode' in button.dataset) { state.mode = state.mode === 'days' ? 'months' : host.unit() === 'month' ? 'months' : 'days'; draw({ focus: true }); }
    else if ('dpToday' in button.dataset) choose(dayStart(clock()));
  }
  function submit(event) {
    event.preventDefault(); const input = event.target.elements.date; const day = readDate(input.value, clock());
    if (day === null) { input.setAttribute('aria-invalid', 'true'); input.select(); return; }
    choose(day);
  }
  function keys(event) {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close({ back: true }); return; }
    if (event.target.matches('input')) return;
    const days = state.mode === 'days'; const move = days ? { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key] : { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -4, ArrowDown: 4 }[event.key];
    if (move) { event.preventDefault(); event.stopPropagation(); state.cursor = days ? state.cursor + move * DAY : addMonths(state.cursor, move); state.month = monthOfDay(state.cursor); draw({ focus: true }); }
    else if (event.key === 'PageUp' || event.key === 'PageDown') { event.preventDefault(); step(event.key === 'PageUp' ? -1 : 1); box.querySelector('[tabindex="0"]')?.focus({ preventScroll: true }); }
  }
  doc.addEventListener('pointerdown', event => { if (state && !box.contains(event.target) && !event.target.closest?.('[data-cal-pick]')) close(); });
  doc.addEventListener('sixu:route', () => close());
  win?.addEventListener('resize', () => { if (state) place(); }); win?.addEventListener('scroll', () => { if (state) place(); }, { passive: true });
  return { open, close, sync, toggle: () => (state ? close({ back: true }) : open()), isOpen: () => Boolean(state) };
}
