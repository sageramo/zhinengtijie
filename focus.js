/**
 * 专注与休息（认知带宽）— the page side of the backend's replan loop (/api/v3/replan/preview + confirm).
 *
 * The backend plans, compares and verifies; this module only keeps what the user said and draws it:
 * - 常用专注时段, set once in 铺纸; a task's mark (需要专注 / 适合碎片时间), set in 笔墨 when it matters;
 *   temporary 精力 windows said in 研墨. They live beside the v3 snapshot (whose contract allows no extra
 *   fields), in this browser only, and go to the backend with every preview.
 * - One sentence in 研墨 → a draft of the change: an interruption, a rest to keep, or a low/high-energy window.
 *   Nothing is written until the user picks a plan; rests and interruptions are then written by the backend.
 * - The 专注时段带 above the week and the 重排卡. Self-reported intervals are drawn as intervals with their
 *   source, never as a measured curve.
 */
export const FOCUS_KEY = 'sixu.focus.v1';
const MINUTE = 60000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const OFFSET = 8 * HOUR; // Asia/Shanghai
const pad = value => String(value).padStart(2, '0');
const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const WEEKDAY = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

export const dayStartOf = ms => Math.floor((ms + OFFSET) / DAY) * DAY - OFFSET;
export const weekdayOf = ms => ((new Date(ms + OFFSET).getUTCDay() + 6) % 7) + 1; // 1 = Monday
export const hm = ms => { const d = new Date(ms + OFFSET); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
export function isoAt(ms) {
  const d = new Date(ms + OFFSET);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:00+08:00`;
}
const monthDay = ms => { const d = new Date(ms + OFFSET); return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日`; };
export const dayLabel = ms => `${monthDay(ms)} ${WEEKDAY[weekdayOf(ms) - 1]}`;
const clockMinutes = text => { const [h, m] = text.split(':').map(Number); return h * 60 + m; };
export const spanText = (start, end) => `${hm(start)}–${end - dayStartOf(start) >= DAY ? '24:00' : hm(end)}`;
const minutesText = minutes => (minutes >= 60 ? `${Math.floor(minutes / 60)} 小时${minutes % 60 ? ` ${minutes % 60} 分钟` : ''}` : `${minutes} 分钟`);

// ---- Settings ---------------------------------------------------------------
export function emptyFocus() { return { windows: [], lowWindows: [], states: [], marks: {} }; }
export function normalizeFocus(value) {
  const out = emptyFocus();
  if (!value || typeof value !== 'object') return out;
  for (const w of Array.isArray(value.windows) ? value.windows : []) {
    if (!w || !CLOCK.test(w.start) || !CLOCK.test(w.end) || clockMinutes(w.end) <= clockMinutes(w.start) || !Array.isArray(w.weekdays)) continue;
    const weekdays = [...new Set(w.weekdays.filter(day => Number.isInteger(day) && day >= 1 && day <= 7))].sort();
    if (weekdays.length) out.windows.push({ id: String(w.id || `w${out.windows.length + 1}`), weekdays, start: w.start, end: w.end });
  }
  for (const w of Array.isArray(value.lowWindows) ? value.lowWindows : []) {
    if (!w || !CLOCK.test(w.start) || !CLOCK.test(w.end) || clockMinutes(w.end) <= clockMinutes(w.start) || !Array.isArray(w.weekdays)) continue;
    const weekdays = [...new Set(w.weekdays.filter(day => Number.isInteger(day) && day >= 1 && day <= 7))].sort();
    if (weekdays.length) out.lowWindows.push({ id: String(w.id || `lw${out.lowWindows.length + 1}`), weekdays, start: w.start, end: w.end, label: String(w.label || '常易疲惫时段').slice(0, 40) });
  }
  for (const s of Array.isArray(value.states) ? value.states : []) {
    const start = Date.parse(s?.start_at);
    const end = Date.parse(s?.end_at);
    if (s && ['low', 'high'].includes(s.level) && Number.isFinite(start) && end > start) {
      out.states.push({ id: String(s.id || `s${out.states.length + 1}`), level: s.level, start_at: s.start_at, end_at: s.end_at, text: String(s.text || '').slice(0, 120) });
    }
  }
  if (value.marks && typeof value.marks === 'object') {
    for (const [id, mark] of Object.entries(value.marks)) if (['focus', 'fragment'].includes(mark)) out.marks[id] = mark;
  }
  return out;
}
export function readFocus(storage) {
  try { return normalizeFocus(JSON.parse(storage.getItem(FOCUS_KEY) || 'null')); } catch { return emptyFocus(); }
}
export function writeFocus(storage, focus) {
  try { storage.setItem(FOCUS_KEY, JSON.stringify(focus)); return true; } catch { return false; }
}
/** Temporary windows that ended more than a day ago say nothing about now. */
export function pruneStates(focus, now) {
  return { ...focus, states: focus.states.filter(state => Date.parse(state.end_at) > now - DAY) };
}
export function setMark(focus, taskId, mark) {
  const marks = { ...focus.marks };
  if (mark && marks[taskId] !== mark) marks[taskId] = mark; else delete marks[taskId];
  return { ...focus, marks };
}
/** Common focus & low-energy windows from 铺纸/题跋: weekdays, weekend, and optional recurring low-energy span. */
export function setCommonWindows(focus, { weekday = null, weekend = null, low = undefined }) {
  const windows = [];
  for (const [id, days, span] of [['w-weekday', [1, 2, 3, 4, 5], weekday], ['w-weekend', [6, 7], weekend]]) {
    if (!span) continue;
    if (!CLOCK.test(span.start) || !CLOCK.test(span.end) || clockMinutes(span.end) <= clockMinutes(span.start)) throw new Error('专注时段的结束要晚于开始');
    windows.push({ id, weekdays: days, start: span.start, end: span.end });
  }
  let lowWindows = Array.isArray(focus.lowWindows) ? focus.lowWindows : [];
  if (low !== undefined) {
    if (!low) {
      lowWindows = [];
    } else {
      if (!CLOCK.test(low.start) || !CLOCK.test(low.end) || clockMinutes(low.end) <= clockMinutes(low.start)) throw new Error('易倦时段的结束要晚于开始');
      lowWindows = [{ id: 'lw-daily', weekdays: [1, 2, 3, 4, 5, 6, 7], start: low.start, end: low.end, label: String(low.label || '常易疲惫时段').slice(0, 40) }];
    }
  }
  return { ...focus, windows, lowWindows };
}

const SLOT_CLOCKS = {
  chen: { start: '09:00', end: '11:30', name: '晨间' },
  wu: { start: '12:30', end: '13:30', name: '午间' },
  bu: { start: '14:30', end: '17:30', name: '午后' },
  mu: { start: '19:00', end: '21:30', name: '晚间' },
};
const SHICHEN_NAMES = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];

/** 从近 28 天伴读实际焚香记录统计最常入定的 2 小时时辰，满 60 分钟返回 { shichen, start, end, minutes }。 */
export function deriveLearnedFocusHours(logs = [], now = Date.now()) {
  const since = now - 28 * DAY;
  const bins = Array(12).fill(0);
  let total = 0;
  for (const log of Array.isArray(logs) ? logs : []) {
    if (!log || log.kind !== 'study' || log.source !== 'focus') continue;
    const end = Number(log.at);
    const mins = Number(log.minutes);
    if (!Number.isFinite(end) || !Number.isFinite(mins) || mins <= 0 || end < since) continue;
    const mid = (((end - (mins * MINUTE) / 2) + OFFSET) % DAY) / HOUR;
    const idx = Math.floor(((mid + 1) % 24) / 2);
    bins[idx] += mins;
    total += mins;
  }
  if (total < 60) return null;
  const order = [3, 4, 5, 6, 7, 8, 9, 10, 11, 0];
  const best = order.reduce((b, i) => (bins[i] > bins[b] ? i : b), order[0]);
  if (!bins[best]) return null;
  const sHour = (best * 2 + 23) % 24;
  const eHour = (sHour + 2) % 24 || 24;
  return {
    shichen: SHICHEN_NAMES[best],
    start: `${pad(sHour)}:00`,
    end: eHour === 24 ? '23:59' : `${pad(eHour)}:00`,
    minutes: Math.round(bins[best]),
  };
}

/**
 * 综合用户显式设置 + 观澜实测宜静时辰 + 题跋画像偏好 + 作息范围，生成当前有效「个人作息节律」。
 * 保证即使未在铺纸专门勾选「专注时段」，只要记住过作息/偏好/焚香记录，画卷/观澜/研墨/题跋都能看见。
 */
export function effectiveRhythm({ focus = emptyFocus(), profile = null, snapshot = null, logs = [], now = Date.now() } = {}) {
  const learned = deriveLearnedFocusHours(logs, now);
  let focusWindows = [];
  let focusInferred = false;
  if (focus?.windows?.length) {
    focusWindows = focus.windows.map(w => ({ ...w, source: '常用专注时段', inferred: false }));
  } else if (learned) {
    focusWindows = [{ id: 'w-learned', weekdays: [1, 2, 3, 4, 5, 6, 7], start: learned.start, end: learned.end, source: `观澜实测宜静${learned.shichen}时`, inferred: true }];
    focusInferred = true;
  } else {
    const slots = Array.isArray(profile?.preferred_focus_slots) && profile.preferred_focus_slots.length ? profile.preferred_focus_slots : [];
    focusWindows = slots.filter(s => SLOT_CLOCKS[s]).slice(0, 2).map(s => ({
      id: `w-slot-${s}`,
      weekdays: [1, 2, 3, 4, 5, 6, 7],
      start: SLOT_CLOCKS[s].start,
      end: SLOT_CLOCKS[s].end,
      source: `作息偏好（${SLOT_CLOCKS[s].name}）`,
      inferred: true,
    }));
    focusInferred = focusWindows.length > 0;
  }

  let lowWindows = [];
  let lowInferred = false;
  if (focus?.lowWindows?.length) {
    lowWindows = focus.lowWindows.map(w => ({ ...w, source: w.label || '常易疲惫时段', inferred: false }));
  } else if (snapshot?.daily_window || profile?.constraints || focusWindows.length) {
    lowWindows = [{ id: 'lw-noon', weekdays: [1, 2, 3, 4, 5, 6, 7], start: '13:15', end: '14:15', source: '午后轻倦参考（可在题跋调整）', inferred: true }];
    lowInferred = true;
  }

  let wakeSleepText = '';
  const dw = snapshot?.daily_window;
  if (Array.isArray(dw) && dw.length === 7) {
    const wd = dw[0];
    const we = dw[5];
    if (wd?.start && wd?.end && we?.start && we?.end) {
      wakeSleepText = wd.start === we.start && wd.end === we.end
        ? `每天 ${wd.start}–${wd.end}`
        : `工作日 ${wd.start}–${wd.end} · 周末 ${we.start}–${we.end}`;
    }
  }
  const focusSummary = focusWindows.length
    ? focusWindows.map(w => `${w.weekdays.length === 7 ? '' : w.weekdays[0] <= 5 ? '工作日 ' : '周末 '}${w.start}–${w.end}`).join(' / ')
    : '';
  const lowSummary = lowWindows.length
    ? lowWindows.map(w => `${w.start}–${w.end}`).join(' / ')
    : '';
  return {
    focusWindows,
    lowWindows,
    focusInferred,
    lowInferred,
    learned,
    wakeSleepText,
    focusSummary,
    lowSummary,
    constraints: String(profile?.constraints || '').trim(),
  };
}
export function addStates(focus, states) {
  const kept = focus.states.filter(old => !states.some(next => next.id === old.id));
  return { ...focus, states: [...kept, ...states] };
}
export function removeState(focus, id) {
  return { ...focus, states: focus.states.filter(state => state.id !== id) };
}

// ---- One sentence in 研墨 → a draft change -------------------------------------
const REST = /(歇|休息|躺|放空|喘口气|午睡|睡一会|眯一会|缓一缓|缓一下)/;
const DEGREE = '(?:有点儿?|有些|略微?|稍微?|非常|特别|太|真|挺|很|较|比较|实在|确实|一直|还是)?';
const LOW = new RegExp(`(累|困|乏|疲惫|没精神|没精力|没劲|(?:状态|精力|精神)${DEGREE}(?:不(?:太|大|怎么|算)?(?:好|行|够|佳|在线)|差|一般|低|偏低|不足|不够|欠佳|跟不上|糟糕|崩了)|头(?:疼|痛|晕)|不舒服|转不动|脑子很乱|效率${DEGREE}(?:偏低|太低|低|不行|差))`);
const HIGH = new RegExp(`((?:状态|精力|精神)${DEGREE}(?:不错|很好|挺好|蛮好|充沛|拉满|(?<!不)在线)|能专心|很专注|能专注|静得下心|效率${DEGREE}(?:高|不错))`);
const DISRUPT = /(开.{0,6}会|被(?:叫|拉|喊)|临时|突然|找我|帮(?:忙|辅导员|老师|同学)|搬东西|值班|加班|排练|集合|面试)/;
const EXPLICIT_DISRUPT = /(?:临时|突然|被(?:叫|拉|喊)|插)/;
const NOT_STATE = /^(?:提醒我|帮我记|记得|别忘了|待办)|【|通知|截止|提交|报名|作业|考试|讲座|\d{4}年|\d{1,2}月\d{1,2}[日号]|(?:下个?|本|这)?(?:周|星期|礼拜)[一二三四五六日天]|大后天|[？?]$/;
const PERIOD_WORD = '(上午|早上|早晨|明早|中午|下午|傍晚|晚上|今晚|明晚)';
const NUM = { 半: 0.5, 一: 1, 两: 2, 二: 2, 三: 3, 四: 4 };
function chineseNumber(word) {
  const digit = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  if (word === '十') return 10;
  if (word.startsWith('十')) return 10 + (digit[word[1]] ?? 0);
  if (word.includes('十')) return (digit[word[0]] ?? 1) * 10 + (digit[word[2]] ?? 0);
  return digit[word] ?? 0;
}
/** A bare hour reads as the afternoon or evening unless 上午/早上 says otherwise: "三点" is 15:00, not 03:00. */
function hourOf(text, period, afternoonHint) {
  let hour = Number(text);
  if (!Number.isInteger(hour) || hour > 24) return null;
  if (/上午|早上|早晨|明早/.test(period)) return hour;
  if (hour >= 1 && hour < 12 && (/下午|晚上|今晚|傍晚|明晚/.test(period) || afternoonHint || hour <= 7)) hour += 12;
  return hour;
}
/**
 * "下午四点半到五点半想歇会儿" → a rest to keep; "三点到四点临时要帮辅导员搬东西" → an interruption;
 * "有点累" → a low-energy window from now. Returns null for anything that is not a plain statement about
 * one's state or an interruption (a reminder, a notice, a question).
 */
export function parseStateSentence(text, now) {
  const line = String(text || '').trim().replace(/：/g, ':').replace(/，|,/g, ' ');
  if (!line || line.length > 60 || NOT_STATE.test(line)) return null;
  const disrupt = DISRUPT.test(line);
  const rest = !disrupt && REST.test(line);
  const level = !disrupt && !rest ? (LOW.test(line) ? 'low' : HIGH.test(line) ? 'high' : null) : null;
  if (!disrupt && !rest && !level) return null;
  const digits = line.replace(
    /[零〇一二两三四五六七八九十]+(?=\s*(?:点|(?:到|至|-|—|~|～)\s*(?:上午|早上|早晨|明早|中午|下午|傍晚|晚上|今晚|明晚)?\s*[零〇一二两三四五六七八九十\d]+\s*(?:点|:)))/g,
    word => String(chineseNumber(word))
  );
  const dayShift = /后天/.test(digits) ? 2 : /明天|明早|明晚/.test(digits) ? 1 : 0;
  if (dayShift === 2 && disrupt && !EXPLICIT_DISRUPT.test(line)) return null;
  const base = dayStartOf(now) + dayShift * DAY;
  const period = (digits.match(/上午|早上|早晨|中午|下午|傍晚|晚上|今晚|明晚|明早/) || [''])[0];
  const afternoonHint = !dayShift && now - dayStartOf(now) >= 12 * HOUR;
  const startNow = Math.ceil(now / (5 * MINUTE)) * 5 * MINUTE;
  const minuteOf = value => (value === '半' ? 30 : value ? Number(value) : 0);
  const at = (hourText, minuteText, pOverride = null) => {
    const p = pOverride || period;
    const hint = pOverride ? /下午|晚上|傍晚|今晚|明晚/.test(pOverride) : (afternoonHint || /下午|晚上|傍晚|今晚|明晚/.test(p));
    const hour = hourOf(hourText, p, hint);
    return hour === null ? NaN : base + (hour * 60 + minuteOf(minuteText)) * MINUTE;
  };
  let start = null;
  let end = null;
  const SEP = '(?:到|至|-|—|~|～)';
  const range = digits.match(new RegExp(`${PERIOD_WORD}?\\s*(\\d{1,2})\\s*(?:点|:)(半|\\d{2})?\\s*(?:分)?\\s*${SEP}\\s*${PERIOD_WORD}?\\s*(\\d{1,2})\\s*(?:点|:)?(半|\\d{2})?`))
    || digits.match(new RegExp(`${PERIOD_WORD}?\\s*(\\d{1,2})()\\s*${SEP}\\s*${PERIOD_WORD}?\\s*(\\d{1,2})\\s*(?:点|:)(半|\\d{2})?`));
  const noonRange = digits.match(new RegExp(`中午\\s*${SEP}\\s*${PERIOD_WORD}?\\s*(\\d{1,2})\\s*(?:点|:)?(半|\\d{2})?`));
  const until = digits.match(new RegExp(`到\\s*${PERIOD_WORD}?\\s*(\\d{1,2})(?:点|:)(半|\\d{2})?`));
  const after = digits.match(/(\d{1,2})(?:点|:)(半|\d{2})?\s*(?:以后|之后|后)/);
  const length = digits.match(/(半|一|两|二|三|四|\d+(?:\.\d)?)\s*个?\s*(半)?\s*小时|(\d+)\s*分钟/);
  if (range) {
    start = at(range[2], range[3], range[1] || null);
    end = at(range[5], range[6], range[4] || range[1] || null);
    if (end <= start) end += 12 * HOUR;
  } else if (noonRange) {
    start = base + 12 * HOUR;
    end = at(noonRange[2], noonRange[3], noonRange[1] || '下午');
    if (end <= start) end += 12 * HOUR;
  } else if (after) {
    start = at(after[1], after[2]);
    end = level === 'high' ? start + 2 * HOUR : base + 23 * HOUR;
  } else if (until) {
    start = dayShift ? base + 8 * HOUR : startNow;
    end = at(until[2], until[3], until[1] || null);
  } else if (length) {
    const minutes = length[3] ? Number(length[3]) : ((NUM[length[1]] ?? Number(length[1])) + (length[2] ? 0.5 : 0)) * 60;
    start = dayShift ? base + 8 * HOUR : startNow;
    end = start + Math.round(minutes) * MINUTE;
  } else if (disrupt) {
    return { kind: 'disruption', missing: '什么时候到什么时候', text: line };
  } else if (/早点(?:休息|睡)/.test(digits)) {
    start = Math.max(startNow, base + 21 * HOUR + 30 * MINUTE);
    end = base + 23 * HOUR;
  } else if (/今晚|晚上|明晚/.test(period)) {
    start = Math.max(startNow, base + 19 * HOUR);
    end = base + 23 * HOUR;
  } else if (period === '下午') {
    start = Math.max(startNow, base + 13 * HOUR);
    end = base + 18 * HOUR;
  } else {
    start = dayShift ? base + 8 * HOUR : startNow;
    end = start + (rest ? 60 : level === 'low' ? 180 : 120) * MINUTE;
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || end - start > 16 * HOUR) return null;
  if (!dayShift) start = Math.max(start, startNow);
  if (end <= start) return null;
  const id = `${start.toString(36)}`;
  if (disrupt) {
    const title = line
      .replace(/(?:今天|明天|后天|明早|明晚|下午|上午|早上|早晨|中午|晚上|傍晚|今晚|刚刚?|突然|临时|我)/g, '')
      .replace(/\d{1,2}\s*(?:点|:)?(?:半|\d{2})?(?:分)?\s*(?:到|至|-|—|~|～)\s*(?:上午|早上|早晨|明早|中午|下午|傍晚|晚上|今晚|明晚)?\s*\d{1,2}\s*(?:点|:)?(?:半|\d{2})?(?:分)?/g, '')
      .replace(/[零〇一二两三四五六七八九十]+(?:点半?)?\s*(?:到|至|-|—|~|～)\s*(?:上午|早上|早晨|明早|中午|下午|傍晚|晚上|今晚|明晚)?\s*[零〇一二两三四五六七八九十]+点半?/g, '')
      .replace(/(?:到|至|-|—|~|～)\s*[零〇一二两三四五六七八九十\d]+\s*(?:点|:)?(?:半|\d{2})?/g, '')
      .replace(/^[\s了要得被到至]+|[\s了]+$/g, '')
      .slice(0, 30) || '临时打断';
    return { kind: 'disruption', text: line, disruption: { id: `e-cut-${id}`, title, start_at: isoAt(start), end_at: isoAt(end), location: null } };
  }
  if (rest) return { kind: 'rest', text: line, rest: { id: `rest-${id}`, label: line.slice(0, 20), start: isoAt(start), end: isoAt(end), locked: true } };
  return { kind: 'energy', text: line, state: { id: `st-${id}-${level}`, level, start_at: isoAt(start), end_at: isoAt(end), text: line } };
}
export function draftLabel(draft) {
  if (draft.disruption) return `临时打断「${draft.disruption.title}」${dayLabel(Date.parse(draft.disruption.start_at))} ${spanText(Date.parse(draft.disruption.start_at), Date.parse(draft.disruption.end_at))}`;
  if (draft.rest) return `留出休息 ${dayLabel(Date.parse(draft.rest.start))} ${spanText(Date.parse(draft.rest.start), Date.parse(draft.rest.end))}`;
  if (draft.state) return `${draft.state.level === 'low' ? '精力偏低' : '状态不错'} ${dayLabel(Date.parse(draft.state.start_at))} ${spanText(Date.parse(draft.state.start_at), Date.parse(draft.state.end_at))}`;
  return '';
}

// ---- The preview request ---------------------------------------------------------
/** Everything the user said, in the shape /api/v3/replan/preview takes. */
export function previewRequest({ snapshot, focus, draft = null, now, range, history = [] }) {
  const states = draft?.state ? addStates(focus, [draft.state]).states : focus.states;
  const focusWindows = [
    ...focus.windows.map(w => ({ weekdays: w.weekdays, start: w.start, end: w.end, level: 'high', label: '常用专注时段' })),
    ...states.filter(state => Date.parse(state.end_at) > now).map(state => ({ start: state.start_at, end: state.end_at, level: state.level, label: state.level === 'low' ? '精力偏低' : '临时专注' })),
  ];
  const profiles = {};
  for (const task of snapshot.tasks) {
    const mark = focus.marks[task.id];
    if (mark && task.status === 'active') profiles[task.id] = { cognitive_load: mark === 'focus' ? 'high' : 'low' };
  }
  const body = { snapshot, range, now: isoAt(Math.floor(now / MINUTE) * MINUTE), focus_windows: focusWindows, task_profiles: profiles, include_starter: true, starter_mode: 'rules' };
  if (draft?.disruption) body.disruptions = [draft.disruption];
  if (draft?.rest) body.rest_blocks = [draft.rest];
  if (history.length >= 2) body.calibration_history = history.slice(-30);
  return body;
}
/** Confirm with the same range and clock the preview used, so both sides plan the same days. */
export function confirmRequest({ snapshot, range, preview, plan, now = null }) {
  const body = { snapshot, range, base_revision: preview.base_revision, snapshot_fingerprint: preview.snapshot_fingerprint, plan_id: plan.plan_id,
    preview_token: plan.preview_token, preview_snapshot: plan.preview_snapshot, expected_schedule: plan.expected_schedule };
  if (now) body.now = now;
  return body;
}
const dateText = ms => { const d = new Date(ms + OFFSET); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
/**
 * The days a replan has to look at: from this Monday to the latest active deadline (or the planning start
 * a demo pinned in the future), at most 31 days. A single week would miss a task due next Wednesday and
 * report it as impossible.
 */
export function replanRange(snapshot, draft, now) {
  const from = dayStartOf(now) - (weekdayOf(now) - 1) * DAY;
  let last = from + 6 * DAY;
  const reach = ms => { if (Number.isFinite(ms) && ms > now) last = Math.max(last, dayStartOf(ms)); };
  for (const task of snapshot.tasks) if (task.status === 'active' && task.deadline_at) reach(Date.parse(task.deadline_at));
  reach(Date.parse(snapshot.reference_time));
  reach(Date.parse(draft?.disruption?.end_at || draft?.rest?.end || draft?.state?.end_at || ''));
  return { from: dateText(from), to: dateText(Math.min(last, from + 30 * DAY)) };
}

// ---- The band ---------------------------------------------------------------------
/** Rests already written into the list by a confirmed replan (the backend notes them 锁定休息：…). */
export function lockedRests(snapshot) {
  return snapshot.free_adjustments.filter(item => item.kind === 'remove' && /^锁定休息/.test(item.note || ''))
    .map(item => ({ start: Date.parse(item.start_at), end: Date.parse(item.end_at), label: (item.note || '').replace(/^锁定休息[:：]?/, '') }));
}
/** What the 专注时段带 draws for one day, each segment with where it came from. */
export function daySegments(focus, snapshot, dayStart, pending = null, rhythm = null) {
  const dayEnd = dayStart + DAY;
  const out = [];
  const clip = (kind, start, end, source) => { const a = Math.max(start, dayStart); const b = Math.min(end, dayEnd); if (b > a) out.push({ kind, start: a, end: b, source }); };
  const wd = weekdayOf(dayStart + HOUR);
  const fList = rhythm ? rhythm.focusWindows : (focus.windows || []);
  for (const w of fList) if (w.weekdays.includes(wd)) clip('focus', dayStart + clockMinutes(w.start) * MINUTE, dayStart + clockMinutes(w.end) * MINUTE, w.source || '铺纸 · 常用专注时段');
  const lList = rhythm ? rhythm.lowWindows : (focus.lowWindows || []);
  for (const w of lList) if (w.weekdays.includes(wd)) clip('low', dayStart + clockMinutes(w.start) * MINUTE, dayStart + clockMinutes(w.end) * MINUTE, w.source || '常易疲惫时段');
  for (const state of focus.states) clip(state.level === 'low' ? 'low' : 'high', Date.parse(state.start_at), Date.parse(state.end_at), `研墨 · “${state.text}”`);
  for (const rest of lockedRests(snapshot)) clip('rest', rest.start, rest.end, `研墨 · 休息“${rest.label}”`);
  if (pending?.rest) clip('rest', Date.parse(pending.rest.start), Date.parse(pending.rest.end), `研墨 · “${pending.text}”（待你选方案）`);
  if (pending?.state) clip(pending.state.level === 'low' ? 'low' : 'high', Date.parse(pending.state.start_at), Date.parse(pending.state.end_at), `研墨 · “${pending.text}”（待你选方案）`);
  const order = { focus: 0, high: 1, low: 2, rest: 3 };
  return out.sort((a, b) => a.start - b.start || order[a.kind] - order[b.kind]);
}
const SEG_NAME = { focus: '专注', high: '临时专注', low: '精力偏低', rest: '休息' };
/** The band inside one day head: shaded intervals across the hours the grid shows. */
export function bandMarkup(focus, snapshot, dayStart, firstHour, lastHour, pending = null, rhythm = null) {
  const top = dayStart + firstHour * HOUR;
  const width = (lastHour - firstHour) * HOUR;
  const segments = daySegments(focus, snapshot, dayStart, pending, rhythm).map(segment => {
    const a = Math.max(segment.start, top);
    const b = Math.min(segment.end, top + width);
    if (b <= a) return '';
    const label = `${SEG_NAME[segment.kind]} ${spanText(segment.start, segment.end)} · 来自${segment.source}`;
    return `<i class="fb-seg fb-${segment.kind}" style="left:${((a - top) / width * 100).toFixed(2)}%;width:${((b - a) / width * 100).toFixed(2)}%" title="${escape(label)}"><span class="sr-only">${escape(label)}</span></i>`;
  }).join('');
  return segments ? `<span class="cal-fb">${segments}</span>` : '<span class="cal-fb is-empty"></span>';
}
/**
 * The same intervals inside a day column, on the week's own (vertical) time axis: a faint wash behind
 * the blocks, a thin rule down its left edge and the state's name at its top. The head strip runs
 * hours left to right while the grid runs them top to bottom; drawing in the column keeps one axis.
 */
export function ribbonMarkup(focus, snapshot, dayStart, firstHour, lastHour, pending = null, rhythm = null) {
  const top = dayStart + firstHour * HOUR;
  const span = (lastHour - firstHour) * HOUR;
  return daySegments(focus, snapshot, dayStart, pending, rhythm).map(segment => {
    const a = Math.max(segment.start, top);
    const b = Math.min(segment.end, top + span);
    if (b <= a) return '';
    const label = `${SEG_NAME[segment.kind]} ${spanText(segment.start, segment.end)} · 来自${segment.source}`;
    return `<i class="fb-rib fb-${segment.kind}" style="top:${((a - top) / span * 100).toFixed(3)}%;height:${((b - a) / span * 100).toFixed(3)}%" title="${escape(label)}" aria-hidden="true"><span>${SEG_NAME[segment.kind]}</span></i>`;
  }).join('');
}
export function bandUsed(focus, snapshot, pending = null, rhythm = null) {
  const hasRhythmFocus = Boolean(rhythm?.focusWindows?.length);
  const hasRhythmLow = Boolean(rhythm?.lowWindows?.length);
  return Boolean(focus.windows.length || (focus.lowWindows || []).length || hasRhythmFocus || hasRhythmLow || focus.states.length || lockedRests(snapshot).length || pending?.rest || pending?.state);
}
export function bandLegend(focus, snapshot, pending = null, rhythm = null) {
  const kinds = new Set(focus.windows.length || rhythm?.focusWindows?.length ? ['focus'] : []);
  if ((focus.lowWindows || []).length || rhythm?.lowWindows?.length) kinds.add('low');
  for (const state of focus.states) kinds.add(state.level === 'low' ? 'low' : 'high');
  if (lockedRests(snapshot).length || pending?.rest) kinds.add('rest');
  if (pending?.state) kinds.add(pending.state.level === 'low' ? 'low' : 'high');
  if (!kinds.size) return '';
  const item = (kind, text) => (kinds.has(kind) ? `<li class="fb-key fb-${kind}"><i aria-hidden="true"></i>${text}</li>` : '');
  const focusText = rhythm?.focusInferred ? '专注 · 已按作息偏好 / 观澜宜静推算' : '专注 · 记住的常用专注时段';
  const lowText = rhythm?.lowInferred && !(focus.lowWindows || []).length && !focus.states.some(s => s.level === 'low') ? '精力偏低 · 午后轻倦参考 / 研墨自述' : '精力偏低 · 已记住的易倦时段';
  return `<ul class="fb-legend" aria-label="专注时段带：每天格子上方的细条">${item('focus', focusText)}${item('high', '临时专注 · 研墨里说的')}${item('low', lowText)}${item('rest', '休息 · 研墨里说的')}<li class="fb-note">自述与记忆的作息区间</li></ul>`;
}
/** 解析画卷 on a phone: today's state, without the band. */
export function todayStateMarkup(focus, snapshot, now, pending = null, rhythm = null) {
  const segments = daySegments(focus, snapshot, dayStartOf(now), pending, rhythm).filter(segment => segment.end > now);
  if (!segments.length) return '';
  const rows = segments.map(segment => `<li class="fb-key fb-${segment.kind}"><i aria-hidden="true"></i><b>${SEG_NAME[segment.kind]} ${spanText(segment.start, segment.end)}</b><span>${escape(segment.source)}</span></li>`).join('');
  return `<section class="cal-side-block fb-today" aria-label="今天的状态与作息"><h3>今天的状态与作息</h3><ul>${rows}</ul></section>`;
}

// ---- The 重排卡 ---------------------------------------------------------------------
const blocksText = list => (list?.length ? list.map(block => `${monthDay(Date.parse(block.start))} ${spanText(Date.parse(block.start), Date.parse(block.end))}`).join('、') : '未排入');
/**
 * state: { loading, draft } | { error, draft } | { preview, chosen, draft, timer } | { applied, label, starter, timer }
 * The card shows only what the user must decide: why, from when to when, the plans' costs, and a start.
 */
export function replanMarkup(state, place = 'board') {
  if (!state) return '';
  const where = ` rp-${place}`;
  if (state.loading) return `<section class="rp-card is-loading${where}" aria-live="polite"><p class="rp-eyebrow">${escape(state.draft ? draftLabel(state.draft) : '')}</p><p>正在按你说的重算这一周…</p></section>`;
  if (state.error) return `<section class="rp-card is-error${where}" role="status"><p>${escape(state.error)}</p><div class="rp-actions"><button type="button" class="text-button" data-rp-dismiss>知道了</button></div></section>`;
  if (state.applied) {
    return `<section class="rp-card is-applied${where}" aria-label="已采用的重排"><p class="rp-done"><b>已采用：</b>${escape(state.label)}<button type="button" class="text-button" data-strategy-undo>撤销</button></p>${state.starter ? starterMarkup(state.starter, state.timer) : ''}</section>`;
  }
  const preview = state.preview;
  if (!preview) return '';
  if (preview.status === 'infeasible') {
    const gaps = (preview.missing_windows || []).map(gap => `<li><b>「${escape(gap.title)}」还差 ${minutesText(gap.shortfall_minutes)}</b><span>${escape(gap.summary || '')}</span></li>`).join('');
    return `<section class="rp-card is-infeasible${where}" aria-labelledby="rpHead-${place}"><header class="rp-head"><p class="rp-eyebrow">${escape(draftLabel(state.draft || {}))}</p><h3 id="rpHead-${place}">照这样，截止前排不下</h3></header>
      <ul class="rp-gaps">${gaps}</ul><p class="rp-note">${escape(preview.decision_reason || '')}</p>
      <div class="rp-actions"><button type="button" class="text-button" data-rp-dismiss>先不改，回去调整</button></div></section>`;
  }
  const plans = preview.candidate_plans || [];
  const chosen = plans.find(plan => plan.plan_id === state.chosen) || plans.find(plan => plan.recommended) || plans[0];
  if (!chosen) return '';
  const changed = chosen.task_changes.filter(change => change.changed);
  const why = changed.map(change => change.move_reason).filter(Boolean);
  const moves = changed.map(change => `<li><span>「${escape(change.title)}」</span><s>${escape(blocksText(change.before))}</s><i aria-hidden="true">→</i><b>${escape(blocksText(change.after))}</b></li>`).join('');
  const options = plans.map(plan => {
    const m = plan.metrics || {};
    return `<li><button type="button" class="rp-plan${plan === chosen ? ' is-chosen' : ''}" data-rp-pick="${escape(plan.plan_id)}" aria-pressed="${plan === chosen}">
      <strong>${escape(plan.name)}${plan.recommended ? '<span class="rp-tag">推荐</span>' : ''}</strong>
      <span class="rp-m"><small>截止余量</small><em>最紧 ${minutesText(m.min_deadline_buffer_minutes ?? 0)}</em></span>
      <span class="rp-m"><small>改动</small><em>${m.moved_minutes ? `挪 ${minutesText(m.moved_minutes)}` : '不改'}</em></span>
      ${plan.tradeoff_vs_recommended ? `<span class="rp-trade">${escape(plan.tradeoff_vs_recommended)}</span>` : ''}
    </button></li>`;
  }).join('');
  return `<section class="rp-card${where}" aria-labelledby="rpHead-${place}">
    <header class="rp-head"><p class="rp-eyebrow">${escape(state.draft ? draftLabel(state.draft) : '计划有变')}</p><h3 id="rpHead-${place}">${changed.length ? `挪 ${changed.length} 件事，截止都赶得上` : '安排不用动'}</h3></header>
    ${why.length ? `<div class="rp-why"><p class="rp-label">为什么改</p>${why.map(line => `<p>${escape(line)}</p>`).join('')}</div>` : ''}
    ${moves ? `<div class="rp-moves"><p class="rp-label">从几点移到几点</p><ul>${moves}</ul></div>` : ''}
    ${plans.length > 1 ? `<ol class="rp-plans" aria-label="备选方案，按先保截止余量、再少改、最后看专注排序">${options}</ol>` : ''}
    ${preview.five_minute_starter ? starterMarkup(preview.five_minute_starter, state.timer) : ''}
    <div class="rp-actions"><button type="button" class="primary-button" data-rp-apply${state.applying ? ' disabled' : ''}>${state.applying ? '正在写回…' : `采用「${escape(chosen.name)}」`}</button><button type="button" class="text-button" data-rp-dismiss>这次不改</button></div>
  </section>`;
}
function starterMarkup(starter, timer) {
  const left = timer ? `${Math.floor(timer / 60)}:${pad(timer % 60)}` : '';
  return `<div class="rp-now"><p class="rp-label">现在五分钟能做什么${starter.resting ? `<span>（你在休息${starter.resting_until ? `，到 ${hm(Date.parse(starter.resting_until))}` : ''}，想歇就歇）</span>` : ''}</p><p class="rp-step">${escape(starter.action)}</p>
    <button type="button" class="rp-start${timer ? ' is-running' : ''}" data-rp-start>${timer ? `还剩 ${left} · 结束` : '开始 5 分钟'}</button></div>`;
}
