/**
 * 伴读（v4.2）：案头坐着一个人。你专注，她也写字；你歇，她捧茶看湖；你叫她，她抬头。
 * 画面是同一间书斋的六段循环（写 / 茶 / 抬头 × 昼 / 夜），机位和陈设一丝不差，所以换神态就是一次叠化。
 * 一坐怎么走在 study-core.js，声音在 study-sound.js；和司序其余部分只通过 host 来往：
 *
 * 有两种打开法：侧栏的「伴读」是一页（show({ page: true })，左缘的侧栏照旧能唤出来）；别处的「现在就做」是盖在当前页上，收起就回到原处。
 *
 * host: { storage, tasks(), log({ kind, title, minutes, taskId }), logs(), today(), finishTask(id), jot(text), suggestion(), next(), note(), leave(), tell(text, type), notify(title, body) }
 */
import { MINUTE } from './life-core.js';
import { formatClock, sceneMix } from './companion.js';
import { SEATS, begin, cleanPlan, emptySitting, follow, leftOf, lineFor, pause, phaseLength, progressOf, resume, reviveSitting, slipAt, slipsFor, spentOf, spoken, together } from './study-core.js';
import { VOICES, cleanLevels, createStudySound, defaultLevels } from './study-sound.js';

export const STUDY_KEY = 'sixu.study.v1';
export const MATE = '知微';
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const icon = d => `<svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICONS = {
  desk: icon('M5 6h14M5 12h14M5 18h8M17 16l1.6 1.8L21.5 14.5'),
  sound: icon('M4 10v4h3l4 3.5V6.5L7 10zM15 9.5a4 4 0 0 1 0 5M17.5 7a7.5 7.5 0 0 1 0 10'),
  slips: icon('M7 4h10v16l-5-3-5 3z'),
  light: icon('M12 4v2M12 18v2M4 12h2M18 12h2M6.3 6.3l1.4 1.4M16.3 16.3l1.4 1.4M6.3 17.7l1.4-1.4M16.3 7.7l1.4-1.4M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z'),
  float: icon('M4 5h16v14H4zM12 12h6v5h-6z'),
  full: icon('M8 4H4v4M16 4h4v4M8 20H4v-4M16 20h4v-4'),
  close: icon('M6 6l12 12M18 6L6 18'),
};
const LIGHTS = [['auto', '随天时'], ['day', '昼'], ['night', '夜']];

// ---- 纸面：只管把状态画成字 ------------------------------------------------------------------
export function clockMarkup({ sitting, now, title = '', suggestion = null, stats, custom = false, ask = null }) {
  const { phase, plan, round, running } = sitting;
  if (ask) return `<p class="sm-phase">你离开了一阵</p>
    <p class="sm-ask">那一炷 ${ask.minutes} 分钟${title ? `「${esc(title)}」` : ''}已经烧完了。要记上吗？</p>
    <div class="sm-acts"><button type="button" class="sm-go" data-sm="ask-yes">记上</button><button type="button" class="sm-link" data-sm="ask-no">没在做，不记</button></div>`;
  if (phase === 'idle' || phase === 'done') {
    const fit = suggestion && suggestion.minutes !== plan.focus && suggestion.kind !== 'open';
    return `<p class="sm-phase">${phase === 'done' ? `坐满了 · 今天一起 ${spoken(stats.today)}` : title ? `要做「${esc(title)}」` : '坐多久'}</p>
      <div class="sm-seats" role="group" aria-label="坐多久">${SEATS.map(seat => `<button type="button" data-sm="seat" data-id="${seat.id}" aria-pressed="${!custom && seat.focus === plan.focus && seat.rest === plan.rest}"><b>${seat.name}</b><span>${seat.focus}<i>歇 ${seat.rest}</i></span></button>`).join('')}<button type="button" data-sm="custom" aria-pressed="${custom}" aria-expanded="${custom}"><b>自定</b><span>${plan.focus}<i>歇 ${plan.rest}</i></span></button></div>
      ${custom ? `<div class="sm-steps">${[['focus', '专注', 5, '分'], ['rest', '歇', 1, '分'], ['loops', '坐', 1, '轮']].map(([key, name, by, unit]) => `<div><span>${name}</span><button type="button" data-sm="step" data-key="${key}" data-by="${-by}" aria-label="${name}减少">−</button><b>${plan[key]}<i>${unit}</i></b><button type="button" data-sm="step" data-key="${key}" data-by="${by}" aria-label="${name}增加">+</button></div>`).join('')}</div>` : ''}
      ${fit ? `<p class="sm-fit">${esc(suggestion.reason)}<button type="button" class="sm-link" data-sm="fit">就坐 ${suggestion.minutes} 分</button></p>` : ''}
      <div class="sm-acts"><button type="button" class="sm-go" data-sm="begin">${phase === 'done' ? '再坐一次' : '坐下'}</button>${phase === 'done' ? '<button type="button" class="sm-link" data-sm="note">记下这次收获</button>' : '<button type="button" class="sm-link" data-sm="rest-first">先歇一会儿</button>'}</div>`;
  }
  const name = phase === 'focus' ? (title ? esc(title) : '专注') : '歇一会儿'; const waiting = phase === 'focus' && !running && leftOf(sitting, now) >= phaseLength(sitting); // 歇完了，等人坐下
  return `<p class="sm-phase">${name}<span>${phase === 'focus' ? `第 ${round} 轮，共 ${plan.loops} 轮` : `之后第 ${round + 1} 轮`}</span></p>
    <div class="sm-time" id="smTime" role="timer">${formatClock(Math.ceil(leftOf(sitting, now) / 1000))}</div>
    <div class="sm-incense" aria-hidden="true"><i id="smAsh" style="--p:${progressOf(sitting, now).toFixed(4)}"></i></div>
    <div class="sm-acts"><button type="button" class="sm-go" data-sm="${running ? 'pause' : 'resume'}">${running ? '停一下' : waiting ? '坐下' : '接着来'}</button>${waiting ? '' : `<button type="button" class="sm-link" data-sm="wrap">${phase === 'focus' ? '收了，记上' : '不歇了'}</button>`}<button type="button" class="sm-link" data-sm="leave">起身</button></div>
    ${phase === 'focus' && !waiting ? '<form class="sm-jot" data-sm-form="jot"><label class="sr-only" for="smJot">想起别的事，先放这儿</label><input id="smJot" name="line" maxlength="120" autocomplete="off" enterkeyhint="done" placeholder="想起别的事？先放这儿"><button type="submit" class="sm-link">放下</button></form>' : ''}`;
}
export function deskMarkup({ groups, picked, title }) {
  const row = task => `<li class="${picked === task.id ? 'is-picked' : ''}"><button type="button" class="sm-tick" data-sm="tick" data-id="${esc(task.id)}" aria-label="做完「${esc(task.title)}」"></button><button type="button" class="sm-pick" data-sm="pick" data-id="${esc(task.id)}" aria-pressed="${picked === task.id}"><span>${esc(task.title)}</span>${task.note ? `<small>${esc(task.note)}</small>` : ''}</button></li>`;
  const filled = groups.filter(group => group.tasks.length);
  return `<h2>桌上的事</h2><p class="sm-note">点一件，这一坐就为它；做完了在前面划掉。</p>
    <form class="sm-own" data-sm-form="own"><label class="sr-only" for="smOwn">做单子上没有的事</label><input id="smOwn" name="title" maxlength="60" autocomplete="off" placeholder="做单子上没有的事" value="${picked ? '' : esc(title)}"><button type="submit" class="sm-link">就做它</button></form>
    ${filled.length ? filled.map(group => `<section><h3>${group.name}</h3><ul>${group.tasks.map(row).join('')}</ul></section>`).join('') : '<p class="sm-note">单子是空的。不挑事情，直接坐下也行。</p>'}`;
}
export const soundMarkup = ({ levels, supported }) => `<h2>声音</h2>${supported ? `<div class="sm-voices">${VOICES.map(({ id, name }) => `<label><span>${name}</span><input type="range" min="0" max="100" value="${Math.round(levels[id] * 100)}" data-sm-voice="${id}" style="--v:${Math.round(levels[id] * 100)}%"></label>`).join('')}</div><p class="sm-note">琴是随手弹的，不会循环。开了檐雨，窗外也会下雨。</p>` : '<p class="sm-note">这个浏览器放不了合成的声音，计时和记账照常。</p>'}`;
export const slipsMarkup = ({ stats }) => { const slips = slipsFor(stats.sittings).reverse(); return `<h2>她抄给你的</h2><p class="sm-note">${stats.sittings ? `一起坐过 ${stats.sittings} 次，${spoken(stats.minutes)}${stats.streak > 1 ? `，连着 ${stats.streak} 天` : ''}。` : '每坐完一炷，她会抄一句旧诗文压在砚台下面。'}</p>${slips.length ? `<ol class="sm-slips">${slips.map(slip => `<li><p>${esc(slip.line)}</p><small>${esc(slip.from)}</small></li>`).join('')}</ol>` : ''}`; };
export const lightMarkup = ({ light }) => `<h2>天光</h2><div class="sm-lights" role="group" aria-label="天光">${LIGHTS.map(([id, name]) => `<button type="button" data-sm="light" data-id="${id}" aria-pressed="${light === id}">${name}</button>`).join('')}</div>`;

const shell = () => `<div class="sm" data-pose="look" data-light="day">
  <div class="sm-scene">
    <div class="sm-still"></div><div class="sm-film"></div>
    <canvas class="sm-rain" aria-hidden="true"></canvas><div class="sm-dusk" aria-hidden="true"></div>
    <button type="button" class="sm-her" data-sm="tap" aria-label="叫${MATE}一声"></button>
  </div>
  <div class="sm-shade" aria-hidden="true"></div>
  <header class="sm-top"><p class="sm-days" id="smDays"></p><nav aria-label="伴读的物件">
    ${[['desk', '桌上的事'], ['sound', '声音'], ['slips', '笺'], ['light', '天光']].map(([id, name]) => `<button type="button" data-sm="drawer" data-id="${id}" aria-expanded="false" aria-controls="smDrawer">${ICONS[id]}<span>${name}</span></button>`).join('')}
    <button type="button" data-sm="float" hidden title="缩成一扇小窗，浮在别的应用上面">${ICONS.float}<span>浮窗</span></button>
    <button type="button" data-sm="full">${ICONS.full}<span>全屏</span></button>
    <button type="button" data-sm="close" title="收起；计时会继续">${ICONS.close}<span>收起</span></button></nav></header>
  <aside class="sm-drawer" id="smDrawer" tabindex="-1" hidden></aside>
  <div class="sm-slip" id="smSlip" role="status" hidden></div>
  <section class="sm-seat" aria-label="计时"><p class="sm-say"><b>${MATE}</b><span id="smSay" aria-hidden="true"></span><span class="sr-only" id="smSaid" role="status"></span></p><div id="smClock"></div></section>
</div>`;

// ---- 画面 ---------------------------------------------------------------------------------
/** 两层底：静图立刻就有，影片好了再盖上去。减弱动效、省流量时只用静图。 */
function createScene(win, root, version) {
  const doc = win.document; const still = root.querySelector('.sm-still'); const film = root.querySelector('.sm-film');
  const quiet = Boolean(win.matchMedia?.('(prefers-reduced-motion: reduce)').matches || win.navigator.connection?.saveData);
  const src = (name, type) => `./assets/mate-${name}.${type}?v=${version}`; let shown = '';
  function show(pose, light) {
    const name = `${pose}-${light}`; if (name === shown) return; shown = name;
    root.dataset.pose = pose; root.dataset.light = light;
    const picture = doc.createElement('img'); picture.alt = ''; picture.decoding = 'async'; picture.src = src(name, 'webp'); picture.className = 'is-coming'; still.append(picture);
    const settle = () => { picture.classList.remove('is-coming'); win.setTimeout(() => { while (still.firstChild && still.firstChild !== picture && still.contains(picture)) still.firstChild.remove(); }, 1000); };
    if (picture.decode) picture.decode().then(settle, settle); else settle();
    const last = [...film.children]; const fade = () => last.forEach(node => { node.classList.add('is-going'); win.setTimeout(() => { node.pause?.(); node.remove(); }, 1000); });
    if (quiet) { fade(); return; }
    const video = doc.createElement('video'); Object.assign(video, { muted: true, loop: true, playsInline: true, preload: 'auto', src: src(name, 'mp4') }); video.setAttribute('muted', ''); video.setAttribute('playsinline', ''); video.className = 'is-coming';
    video.addEventListener('playing', () => { if (shown !== name) return; video.classList.remove('is-coming'); fade(); }, { once: true });
    video.addEventListener('error', () => { video.remove(); fade(); }, { once: true }); // 影片没有，静图也够用
    film.append(video); video.play?.()?.catch?.(() => {});
  }
  return { show, still: () => src(shown, 'webp'), film: () => (quiet ? '' : src(shown, 'mp4')), rest(on) { for (const video of film.querySelectorAll('video')) { if (on) video.pause?.(); else video.play?.()?.catch?.(() => {}); } } };
}
/** 窗外的雨：开了檐雨才下，雨量跟着音量走，只画在窗洞里（用 CSS 裁出来）。 */
function createRain(win, canvas) {
  const ctx = canvas.getContext?.('2d'); let amount = 0; let frame = 0; let last = 0; const drops = [];
  const calm = Boolean(win.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  function draw(at = 0) {
    const step = Math.min(3, last ? (at - last) / 16.7 : 1); last = at; frame = 0; if (!canvas.isConnected || !ctx || amount < 0.02) { ctx?.clearRect(0, 0, canvas.width, canvas.height); return; }
    const w = canvas.clientWidth; const h = canvas.clientHeight; if (canvas.width !== w) { canvas.width = w; canvas.height = h; }
    const count = Math.round(20 + amount * 130); while (drops.length < count) drops.push({ x: Math.random() * 0.31, y: Math.random() * 0.7, z: 0.4 + Math.random() * 0.6 }); drops.length = count;
    ctx.clearRect(0, 0, w, h); ctx.strokeStyle = canvas.closest('[data-light="night"]') ? 'rgba(206, 222, 233, .55)' : 'rgba(62, 84, 100, .42)';
    for (const drop of drops) { drop.y += (0.02 * drop.z + 0.008) * step; if (drop.y > 0.7) { drop.y = -0.08; drop.x = Math.random() * 0.31; } ctx.lineWidth = 0.6 + drop.z; ctx.beginPath(); ctx.moveTo(drop.x * w, drop.y * h); ctx.lineTo(drop.x * w - 3 * drop.z, drop.y * h + 26 * drop.z); ctx.stroke(); }
    frame = win.requestAnimationFrame(draw);
  }
  return { set(value) { amount = calm ? 0 : value; if (!frame && ctx) frame = win.requestAnimationFrame(draw); }, stop() { if (frame) win.cancelAnimationFrame(frame); frame = 0; } };
}

// ---- 控制 ---------------------------------------------------------------------------------
export function createStudyMate({ win = window, stage, host, clock = () => Date.now(), sound = null }) {
  const doc = win.document; const $ = id => doc.getElementById(id);
  const version = doc.querySelector('meta[name="sixu-ui-version"]')?.content || '';
  const read = () => { try { return JSON.parse(host.storage.getItem(STUDY_KEY)) || {}; } catch { return {}; } };
  const kept = read();
  const voice = sound || createStudySound(win);
  const state = { plan: cleanPlan(kept.plan), levels: kept.levels ? cleanLevels(kept.levels) : defaultLevels(), light: ['auto', 'day', 'night'].includes(kept.light) ? kept.light : 'auto', picked: kept.picked || '', title: kept.title || '' };
  let sitting = reviveSitting(kept.sitting, clock()) || emptySitting(state.plan);
  let ask = null; let open = false; let drawer = ''; let custom = !SEATS.some(seat => seat.focus === state.plan.focus && seat.rest === state.plan.rest); let suggestion = null;
  let scene = null; let rain = null; let timer = 0; let lastTick = clock(); let halfway = false; let looking = 0; let idle = 0; let typing = 0; let float = null; let seed = Math.floor(clock() / MINUTE); let oldTitle = ''; let cameFrom = null; let saved = false; let stacked = false; let asPage = false;
  const me = Math.random().toString(36).slice(2); // 开着好几个标签页时，只有最后动过的那一页负责到点记账

  const keep = () => { const held = ask?.held || sitting; try { host.storage.setItem(STUDY_KEY, JSON.stringify({ owner: me, plan: state.plan, levels: state.levels, light: state.light, picked: state.picked, title: state.title, sitting: ['focus', 'rest'].includes(held.phase) ? { phase: held.phase, running: held.running, plan: held.plan, round: held.round, until: held.until, left: held.left, begun: held.begun } : null })); saved = true; } catch { saved = false; /* 存不下也照常坐 */ } };
  const stats = () => together(host.logs(), host.today());
  const task = () => host.tasks().flatMap(group => group.tasks).find(entry => entry.id === state.picked) || null;
  const title = () => task()?.title || (state.picked ? '' : state.title);
  const hour = () => Number(new Date(clock() + 8 * 3600000).getUTCHours());
  const night = () => (state.light === 'auto' ? sceneMix('auto', clock()).night > 0.5 : state.light === 'night');
  const alive = () => ['focus', 'rest'].includes(sitting.phase);

  // ---- 她 ----
  function say(cue, extra = {}) {
    const text = lineFor(cue, { title: title(), hour: hour(), today: stats().today, next: host.next(), minutes: Math.round(spentOf(sitting, clock()) / MINUTE) || sitting.plan.focus, left: Math.round(leftOf(sitting, clock()) / MINUTE), rain: state.levels.rain > 0, seed: seed += 1, ...extra });
    if (!open) return; const node = $('smSay'); $('smSaid').textContent = text; win.clearInterval(typing); let shown = 0;
    if (win.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { node.textContent = text; return; }
    node.textContent = ''; typing = win.setInterval(() => { shown += 1; node.textContent = text.slice(0, shown); if (shown >= text.length) win.clearInterval(typing); }, 55);
  }
  const natural = () => (sitting.phase === 'rest' ? 'tea' : sitting.phase === 'focus' && sitting.running ? 'write' : 'look');
  function pose(hold = 0) { win.clearTimeout(looking); if (!scene) return; const light = night() ? 'night' : 'day'; scene.show(hold ? 'look' : natural(), light); if (hold) looking = win.setTimeout(() => pose(), hold); float?.pose(); }

  // ---- 画 ----
  const paint = (node, html) => { if (node && node._html !== html) { node._html = html; node.innerHTML = html; } };
  function render() {
    chip(); float?.render(); if (!open) return; const now = clock(); const sum = stats();
    paint($('smDays'), sum.today ? `今天一起 <b>${spoken(sum.today)}</b>` : `和${MATE}坐一会儿`);
    paint($('smClock'), clockMarkup({ sitting, now, title: title(), suggestion, stats: sum, custom, ask }));
    const box = $('smDrawer'); box.hidden = !drawer; stage.querySelector('.sm').classList.toggle('has-drawer', Boolean(drawer));
    if (drawer && !(drawer === 'sound' && box._html)) paint(box, drawer === 'desk' ? deskMarkup({ groups: host.tasks(), picked: state.picked, title: state.title }) : drawer === 'slips' ? slipsMarkup({ stats: sum }) : drawer === 'light' ? lightMarkup({ light: state.light }) : soundMarkup({ levels: state.levels, supported: voice.supported() }));
    for (const button of stage.querySelectorAll('[data-sm="drawer"]')) button.setAttribute('aria-expanded', String(button.dataset.id === drawer));
    stage.querySelector('.sm').style.setProperty('--dusk', state.light === 'auto' ? sceneMix('auto', now).dusk * (night() ? 0 : 1) : 0);
    stage.querySelector('.sm').classList.toggle('is-running', alive() && sitting.running);
    rain?.set(state.levels.rain);
  }
  /** 每秒只动数字和香灰，别的都不重画。 */
  function second() {
    const now = clock(); const text = formatClock(Math.ceil(leftOf(sitting, now) / 1000));
    if (open && $('smTime')) { $('smTime').textContent = text; $('smAsh').style.setProperty('--p', progressOf(sitting, now).toFixed(4)); }
    const mini = $('studyChip'); if (mini && !mini.hidden) mini.querySelector('b').textContent = text; float?.time(text, progressOf(sitting, now));
  }
  /** 收起之后，页面角上留一枚小计时。 */
  function chip() {
    let node = $('studyChip');
    if (!node) { node = doc.createElement('button'); node.type = 'button'; node.id = 'studyChip'; node.className = 'study-chip'; node.innerHTML = `<span></span><b></b>`; node.addEventListener('click', () => show()); (doc.querySelector('[data-app]') || doc.body).append(node); }
    node.hidden = open || !(alive() || ask); if (node.hidden) return;
    node.querySelector('span').textContent = ask ? '有一炷没记' : sitting.phase === 'rest' ? '歇着' : sitting.running ? '伴读中' : sitting.left >= phaseLength(sitting) ? '等你坐下' : '停着'; node.querySelector('b').textContent = ask ? '' : formatClock(Math.ceil(leftOf(sitting, clock()) / 1000)); node.setAttribute('aria-label', `回到伴读：${node.textContent}`);
  }

  // ---- 走 ----
  function run() { win.clearInterval(timer); lastTick = clock(); if (sitting.running) timer = win.setInterval(tick, 1000); }
  function set(next) { sitting = next; keep(); run(); render(); pose(); }
  function tick() {
    const now = clock(); const slept = now - lastTick > 3 * MINUTE; lastTick = now;
    if (!sitting.running) return;
    if (leftOf(sitting, now) > 0) {
      if (sitting.phase === 'focus' && !halfway && progressOf(sitting, now) >= 0.5) { halfway = true; say('half'); }
      second(); return;
    }
    if (saved) {
      const held = read(); if (held.sitting?.begun !== sitting.begun) { adopt(held); return; } // 别的标签页已经收过这一炷了
      if (held.owner !== me && now - sitting.until < 5000) { second(); return; } // 那一页还在就让它记；五秒没动静才接手
    }
    if (slept) { away(); return; }
    ended();
  }
  /** 别的标签页动过这一坐：照着它的样子来，自己不写回去，免得两页来回改。 */
  function adopt(held) {
    saved = true;
    state.picked = held.picked || ''; state.title = held.title || ''; ask = null; halfway = false; sitting = reviveSitting(held.sitting, clock()) || emptySitting(state.plan);
    if (sitting.running && leftOf(sitting, clock()) <= 0) { if (clock() - sitting.until > 3 * MINUTE) { away({ write: false }); return; } }
    run(); render(); pose();
  }
  /** 到点时人（或电脑）不在：不替人记账，回来问一句。歇的那一段过了就过了。 */
  function away({ write = true } = {}) {
    win.clearInterval(timer);
    if (sitting.phase === 'focus') { ask = { minutes: sitting.plan.focus, held: sitting }; sitting = { ...sitting, running: false, left: 0, until: null }; } // held 原样存着，刷新了也还会问
    else sitting = pause(follow(sitting, clock()), clock());
    if (write) keep(); render(); pose();
  }
  function record(minutes) {
    if (minutes < 1 || sitting.phase === 'rest') return false; // 歇脚不记账
    host.log({ kind: 'study', title: title() || '案头砚耕', minutes, taskId: task()?.id || null }); return true;
  }
  function slip() {
    const node = $('smSlip'); if (!open || !node) return; const got = slipAt(stats().sittings - 1);
    node.hidden = false; node.innerHTML = `<p>${esc(got.line)}</p><small>${esc(got.from)}</small><span>第 ${got.no} 张笺，收在「笺」里</span>`; win.setTimeout(() => { node.hidden = true; }, 11000);
  }
  function ended({ minutes = null } = {}) {
    const was = sitting.phase; const spent = minutes ?? sitting.plan[was === 'rest' ? 'rest' : 'focus']; const logged = record(spent); halfway = false;
    if (was === 'focus' && logged) slip();
    // 该歇就歇；歇完了等人坐下才开下一炷，不然人没回来也会记上一炷
    const next = follow(sitting, clock(), { flow: was === 'focus' || minutes !== null }); voice.chime(next.phase === 'done' ? 2 : 1); set(next);
    const cue = next.phase === 'done' ? 'done' : next.phase === 'rest' ? 'rest' : 'back'; say(cue, { minutes: spent }); if (next.phase !== 'rest') pose(5000);
    if (doc.hidden) { const words = cue === 'done' ? ['坐满了', `今天一起 ${spoken(stats().today)}。`] : cue === 'rest' ? ['该歇了', `${spent} 分钟到了，起来走走。`] : ['歇好了', '回来坐下，就接着走。']; host.notify(...words); if (!oldTitle) oldTitle = doc.title; doc.title = `● ${words[0]} · 司序`; }
  }
  function start(phase = 'focus') {
    halfway = false; ask = null; drawer = ''; sitting = emptySitting(state.plan); if (phase === 'rest') sitting = { ...sitting, round: 0 };
    set(begin(sitting, clock(), phase)); voice.play(state.levels); say(phase === 'rest' ? 'rest' : 'start', { minutes: sitting.plan[phase === 'rest' ? 'rest' : 'focus'] });
  }

  // ---- 手 ----
  function act(kind, button) {
    const { id } = button.dataset;
    if (kind === 'close') close();
    else if (kind === 'tap') { pose(5200); say(sitting.phase === 'rest' ? 'sip' : 'tap'); }
    else if (kind === 'seat') { const seat = SEATS.find(entry => entry.id === id); custom = false; state.plan = cleanPlan(seat); sitting = emptySitting(state.plan); keep(); render(); }
    else if (kind === 'custom') { custom = !custom; render(); }
    else if (kind === 'step') { const { key, by } = button.dataset; state.plan = cleanPlan({ ...state.plan, [key]: state.plan[key] + Number(by) }); sitting = emptySitting(state.plan); keep(); render(); stage.querySelector(`[data-key="${key}"][data-by="${by}"]`)?.focus(); }
    else if (kind === 'fit') { state.plan = cleanPlan({ ...state.plan, focus: suggestion.minutes, loops: 1 }); if (suggestion.taskId) { state.picked = suggestion.taskId; } custom = true; start(); }
    else if (kind === 'begin') start();
    else if (kind === 'rest-first') start('rest');
    else if (kind === 'pause') { set(pause(sitting, clock())); say('pause'); voice.hush(); }
    else if (kind === 'resume') { set(resume(sitting, clock())); say('resume'); voice.play(state.levels); }
    else if (kind === 'wrap') { const minutes = Math.floor(spentOf(sitting, clock()) / MINUTE); if (sitting.phase === 'focus' && minutes < 1) { host.tell('还不到一分钟，先不记。', 'warning'); return; } ended({ minutes }); }
    else if (kind === 'leave') { const minutes = Math.floor(spentOf(sitting, clock()) / MINUTE); const logged = record(minutes); set(emptySitting(state.plan)); say('leave'); voice.hush(); if (logged) host.tell(`${minutes} 分钟记进观澜了。`); }
    else if (kind === 'ask-yes') { const { minutes } = ask; ask = null; record(minutes); slip(); const next = follow(sitting, clock()); set(next.phase === 'rest' ? pause(next, clock()) : next); say('rest', { minutes }); }
    else if (kind === 'ask-no') { ask = null; set(emptySitting(state.plan)); say('hello'); }
    else if (kind === 'drawer') { drawer = drawer === id ? '' : id; $('smDrawer')._html = ''; render(); if (drawer) $('smDrawer').focus({ preventScroll: true }); }
    else if (kind === 'pick') { state.picked = state.picked === id ? '' : id; if (state.picked) state.title = ''; keep(); render(); }
    else if (kind === 'tick') { const done = host.tasks().flatMap(group => group.tasks).find(entry => entry.id === id); host.finishTask(id); if (state.picked === id) state.picked = ''; keep(); render(); pose(4200); say('tick', { title: done?.title || '' }); }
    else if (kind === 'light') { state.light = id; keep(); render(); pose(); }
    else if (kind === 'note') { hide({ back: false }); host.note(); }
    else if (kind === 'full') { if (doc.fullscreenElement) doc.exitFullscreen?.()?.catch?.(() => {}); else stage.requestFullscreen?.()?.catch?.(() => {}); }
    else if (kind === 'float') void openFloat();
  }
  stage.addEventListener('click', event => { const button = event.target.closest('[data-sm]'); if (button) act(button.dataset.sm, button); else if (drawer && !event.target.closest('.sm-drawer, .sm-seat')) { drawer = ''; render(); } });
  stage.addEventListener('submit', event => {
    event.preventDefault(); const form = event.target; const text = (form.elements.line || form.elements.title).value.trim();
    if (form.dataset.smForm === 'jot') { if (!text) return; host.jot(text); form.reset(); say('jot'); }
    else { state.picked = ''; state.title = text; drawer = ''; keep(); render(); }
  });
  stage.addEventListener('input', event => { const { smVoice } = event.target.dataset; if (!smVoice) return; const value = Number(event.target.value) / 100; event.target.style.setProperty('--v', `${event.target.value}%`); state.levels[smVoice] = value; voice.play(state.levels); rain?.set(state.levels.rain); keep(); });
  const wakeUi = () => { const box = stage.querySelector('.sm'); if (!box) return; box.classList.remove('is-still'); win.clearTimeout(idle); idle = win.setTimeout(() => { if (sitting.running && !drawer && !stage.contains(doc.activeElement?.closest?.('input') || null)) box.classList.add('is-still'); }, 5000); };
  for (const type of ['pointermove', 'pointerdown', 'keydown', 'focusin']) stage.addEventListener(type, wakeUi, { passive: true });
  doc.addEventListener('keydown', event => { if (!open || event.key !== 'Escape' || doc.fullscreenElement || event.isComposing) return; if (drawer) { const back = stage.querySelector(`[data-sm="drawer"][data-id="${drawer}"]`); drawer = ''; render(); back?.focus(); } else close(); });
  doc.addEventListener('visibilitychange', () => { if (doc.hidden) { scene?.rest(true); return; } if (open) scene?.rest(false); if (oldTitle) { doc.title = oldTitle; oldTitle = ''; } if (sitting.running) { if (saved && read().sitting?.begun === sitting.begun) keep(); tick(); } });
  win.addEventListener('storage', event => { if (event.key !== STUDY_KEY || !event.newValue) return; const held = read(); if (held.owner !== me) { const was = JSON.stringify([sitting.begun, sitting.running, sitting.phase, state.picked]); const next = held.sitting || {}; if (was !== JSON.stringify([next.begun, next.running, next.phase, held.picked])) adopt(held); } });
  doc.addEventListener('sixu:route', event => { oldTitle = ''; if (event.detail === 'study') show({ page: true }); else hide({ back: false }); });
  win.addEventListener('popstate', () => { if (stacked && !win.history.state?.study) { stacked = false; hide(); } });

  // ---- 浮窗：Chrome 的画中画文档，盖在别的应用上面 ----
  async function openFloat() {
    if (!win.documentPictureInPicture) return; let pip; try { pip = await win.documentPictureInPicture.requestWindow({ width: 340, height: 250 }); } catch { host.tell('浮窗没有打开，浏览器没有允许。', 'warning'); return; }
    for (const link of doc.querySelectorAll('link[rel="stylesheet"]')) pip.document.head.append(link.cloneNode()); pip.document.documentElement.lang = 'zh-CN'; pip.document.title = '伴读';
    pip.document.body.className = 'sm-float'; pip.document.body.innerHTML = `<div class="smf-film"></div><div class="smf-bar"><b></b><span></span><button type="button"></button></div><i></i>`;
    const body = pip.document.body; const button = body.querySelector('button'); let at = '';
    float = {
      pose() { const film = scene?.film(); const still = scene?.still(); if (!still || at === still) return; at = still; body.querySelector('.smf-film').innerHTML = film ? `<video muted loop autoplay playsinline poster="${esc(new win.URL(still, doc.baseURI).href)}" src="${esc(new win.URL(film, doc.baseURI).href)}"></video>` : `<img alt="" src="${esc(new win.URL(still, doc.baseURI).href)}">`; },
      time(text, p) { body.querySelector('b').textContent = text; body.style.setProperty('--p', p); },
      render() { const now = clock(); this.time(alive() ? formatClock(Math.ceil(leftOf(sitting, now) / 1000)) : '', progressOf(sitting, now)); body.querySelector('span').textContent = ask ? '回来看一眼' : sitting.phase === 'rest' ? '歇一会儿' : sitting.phase === 'focus' ? title() || '专注' : sitting.phase === 'done' ? '坐满了' : '还没坐下'; button.textContent = !alive() || ask ? '回书斋' : sitting.running ? '停一下' : '接着来'; },
    };
    button.addEventListener('click', () => { if (!alive() || ask) { win.focus(); pip.close(); show(); } else act(sitting.running ? 'pause' : 'resume', button); });
    pip.addEventListener('pagehide', () => { float = null; if (!open && !alive()) voice.hush(); }); float.pose(); float.render(); close();
  }

  /** 铺满的时候，后面的页面不接 Tab 键，也不读给读屏软件。 */
  const cover = on => {
    const under = [...stage.parentElement.children].filter(node => node !== stage && !/^(SCRIPT|STYLE|LINK)$/.test(node.tagName));
    for (const node of under) node.toggleAttribute('inert', on && !(asPage && node.matches('[data-app]')));
    for (const node of doc.querySelector('[data-app]')?.children || []) if (!node.matches('.side-nav, .side-nav-edge')) node.toggleAttribute('inert', on && asPage); // 当一页打开时，侧栏还要能用
  };
  const close = () => { if (asPage) host.leave(); else hide(); };
  function show({ minutes = 0, taskId = '', page = false } = {}) {
    if (page && open && !asPage) hide({ back: false });
    if (!open) {
      asPage = page; doc.documentElement.classList.toggle('study-page', page);
      open = true; cameFrom = doc.activeElement; if (win.matchMedia?.('(max-width: 760px)').matches && !stacked && !page) { win.history.pushState({ study: true }, '', win.location.href); stacked = true; } // 手机上按返回，先收起伴读
      stage.hidden = false; stage.innerHTML = shell(); doc.documentElement.classList.add('study-open'); cover(true);
      const root = stage.querySelector('.sm'); scene = createScene(win, root, version); rain = createRain(win, stage.querySelector('.sm-rain')); stage.querySelector('[data-sm="float"]').hidden = !win.documentPictureInPicture;
    }
    suggestion = host.suggestion(); const free = !alive() && !ask;
    if (free && taskId) { state.picked = taskId; state.title = ''; } else if (free && !state.picked && !state.title && suggestion?.taskId) state.picked = suggestion.taskId;
    if (free && minutes) { const seat = SEATS.find(entry => entry.focus === minutes); state.plan = cleanPlan({ ...state.plan, focus: minutes, rest: seat ? seat.rest : state.plan.rest }); custom = !SEATS.some(seat => seat.focus === state.plan.focus && seat.rest === state.plan.rest); sitting = emptySitting(state.plan); }
    else if (free) sitting = emptySitting(state.plan);
    render(); pose(); wakeUi(); if (free) say('hello'); else say(ask ? 'away' : sitting.phase === 'rest' ? 'sip' : sitting.running ? 'tap' : sitting.left >= phaseLength(sitting) ? 'back' : 'pause'); if (sitting.running) voice.play(state.levels);
    stage.querySelector('[data-sm="begin"], [data-sm="pause"], [data-sm="resume"], [data-sm="ask-yes"]')?.focus({ preventScroll: true });
  }
  /** 收起来：坐着的继续坐，声音也留着；没坐下的就安静。 */
  function hide({ back = true } = {}) {
    if (!open) return; open = false; if (stacked) { stacked = false; if (back && win.history.state?.study) win.history.back(); } drawer = ''; win.clearTimeout(looking); win.clearTimeout(idle); win.clearInterval(typing); rain?.stop(); if (!float) scene = null;
    if (doc.fullscreenElement) doc.exitFullscreen?.()?.catch?.(() => {});
    stage.hidden = true; stage.innerHTML = ''; doc.documentElement.classList.remove('study-open', 'study-page'); cover(false); asPage = false; if (!sitting.running) voice.hush(); chip();
    const home = cameFrom?.isConnected && cameFrom !== doc.body ? cameFrom : $('studyChip'); if (home && !home.hidden) home.focus?.({ preventScroll: true }); cameFrom = null;
  }
  // 上回没坐完就关了页面：还没到点就接着走，到点了就问一句。
  if (sitting.running) { if (leftOf(sitting, clock()) <= 0) away(); else { if (!doc.hidden) keep(); else saved = true; run(); } }
  chip();
  /** 研墨请人坐下：翻到这一页之后直接开始。 */
  function sit({ minutes, title: words = '' }) { if (alive() || ask) return false; state.picked = ''; state.title = String(words).slice(0, 60); show({ minutes, page: asPage || !open }); start(); return true; }
  return { show, hide, render, begin: sit, busy: () => alive() || Boolean(ask), isOpen: () => open, sitting: () => sitting, pick(id) { state.picked = id; keep(); }, picked: () => state.picked };
}
