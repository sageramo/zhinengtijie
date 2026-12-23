/** 今日长卷的页面标记（v4）。只负责把数据写成 HTML，不碰状态；事件在 life-panel.js。 */
import { DAY, HOUR, MINUTE, beijingClock, beijingHour, dayStart, minutesText, moneyText, officeOf } from './life-core.js';
import { entryText } from './life-parse.js';
import { FIELDS, gist } from './wendao.js';
import { clockOf } from './day-plan.js';
import { FROM, TO, hourToX } from './life-scene.js';
import { isExam } from './exams.js';

export const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const CN = '〇一二三四五六七八九';
export const cnNumber = n => (n < 10 ? CN[n] : n === 10 ? '十' : n < 20 ? `十${CN[n - 10]}` : `${CN[Math.floor(n / 10)]}十${n % 10 ? CN[n % 10] : ''}`);
export const cnDate = ms => { const d = new Date(ms + 8 * HOUR); return `${cnNumber(d.getUTCMonth() + 1)}月${cnNumber(d.getUTCDate())}日`; };
export const weekdayText = ms => `周${'日一二三四五六'[new Date(ms + 8 * HOUR).getUTCDay()]}`;
const arrow = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
/** 墨池：研墨在每一处的入口都是这一枚（index.html 里右下角与底栏用的是同一幅）。 */
export const INK_POOL = '<svg class="ink-pool" viewBox="0 0 40 40" width="38" height="38" aria-hidden="true"><path class="ink-pool-stain" d="M20 2.6c5.6.4 9.3 2 12.6 5.5 3.3 3.6 5 7.5 4.7 12.3-.3 5.2-2 9.1-5.6 12.4-3.5 3.1-7.3 4.8-12 4.6-5.2-.2-9-1.9-12.2-5.5C4.3 28.3 2.7 24.6 2.8 19.8c.1-5 1.9-8.8 5.3-12C11.5 4.4 15.2 2.3 20 2.6z"/><path class="ink-pool-swirl" d="M13.5 21.5c.6-5 6-8.3 10.7-5.9 4.1 2.1 3.9 8.2-.3 9.7-3.5 1.2-6.8-2-5.2-5 1-1.9 3.7-1.8 4.3 0" fill="none" stroke-linecap="round"/></svg>';
export const seal = (office, className = '') => `<i class="lf-seal ${className}" style="--c:${office.color}" aria-hidden="true">${office.char}</i>`;

/** 页面骨架只画一次：画布不能随数据重建。 */
export const todayShell = () => `
  <section class="td-scene" aria-labelledby="todayTitle">
    <div class="td-stage">
      <div class="td-still" aria-hidden="true"></div>
      <canvas class="td-canvas" id="todayCanvas" aria-hidden="true"></canvas>
      <canvas class="td-cranes" id="todayCranes" aria-hidden="true"></canvas>
      <div class="td-pins" id="todayPins"></div>
    </div>
    <header class="td-head" id="todayHead"></header>
    <div class="td-legend" id="todayLegend"></div>
    <div class="td-opening" id="todayOpening" hidden></div>
  </section>
  <div class="td-paper">
    <form class="td-say" id="todaySay" autocomplete="off">
      <label class="sr-only" for="todaySayInput">说给研墨：记一笔、排一件事，或者问一句</label>
      <button type="button" class="td-say-pool" data-ink-open aria-controls="inkPanel" aria-expanded="false" title="打开研墨：贴通知、识截图、接着聊" aria-label="打开研墨">${INK_POOL}</button>
      <input id="todaySayInput" name="line" maxlength="400" enterkeyhint="send" placeholder="说一句">
      <button type="submit" class="lf-primary">落笔</button>
    </form>
    <div class="td-said" id="todaySaid" role="status" aria-live="polite"></div>
    <div id="todayBody"></div>
  </div>`;

export function headMarkup({ now, lunar, term, nine, sky, skyWord, line, city, voice = null }) {
  const sub = [lunar && `农历${lunar}`, term && (term.isToday ? '' : `${term.name}后第 ${term.since} 天`), nine].filter(Boolean).join(' · ');
  const weather = sky ? `<span class="td-temp">${Math.round(sky.now.temp)}°</span><span><b>${esc(skyWord)}</b>${sky.text ? `<small>${esc(sky.text)}</small>` : ''}</span>` : `<span><b>${city ? '天气暂时取不到' : '选个城市，画里就有天气'}</b></span>`;
  return `<div class="td-date"><h1 id="todayTitle"><span>${term?.isToday ? `<em>${term.name}</em>` : ''}${cnDate(now)}</span><small>${weekdayText(now)}</small></h1>${sub ? `<p>${esc(sub)}</p>` : ''}${voice ? `<p class="td-voice"><i aria-hidden="true">${esc(voice.seal)}</i><span><b>${esc(voice.text)}</b>${voice.more ? `<small>${esc(voice.more)}</small>` : ''}</span></p>` : ''}<p class="td-line">${esc(line)}</p></div>
    <button type="button" class="td-sky" data-td="city" aria-label="${city ? `${esc(city.name)}的天气，点按换城市` : '选择城市'}">${weather}${city ? `<small class="td-city">${esc(city.name)}</small>` : ''}</button>`;
}

const PIN = { routine: '课', temporary: '急', appointment: '约', work: '作', deadline: '交', start: '始' };
const pinOf = item => (item.type !== 'deadline' && isExam(item.title) ? '考' : PIN[item.type]);
const PIN_NAME = { routine: '例行', temporary: '突发', appointment: '约定', work: '落笔', deadline: '截止', start: '开始' };
/** 题签挂在时间轴上；靠得太近的错开高度，超过十二枚只留最近的。 */
export function pinsMarkup({ items, now, day, toLeft, curve, ridge, narrow = false }) {
  const shown = items.filter(item => item.start >= day + FROM * HOUR && item.start < day + DAY).slice(0, 12);
  const levels = [];
  const pins = shown.map(item => {
    const x = hourToX((item.start - day) / HOUR); const left = toLeft(x);
    let level = 0; while (levels[level] !== undefined && left - levels[level] < (narrow ? 9 : 3.2)) level += 1; levels[level] = left;
    const width = item.end > item.start ? toLeft(hourToX((Math.min(item.end, day + DAY) - day) / HOUR)) - left : 0;
    const state = item.end <= now && item.type !== 'deadline' ? 'past' : item.start <= now && item.end > now ? 'now' : 'next';
    return `<a class="td-pin is-${item.type}${pinOf(item) === '考' ? ' is-exam' : ''} is-${state}" href="#/calendar" style="--x:${left.toFixed(2)}%;--w:${Math.max(0, width).toFixed(2)}%;--l:${Math.min(level, 3)}" title="${esc(`${beijingClock(item.start)} ${item.title}`)}"><i aria-hidden="true"></i><span><b>${esc(item.title.length > 9 ? `${item.title.slice(0, 8)}…` : item.title)}</b><small>${beijingClock(item.start)}</small></span><span class="sr-only">${PIN_NAME[item.type]}</span></a>`;
  }).join('');
  const hours = []; for (let hour = 6; hour <= TO; hour += narrow ? 2 : 3) hours.push(`<i style="--x:${toLeft(hourToX(hour)).toFixed(2)}%">${hour}</i>`);
  const here = beijingHour(now);
  const boat = here >= FROM ? `<div class="td-boat" style="--x:${toLeft(hourToX(here)).toFixed(2)}%"><svg viewBox="0 0 64 34" width="54" height="29" aria-hidden="true"><path d="M3 20c9 7 47 8 58-1-3 7-9 11-14 11H16c-6 0-11-4-13-10z" fill="currentColor"/><path d="M20 20c1-8 5-11 12-11s11 3 13 11z" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="M24 19c1-5 3-7 8-7s7 2 9 7" fill="none" stroke="currentColor" stroke-width="1.1"/><path d="M50 19V8" stroke="currentColor" stroke-width="1.6"/><circle cx="50" cy="6.4" r="2" fill="currentColor"/></svg><span>此刻 ${beijingClock(now)}</span></div>` : '';
  const note = (point, word, className) => /* 峰刻在山壁上，谷写在山凹上方 */ { const x = hourToX(point.hour); return `<span class="td-note ${className}${point.hour <= beijingHour(now) ? ' is-inked' : ''}" style="--x:${toLeft(x).toFixed(2)}%;--y:${(ridge(x) * 100).toFixed(1)}%">${word}<small>${clockOf(point.hour)}</small></span>`; };
  const notes = curve ? `${note(curve.peak, '神清', 'is-peak')}${curve.dip && Math.abs(curve.dip.hour - curve.peak.hour) > 1.5 ? note(curve.dip, '易困', 'is-dip') : ''}` : '';
  return `<div class="td-hours" aria-hidden="true">${hours.join('')}</div>${notes}${pins}${boat}`;
}
export const legendMarkup = ({ curve, done }) => `<details><summary>这幅画怎么看</summary><div><p><b>青山</b>的山脊是你今天的精神起伏，高低只和今天的自己比；${esc(curve.basis)}。走过的时刻设了色，还没到的是墨稿。</p><p>山脊上的<b>雾</b>越宽，这条估计越没把握；记几夜睡眠、报几次精神，雾就散了。</p><p><b>鹤</b>是今天做完的事，现在 ${done} 只。天色、日月和雨雪跟窗外同步。</p></div></details>`;

const KIND_GLYPH = { busy: '正在', soon: '马上', free: '此刻', night: '夜' };
function nowMarkup(card, { hasWindow }) {
  const task = card.kind === 'free' && card.task;
  const actions = [
    card.kind === 'free' || card.item?.type === 'work' ? `<button type="button" class="lf-primary" data-td="focus">${task ? '现在就做' : '开始专注'}</button>` : '',
    task ? `<button type="button" class="lf-quiet" data-td="done" data-id="${esc(task.id)}">已经做完了</button>` : '',
    card.kind === 'night' ? '<button type="button" class="lf-primary" data-td="scroll-log">收卷，记一笔</button>' : '',
  ].join('');
  return `<section class="td-now is-${card.kind}" aria-labelledby="tdNowTitle"><p class="td-now-kind">${KIND_GLYPH[card.kind]}</p><h2 id="tdNowTitle">${esc(card.title)}</h2><p class="td-now-line">${esc(card.line)}</p>${task ? `<p class="td-now-task"><span>可以推进</span><b>${esc(task.title)}</b><small>${esc(dueText(task))}</small></p>` : ''}${actions ? `<div class="lf-actions">${actions}</div>` : ''}${hasWindow ? '' : '<p class="lf-hint">还没定每天几点开始、几点收工，空闲先不替你算。<button type="button" class="lf-link" data-td="window">平日 8 点、周末 9 点到 23 点，先这么算</button></p>'}</section>`;
}
export function dueText(task, now = Date.now()) {
  const due = task.due ?? Date.parse(task.deadline_at || ''); if (!Number.isFinite(due)) return '没定截止';
  const days = Math.round((dayStart(due) - dayStart(now)) / DAY); const when = days === 0 ? '今天' : days === 1 ? '明天' : days === 2 ? '后天' : days < 0 ? `${-days} 天前` : days < 7 ? weekdayText(due) : cnDate(due).replace(/日$/, '日');
  return due < now ? `${days === 0 ? '今天' : when} ${beijingClock(due)} 已过` : `${when} ${beijingClock(due)} 前${task.estimate_minutes ? `，约 ${minutesText(task.estimate_minutes)}` : ''}`;
}
function planMarkup({ items, loose, deadlines, later = [], now, offline }) {
  const rows = items.map(item => {
    const past = item.end <= now && item.type !== 'deadline'; const on = item.start <= now && item.end > now;
    return `<li class="is-${item.type}${pinOf(item) === '考' ? ' is-exam' : ''}${past ? ' is-past' : ''}${on ? ' is-on' : ''}"><time>${beijingClock(item.start)}${item.end > item.start ? `<small>${beijingClock(item.end)}</small>` : ''}</time><i class="td-dot" aria-hidden="true">${pinOf(item)}</i><span><b>${esc(item.title)}</b>${item.location ? `<small>${esc(item.location)}</small>` : ''}</span></li>`;
  }).join('');
  const check = task => `<li><button type="button" class="td-check" data-td="done" data-id="${esc(task.id)}" aria-label="完成：${esc(task.title)}"><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button><span><b>${esc(task.title)}</b><small class="${(task.due ?? Infinity) < now ? 'is-late' : ''}">${task.due > now + 7 * DAY ? `还有 ${Math.round((dayStart(task.due) - dayStart(now)) / DAY)} 天，` : ''}${esc(task.deadline_at && task.due !== undefined ? dueText(task, now) : '今天，几点都行')}</small></span></li>`;
  const todo = [...loose, ...deadlines.slice(0, 6)];
  return `<section class="td-plan" aria-labelledby="tdPlanTitle"><header><h2 id="tdPlanTitle">今日行程</h2><a class="lf-link" href="#/calendar">看整周${arrow}</a></header>
    ${rows ? `<ol class="td-rows">${rows}</ol>` : '<p class="lf-empty">今天没有定了时间的事。</p>'}${offline ? '<p class="lf-hint">按本机清单列出，计算服务醒来后会补上自动排入的段落。</p>' : ''}
    ${todo.length ? `<h3>要做完的</h3><ul class="td-todo">${todo.map(check).join('')}</ul>${deadlines.length > 6 ? `<a class="lf-link" href="#/items">还有 ${deadlines.length - 6} 件${arrow}</a>` : ''}` : ''}
    ${later.length ? `<h3>再往后</h3><ul class="td-todo">${later.slice(0, 3).map(check).join('')}</ul>${later.length > 3 ? `<a class="lf-link" href="#/items">还有 ${later.length - 3} 件${arrow}</a>` : ''}` : ''}</section>`;
}

const dots = (name, words) => `<div class="lf-dots" role="group" aria-label="${name}">${words.map((word, i) => `<button type="button" data-td="score" data-kind="${name === '心情' ? 'mood' : 'energy'}" data-score="${i + 1}" style="--i:${i}"><i aria-hidden="true"></i><span>${word}</span></button>`).join('')}</div>`;
export const moodDots = () => dots('心情', ['很低', '低', '平', '好', '很好']);
export const energyDots = () => dots('精神', ['困极', '倦', '还行', '清爽', '充沛']);
/** 记一笔：早上问昨夜，晚上收卷，白天问精神与习惯。问过就不再问。 */
function logMarkup({ now, today, habits, slept, wakeGuess }) {
  const hour = beijingHour(now); const has = kind => today.some(record => record.kind === kind);
  const evening = hour >= 20 || hour < 4; const parts = [];
  if (!slept && !(hour < 4)) parts.push(`<form class="td-q" data-td-form="sleep"><h3>昨晚睡得怎么样？</h3><div class="td-sleep"><label>躺下<input type="time" name="from" value="${wakeGuess.from}" required></label><span aria-hidden="true">—</span><label>起床<input type="time" name="to" value="${wakeGuess.to}" required></label><button type="submit" class="lf-quiet">记下</button></div></form>`);
  if (evening) {
    if (!has('mood')) parts.push(`<div class="td-q"><h3>今天心情几分？</h3>${moodDots()}</div>`);
    if (!has('diary')) parts.push('<form class="td-q" data-td-form="diary"><h3><label for="tdDiary">给今天留一句话</label></h3><div class="td-diary"><input id="tdDiary" name="line" maxlength="200" placeholder="比如：雪落在操场上，和室友绕了三圈"><button type="submit" class="lf-quiet">收卷</button></div></form>');
  } else if (!today.some(record => record.kind === 'energy' && now - record.at < 4 * HOUR)) parts.push(`<div class="td-q"><h3>现在精神几分？<small>报几次，山就更准</small></h3>${energyDots()}</div>`);
  if (habits.length) parts.push(`<div class="td-q"><h3>今天的习惯</h3><ul class="td-habits">${habits.map(habit => `<li><button type="button" data-td="habit" data-id="${esc(habit.id)}" aria-pressed="${habit.done}" style="--s:${habit.strength.toFixed(3)}"><i aria-hidden="true"></i><span>${esc(habit.name)}</span><small>本周 ${habit.thisWeek}/${habit.perWeek}</small></button></li>`).join('')}</ul></div>`);
  const said = today.filter(record => record.kind !== 'habit').slice(0, 10);
  if (said.length) parts.push(`<div class="td-q td-today"><h3>今天记下的</h3><ul>${said.map(record => `<li>${seal(officeOf({ expense: 'cai', income: 'cai', sleep: 'shen', move: 'shen', energy: 'shen', mood: 'xin', diary: 'xin', contact: 'qin', read: 'zhi' }[record.kind]) || officeOf('zhi'), 'is-small')}<span>${esc(entryText(record))}</span><button type="button" class="lf-x" data-td="drop" data-id="${esc(record.id)}" aria-label="删去：${esc(entryText(record))}">×</button></li>`).join('')}</ul></div>`);
  if (!parts.length) parts.push('<p class="lf-empty">今天该记的都记了。</p>');
  return `<section class="td-log" id="tdLog" aria-labelledby="tdLogTitle"><header><h2 id="tdLogTitle">${evening ? '收卷' : hour < 11 ? '开卷' : '记一笔'}</h2></header>${parts.join('')}</section>`;
}
/** 六司一瞥：月洞窗里是各司的画，窗沿那圈墨是从容度；未知就空着圈。 */
export function officesMarkup(states, { art = './assets/life/' } = {}) {
  return `<section class="td-offices" aria-labelledby="tdOfficesTitle"><header><h2 id="tdOfficesTitle">六司</h2><a class="lf-link" href="#/council">去议事${arrow}</a></header><ul>${states.map(state => `<li><button type="button" data-td="office" data-id="${state.id}" style="--c:${state.color}"><span class="lf-moon" style="--p:${state.score === null ? 0 : Math.round(state.score * 100)}"><img src="${art}office-${state.art}.webp" alt="" width="112" height="112" loading="lazy" decoding="async"></span><span class="td-office-text"><b>${state.name}<small>${esc(state.gloss)}</small></b><span>${esc(state.headline)}</span></span></button></li>`).join('')}</ul></section>`;
}
export function wendaoMarkup({ papers, topics, state, open = 0 }) {
  const head = '<header><h2 id="tdWendaoTitle">问道</h2><button type="button" class="lf-link" data-td="topics">换方向</button></header>';
  if (!topics.length) return `<section class="td-wendao" aria-labelledby="tdWendaoTitle"><header><h2 id="tdWendaoTitle">问道</h2></header><p class="td-wendao-lead">每天从 arXiv 的新文章里替你挑一篇。先说说你关心哪些方向，挑选只在这台设备上算。</p>${topicsMarkup(topics)}</section>`;
  if (state === 'choosing') return `<section class="td-wendao" aria-labelledby="tdWendaoTitle">${head}${topicsMarkup(topics)}</section>`;
  const paper = papers[open] || papers[0];
  if (!paper) return `<section class="td-wendao" aria-labelledby="tdWendaoTitle">${head}<p class="lf-empty">${['loading', 'idle'].includes(state) ? '正在取今天的新文章…' : state === 'offline' ? '现在取不到新文章，稍后会再试。' : '今天这几栏里没有新的可推荐。'}</p>${state === 'offline' ? '<button type="button" class="lf-quiet" data-td="papers-retry">再试一次</button>' : ''}</section>`;
  return `<section class="td-wendao" aria-labelledby="tdWendaoTitle">${head}<article><p class="td-why">${paper.why.length ? `因为你关心 ${paper.why.map(word => `<i>${esc(word)}</i>`).join(' ')}` : '这几栏里最新的'}</p><h3 lang="en"><a href="${esc(paper.url)}" target="_blank" rel="noopener noreferrer">${esc(paper.title)}</a></h3><p class="td-authors">${esc(paper.authors.slice(0, 3).join('、'))}${paper.author_count > 3 ? ` 等 ${paper.author_count} 人` : ''} · ${esc(paper.primary)} · ${esc(String(paper.published).slice(0, 10))}${paper.comment ? ` · ${esc(paper.comment)}` : ''}</p><p class="td-gist" lang="en">${esc(gist(paper.summary))}</p><div class="lf-actions"><button type="button" class="lf-primary" data-td="paper" data-verdict="read" data-id="${esc(paper.id)}">读了</button><button type="button" class="lf-quiet" data-td="paper" data-verdict="later" data-id="${esc(paper.id)}">留着读</button><button type="button" class="lf-quiet" data-td="paper" data-verdict="skip" data-id="${esc(paper.id)}">不感兴趣</button></div></article>${papers.length > 1 ? `<ul class="td-more" lang="en">${papers.map((other, i) => (i === papers.indexOf(paper) ? '' : `<li><button type="button" data-td="paper-open" data-i="${i}">${esc(other.title)}</button></li>`)).join('')}</ul>` : ''}</section>`;
}
export const topicsMarkup = topics => `<form class="td-topics" data-td-form="topics"><div class="lf-chips">${FIELDS.map(field => `<label><input type="checkbox" name="field" value="${field.id}"${topics.includes(field.id) ? ' checked' : ''}><span>${field.name}</span></label>`).join('')}</div><label class="td-own">再加几个英文关键词<input name="own" maxlength="120" value="${esc(topics.filter(topic => !FIELDS.some(field => field.id === topic)).join(', '))}" placeholder="quadruped, tactile"></label><button type="submit" class="lf-primary">就看这些</button></form>`;
export function cityMarkup(cities, current) {
  return `<div class="td-pop" role="dialog" aria-label="选择城市"><header><b>你在哪座城</b><button type="button" class="lf-x" data-td="pop-close" aria-label="关上">×</button></header><p class="lf-hint">只把城市的坐标发给天气服务 Open-Meteo，不用定位。</p><div class="lf-chips">${cities.map(city => `<button type="button" data-td="city-pick" data-name="${esc(city.name)}" aria-pressed="${current?.name === city.name}">${esc(city.name)}</button>`).join('')}</div>${current ? '<button type="button" class="lf-link" data-td="city-pick" data-name="">不看天气了</button>' : ''}</div>`;
}
export function moneyLine(book) {
  if (book.budget === null) return book.today ? `今天花了 ${moneyText(book.today)}` : '';
  return book.allowance >= 0 ? `今天还可以花 ${moneyText(Math.floor(book.allowance))}` : `今天多花了 ${moneyText(Math.ceil(-book.allowance))}`;
}
/** 考期：往后三十天的考试排成一行，最近的一场最大；没有考试就整栏不出现。 */
export function examsMarkup(exams, now) {
  const ahead = exams.filter(exam => !exam.over && exam.daysLeft <= 30); if (!ahead.length) return '';
  const row = exam => `<li${exam.daysLeft <= 3 ? ' class="is-near"' : ''}><b>${exam.on ? '正在考' : exam.daysLeft === 0 ? '今天' : exam.daysLeft === 1 ? '明天' : `${exam.daysLeft}<small>天</small>`}</b><span><strong>${esc(exam.name)}</strong><small>${cnDate(exam.start)} ${weekdayText(exam.start)} ${beijingClock(exam.start)}${exam.location ? ` · ${esc(exam.location)}` : ''}</small></span></li>`;
  return `<section class="td-exams" aria-labelledby="tdExamsTitle"><header><h2 id="tdExamsTitle">考期<small>还有 ${ahead.length} 场</small></h2></header><ol>${ahead.slice(0, 4).map(row).join('')}</ol>${ahead.length > 4 ? `<details><summary>后面还有 ${ahead.length - 4} 场</summary><ol>${ahead.slice(4).map(row).join('')}</ol></details>` : ''}</section>`;
}
export function bodyMarkup(model) {
  return `${model.banner || ''}${examsMarkup(model.exams || [], model.now)}${model.week || ''}<div class="td-grid"><div class="td-col">${nowMarkup(model.card, model)}${planMarkup(model)}</div><div class="td-col">${logMarkup(model)}</div></div>${officesMarkup(model.states)}${wendaoMarkup(model.wendao)}`;
}
export const saidMarkup = said => (said ? `${said.entries.length ? `<p><b>记下 ${said.entries.length} 条</b>${said.entries.map(entry => `<span>${esc(entryText(entry))}</span>`).join('')}<button type="button" class="lf-link" data-td="undo-said">撤回</button></p>` : ''}${said.newcomers?.length ? `<p>${said.newcomers.map(name => `<button type="button" class="lf-quiet" data-td="befriend" data-name="${esc(name)}">以后替你惦记${esc(name)}</button>`).join('')}</p>` : ''}` : '');
export const SAY_HINTS = ['午饭 23，和室友吃的', '明天下午三点到四点开组会', '昨晚一点睡，今早八点起', '这周还能接多少事', '跑了三公里', '给妈妈打了个电话', '心情 4 分', '看了一篇 VLA 综述，四十分钟', '打车 35'];
export const minuteOf = MINUTE;
