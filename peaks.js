/**
 * 青云（v4.4）：立一志，起一峰。学期志最高，月志次之，周志最近；没走到的是白描稿，走一步，颜色就从山脚往上染一截，登顶盖印。
 * 从前一条志向是天上一朵云，立多立少、走没走，画面上看不出分别；现在山有多高、染到哪，就是志向有多大、走了多少。
 *
 * 志向存在 xieyi.goals：{ id, horizon, periodKey, title, done, steps:[{ id, title, done, taskId, minutes }], hours }。
 * 上半截是纯函数与 HTML 片段，可单测；createPeaks 是这一页的控制器，和别处只通过 host 往来。
 */
import { DAY, beijingDay, clamp, dayStart } from './life-core.js';
import { periodKeyFor } from './xieyi-scroll.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const newId = prefix => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const hoursText = minutes => { const h = Math.floor(minutes / 60); const m = Math.round(minutes % 60); return h ? (m ? `${h} 小时 ${m} 分` : `${h} 小时`) : `${m} 分钟`; };
const dateText = ymd => `${Number(ymd.slice(5, 7))}月${Number(ymd.slice(8, 10))}日`;

export const RANGES = [
  { key: 'term', name: '本学期', last: '上学期', tall: 0.86, max: 3 },
  { key: 'month', name: '本月', last: '上个月', tall: 0.64, max: 3 },
  { key: 'week', name: '本周', last: '上周', tall: 0.44, max: 4 },
];
const RANGE = Object.fromEntries(RANGES.map(item => [item.key, item]));

// ---- 志向：走到哪了 --------------------------------------------------------------------------------------
/** 放进日历的一步，跟着那件事走：事做完了，这一步就算走过。 */
export const stepDone = (step, tasks) => step.done || Boolean(step.taskId && tasks?.get(step.taskId)?.done);
export function progressOf(goal, tasks) {
  const steps = goal.steps || []; const walked = steps.filter(step => stepDone(step, tasks)).length;
  return { walked, total: steps.length, share: goal.done ? 1 : steps.length ? walked / steps.length : 0, next: goal.done ? null : steps.find(step => !stepDone(step, tasks)) || null };
}
/** 记在这条志向名下的专注：放进日历的那几步，或者题目里就写着这条志向的。 */
export function investedOf(goal, logs = []) {
  const ids = new Set((goal.steps || []).map(step => step.taskId).filter(Boolean));
  return logs.filter(log => log.kind === 'study' && (ids.has(log.taskId) || (goal.title.length >= 3 && log.title.includes(goal.title)))).reduce((sum, log) => sum + log.minutes, 0);
}
export const currentKeys = now => Object.fromEntries(RANGES.map(item => [item.key, periodKeyFor(item.key, now)]));
const order = key => key.replace('春', '0').replace('秋', '1');
/** 现在的、过了期还没走完的、已经登顶的。 */
export function sortGoals(goals = [], now = Date.now()) {
  const keys = currentKeys(now); const now_ = []; const stale = []; const climbed = [];
  for (const goal of goals) {
    if (!RANGE[goal.horizon]) continue;
    if (goal.periodKey === keys[goal.horizon]) now_.push(goal);
    else if (goal.done) climbed.push(goal);
    else if (order(goal.periodKey) < order(keys[goal.horizon])) stale.push(goal);
  }
  const rank = goal => RANGES.findIndex(item => item.key === goal.horizon);
  return { now: now_.sort((a, b) => rank(a) - rank(b)), stale, climbed: climbed.reverse() };
}
export const editGoal = (state, id, patch) => ({ ...state, goals: state.goals.map(goal => (goal.id === id ? { ...goal, ...(typeof patch === 'function' ? patch(goal) : patch) } : goal)) });
export const addStep = (state, id, title, extra = {}) => { const clean = String(title || '').trim().slice(0, 80); return clean ? editGoal(state, id, goal => ({ steps: [...(goal.steps || []), { id: newId('st'), title: clean, done: false, taskId: null, minutes: 0, ...extra }].slice(0, 24) })) : state; };
export const editStep = (state, id, stepId, patch) => editGoal(state, id, goal => ({ steps: goal.steps.map(step => (step.id === stepId ? { ...step, ...patch } : step)) }));

// ---- 画：四座峰的稿本，和各自上山的路 ----------------------------------------------------------------------
const ART = [
  { n: 1, w: 482, h: 652, way: [[0.36, 0.875], [0.55, 0.77], [0.35, 0.525], [0.51, 0.38], [0.62, 0.325], [0.51, 0.217], [0.57, 0.025]], slip: 0.73 },
  { n: 2, w: 672, h: 641, way: [[0.377, 0.9], [0.583, 0.658], [0.39, 0.5], [0.615, 0.275], [0.5, 0.2], [0.543, 0.025]], slip: 0.72 },
  { n: 3, w: 491, h: 578, way: [[0.47, 0.88], [0.625, 0.65], [0.55, 0.5], [0.405, 0.41], [0.47, 0.3], [0.62, 0.2], [0.585, 0.025]], slip: 0.24 },
  { n: 4, w: 586, h: 666, way: [[0.51, 0.88], [0.7, 0.73], [0.47, 0.575], [0.55, 0.42], [0.76, 0.28], [0.62, 0.15], [0.73, 0.025]], slip: 0.4 },
];
const W = 1200; const H = 500;
const hashOf = text => { let h = 2166136261; for (const ch of String(text)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; } return h; };
/** 折来折去的山路，按路程取点：t 从 0（山脚）到 1（山顶）。 */
export function trail(way) {
  const pts = [];
  for (let i = 0; i < way.length - 1; i += 1) {
    const [a, b, c, d] = [way[Math.max(0, i - 1)], way[i], way[i + 1], way[Math.min(way.length - 1, i + 2)]];
    for (let k = 0; k < 14; k += 1) { const t = k / 14; pts.push([0, 1].map(axis => 0.5 * (2 * b[axis] + (c[axis] - a[axis]) * t + (2 * a[axis] - 5 * b[axis] + 4 * c[axis] - d[axis]) * t * t + (3 * b[axis] - a[axis] - 3 * c[axis] + d[axis]) * t * t * t))); }
  }
  pts.push(way.at(-1));
  const far = [0]; for (let i = 1; i < pts.length; i += 1) far.push(far[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const find = t => { const goal = clamp(t) * far.at(-1); const i = Math.max(1, far.findIndex(value => value >= goal)); const k = (goal - far[i - 1]) / (far[i] - far[i - 1] || 1); return pts[i - 1].map((value, axis) => value + (pts[i][axis] - value) * k); };
  return { at: find, upTo: t => [...pts.filter((_, i) => far[i] < clamp(t) * far.at(-1)), find(t)], all: pts };
}
/** 主峰居中，群峰拱揖：高的在中间，矮的往两边排；多了就挤一挤，互相遮住山脚。 */
export function arrange(goals) {
  const boost = { 1: 1.34, 2: 1.18, 3: 1.08 }[goals.length] || 1; let last = -1;
  const peaks = goals.map(goal => {
    const h = hashOf(goal.id); let pick = h % ART.length; if (pick === last) pick = (pick + 1) % ART.length; last = pick;
    const tall = Math.min(0.9, RANGE[goal.horizon].tall * boost * (0.94 + ((h >> 6) % 9) / 100));
    return { goal, art: ART[pick], flip: Boolean((h >> 4) & 1), tall, wide: tall * H * ART[pick].w / ART[pick].h / W };
  });
  const row = []; [...peaks].sort((a, b) => b.tall - a.tall).forEach((peak, index) => (index % 2 ? row.unshift(peak) : row.push(peak)));
  const total = row.reduce((sum, peak) => sum + peak.wide, 0); const squeeze = clamp(0.94 / total, 0.5, 1);
  let edge = clamp(0.5 - total * squeeze / 2 + (goals.length <= 3 ? 0.08 : 0), 0.03, 1);
  for (const peak of row) { peak.x = edge + peak.wide * squeeze / 2; edge += peak.wide * squeeze; }
  return peaks;
}
const MAN = '<path class="pk-robe" d="M-3.4-12.5Q-5.4-5-4.6 0h9.2Q5.4-5 3.4-12.5Z"/><path class="pk-hat" d="M-7-12Q0-20 7-12Z"/><path class="pk-staff" d="M7.4-15V1"/>';
function peakMarkup({ goal, art, flip, tall, wide, x }, { tasks, picked }) {
  const { walked, total, share } = progressOf(goal, tasks); const path = trail(flip ? art.way.map(([a, b]) => [1 - a, b]) : art.way);
  const spot = path.at(share); const cover = goal.done ? 1.1 : total ? clamp(1 - spot[1], 0.1, 1) : 0.1; const k = art.h / (tall * H);
  const line = points => `M${points.map(([a, b]) => `${(a * art.w).toFixed(1)} ${(b * art.h).toFixed(1)}`).join('L')}`;
  const stops = total ? (goal.steps || []).map((step, index) => { const [a, b] = path.at((index + 1) / total); const on = goal.done || stepDone(step, tasks); return `<circle class="${on ? 'is-on' : index === walked ? 'is-next' : ''}" cx="${(a * art.w).toFixed(1)}" cy="${(b * art.h).toFixed(1)}" r="${(3.6 * k).toFixed(1)}"/>`; }).join('') : '';
  const way = total ? `<svg class="pk-way" viewBox="0 0 ${art.w} ${art.h}" aria-hidden="true"><path class="is-ahead" d="${line(path.all)}"/>${share > 0 ? `<path class="is-walked" d="${line(path.upTo(share))}"/>` : ''}${stops}${goal.done ? '' : `<g transform="translate(${(spot[0] * art.w).toFixed(1)} ${(spot[1] * art.h).toFixed(1)}) scale(${(k * 1.05).toFixed(2)})">${MAN}</g>`}</svg>` : '';
  const title = goal.title.replace(/\s+/g, ''); const slip = flip ? 1 - art.slip : art.slip;
  const said = goal.done ? '已登顶' : total ? `走了 ${walked} 步，共 ${total} 步` : '还没拆步';
  return `<button type="button" class="pk is-${goal.horizon}${goal.done ? ' is-done' : ''}${picked ? ' is-picked' : ''}" data-pk="${esc(goal.id)}" aria-pressed="${picked}" aria-label="${RANGE[goal.horizon].name}：${esc(goal.title)}，${said}" style="left:${((x - wide / 2) * 100).toFixed(2)}%;width:${(wide * 100).toFixed(2)}%;height:${(tall * 100).toFixed(2)}%;--c:${cover.toFixed(3)}">
      <span class="pk-body${flip ? ' is-flip' : ''}" aria-hidden="true"><img class="pk-gao" src="./assets/peaks/gao-${art.n}.webp" alt="" width="${art.w}" height="${art.h}" decoding="sync" draggable="false"><img class="pk-se" src="./assets/peaks/se-${art.n}.webp" alt="" width="${art.w}" height="${art.h}" decoding="sync" draggable="false"></span>${way}
      <span class="pk-slip" aria-hidden="true" style="left:${(slip * 100).toFixed(1)}%">${esc(title.length > 9 ? `${title.slice(0, 8)}…` : title)}${goal.done ? '<i>成</i>' : ''}</span></button>`;
}
const GHOSTS = [{ id: 'g-term', horizon: 'term', x: 0.6, n: 1 }, { id: 'g-month', horizon: 'month', x: 0.33, n: 2 }, { id: 'g-week', horizon: 'week', x: 0.84, n: 3 }];
export function sceneMarkup({ goals = [], tasks = null, picked = '', now = Date.now() } = {}) {
  const shown = RANGES.flatMap(range => goals.filter(goal => goal.horizon === range.key).slice(0, range.max));
  const count = RANGES.map(range => { const n = goals.filter(goal => goal.horizon === range.key).length; return n ? `${range.name} ${n} 座` : ''; }).filter(Boolean).join('，');
  const next = goals.map(goal => ({ goal, ...progressOf(goal, tasks) })).filter(item => item.next).sort((a, b) => RANGES.findIndex(r => r.key === b.goal.horizon) - RANGES.findIndex(r => r.key === a.goal.horizon))[0];
  const peaks = shown.length ? arrange(shown).map(peak => peakMarkup(peak, { tasks, picked: peak.goal.id === picked })).join('')
    : GHOSTS.map(ghost => { const art = ART[ghost.n]; const tall = RANGE[ghost.horizon].tall; const wide = tall * H * art.w / art.h / W; return `<button type="button" class="pk is-ghost is-${ghost.horizon}" data-pk-seed="${ghost.horizon}" aria-label="立一条${RANGE[ghost.horizon].name}的志向" style="left:${((ghost.x - wide / 2) * 100).toFixed(2)}%;width:${(wide * 100).toFixed(2)}%;height:${(tall * 100).toFixed(2)}%;--c:0"><span class="pk-body" aria-hidden="true"><img class="pk-gao" src="./assets/peaks/gao-${art.n}.webp" alt="" width="${art.w}" height="${art.h}" draggable="false"></span><span class="pk-slip" aria-hidden="true" style="left:${(art.slip * 100).toFixed(1)}%">${RANGE[ghost.horizon].name}</span></button>`; }).join('');
  return `<div class="pk-frame" tabindex="0" role="group" aria-label="志向的山"><div class="pk-scene${shown.length ? '' : ' is-bare'}">
      <i class="pk-sun" aria-hidden="true"></i><i class="pk-far" aria-hidden="true"></i><i class="pk-cloud is-back" aria-hidden="true"></i>
      ${peaks}<i class="pk-cloud is-front" aria-hidden="true"></i><i class="pk-mist" aria-hidden="true"></i></div></div>
    <header class="pk-head"><h2>青云</h2><p>${shown.length ? `${count}。${goals.length > shown.length ? `画上只放得下 ${shown.length} 座。` : ''}` : '立一个志向，这里就起一座峰。志向越大，山越高；走一步，山就染上一截颜色。'}</p>${next ? `<p class="pk-next">下一步：<b>${esc(next.next.title)}</b></p>` : ''}</header>`;
}

// ---- 山下：立志、名单、一座山的细目 --------------------------------------------------------------------------
const composer = seed => `<form class="pk-new" data-pk-new><label class="sr-only" for="pkTitle">立一个志向</label><input id="pkTitle" name="title" type="text" maxlength="80" required autocomplete="off" placeholder="立一个志向，如：过六级、把论文初稿写完">
    <div class="pk-range" role="radiogroup" aria-label="多久走完">${[...RANGES].reverse().map(range => `<label><input type="radio" name="horizon" value="${range.key}"${range.key === seed ? ' checked' : ''}><span>${range.name}</span></label>`).join('')}</div><button type="submit" class="primary-button">立志</button></form>`;
const staleMarkup = stale => (stale.length ? `<section class="pk-stale" aria-label="过了期还没走完的"><h3>有 ${stale.length} 条过了日子还没走完</h3><ul>${stale.map(goal => `<li><span><b>${esc(goal.title)}</b><small>${RANGE[goal.horizon].last}或更早立的${goal.steps?.length ? `，走了 ${goal.steps.filter(step => step.done).length} / ${goal.steps.length} 步` : ''}</small></span><button type="button" data-pk-carry="${esc(goal.id)}">接着走</button><button type="button" class="text-button" data-pk-drop="${esc(goal.id)}">放下</button></li>`).join('')}</ul></section>` : '');
function listMarkup(goals, { tasks, picked }) {
  return `<nav class="pk-list" aria-label="立下的志向">${RANGES.map(range => { const own = goals.filter(goal => goal.horizon === range.key); return own.length ? `<h3>${range.name}</h3><ul>${own.map(goal => { const { walked, total, next } = progressOf(goal, tasks); return `<li><button type="button" data-pk="${esc(goal.id)}" aria-pressed="${goal.id === picked}" class="${goal.done ? 'is-done' : ''}"><span><b>${esc(goal.title)}</b><small>${goal.done ? '已登顶' : next ? esc(next.title) : total ? '都走完了，可以盖印' : '还没拆步'}</small></span>${total && !goal.done ? `<em>${walked}<i>/${total}</i></em>` : goal.done ? '<em class="pk-stamp">成</em>' : ''}</button></li>`; }).join('')}</ul>` : ''; }).join('')}</nav>`;
}
function stepMarkup(goal, step, tasks) {
  const task = step.taskId ? tasks?.get(step.taskId) : null; const done = stepDone(step, tasks); const id = `${esc(goal.id)}|${esc(step.id)}`;
  const where = done ? '' : task ? `<a href="#/calendar" class="pk-on">${esc(task.label || '在案头')}</a>` : `<span class="pk-put" role="group" aria-label="把「${esc(step.title)}」放进哪天"><button type="button" data-pk-put="${id}|0">今天</button><button type="button" data-pk-put="${id}|1">明天</button><label>选日子<input type="date" data-pk-date="${id}" aria-label="选一个日子"></label></span>`;
  return `<li class="${done ? 'is-done' : ''}"><button type="button" class="pk-tick" data-pk-step="${id}" aria-pressed="${done}" aria-label="${done ? '改回没走' : '走完了'}：${esc(step.title)}"><i>${done ? '成' : ''}</i></button><span>${esc(step.title)}${step.minutes && !done ? `<small>约 ${hoursText(step.minutes)}</small>` : ''}</span>${where}<button type="button" class="xy-del" data-pk-unstep="${id}" aria-label="去掉这一步：${esc(step.title)}">×</button></li>`;
}
function detailMarkup(goal, { tasks, logs, plan = '', renaming = false }) {
  const { walked, total } = progressOf(goal, tasks); const spent = investedOf(goal, logs); const all = total > 0 && walked === total;
  const line = [total ? `走了 ${walked} 步，共 ${total} 步` : '', spent ? `已经投入 ${hoursText(spent)}` : ''].filter(Boolean).join('，');
  const head = renaming ? `<form class="pk-rename" data-pk-rename="${esc(goal.id)}"><input name="title" type="text" maxlength="80" required value="${esc(goal.title)}" aria-label="改志向的名字"><button type="submit" class="primary-button">改好</button><button type="button" class="text-button" data-pk-norename>算了</button></form>` : `<h3>${esc(goal.title)}</h3>`;
  return `<article class="pk-detail${goal.done ? ' is-done' : ''}" aria-label="${esc(goal.title)}"><header>${head}<p>${RANGE[goal.horizon].name}的志向${line ? `。${line}` : ''}</p></header>
    ${goal.done ? '<p class="pk-top">这座山登顶了，印已经盖上。</p>' : ''}
    ${total ? `<ol class="pk-steps">${goal.steps.map(step => stepMarkup(goal, step, tasks)).join('')}</ol>` : goal.done ? '' : '<p class="pk-hint">先写下第一步，小到今天就能做的那种。或者让它替你拆。</p>'}
    ${goal.done ? '' : `<form class="pk-add" data-pk-add="${esc(goal.id)}"><input name="title" type="text" maxlength="80" required autocomplete="off" placeholder="＋ ${total ? '再加一步' : '第一步做什么'}" aria-label="加一步"><button type="submit">加上</button></form>${plan}`}
    <footer>${goal.done ? `<button type="button" class="text-button" data-pk-done="${esc(goal.id)}">还没走完，揭掉印</button>` : `<button type="button" class="${all ? 'primary-button' : 'pk-seal-button'}" data-pk-done="${esc(goal.id)}">登顶，盖印</button><button type="button" class="text-button" data-pk-rename-open>改名</button><label class="pk-move">改成<select data-pk-move="${esc(goal.id)}">${[...RANGES].reverse().map(range => `<option value="${range.key}"${range.key === goal.horizon ? ' selected' : ''}>${range.name}</option>`).join('')}</select></label>`}<button type="button" class="text-button is-del" data-pk-drop="${esc(goal.id)}">放下</button></footer></article>`;
}
export function boardMarkup({ goals = [], tasks = null, logs = [], picked = '', seed = 'month', plan = '', renaming = false, now = Date.now() } = {}) {
  const { now: here, stale, climbed } = sortGoals(goals, now); const goal = here.find(item => item.id === picked) || null;
  return `${composer(seed)}${staleMarkup(stale)}${here.length ? `<div class="pk-cols">${listMarkup(here, { tasks, picked: goal?.id })}${goal ? detailMarkup(goal, { tasks, logs, plan, renaming }) : ''}</div>` : ''}
    ${climbed.length ? `<details class="pk-climbed"><summary>从前登过的 ${climbed.length} 座</summary><ul>${climbed.slice(0, 40).map(item => `<li><i aria-hidden="true">成</i>${esc(item.title)}</li>`).join('')}</ul></details>` : ''}`;
}

// ---- 控制器 ----------------------------------------------------------------------------------------------
/** host: { root(), xieyi(), commitXieyi(next), snapshot(), place(title, day, minutes) -> taskId, setTask(id, done), plan(goal), planning(), decompose(form), clearPlan(), adopt(goal, toCalendar), below(), tell } */
export function createPeaks(host) {
  let picked = ''; let seed = 'month'; let renaming = false; const covers = new Map(); let wired = false;
  const goals = () => host.xieyi().goals || [];
  const taskMap = () => new Map((host.snapshot().tasks || []).map(task => { const at = Date.parse(task.earliest_start_at || task.deadline_at || ''); return [task.id, { done: task.status === 'completed', label: Number.isFinite(at) ? dateText(beijingDay(at)) : '' }]; }));
  const put = (node, html) => { if (node._html === html) return false; const field = node.contains(document.activeElement) && document.activeElement.matches('input:not([type="radio"]), select') ? document.activeElement : null; const keep = field && { form: field.form && [...field.form.attributes].find(attr => attr.name.startsWith('data-pk')), name: field.name, value: field.value }; node._html = html; node.innerHTML = html; if (keep?.form && keep.name) { const again = node.querySelector(`form[${keep.form.name}] [name="${keep.name}"]:not([type="radio"])`); if (again) { again.value = keep.value; again.focus({ preventScroll: true }); } } return true; };
  function render() {
    const root = host.root(); if (!root) return;
    if (!root.querySelector('.pk-page')) { root.innerHTML = '<div class="pk-page"><section class="pk-hero" data-part="scene" aria-label="青云"></section><div data-part="board"></div><div data-part="below"></div></div>'; covers.clear(); }
    wire(root);
    const now = Date.now(); const { now: here } = sortGoals(goals(), now); const tasks = taskMap();
    if (!here.some(goal => goal.id === picked)) picked = (here.find(goal => !goal.done && progressOf(goal, tasks).next) || here.find(goal => !goal.done) || here[0])?.id || '';
    const part = name => root.querySelector(`[data-part="${name}"]`); const first = !covers.size;
    if (put(part('scene'), sceneMarkup({ goals: here, tasks, picked, now }))) {
      for (const peak of part('scene').querySelectorAll('.pk[data-pk]')) {
        const id = peak.dataset.pk; const next = peak.style.getPropertyValue('--c'); const before = covers.get(id);
        if (before === undefined) { if (!first) peak.classList.add('is-rising'); } else if (before !== next) { peak.style.setProperty('--c', before); void peak.offsetWidth; window.requestAnimationFrame?.(() => window.requestAnimationFrame(() => peak.style.setProperty('--c', next))); if (Number(next) > 1) peak.classList.add('is-stamped'); }
        covers.set(id, next);
      }
      const frame = part('scene').querySelector('.pk-frame'); const on = frame.querySelector('.is-picked');
      if (on && frame.scrollWidth > frame.clientWidth + 4) frame.scrollLeft = on.offsetLeft + on.offsetWidth / 2 - frame.clientWidth / 2;
    }
    const goal = here.find(item => item.id === picked);
    put(part('board'), boardMarkup({ goals: goals(), tasks, logs: host.xieyi().logs, picked, seed, renaming, plan: goal ? host.plan(goal) : '', now }));
    put(part('below'), host.below());
  }
  const save = next => host.commitXieyi(next);
  const split = value => { const [goalId, stepId, more] = String(value).split('|'); return { goalId, stepId, more, goal: goals().find(item => item.id === goalId), step: goals().find(item => item.id === goalId)?.steps.find(item => item.id === stepId) }; };
  function putStep(value, day) { const { goalId, stepId, step } = split(value); if (!step || !day) return; const taskId = host.place(step.title, day, step.minutes || null); save(editStep(host.xieyi(), goalId, stepId, { taskId })); host.tell(`「${step.title}」放进了${dateText(day)}。做完它，山就染上一截。`); }
  function wire(root) {
    if (wired) return; wired = true;
    root.addEventListener('click', event => {
      const hit = name => event.target.closest(`[data-pk${name}]`);
      const seedling = hit('-seed'); if (seedling) { seed = seedling.dataset.pkSeed; render(); root.querySelector('#pkTitle')?.focus(); return; }
      const step = hit('-step'); if (step) {
        const { goalId, stepId, goal, step: item } = split(step.dataset.pkStep); if (!item) return; const on = !stepDone(item, taskMap());
        if (item.taskId && taskMap().has(item.taskId)) host.setTask(item.taskId, on);
        save(editStep(host.xieyi(), goalId, stepId, { done: on }));
        if (on && goal.steps.every(other => other.id === stepId || stepDone(other, taskMap()))) host.tell('最后一步也走完了，可以盖印。');
        return;
      }
      const place = hit('-put'); if (place) { const parts = place.dataset.pkPut.split('|'); putStep(place.dataset.pkPut, beijingDay(dayStart(Date.now()) + Number(parts[2]) * DAY)); return; }
      const gone = hit('-unstep'); if (gone) { const { goalId, stepId } = split(gone.dataset.pkUnstep); const before = host.xieyi(); save(editGoal(before, goalId, goal => ({ steps: goal.steps.filter(item => item.id !== stepId) }))); return; }
      const done = hit('-done'); if (done) { const goal = goals().find(item => item.id === done.dataset.pkDone); if (!goal) return; save(editGoal(host.xieyi(), goal.id, { done: !goal.done })); if (!goal.done) host.tell(`登顶了：${goal.title}。`); return; }
      const carry = hit('-carry'); if (carry) { const goal = goals().find(item => item.id === carry.dataset.pkCarry); if (!goal) return; picked = goal.id; save(editGoal(host.xieyi(), goal.id, { periodKey: currentKeys(Date.now())[goal.horizon] })); host.tell(`接着走：${goal.title}。`); return; }
      const drop = hit('-drop'); if (drop) { const goal = goals().find(item => item.id === drop.dataset.pkDrop); if (!goal) return; save({ ...host.xieyi(), goals: goals().filter(item => item.id !== goal.id) }); host.tell(`放下了「${goal.title}」。`, '', { label: '捡回来', run() { save({ ...host.xieyi(), goals: [...goals(), goal] }); } }); return; }
      if (hit('-rename-open')) { renaming = true; render(); root.querySelector('[data-pk-rename] input')?.select(); return; }
      if (hit('-norename')) { renaming = false; render(); return; }
      const adopt = hit('-adopt'); if (adopt) { const goal = goals().find(item => item.id === picked); if (goal) host.adopt(goal, adopt.dataset.pkAdopt === 'calendar'); return; }
      const pick = event.target.closest('[data-pk]'); if (pick && pick.dataset.pk !== picked) { picked = pick.dataset.pk; renaming = false; host.clearPlan(); render(); }
    });
    root.addEventListener('change', event => {
      if (event.target.matches('[data-pk-date]')) putStep(event.target.dataset.pkDate, event.target.value);
      else if (event.target.matches('[data-pk-new] [name="horizon"]')) seed = event.target.value;
      else if (event.target.matches('[data-pk-move]')) { const horizon = event.target.value; event.target.blur(); save(editGoal(host.xieyi(), event.target.dataset.pkMove, { horizon, periodKey: currentKeys(Date.now())[horizon] })); }
    });
    root.addEventListener('submit', event => {
      const form = event.target; const title = String(form.elements?.title?.value || '').trim();
      if (form.matches('[data-pk-new]')) {
        event.preventDefault(); if (!title) return; const horizon = form.elements.horizon.value; const id = newId('xg'); seed = horizon; form.reset(); form.querySelector('#pkTitle').blur(); picked = id;
        host.clearPlan(); save({ ...host.xieyi(), goals: [...goals(), { id, horizon, periodKey: currentKeys(Date.now())[horizon], title: title.slice(0, 80), done: false, steps: [], hours: 0 }] });
        host.tell(`立下了：${title}。山起来了，写下第一步吧。`); root.querySelector('.pk-frame')?.scrollIntoView?.({ block: 'nearest', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      } else if (form.matches('[data-pk-add]')) { event.preventDefault(); if (!title) return; form.elements.title.value = ''; save(addStep(host.xieyi(), form.dataset.pkAdd, title)); root.querySelector('[data-pk-add] input')?.focus({ preventScroll: true }); }
      else if (form.matches('[data-pk-rename]')) { event.preventDefault(); if (!title) return; renaming = false; form.elements.title.blur(); save(editGoal(host.xieyi(), form.dataset.pkRename, { title: title.slice(0, 80) })); render(); }
      else if (form.matches('[data-pk-plan]')) { event.preventDefault(); const goal = goals().find(item => item.id === picked); if (goal) host.decompose(goal, new (form.ownerDocument.defaultView?.FormData || FormData)(form)); }
    });
  }
  return { render, pick(id) { picked = id; } };
}
