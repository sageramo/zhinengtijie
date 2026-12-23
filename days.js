/**
 * 倒数日（v4.4）：两头都数，没到的数还有几天，过去的数已经多少天。考试自动进来，别的自己记。纯函数与 HTML 片段，不碰 DOM 与存储。
 * 条目存在 xieyi.days 里随云端走：{ id, title, date:'YYYY-MM-DD', repeat:'none'|'year', lunar }。
 * date 永远是公历那一天；lunar 为真时，每年取与那天农历同月同日的一天。
 */
import { DAY, HOUR, beijingDay, dayStart } from './life-core.js';
import { lunarDate } from './almanac.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const at = ymd => Date.parse(`${ymd}T00:00:00+08:00`);
const real = ymd => DATE.test(ymd || '') && Number.isFinite(at(ymd)) && beijingDay(at(ymd)) === ymd;
const pad = value => String(value).padStart(2, '0');
const newId = () => `dy-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const WEEK = '日一二三四五六';
export const DAYS_LIMIT = 60;

export function normalizeDays(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.filter(item => item && typeof item.title === 'string' && item.title.trim() && real(item.date)).slice(-DAYS_LIMIT)
    .map(item => ({ id: String(item.id || newId()), title: item.title.trim().slice(0, 40), date: item.date, repeat: item.repeat === 'year' ? 'year' : 'none', lunar: item.repeat === 'year' && Boolean(item.lunar) }));
}
export function saveDay(state, { id = '', title, date, repeat = 'none', lunar = false }) {
  const [item] = normalizeDays([{ id: id || newId(), title, date, repeat, lunar }]);
  if (!item) throw new Error(String(title || '').trim() ? '这个日子不对，请重新选。' : '先写下这是什么日子。');
  const days = normalizeDays(state.days);
  if (!days.some(day => day.id === item.id) && days.length >= DAYS_LIMIT) throw new Error(`最多记 ${DAYS_LIMIT} 个日子，先删掉几个。`);
  return { ...state, days: days.some(day => day.id === item.id) ? days.map(day => (day.id === item.id ? item : day)) : [...days, item] };
}
export const removeDay = (state, id) => ({ ...state, days: normalizeDays(state.days).filter(day => day.id !== id) });

// ---- 哪一天、还有几天 --------------------------------------------------------------------------------------
const lunarMemo = new Map();
const lunarOf = ms => { const key = beijingDay(ms); if (!lunarMemo.has(key)) { if (lunarMemo.size > 4000) lunarMemo.clear(); lunarMemo.set(key, lunarDate(ms)); } return lunarMemo.get(key); };
/** 农历同月同日。那年那个月没有三十，就落在月末廿九；闰月生的按平月过。 */
function sameLunar(ms, origin) {
  const want = lunarOf(origin).replace(/^闰/, ''); const here = lunarOf(ms);
  if (!want || !here) return false;
  if (here === want) return true;
  return want.endsWith('三十') && here === want.replace('三十', '廿九') && lunarOf(ms + DAY).endsWith('初一');
}
/** 公历二月二十九，平年落在二月二十八。 */
function solarIn(year, origin) {
  const [, month, day] = beijingDay(origin).split('-');
  const ymd = `${year}-${month}-${day}`;
  return at(real(ymd) ? ymd : `${year}-02-28`);
}
/** 每年一次的，取今天起的下一次；years 是到那天满几年。只有一次的，过了就是负数。 */
export function whenOf(item, now) {
  const today = dayStart(now); const origin = at(item.date);
  if (item.repeat !== 'year' || origin >= today) return { ms: origin, left: Math.round((origin - today) / DAY), years: 0 };
  if (item.lunar) {
    for (let ms = today; ms < today + 400 * DAY; ms += DAY) if (sameLunar(ms, origin)) return { ms, left: Math.round((ms - today) / DAY), years: Math.round((ms - origin) / (365.2425 * DAY)) };
  }
  const year = Number(beijingDay(today).slice(0, 4)); const born = Number(item.date.slice(0, 4));
  const ms = solarIn(year, origin) >= today ? solarIn(year, origin) : solarIn(year + 1, origin);
  return { ms, left: Math.round((ms - today) / DAY), years: Number(beijingDay(ms).slice(0, 4)) - born };
}
/** 日历上某一天是不是记过的日子；是就给它的名字。 */
export function daysOn(days, ms) {
  const day = dayStart(ms);
  return days.filter(item => {
    const origin = at(item.date);
    if (day === origin) return true;
    if (item.repeat !== 'year' || day < origin) return false;
    return item.lunar ? sameLunar(day, origin) : solarIn(Number(beijingDay(day).slice(0, 4)), origin) === day;
  });
}
/** 自己记的、名帖上的生日、惦记的人的生日，都归成一张单子。 */
export function dayList({ days = [], card = null, people = [] }) {
  const own = normalizeDays(days);
  if (card?.birthday) own.push({ id: 'self', title: '我的生日', date: card.birthday, repeat: 'year', lunar: Boolean(card.lunar), self: true });
  for (const person of people) if (person.birthdayIn !== null && person.birthdayIn <= 30) own.push({ id: `person-${person.id}`, title: `${person.name}的生日`, date: '', person: true, left: person.birthdayIn });
  return own;
}
/**
 * 两头都数：没到的归「还有」，过去的归「已经」。每年一次的旧日子（在一起、开始练琴）两样都要：
 * 平时在「已经」里数总天数、带一句离下个周年几天；周年快到了（一个月内）也在「还有」里露面。生日只往下一次数。
 */
export function countdown({ exams = [], list = [], now }) {
  const today = dayStart(now); const ahead = []; const past = [];
  for (const item of list) {
    if (item.person) { ahead.push({ ...item, ms: today + item.left * DAY, years: 0 }); continue; }
    const next = whenOf(item, now); const origin = at(item.date); const since = Math.round((today - origin) / DAY);
    if (since > 0 && !/生日/.test(item.title)) past.push({ ...item, ms: origin, left: -since, years: 0, next: item.repeat === 'year' ? next : null });
    if (next.left >= 0 && (since <= 0 || /生日/.test(item.title) || next.left <= 30)) ahead.push({ ...item, ...next });
  }
  for (const exam of exams) if (!exam.over) ahead.push({ id: exam.id, title: exam.name, exam: true, ms: exam.start, left: exam.daysLeft, on: exam.on, location: exam.location });
  return {
    ahead: ahead.sort((a, b) => a.left - b.left || Number(Boolean(b.exam)) - Number(Boolean(a.exam)) || a.ms - b.ms),
    past: past.sort((a, b) => b.left - a.left),
  };
}

// ---- 一句话记一个日子 -------------------------------------------------------------------------------------
const NUM = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
const count = word => { if (/^\d+$/.test(word)) return Number(word); if (word.length === 1) return NUM[word] || 0; const [a, b] = word.split('十'); return (NUM[a] || 1) * 10 + (NUM[b] || 0); };
/** 从话里取出一个日子，返回 { date, rest }。只写了月日的，往后数就取下一个，past 为真时取刚过去的那个。 */
export function readDate(text, now = Date.now(), { past = false } = {}) {
  const today = dayStart(now); const year = Number(beijingDay(now).slice(0, 4));
  const take = (match, ymd) => (real(ymd) ? { date: ymd, rest: (text.slice(0, match.index) + text.slice(match.index + match[0].length)).trim() } : null);
  let m = text.match(/(\d{4})\s*[-年/.]\s*(\d{1,2})\s*[-月/.]\s*(\d{1,2})\s*[日号]?/);
  if (m) return take(m, `${m[1]}-${pad(m[2])}-${pad(m[3])}`);
  m = text.match(/(明年|今年|去年)?\s*(\d{1,2}|[一二三四五六七八九十]{1,2})\s*月\s*(\d{1,2}|[一二三四五六七八九十]{1,3})\s*[日号]?/) || text.match(/()(?<!\d)(\d{1,2})[./](\d{1,2})(?!\d)/);
  if (m) {
    const tail = `${pad(count(m[2]))}-${pad(count(m[3]))}`; const base = year + ({ 明年: 1, 去年: -1 }[m[1]] || 0);
    const passed = at(`${base}-${tail}`) < today;
    return take(m, m[1] || !real(`${base}-${tail}`) || passed === past ? `${base}-${tail}` : `${past ? base - 1 : base + 1}-${tail}`);
  }
  m = text.match(/(\d{1,4}|[一二两三四五六七八九十]{1,3})\s*天(之?后|以后|之?前|以前)/);
  if (m) return take(m, beijingDay(today + count(m[1]) * (/前/.test(m[2]) ? -DAY : DAY)));
  m = text.match(/大后天|后天|明天|今天|昨天|前天/);
  if (m) return take(m, beijingDay(today + { 明天: 1, 后天: 2, 大后天: 3, 今天: 0, 昨天: -1, 前天: -2 }[m[0]] * DAY));
  return null;
}
/** 「农历八月十五」落到往后最近的那一天公历。 */
function readLunar(text, now) {
  const m = text.match(/(正|十一|十二|冬|腊|[一二三四五六七八九十])月\s*(初[一二三四五六七八九十]|十[一二三四五六七八九]?|二十[一二三四五六七八九]?|廿[一二三四五六七八九]|三十)/); if (!m) return null;
  const month = { 一: '正', 十一: '冬', 十二: '腊' }[m[1]] || m[1]; const day = m[2] === '十' ? '初十' : m[2].replace(/^二十(?=.)/, '廿');
  for (let ms = dayStart(now); ms < dayStart(now) + 400 * DAY; ms += DAY) if (lunarOf(ms) === `${month}月${day}`) return { date: beijingDay(ms), rest: text.replace(m[0], ' ') };
  return null;
}
/** 「倒数 六级出分 2月27日」「记个倒数日：毕业典礼 2028年6月20日」「每年 3月5日 是妈妈生日，倒数」。「去年9月1日开始练琴，数日子」往上数。不提倒数、数日子就不抢。 */
export function parseCountdown(text, now = Date.now()) {
  const raw = String(text || '').trim();
  if (!raw || raw.length > 60 || !/倒数|倒计时|纪念日|正数|数日子|数着/.test(raw) || /[?？\n]|多少|几天|哪天/.test(raw)) return null;
  const yearly = /每年|生日|纪念日|周年/.test(raw); const lunar = yearly && /农历|阴历/.test(raw);
  const found = lunar ? readLunar(raw, now) : readDate(raw, now, { past: /已经|开始|以来|正数|过去|纪念日|周年/.test(raw) }); if (!found) return null;
  const title = found.rest.replace(/(?:帮我|给我)?(?:记|加|设|添)?(?:一个|一下|个|下)?(?:倒数日|倒计时|倒数|正数|数日子|数着天?数?)(?:到)?/g, ' ').replace(/每年|农历|阴历|公历/g, ' ').replace(/^[\s:：，,。、是的到]+|[\s:：，,。、是的到]+$/g, '').replace(/\s{2,}/g, ' ').trim();
  if (!title) return null;
  return { kind: 'countdown', title: title.slice(0, 40), date: found.date, repeat: yearly ? 'year' : 'none', lunar };
}

// ---- 画面 ------------------------------------------------------------------------------------------------
export const cnDay = (ms, now = ms) => { const d = new Date(ms + 8 * HOUR); const year = d.getUTCFullYear(); return `${year === new Date(now + 8 * HOUR).getUTCFullYear() ? '' : `${year}年`}${d.getUTCMonth() + 1}月${d.getUTCDate()}日 周${WEEK[d.getUTCDay()]}`; };
const ORD = ['', '一', '两', '三', '四', '五', '六', '七', '八', '九', '十'];
const clock = ms => new Date(ms + 8 * HOUR).toISOString().slice(11, 16);
export const leftText = item => (item.on ? '正在考' : item.left === 0 ? '今天' : item.left === 1 ? '明天' : item.left < 0 ? `${-item.left}` : `${item.left}`);
const about = (item, now) => [
  `${cnDay(item.ms, now)}${item.exam ? ` ${clock(item.ms)}` : ''}`,
  item.exam ? item.location : '',
  item.lunar ? `农历${lunarOf(item.ms)}` : '',
  item.years > 0 ? (/生日/.test(item.title) ? `满 ${item.years} 岁` : `${ORD[item.years] || ` ${item.years} `}周年`) : '',
].filter(Boolean).join(' · ');
const NEAR = 3;
/** 往上数的那一行小字：从哪天起；每年一次的再说离几周年还有几天。 */
const sinceText = (item, now) => [`从${cnDay(item.ms, now).replace(/ 周.$/, '')}起`, item.next && item.next.years > 0 ? (item.next.left === 0 ? `今天满${ORD[item.next.years] || ` ${item.next.years} `}年` : `离${ORD[item.next.years] || ` ${item.next.years} `}周年还有 ${item.next.left} 天`) : ''].filter(Boolean).join(' · ');
/** 今朝的画里只占一行：最近的一个，加上往上数的一个。考前三天那句话已经在说考试，这里就不重复。 */
export function daysLine({ ahead = [], past = [] }) {
  const next = ahead.find(item => item.left > 0 && !(item.exam && item.left <= NEAR)); const since = past[0];
  const bits = [next && `离${esc(next.title)}还有 <b>${next.left}</b> 天`, since && `${esc(since.title)}已经 <b>${-since.left}</b> 天`].filter(Boolean);
  return `<p class="td-days"><button type="button" data-days-open aria-haspopup="dialog">${bits.length ? bits.map(bit => `<span>${bit}</span>`).join('') : '<span>记一个倒数日</span>'}</button></p>`;
}
/** 小窗里的两根绳，一天一结：还没到的，三天之内转朱；过去的，数已经多少天。自己记的点一下就能改。 */
function rope(list, name, cls, { now, on }) {
  if (!list.length) return '';
  const cell = item => {
    const gone = item.left < 0; const word = leftText(item); const worded = !gone && /[^\d]/.test(word);
    const inner = `<b class="${worded ? 'is-word' : ''}">${word}${worded ? '' : '<small>天</small>'}</b><strong>${esc(item.title)}</strong><small>${esc(gone ? sinceText(item, now) : about(item, now))}</small>`;
    const own = !item.exam && !item.person && !item.self;
    return `<li class="${!gone && item.left <= NEAR ? 'is-near' : ''}${item.id === on ? ' is-on' : ''}">${own ? `<button type="button" data-days-edit="${esc(item.id)}" aria-label="${gone ? '已经' : '还有'} ${esc(word)}${worded ? '' : ' 天'}：${esc(item.title)}，点开可以改">${inner}</button>` : `<div>${inner}</div>`}</li>`;
  };
  return `<section class="dc-row ${cls}"><h3>${name}</h3><ol class="dc-rope">${list.map(cell).join('')}</ol></section>`;
}
/** 倒数日的小窗：上面两根绳，下面一张表单。 */
export function daysModal({ list = [], exams = [], editing = null, now, error = '' }) {
  const { ahead, past } = countdown({ exams, list, now }); const on = editing || { id: '', title: '', date: '', repeat: 'none', lunar: false };
  return `<div class="wy-veil" data-days-close></div>
  <div class="wy-modal dc-modal" role="dialog" aria-modal="true" aria-labelledby="dcTitle">
    <header><strong id="dcTitle">倒数日</strong><button type="button" class="xy-del" data-days-close aria-label="关上">×</button></header>
    ${ahead.length || past.length ? `<div class="dc-ropes">${rope(ahead, '还有', 'is-ahead', { now, on: on.id })}${rope(past, '已经', 'is-past', { now, on: on.id })}</div>` : ''}
    <form data-days-form><h3>${on.id ? '改这个日子' : '记一个日子'}</h3><input type="hidden" name="id" value="${esc(on.id)}">
      <label class="dc-name">是什么日子<input name="title" type="text" maxlength="40" required autocomplete="off" value="${esc(on.title)}" placeholder="如：六级出分、开始练琴、妈妈生日"></label>
      <label>哪一天<input name="date" type="date" required value="${esc(on.date)}" min="1920-01-01" max="2099-12-31"></label>
      <div class="dc-ticks"><label><input type="checkbox" name="repeat"${on.repeat === 'year' ? ' checked' : ''}>每年都有</label><label class="dc-lunar"><input type="checkbox" name="lunar"${on.lunar ? ' checked' : ''}>按农历过</label></div>
      ${error ? `<p class="dc-error" role="alert">${esc(error)}</p>` : ''}
      <div class="dc-foot"><button type="submit" class="primary-button">${on.id ? '改好了' : '记下'}</button>${on.id ? `<button type="button" class="text-button" data-days-new>另记一个</button><button type="button" class="text-button is-del" data-days-del="${esc(on.id)}">删掉</button>` : '<span>选过去的日子，就数已经多少天。考试会自己进来，不用记。</span>'}</div></form>
  </div>`;
}

/** 小窗的控制器。host: { list(), exams(), xieyi(), commitXieyi(next), tell(text, type, action) } */
export function createDaysPanel(host, doc = document) {
  let open = false; let editing = null; let error = ''; let from = null;
  const layer = doc.createElement('div'); layer.id = 'daysLayer'; doc.body.append(layer);
  const draw = () => { layer.innerHTML = open ? daysModal({ list: host.list(), exams: host.exams(), editing, now: Date.now(), error }) : ''; };
  const show = (id = '') => { if (!open) from = doc.activeElement; open = true; error = ''; editing = normalizeDays(host.xieyi().days).find(item => item.id === id) || null; draw(); if (editing || !layer.querySelector('.dc-ropes')) layer.querySelector('[name="title"]')?.focus(); else layer.querySelector('.xy-del')?.focus(); };
  const close = () => { if (!open) return; open = false; draw(); if (from?.isConnected) from.focus?.({ preventScroll: true }); };
  doc.addEventListener('click', event => {
    if (event.target.closest('[data-days-open]')) { show(); return; }
    const edit = event.target.closest('[data-days-edit]'); if (edit) { show(edit.dataset.daysEdit); return; }
    if (!layer.contains(event.target)) return;
    if (event.target.closest('[data-days-close]')) { close(); return; }
    if (event.target.closest('[data-days-new]')) { show(); return; }
    const del = event.target.closest('[data-days-del]'); if (!del) return;
    const gone = normalizeDays(host.xieyi().days).find(item => item.id === del.dataset.daysDel); if (!gone) return;
    host.commitXieyi(removeDay(host.xieyi(), gone.id)); if (editing?.id === gone.id) editing = null; draw();
    host.tell(`删掉了「${gone.title}」。`, '', { label: '放回来', run() { host.commitXieyi(saveDay(host.xieyi(), gone)); if (open) draw(); } });
  });
  layer.addEventListener('submit', event => {
    const form = event.target.closest('[data-days-form]'); if (!form) return; event.preventDefault();
    const { id, title, date, repeat, lunar } = form.elements;
    const draft = { id: id.value, title: title.value, date: date.value, repeat: repeat.checked ? 'year' : 'none', lunar: repeat.checked && lunar.checked };
    try { host.commitXieyi(saveDay(host.xieyi(), draft)); editing = null; error = ''; draw(); layer.querySelector('.wy-modal').scrollTop = 0; }
    catch (reason) { error = reason.message; editing = draft; draw(); }
  });
  doc.addEventListener('keydown', event => { if (open && event.key === 'Escape') { event.preventDefault(); close(); } });
  return { show, close, isOpen: () => open };
}
