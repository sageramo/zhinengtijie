/**
 * 今日与六司的控制器（v4）：持有六司的数据，画两页，处理点按；和旧模块只通过 host 这一组函数来往。
 *
 * host: { storage, session(), request(path, body), calendar(from, to), snapshot(), commitSnapshot(next), xieyi(), commitXieyi(next),
 *         tell(text, type), useDefaultWindow(), openFocus(task), openInk(text), say(text), wakeClock() }
 */
import { DAY, HOUR, KINDS, MINUTE, absorb, beijingDay, beijingHour, cleanRecord, countEntries, createLifeStore, dayStart, dropRecord, emptyLife, entriesOf, isoBeijing, lifeScope, minutesText, officeOf, parseLife as readLife, putRecord, recordsOf, restoreRecord, serializeLife, setSetting, settingsOf, weekStartOf } from './life-core.js';
import { entryText, parseLife as parseLine } from './life-parse.js';
import { energyCurve, estimateLife, habits as habitsOf, ledger, nights } from './life-state.js';
import { auditDraft, holdCouncil, settleArrears, voices, weighOffer } from './council.js';
import { weekStripMarkup } from './calendar-parts.js';
import { examsAhead } from './exams.js';
import { dayVoice } from './day-voice.js';
import { countdown, dayList } from './days.js';
import { dayItems, dayLine, deadlinesAhead, deadlinesLater, freeSpans, isPinned, looseTasks, nowCard, closing } from './day-plan.js';
import { festivalName, lightAt, lunarDate, moonPhase, nines, publicHoliday, solarTerm, sunAltitude, sunTimes, weatherOf } from './almanac.js';
import { createCranes, createScene, hourToX } from './life-scene.js';
import { calendarItems } from './calendar.js';
import { CITIES, createSky, skyLine, wetDays } from './sky.js';
import { FIELDS, choose, wants } from './wendao.js';
import { createLifeSync } from './life-sync.js';
import { SAY_HINTS, bodyMarkup, cityMarkup, esc, headMarkup, legendMarkup, moneyLine, officesMarkup, pinsMarkup, saidMarkup, todayShell } from './today-view.js';
import { councilShell, dossierMarkup, heatMarkup, offerMarkup, sealMarkup, seatsMarkup, sharesMarkup, tableMarkup } from './council-view.js';
import { addEvent, removeItem, updateTask } from './time-state.js';
import { addGoal, addTimeLog, periodKeyFor, removeTimeLog } from './xieyi-scroll.js';

const DONE_KEY = 'sixu.today.done.v1';
const COUNCIL_KEY = 'sixu.council.v1:';
const OPENING_KEY = 'sixu.today.opened';
const PAPERS_KEY = 'sixu.papers.v1';

export function createLifePanel(host, { doc = document, clock = Date.now } = {}) {
  const $ = id => doc.getElementById(id);
  const calm = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const readJSON = (key, fallback) => { try { return JSON.parse(host.storage?.getItem(key) || 'null') ?? fallback; } catch { return fallback; } };
  const writeJSON = (key, value) => { try { host.storage?.setItem(key, JSON.stringify(value)); } catch { /* 存不下就只在这一次有效 */ } };

  // ---- 数据 ----------------------------------------------------------------------------
  let scope = lifeScope(host.session());
  let store = createLifeStore({ storage: host.storage, scope });
  let life = store.read();
  const sky = createSky({ storage: host.storage, clock });
  let sync = makeSync();
  let syncTimer = 0;
  let sealBusy = false; let sealReset = false;
  let horizon = null; // { from, revision, result }：今天起七天的日历
  let horizonBusy = ''; let horizonRetry = 0;
  let said = null; let memory = 0;
  let papers = { state: 'idle', list: [], cats: '' };
  let followed = ''; // 天气和论文是按哪座城市、哪些方向取的
  let popover = '';
  let council = null; let phase = ''; let step = 0; let runTimer = 0;
  let adopted = new Map(); // 草案编号 → 日历里的事件编号
  let openOffice = ''; let offer = { form: {}, verdict: null };
  let pan = null; let dragging = false;
  let scene = null; let cranes = null; let sceneShown = false; let sceneTried = false;

  function makeSync() {
    if (!host.session()?.token) return null;
    return createLifeSync({ request: host.request, getLife: () => life, setLife: next => { life = next; store.write(life); render(); host.lifeChanged?.(); }, storage: host.storage, scope });
  }
  function save(next, { quiet = false } = {}) {
    if (next === life) return true;
    life = next;
    const written = store.write(life); host.lifeChanged?.();
    if (!written.ok) host.tell(`这一条没能存进浏览器：${written.error}`, 'error');
    if (sync?.status().state === 'open') { window.clearTimeout(syncTimer); syncTimer = window.setTimeout(() => sync.sync().then(renderSeal), 1500); }
    recount();
    if (!quiet) render();
    return written.ok;
  }
  /** 议定之后又改了看重程度、留白线或日常：不重放动画，直接按新情况重算，一边调一边看。 */
  function recount() { if (phase !== 'done' || !council) return; const view = picture(); if (!view.free.spans) return; council = holdCouncil(councilInput(view)); adopted = new Map(); }
  const put = (kind, data, at = clock(), id = undefined) => { const [next, record] = putRecord(life, { kind, data, at, ...(id ? { id } : {}) }, clock()); save(next); return record; };

  /** 别的标签页改过：合并进来，谁也不覆盖谁。 */
  window.addEventListener('storage', event => { if (event.key === store.key && event.newValue) { try { life = absorb(life, Object.values(readLife(event.newValue).records)); render(); host.lifeChanged?.(); } catch { /* 读不懂就等下次 */ } } });

  // ---- 派生 ----------------------------------------------------------------------------
  /** 过了期的周目标、月目标不再替它说话。 */
  function currentXieyi(now) {
    const xieyi = host.xieyi(); const week = weekStartOf(now);
    const keys = new Set(['week', 'month', 'term'].map(name => `${name}|${periodKeyFor(name, week)}`));
    return { ...xieyi, goals: (xieyi?.goals || []).filter(goal => keys.has(`${goal.horizon}|${goal.periodKey}`)) };
  }
  function calendarFor(now) { return horizon && horizon.from === dayStart(now) && horizon.revision === host.snapshot().revision ? horizon.result : null; }
  function picture(now = clock()) {
    const snapshot = host.snapshot(); const result = calendarFor(now); const settings = settingsOf(life);
    const free = freeSpans({ result, snapshot, from: now, to: dayStart(now) + 7 * DAY });
    const freeMinutes = free.spans ? free.spans.reduce((sum, span) => sum + (span.end - span.start) / MINUTE, 0) : null;
    const curve = energyCurve(life, now, { wakeClock: host.wakeClock?.() ?? null });
    const states = estimateLife({ life, snapshot, xieyi: currentXieyi(now), freeMinutes, now });
    return { now, snapshot, result, settings, free, curve, states, xieyi: currentXieyi(now), city: settings.city, weather: sky.peek(settings.city) };
  }
  const peopleIn = view => view.states.find(state => state.id === 'qin')?.people || [];
  /** 日历已经替几件有截止的事排好了时间。 */
  const plannedTasks = result => new Set((result ? calendarItems(result) : []).filter(item => item.type === 'work').map(item => item.title)).size;
  function councilMemory(states, now) {
    const held = readJSON(COUNCIL_KEY + scope, null); const week = weekStartOf(now);
    if (held?.week === week) return held.arrears;
    const arrears = held ? settleArrears(held.arrears, states) : {};
    writeJSON(COUNCIL_KEY + scope, { week, arrears });
    return arrears;
  }
  const favourite = () => { const tally = {}; for (const record of recordsOf(life, 'move').slice(-12)) if (record.data.activity !== '其他') tally[record.data.activity] = (tally[record.data.activity] || 0) + 1; return Object.entries(tally).sort((a, b) => b[1] - a[1])[0]?.[0] || ''; };
  const councilInput = view => ({ states: view.states, settings: view.settings, free: view.free.spans, curve: view.curve, arrears: councilMemory(view.states, view.now), weather: wetDays(view.weather), now: view.now, favourite: favourite(), reconciled: recordsOf(life, 'expense').some(record => record.at > view.now - 2 * DAY) });

  // ---- 今天做完了多少（鹤）--------------------------------------------------------------------
  function doneToday(now) {
    const day = beijingDay(now); const held = readJSON(DONE_KEY, null); const tasks = held?.day === day ? held.ids.length : 0;
    const logs = (host.xieyi()?.logs || []).filter(log => log.date === day && log.kind === 'study').length;
    const entries = [...recordsOf(life, 'habit'), ...recordsOf(life, 'move'), ...recordsOf(life, 'read').filter(record => record.data.verdict === 'read'), ...recordsOf(life, 'contact')].filter(record => beijingDay(record.at) === day).length;
    return tasks + logs + entries;
  }
  function onSnapshot(before, next) {
    const was = new Map((before?.tasks || []).map(task => [task.id, task.status])); const day = beijingDay(clock());
    const held = readJSON(DONE_KEY, null); const ids = new Set(held?.day === day ? held.ids : []); let changed = false;
    for (const task of next.tasks || []) {
      if (task.status === 'completed' && was.has(task.id) && was.get(task.id) !== 'completed') { ids.add(task.id); changed = true; }
      if (task.status === 'active' && was.get(task.id) === 'completed' && ids.delete(task.id)) changed = true;
    }
    if (changed) writeJSON(DONE_KEY, { day, ids: [...ids] });
    council = null; phase = '';
    horizonRetry = 0; render();
  }

  // ---- 取数 ----------------------------------------------------------------------------
  async function refreshHorizon() {
    if (!visible()) return;
    const now = clock(); const from = dayStart(now); const { revision } = host.snapshot(); const key = `${from}|${revision}`;
    if ((horizon && horizon.from === from && horizon.revision === revision) || horizonBusy === key) return;
    if (clock() < horizonRetry) return;
    horizonBusy = key;
    try { const result = await host.calendar(from, from + 7 * DAY); if (horizonBusy === key) { horizon = { from, revision, result }; render(); } } catch { horizonRetry = clock() + MINUTE; /* 用本机清单兜底，一分钟后再取 */ } finally { if (horizonBusy === key) horizonBusy = ''; }
  }
  async function refreshSky() { const { city } = settingsOf(life); if (!city || !visible()) return; try { await sky.refresh(city); render(); } catch { /* 天气取不到就照旧 */ } }
  async function refreshPapers(force = false) {
    const { topics } = settingsOf(life); const { cats } = wants(topics); const key = [...cats].sort().join(',');
    if (!key || route() !== 'today') return;
    const day = beijingDay(clock()); const held = readJSON(PAPERS_KEY, null);
    if (!force && papers.cats === key && papers.state === 'offline' && clock() - papers.triedAt < 10 * MINUTE) return;
    if (!force && papers.cats === key && papers.day === day && ['ready', 'loading'].includes(papers.state)) return;
    if (!force && held?.day === day && held.cats === key && held.list?.length) { papers = { ...held, state: 'ready' }; pickPapers(); return; }
    papers = { state: 'loading', list: [], cats: key, day }; renderToday();
    try {
      const pool = await host.request(`/api/v3/papers?cats=${encodeURIComponent(key)}`);
      if (!pool.papers?.length) throw new Error('empty'); // 空池子不当作今天的结果存下
      papers = { state: 'ready', list: pool.papers, cats: key, day }; writeJSON(PAPERS_KEY, { list: papers.list, cats: key, day });
    } catch { papers = { state: 'offline', list: [], cats: key, day, triedAt: clock() }; }
    pickPapers();
  }
  function pickPapers() { papers.picked = choose(papers.list || [], { life, topics: settingsOf(life).topics, now: clock() }); papers.open = 0; renderToday(); }

  // ---- 页面 ----------------------------------------------------------------------------
  const route = () => doc.documentElement.dataset.current;
  const visible = () => ['today', 'council'].includes(route());
  const typing = root => { const active = doc.activeElement; return Boolean(active && root?.contains(active) && active.matches('input:not([type=checkbox]):not([type=range]), textarea, select')); };
  function paint(node, html) { if (!node || node._html === html) return; node._html = html; node.innerHTML = html; }

  function renderToday() {
    if (route() !== 'today') return;
    const root = $('todayView'); if (!root) return;
    if (!root.firstElementChild) { root.innerHTML = todayShell(); wireScene(); hint(); }
    const view = picture(); const { now, snapshot, result, curve } = view; const day = dayStart(now);
    const items = dayItems({ result, snapshot, day }); const tomorrow = dayItems({ result, snapshot, day: day + DAY }).filter(item => item.type !== 'deadline');
    const deadlines = deadlinesAhead(snapshot, now); const loose = looseTasks(snapshot, day);
    const term = solarTerm(now); const weather = view.weather; const wx = weather ? weatherOf(weather.now.code) : null;
    const exams = examsAhead(snapshot, now); const lastNight = nights(life, now, 2).find(night => night.day === day);
    const me = host.xieyi().card || null; const count = countdown({ exams, list: dayList({ days: host.xieyi().days, card: me, people: peopleIn(view) }), now });
    const voice = dayVoice({ now, exams, days: count.ahead.filter(item => !item.exam), name: me?.name || '', items, done: doneToday(now), holiday: publicHoliday(now), festival: festivalName(now), term, weather: wx, sleptMinutes: lastNight?.minutes ?? null });
    paint($('todayHead'), headMarkup({ voice, count, now, lunar: lunarDate(now), term, nine: nines(now), sky: weather && { ...weather, text: skyLine(weather, now) }, skyWord: wx?.word || '', city: view.city, line: dayLine({ items, now, curve, term }) }) + (popover === 'city' ? cityMarkup(CITIES, view.city) : ''));
    const legendOpen = $('todayLegend').querySelector('details')?.open; paint($('todayLegend'), legendMarkup({ curve, done: doneToday(now) })); if (legendOpen) $('todayLegend').querySelector('details').open = true;
    paintScene(view, items, wx);
    if (said?.gone) said = null; // 在研墨里撤掉的，这里也不再写着
    paint($('todaySaid'), saidMarkup(said));
    const body = $('todayBody'); if (typing(body)) return;
    const wake = curve.wake; const first = tomorrow[0] || null;
    const today = entriesOf(life).filter(record => beijingDay(record.at) === beijingDay(now) && !(record.kind === 'read' && record.data.verdict !== 'read'));
    const card = nowCard({ items, tasks: [...loose, ...deadlines], first, need: view.settings.sleepNeed, now, energy: curve.at(beijingHour(now)), until: closing(host.snapshot(), now) });
    const days = Array.from({ length: 7 }, (_, index) => { const at = day + index * DAY; const list = dayItems({ result, snapshot, day: at }); const placed = new Set(list.filter(item => item.type === 'work').map(item => item.id)); return { day: at, items: list.filter(item => !(item.type === 'deadline' && placed.has(item.id) && isPinned(snapshot.tasks.find(task => task.id === item.id)))), light: looseTasks(snapshot, at).filter(task => !placed.has(task.id)) }; });
    paint(body, bodyMarkup({ week: weekStripMarkup({ now, days }), card, hasWindow: Boolean(snapshot.daily_window), items, loose, deadlines, later: deadlinesLater(snapshot, now), now, offline: !result && Boolean(items.length), today, habits: habitsOf(life, now), slept: nights(life, now, 2).some(night => night.day === day), wakeGuess: { from: '23:30', to: `${String(Math.floor(wake)).padStart(2, '0')}:${wake % 1 >= 0.5 ? '30' : '00'}` }, states: view.states, banner: bannerMarkup(),
      wendao: { papers: papers.picked || [], topics: view.settings.topics, state: popover === 'topics' ? 'choosing' : papers.state, open: papers.open || 0 } }));
  }
  /** 登录后，未登录时记的那些要不要并进来，由用户说。 */
  function guestLife() { if (scope === 'guest' || readJSON('sixu.life.guest.declined', '') === scope) return null; const guest = createLifeStore({ storage: host.storage, scope: 'guest' }).read(); return countEntries(guest) ? guest : null; }
  function takeGuest() { const guest = createLifeStore({ storage: host.storage, scope: 'guest' }); if (!save(absorb(life, Object.values(guest.read().records)))) return; // 没存进去就别动原来那份
    guest.write(emptyLife()); render(); host.tell('登录前记的都并进来了。'); }
  function leaveGuest() { writeJSON('sixu.life.guest.declined', scope); render(); }
  function bannerMarkup() { const guest = guestLife(); return guest ? `<div class="lf-banner"><p>这台设备上有 ${countEntries(guest)} 条登录前记的日常，要并进这个账号吗？</p><div class="lf-actions"><button type="button" class="lf-primary" data-td="guest-in" data-cn="guest-in">并进来</button><button type="button" class="lf-link" data-td="guest-no" data-cn="guest-no">不是我的</button></div></div>` : ''; }

  function renderCouncil() {
    if (route() !== 'council') return;
    const root = $('councilView'); if (!root) return;
    if (!root.firstElementChild) root.innerHTML = councilShell();
    const video = root.querySelector('.cn-video'); if (!calm && !navigator.connection?.saveData) { if (video.preload === 'none') { video.preload = 'auto'; video.load(); } video.play?.()?.catch?.(() => {}); }
    const view = picture();
    paint($('councilBanner'), bannerMarkup());
    paint($('councilSeats'), seatsMarkup({ states: view.states, settings: view.settings, voices: voices({ states: view.states, weights: view.settings.weights, arrears: councilMemory(view.states, view.now) }), open: openOffice }));
    const undefinedDays = !view.free.spans && phase === 'undefined';
    if (phase !== 'running') paint($('councilTable'), tableMarkup({ council, adopted, phase, step, undefinedDays, planned: plannedTasks(view.result) }));
    const total = view.free.spans?.reduce((sum, span) => sum + (span.end - span.start) / MINUTE, 0);
    $('councilLead').textContent = view.free.spans ? `七天里空着 ${minutesText(total)}` : '';
    if (!typing($('councilOffer'))) paint($('councilOffer'), offerMarkup({ form: offer.form, verdict: offer.verdict, day: beijingDay(view.now) }));
    if (!typing($('councilDossier'))) paint($('councilDossier'), openOffice ? dossierMarkup({ id: openOffice, states: view.states, life, settings: view.settings, habits: habitsOf(life, view.now), now: view.now }) : '');
    renderSeal();
  }
  function renderSeal() { const node = $('councilSeal'); if (!node || typing(node)) return; paint(node, sealMarkup({ signedIn: Boolean(sync), status: sync?.status() || { state: 'off' }, busy: sealBusy, reset: sealReset, count: Object.values(life.records).filter(record => !record.del).length })); }
  function render() { renderToday(); renderCouncil(); refreshHorizon(); follow(); }
  /** 城市和方向也可能从别处来：恢复备份、印信同步、登录并入。换了就重新取，不只在进页面时取。 */
  function follow() {
    if (!visible()) return;
    const { city, topics } = settingsOf(life); const tag = JSON.stringify([city?.name || '', topics]);
    if (tag === followed) return;
    followed = tag; refreshSky(); refreshPapers();
  }

  // ---- 画面 ----------------------------------------------------------------------------
  let sceneBox = { view: 2.4, world: 1 };
  function measure() { const node = $('todayView')?.querySelector('.td-stage'); if (!node) return; const box = node.getBoundingClientRect(); if (!box.height) return; const view = box.width / box.height; sceneBox = { view, world: Math.max(1, 2.5 / view), width: box.width }; }
  const toLeft = x => { const { view, world } = sceneBox; return ((x * view * world - pan * (view * world - view)) / view) * 100; };
  const centred = now => { const { world } = sceneBox; return world <= 1 ? 0 : Math.min(1, Math.max(0, (hourToX(beijingHour(now)) * world - 0.5) / (world - 1))); };
  function wireScene() {
    const box = $('todayView').querySelector('.td-scene'); measure();
    if (!sceneTried) { sceneTried = true; }
    scene = createScene($('todayCanvas'), { calm, onReady: () => { box.classList.add('is-live'); renderToday(); }, onFail: () => box.classList.add('is-still') });
    if (!scene) box.classList.add('is-still');
    cranes = createCranes($('todayCranes'), { calm });
    // 老内核没有这两个观察器：画一直动、宽度变了不重排，但页面照样能用
    if (typeof IntersectionObserver === 'function') new IntersectionObserver(entries => { sceneShown = entries.at(-1).isIntersecting; motion(); }).observe(box); else sceneShown = true;
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => { const { width } = sceneBox; measure(); if (width !== sceneBox.width) pan = null; renderToday(); }).observe(box); // 宽度变了就重新对准此刻
    // 窄屏上画比屏幕宽：横着拖就能看早晚
    let from = null;
    box.addEventListener('pointerdown', event => { if (sceneBox.world <= 1 || event.target.closest('button, .td-pop, details')) return; from = { x: event.clientX, y: event.clientY, pan }; });
    box.addEventListener('pointermove', event => { if (!from) return; const dx = event.clientX - from.x; if (!dragging && Math.abs(dx) < 8) return; if (!dragging) { dragging = true; box.setPointerCapture?.(event.pointerId); } pan = Math.min(1, Math.max(0, from.pan - dx / (sceneBox.width * (sceneBox.world - 1)))); renderToday(); });
    const drop = () => { from = null; window.setTimeout(() => { dragging = false; }, 0); };
    box.addEventListener('pointerup', drop); box.addEventListener('pointercancel', drop);
    box.addEventListener('click', event => { if (dragging) { event.preventDefault(); event.stopPropagation(); } }, true);
    opening();
  }
  function motion() { const on = sceneShown && route() === 'today' && !doc.hidden; scene?.play(on); cranes?.play(on); }
  /** 左上那几行字长了，会盖到山上的「神清」「易困」：把小字往下让到字的下面。 */
  function clearNotes() {
    const words = [...($('todayHead')?.querySelectorAll('.td-date :is(p, b, small)') || [])].map(node => { const range = doc.createRange(); range.selectNodeContents(node); return range.getBoundingClientRect?.(); }).filter(box => box?.width);
    for (const note of $('todayPins')?.querySelectorAll('.td-note') || []) {
      note.style.removeProperty('--push'); const own = note.getBoundingClientRect(); let push = 0;
      for (const box of words) if (box.right + 8 > own.left && box.left - 8 < own.right && box.bottom + 6 > own.top + push && box.top - 6 < own.bottom + push) push = box.bottom + 6 - own.top;
      if (push > 0) note.style.setProperty('--push', `${Math.ceil(push)}px`);
    }
  }
  function paintScene(view, items, wx) {
    const { now, curve } = view; if (pan === null) pan = centred(now);
    const place = view.city || undefined; const altitude = sunAltitude(now, place); const times = sunTimes(now, place); const light = lightAt(altitude, wx?.cloud || 0);
    const k = times.rise && times.set ? Math.min(1, Math.max(0, (now - times.rise) / (times.set - times.rise))) : 0.5; const moon = moonPhase(now);
    const moonAt = ((now - dayStart(now)) / DAY + 1.5 - moon.phase) % 1; // 满月子夜当空，新月随日
    const here = hourToX(beijingHour(now)); const box = $('todayView').querySelector('.td-scene');
    box.classList.toggle('is-night', light.night > 0.45); box.classList.toggle('is-late', toLeft(here) > 66); box.style.setProperty('--sky-top', `rgb(${light.top.map(v => Math.round(v * 255)).join(' ')})`); box.style.setProperty('--sky-low', `rgb(${light.low.map(v => Math.round(v * 255)).join(' ')})`);
    scene?.update({ points: curve.points, band: curve.band, wake: hourToX(curve.wake), now: here, light, weather: wx, pan, world: sceneBox.world, sun: { x: hourToX(beijingHour(now)), y: 0.5 + 0.38 * Math.sin(Math.PI * k), a: Math.min(1, Math.max(0, (altitude + 3) / 3)) }, moon: { x: 0.2 + 0.6 * moonAt, y: 0.84, a: Math.min(1, Math.max(0, (-2 - altitude) / 5)), phase: moon.phase } });
    cranes?.tone(light.night > 0.45 ? '#d9e0e6' : '#24323c'); cranes?.set(Math.min(16, doneToday(now)));
    paint($('todayPins'), pinsMarkup({ items, now, day: dayStart(now), toLeft, curve, ridge: x => scene?.ridge(x) ?? 0.5, narrow: sceneBox.view < 1.5 }));
    clearNotes();
    motion();
  }
  /** 每天第一次打开，先看一遍开卷：墨在绢上晕开成山水。点一下、按任意键都能跳过。 */
  function opening() {
    const box = $('todayOpening'); const today = beijingDay(clock());
    if (!box || calm || navigator.connection?.saveData || readJSON(OPENING_KEY, '') === today || doc.hidden) return;
    writeJSON(OPENING_KEY, today);
    if (doc.documentElement.classList.contains('koi-run')) return; // 刚从首页跟着墨鱼进来，已经看过一场了，不再叠一场
    box.innerHTML = '<video muted playsinline preload="auto" aria-hidden="true"><source src="./assets/life/opening.webm" type="video/webm"><source src="./assets/life/opening.mp4" type="video/mp4"></video><button type="button">跳过</button>';
    const video = box.querySelector('video'); box.hidden = false; let over = false;
    const end = () => { if (over) return; over = true; doc.removeEventListener('keydown', end); box.classList.add('is-over'); scene?.replay(); window.setTimeout(() => { box.hidden = true; box.innerHTML = ''; box.classList.remove('is-over'); }, 900); };
    video.addEventListener('ended', end); video.addEventListener('error', end, true); box.addEventListener('click', end); doc.addEventListener('keydown', end);
    video.addEventListener('timeupdate', () => { if (video.currentTime > 3.3) end(); });
    window.setTimeout(end, 5200); video.play().catch(end);
  }
  function hint() { const input = $('todaySayInput'); let i = Math.floor(clock() / MINUTE) % SAY_HINTS.length; const next = () => { if (input && !input.value) input.placeholder = `说一句，比如：${SAY_HINTS[i % SAY_HINTS.length]}`; i += 1; }; next(); window.setInterval(() => { if (route() === 'today' && !doc.hidden && doc.activeElement !== input) next(); }, 6000); }

  // ---- 一句话入库 -------------------------------------------------------------------------
  /** 认出来的直接记下（随时能撤），没认出来的原样交还。返回 { entries, rest, undo, newcomers }。 */
  function capture(text) {
    const now = clock(); const { entries, rest } = parseLine(text, { now, life });
    if (!entries.length) return { entries, rest, newcomers: [], undo: () => {} };
    let next = life; const ids = []; const logs = []; let xieyi = host.xieyi();
    for (const entry of entries) {
      if (entry.kind === 'study') { const before = new Set(xieyi.logs.map(log => log.id)); xieyi = addTimeLog(xieyi, { kind: 'study', title: entry.data.title, minutes: entry.data.minutes, date: beijingDay(entry.at) }); logs.push(...xieyi.logs.filter(log => !before.has(log.id)).map(log => log.id)); continue; }
      const [after, record] = putRecord(next, { kind: entry.kind, data: entry.data, at: entry.at, src: text }, now); next = after; ids.push(record.id);
    }
    if (logs.length) host.commitXieyi(xieyi);
    save(next);
    const known = new Set(recordsOf(life, 'person').map(person => person.data.name));
    const newcomers = [...new Set(entries.filter(entry => entry.kind === 'contact').map(entry => entry.data.person))].filter(name => !known.has(name));
    const turn = memory += 1;
    return { turn, entries, rest, newcomers, undo: () => { let back = life; for (const id of ids) back = dropRecord(back, id, clock()); save(back); if (logs.length) { let without = host.xieyi(); for (const id of logs) without = removeTimeLog(without, id); host.commitXieyi(without); } } };
  }

  // ---- 议序 ----------------------------------------------------------------------------
  function hold() {
    const view = picture(); window.clearInterval(runTimer);
    if (!view.free.spans) { phase = 'undefined'; council = null; renderCouncil(); return; }
    council = holdCouncil(councilInput(view)); adopted = new Map(); step = 0;
    const table = $('councilTable');
    if (calm || council.history.length < 3) { phase = 'done'; renderCouncil(); table.scrollIntoView({ block: 'nearest' }); return; }
    phase = 'running'; table._html = ''; paint(table, tableMarkup({ council, adopted, phase, step })); table.scrollIntoView({ behavior: 'smooth', block: 'center' });
    // 轮次很多时挑着放：前面变化大，后面变化小
    const frames = council.history.slice(0, 26);
    runTimer = window.setInterval(() => {
      step += 1;
      if (step >= frames.length || route() !== 'council') { window.clearInterval(runTimer); phase = 'done'; renderCouncil(); return; }
      const frame = frames[step]; const bars = $('cnShare')?.children; if (!bars) return;
      const total = frame.share.reduce((a, b) => a + b, 0) || 1;
      [...bars].forEach((bar, i) => { bar.style.flexGrow = Math.max(0.0001, frame.share[i] / total).toFixed(4); });
      $('cnRound').textContent = `第 ${frame.round} 轮，离最优还差 ${frame.gap < 0.0001 ? '不到 0.01' : (frame.gap * 100).toFixed(2)}%`;
      const top = Math.max(...frame.prices, 1e-9); const cells = $('cnHeat').querySelectorAll('.cn-cell:not(.is-none)');
      const order = heatOrder(council); cells.forEach((cell, i) => cell.style.setProperty('--v', (frame.prices[order[i]] / top).toFixed(3)));
    }, 110);
  }
  const heatOrder = value => { const days = [...new Set(value.slots.map(slot => slot.day))]; return ['chen', 'wu', 'bu', 'mu'].flatMap(period => days.map(day => value.slots.findIndex(slot => slot.day === day && slot.period === period))).filter(j => j >= 0); };
  function adopt(ids) {
    const view = picture(); let next = view.snapshot; let count = 0; let skipped = '';
    for (const block of council.blocks.filter(item => ids.includes(item.id) && !adopted.has(item.id))) {
      // 议定之后清单可能又变了：入画前拿现在的空闲再核一遍
      const problems = auditDraft([block], { free: view.free.spans || [], now: clock(), reserve: 0, from: clock(), to: council.to });
      if (problems.length) { skipped = problems[0]; continue; }
      const known = new Set(next.events.map(event => event.id));
      next = addEvent(next, { kind: 'appointment', title: block.title.replace(/^志：/, ''), start_at: isoBeijing(block.start), end_at: isoBeijing(block.end), notes: [`六司议定 · ${officeOf(block.office).name}：${block.why}`] });
      adopted.set(block.id, next.events.find(event => !known.has(event.id)).id); count += 1;
    }
    const keep = council; const held = adopted; if (count) { host.commitSnapshot(next); council = keep; adopted = held; phase = 'done'; }
    renderCouncil(); host.tell(count ? `${count} 段已放进日历。${skipped ? `另有一段没放：${skipped}。` : ''}` : skipped ? `没有放进去：${skipped}，重新开议一次。` : '', skipped && !count ? 'warning' : '');
  }
  function unadopt(id) { const event = adopted.get(id); if (!event) return; const keep = council; adopted.delete(id); const held = adopted; host.commitSnapshot(removeItem(host.snapshot(), event)); council = keep; adopted = held; phase = 'done'; renderCouncil(); }
  function weigh(form) {
    const view = picture(); offer.form = form;
    if (!view.free.spans) { host.tell('先定一下每天的作息，才知道空闲有多少。', 'warning'); return; }
    const at = time => Date.parse(`${form.date}T${time}:00+08:00`);
    const timed = form.date && form.from && form.to; const span = timed ? { start: at(form.from), end: at(form.to) + (form.to <= form.from ? DAY : 0) } : null;
    const minutes = span ? (span.end - span.start) / MINUTE : Math.round((Number(form.minutes) || 0) * 60);
    if (!(minutes > 0)) { host.tell('填上从几点到几点，或者大约几小时。', 'warning'); return; }
    if (span && span.start < view.now) { host.tell('这段时间已经过去了，换一个。', 'warning'); return; }
    if (span && span.end > dayStart(view.now) + 7 * DAY) { host.tell('只掂量得了七天以内的事，太远的先记下来。', 'warning'); return; }
    offer.verdict = { what: form.what.trim(), span, canAdopt: Boolean(span), weigh: weighOffer({ ...councilInput(view), offer: { ...(span || {}), minutes, cost: Number(form.cost) || 0 }, book: ledger(life, view.now) }) };
    renderCouncil(); $('cnVerdict')?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'nearest' });
  }

  // ---- 点按 ----------------------------------------------------------------------------
  const complete = id => { const task = host.snapshot().tasks.find(item => item.id === id); if (!task) return; host.commitSnapshot(updateTask(host.snapshot(), id, { status: 'completed' })); host.tell(`「${task.title}」做完了，放走一只鹤。`); };
  function onToday(event) {
    const date = event.target.closest('[data-ws-day]'); if (date) { host.openDay?.(date.dataset.wsDay); return; } // 链接照常翻到日历，这里只先把那一周摆好
    const button = event.target.closest('[data-td]'); if (!button || button.tagName === 'FORM') return;
    const { td, id, name } = button.dataset; const now = clock();
    if (td === 'score') { put(button.dataset.kind, { score: Number(button.dataset.score) }, now); host.tell(button.dataset.kind === 'mood' ? '心情记下了。' : '精神记下了，山形跟着调了一点。'); }
    else if (td === 'habit') { const day = beijingDay(now); const held = recordsOf(life, 'habit').filter(record => record.data.routine === id && beijingDay(record.at) === day); if (held.length) { let next = life; for (const record of held) next = dropRecord(next, record.id, now); save(next); } else put('habit', { routine: id }, now); }
    else if (td === 'drop') { const before = life.records[id]; save(dropRecord(life, id, now)); undoable(`删了「${entryText(before)}」`, () => save(restoreRecord(life, id, before, clock()))); }
    else if (td === 'undo-said') { said?.undo?.(); said = null; renderToday(); $('todaySayInput').focus(); }
    else if (td === 'befriend') { put('person', { name, cadence: 14 }); said.newcomers = said.newcomers.filter(item => item !== name); renderToday(); host.tell(`两周没联系${name}，司亲会提醒你。频率可以在六司里改。`); }
    else if (td === 'done') complete(id);
    else if (td === 'focus') host.openFocus();
    else if (td === 'scroll-log') $('tdLog')?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'center' });
    else if (td === 'window') host.useDefaultWindow();
    else if (td === 'office') { openOffice = id; window.SixuRouter?.go('council'); window.setTimeout(() => $('councilDossier')?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' }), 120); }
    else if (td === 'city') { popover = popover === 'city' ? '' : 'city'; renderToday(); }
    else if (td === 'pop-close') { popover = ''; renderToday(); }
    else if (td === 'city-pick') { popover = ''; save(setSetting(life, 'city', CITIES.find(city => city.name === name) || null, now)); }
    else if (td === 'topics') { popover = popover === 'topics' ? '' : 'topics'; renderToday(); }
    else if (td === 'papers-retry') refreshPapers(true);
    else if (td === 'paper-open') { papers.open = Number(button.dataset.i); renderToday(); }
    else if (td === 'paper') { const paper = papers.picked.find(item => item.id === id); if (!paper) return; const { verdict } = button.dataset; put('read', { title: paper.title, url: paper.url, ref: paper.id, verdict }, now); papers.picked = papers.picked.filter(item => item !== paper); papers.open = 0; if (papers.picked.length < 2) pickPapers(); else renderToday(); host.tell(verdict === 'read' ? '记在司志名下了。' : verdict === 'later' ? '留着了，在六司的司志案卷里找得到。' : '知道了，以后少推这类。'); }
    else if (td === 'guest-in') takeGuest();
    else if (td === 'guest-no') leaveGuest();
  }
  function undoable(text, act) { said = { entries: [], rest: '', newcomers: [], undo: act }; const node = $('todaySaid'); said = null; if (node && route() === 'today') { node._html = ''; node.innerHTML = `<p><b>${esc(text)}</b><button type="button" class="lf-link">放回来</button></p>`; node.querySelector('button').addEventListener('click', () => { node.innerHTML = ''; act(); }); } }
  const fields = form => Object.fromEntries(new FormData(form));
  function onTodaySubmit(event) {
    event.preventDefault(); const form = event.target; const now = clock();
    if (form.id === 'todaySay') {
      const text = form.elements.line.value.trim(); if (!text) return;
      form.reset(); const caught = host.say(text); said = caught.entries.length ? caught : null; renderToday(); return;
    }
    const data = fields(form); const kind = form.dataset.tdForm;
    if (kind === 'sleep') { const day = dayStart(now); const time = value => { const [h, m] = value.split(':').map(Number); return h * HOUR + m * MINUTE; }; const to = day + time(data.to); let from = day + time(data.from); if (from >= to) from -= DAY; const minutes = (to - from) / MINUTE; if (minutes < 20 || minutes > 1200) { host.tell('这两个时间对不上，再看一眼。', 'warning'); return; } form.querySelector('button').focus(); doc.activeElement?.blur?.(); put('sleep', { minutes, from, to }, Math.min(to, now)); host.tell(`昨晚睡了 ${minutesText(minutes)}，今天的山形重画了。`); }
    else if (kind === 'diary') { if (!data.line.trim()) return; doc.activeElement?.blur?.(); put('diary', { line: data.line }, now); host.tell('收好了，明天见。'); }
    else if (kind === 'topics') { const own = data.own.split(/[,，;；\n]+/).map(word => word.trim()).filter(Boolean); const topics = [...FIELDS.map(field => field.id).filter(id => form.querySelector(`[value="${id}"]`).checked), ...own]; if (!topics.length) { host.tell('至少选一个方向。', 'warning'); return; } doc.activeElement?.blur?.(); popover = ''; save(setSetting(life, 'topics', topics, now)); refreshPapers(); }
  }
  async function onCouncil(event) {
    const button = event.target.closest('[data-cn]'); if (!button) return;
    const { cn, id } = button.dataset; const now = clock();
    if (cn === 'hold') hold();
    else if (cn === 'guest-in') takeGuest();
    else if (cn === 'guest-no') leaveGuest();
    else if (cn === 'window') { phase = ''; host.useDefaultWindow(); hold(); }
    else if (cn === 'dossier') { openOffice = openOffice === id ? '' : id; renderCouncil(); if (openOffice) { $('councilDossier').scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'nearest' }); $('cnDossierTitle')?.focus({ preventScroll: true }); } }
    else if (cn === 'dossier-close') { openOffice = ''; renderCouncil(); }
    else if (cn === 'weight') { const settings = settingsOf(life); save(setSetting(life, 'weights', { ...settings.weights, [id]: Number(button.dataset.v) }, now)); }
    else if (cn === 'adopt') adopt([id]);
    else if (cn === 'adopt-all') adopt(council.blocks.map(block => block.id));
    else if (cn === 'unadopt') unadopt(id);
    else if (cn === 'score' || button.dataset.td === 'score') put(button.dataset.kind, { score: Number(button.dataset.score) }, now);
    else if (cn === 'drop') { const before = life.records[id]; if (!before) return; save(dropRecord(life, id, now)); host.tell('删去了一条。'); }
    else if (cn === 'met') put('contact', { person: button.dataset.name, way: '消息' }, now);
    else if (cn === 'read') { const record = life.records[id]; if (record) put('read', { ...record.data, verdict: 'read' }, now, id); }
    else if (cn === 'offer-no') { offer = { form: {}, verdict: null }; renderCouncil(); host.tell('好，这段时间还是你的。'); }
    else if (cn === 'offer-ink') { const { what, weigh: result } = offer.verdict; offer = { form: {}, verdict: null }; renderCouncil(); host.openInk(`${what}，大约${result.minutes >= 60 ? `${Math.round(result.minutes / 30) / 2} 小时` : `${result.minutes} 分钟`}`, false); }
    else if (cn === 'offer-yes') { const { what, span, weigh: result } = offer.verdict; host.commitSnapshot(addEvent(host.snapshot(), { kind: 'appointment', title: what, start_at: isoBeijing(span.start), end_at: isoBeijing(span.end), notes: result.wallet ? [`预计花费 ${result.wallet.cost} 元`] : [] })); offer = { form: {}, verdict: null }; renderCouncil(); host.tell(`「${what}」放进日历了。`); }
    else if (cn === 'seal-sync') { await sync.sync(); renderSeal(); }
    else if (cn === 'seal-forget') { await sync.forget(); renderSeal(); }
    else if (cn === 'seal-reset') { sealReset = true; renderSeal(); }
    else if (cn === 'seal-back') { sealReset = false; renderSeal(); }
    else if (cn === 'seal-remove') { if (!window.confirm('删除云端的密文并关掉同步？这台设备上的记录不受影响，其他设备不再更新。')) return; await sync.remove().catch(error => host.tell(error.message, 'error')); renderSeal(); }
  }
  async function onCouncilSubmit(event) {
    event.preventDefault(); const form = event.target; const kind = form.dataset.cnForm; const data = fields(form); const now = clock();
    if (kind === 'offer') { doc.activeElement?.blur?.(); weigh(data); return; }
    if (kind?.startsWith('seal-')) {
      sealBusy = true; const phrase = data.phrase; form.reset(); doc.activeElement?.blur?.(); renderSeal(); await new Promise(resolve => window.setTimeout(resolve, 30));
      try { await (kind === 'seal-new' ? sync.create(phrase) : kind === 'seal-open' ? sync.unlock(phrase) : sync.reset(phrase)); sealReset = false; host.tell('印信已开，记录锁好再上云。'); } catch (error) { host.tell(error.message, 'error'); if (error.code === 'vault_exists') await sync.look().catch(() => {}); }
      sealBusy = false; renderSeal(); render(); return;
    }
    try {
      if (kind === 'goal') { const week = weekStartOf(now); host.commitXieyi(addGoal(host.xieyi(), { horizon: data.horizon, periodKey: periodKeyFor(data.horizon, week), title: data.title })); doc.activeElement?.blur?.(); renderCouncil(); return; }
      if (kind === 'person') { const birthday = data.birthday ? data.birthday.split('-').map(part => part.padStart(2, '0')).join('-') : ''; doc.activeElement?.blur?.(); put('person', { name: data.name, relation: data.relation, cadence: Number(data.cadence), birthday }); } else if (kind === 'routine') { doc.activeElement?.blur?.(); put('routine', { name: data.name, office: data.office, perWeek: Number(data.perWeek) }); } else if (kind === 'bill') { doc.activeElement?.blur?.(); put('bill', { name: data.name, amount: Number(data.amount), day: Number(data.day) }); } else if (kind === 'expense') { doc.activeElement?.blur?.(); put('expense', { amount: Number(data.amount), category: data.category, note: data.note }, now); }
    } catch (error) { host.tell(error.message, 'warning'); }
  }
  function onCouncilChange(event) {
    const input = event.target; const key = input.dataset.cnSet || input.dataset.cnRange; if (!key) return;
    const value = input.dataset.cnRange ? Number(input.value) / 100 : input.value === '' ? null : Number(input.value) * (Number(input.dataset.scale) || 1);
    try { doc.activeElement?.blur?.(); save(setSetting(life, key, value, clock())); } catch (error) { host.tell(error.message, 'warning'); }
  }
  $('todayView')?.addEventListener('click', onToday); $('todayView')?.addEventListener('submit', onTodaySubmit);
  $('councilView')?.addEventListener('click', event => { if (event.target.closest('[data-td="score"]')) onToday(event); else onCouncil(event); }); $('councilView')?.addEventListener('submit', onCouncilSubmit); $('councilView')?.addEventListener('change', onCouncilChange);
  $('councilView')?.addEventListener('input', event => { if (event.target.dataset.cnRange === 'reserve') $('cnReserveOut').textContent = `${event.target.value}%`; });

  // ---- 生命周期 -------------------------------------------------------------------------
  function enter() { motion(); const video = $('councilView')?.querySelector('.cn-video'); if (route() !== 'council') video?.pause?.(); if (!visible()) return; if (route() === 'today') pan = null; followed = ''; render(); }
  doc.addEventListener('sixu:route', enter);
  doc.addEventListener('visibilitychange', () => { motion(); if (!doc.hidden && visible()) { render(); refreshHorizon(); refreshSky(); sync?.sync().then(renderSeal); } });
  window.setInterval(() => { if (!doc.hidden && visible() && !dragging) render(); }, 30000);
  function session() {
    const next = lifeScope(host.session()); if (next !== scope) { scope = next; store = createLifeStore({ storage: host.storage, scope }); life = store.read(); horizon = null; council = null; adopted = new Map(); said = null; offer = { form: {}, verdict: null }; }
    sync = makeSync(); sync?.look().then(() => sync.sync()).then(renderSeal, () => {}); render();
  }
  sync?.look().then(() => sync.sync()).then(renderSeal, () => {});
  enter();
  return {
    capture, session, onSnapshot, render,
    /** 惦记着的人，倒数日要数他们的生日。 */
    people: () => peopleIn(picture()),
    /** 研墨调卡片时看一眼：此刻的六司、记录与设置。 */
    glance: () => ({ ...picture(), life, records: kind => recordsOf(life, kind) }),
    /** 备份与恢复：整包搬运；恢复是合并，不会丢掉现在的。 */
    pack: () => JSON.parse(serializeLife(life)),
    unpack(raw) { if (!raw) return 0; const incoming = readLife(raw); save(absorb(life, Object.values(incoming.records).map(cleanRecord).filter(Boolean))); return countEntries(incoming); },
    size: () => countEntries(life),
    /** 锻炼只有这一本账：今日说一句、六司里记、观澜里手记，都落在司身。没有时长的（只说了公里）不算进来。 */
    moves: () => recordsOf(life, 'move').filter(record => record.data.minutes > 0).map(record => ({ id: record.id, activity: record.data.activity, minutes: record.data.minutes, date: beijingDay(record.at), at: record.at })),
    moveTarget: () => settingsOf(life).moveTarget,
    logMove({ activity, minutes, date }) {
      const now = clock(); const today = beijingDay(now);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !Number.isFinite(dayStart(date))) throw new Error('日期无效');
      if (date > today) throw new Error('那天还没到，练过了再记');
      if (!(minutes >= 1 && minutes <= 720)) throw new Error('时长需在 1 到 720 分钟之间');
      return put('move', { activity, minutes: Math.round(minutes) }, date === today ? now : dayStart(date) + 12 * HOUR);
    },
    dropMove(id) { if (life.records[id]?.kind === 'move') save(dropRecord(life, id, clock())); },
    moneyLine: () => moneyLine(ledger(life, clock())), kinds: KINDS, officesMarkup, heatMarkup, sharesMarkup,
  };
}
