/**
 * Pure Node DOM unit tests for the four-layer workbench: no browser, layout
 * engine, screenshots, HTTP server or live network. fetch and Web Locks are
 * in-memory fakes; API responses are real backend output saved as fixtures.
 * These checks do not claim visual, keyboard or real-browser verification.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { STORAGE_KEY as V2_KEY } from '../task-state.js';
import { TIME_STORAGE_KEY, createTimeSnapshot, addImported, addTask, addEvent, addPersonalTask, serializeTimeSnapshot, updateEvent, updateTask } from '../time-state.js';
import { weekRange, weekStart } from '../calendar.js';

const HTML = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const API = JSON.parse(readFileSync(new URL('./fixtures/v3-api.json', import.meta.url), 'utf8'));
const CALENDAR = JSON.parse(readFileSync(new URL('./fixtures/calendar-v3.json', import.meta.url), 'utf8')).result;
const BASE = 'https://sixu-api.invalid';
const CAPABILITIES = ['time_layers_v3', 'timetable_v3'];
let instance = 0;
const settle = async (ms = 320) => { await sleep(ms); for (let turn = 0; turn < 6; turn += 1) await sleep(0); };

/** A calendar answer shaped like the real one, with task states derived from the posted snapshot. */
function calendarAnswer(body) {
  const tasks = body.snapshot.tasks.map(task => ({ id: task.id, estimate_minutes: task.estimate_minutes, scheduled_minutes: 0, assumptions: [],
    state: task.status !== 'active' ? task.status : task.deadline_at === null ? 'deadline_undefined' : task.estimate_minutes === null ? 'estimate_undefined' : 'scheduled' }));
  const answer = { ...structuredClone(CALENDAR), revision: body.snapshot.revision, range: body.range, tasks };
  // Align the fixture's Monday conflict date to the requested week so weekly conflict scoping matches real backend output.
  if (body.range?.from && body.range.from !== '2026-11-09') {
    const swap = value => typeof value === 'string' ? value.replaceAll('2026-11-09', body.range.from) : value;
    for (const conflict of answer.conflicts) {
      conflict.start = swap(conflict.start);
      conflict.end = swap(conflict.end);
      for (const item of conflict.items) { item.id = swap(item.id); item.start = swap(item.start); item.end = swap(item.end); }
    }
  }
  return answer;
}

/** 样例通知里的日子都在 2026 年 11 月。过了日子的事会收进旧墨，所以这类测试把钟拨回那时，走得和真的一样快。 */
function setClock(t, at) {
  const Real = globalThis.Date; const shift = Real.parse(at) - Real.now();
  globalThis.Date = class extends Real { constructor(...args) { super(...(args.length ? args : [Real.now() + shift])); } static now() { return Real.now() + shift; } };
  t.after(() => { globalThis.Date = Real; });
}
async function boot(t, { routes = {}, health = {}, initial = {}, ocrEngine = null, now = null } = {}) {
  if (now) setClock(t, now);
  const dom = new JSDOM(HTML, { url: 'http://localhost:8873/', runScripts: 'outside-only' });
  const { window } = dom;
  window.CAMPUS_AGENT_API = BASE;
  if (ocrEngine) window.SIXU_OCR_ENGINE = ocrEngine;
  window.URL.createObjectURL = () => 'blob:preview';
  window.URL.revokeObjectURL = () => {};
  window.HTMLElement.prototype.scrollIntoView = function () {};
  window.confirm = () => true;
  const data = new Map(Object.entries(initial));
  const writes = [];
  const storage = {
    getItem(key) { return data.has(key) ? data.get(key) : null; },
    setItem(key, value) { data.set(key, String(value)); writes.push({ key, value: String(value) }); },
    removeItem(key) { data.delete(key); },
  };
  Object.defineProperty(window, 'localStorage', { value: storage, configurable: true });
  Object.defineProperty(window.navigator, 'locks', { value: { async request(name, options, callback) { return callback(); } }, configurable: true });
  const calls = [];
  const fetch = async (url, options = {}) => {
    const path = new URL(url).pathname;
    const body = options.body ? JSON.parse(options.body) : undefined;
    calls.push({ path, body, headers: options.headers || {} });
    let status = 200;
    let payload;
    if (path === '/api/health') payload = { version: '1.13', capabilities: CAPABILITIES, model_extraction: { configured: false }, timetable_model: { configured: false }, ...health };
    else if (routes[path]) [status, payload] = await routes[path](body, options.headers || {});
    else if (path === '/api/v3/calendar') payload = calendarAnswer(body);
    else throw new Error(`Unexpected request: ${path}`);
    return { ok: status < 300, status, async text() { return JSON.stringify(payload); } };
  };
  const globals = { window, document: window.document, location: window.location, navigator: window.navigator, fetch, DOMParser: window.DOMParser };
  const original = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  const errors = [];
  window.addEventListener('error', event => { errors.push(event.error || event.message); event.preventDefault(); });
  t.after(async () => {
    await settle();
    window.close();
    for (const [key, descriptor] of original) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
    assert.deepEqual(errors, [], 'DOM event handlers must not throw');
  });
  await import(`../agent.js?dom-unit=${++instance}`);
  await settle();
  const find = selector => window.document.querySelector(selector);
  const all = selector => [...window.document.querySelectorAll(selector)];
  const click = selector => { const element = find(selector); assert.ok(element, selector); element.click(); };
  const set = (selector, value, type = 'change') => { const element = find(selector); assert.ok(element, selector); element.value = value; element.dispatchEvent(new window.Event(type, { bubbles: true })); };
  const submit = selector => { const form = find(selector); assert.ok(form, selector); form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })); };
  const stored = () => { const raw = data.get(TIME_STORAGE_KEY); return raw ? JSON.parse(raw) : null; };
  return { window, find, all, click, set, submit, calls, data, writes, stored, message: () => find('#appMessage').textContent };
}

/** 去某一页：真站点由 router.js 换页，这里只发同样的信号。 */
async function visit(app, route) {
  app.window.document.documentElement.dataset.current = route;
  app.window.document.dispatchEvent(new app.window.CustomEvent('sixu:route', { detail: route }));
  await settle(80);
}
/** 右上角按钮 → 登录页 → 填表提交；墨收成印、回到来处之后才算完。 */
async function signIn(app, { mode = 'login', clicks = 1 } = {}) {
  const went = [];
  app.window.SixuRouter = { go: route => { went.push(route); void visit(app, route); } };
  app.click('#hdrAccountBtn');
  await settle(60);
  if (mode === 'register') app.click('#enter [data-enter-mode="register"]');
  const form = app.find('#enter [data-enter-form]');
  form.elements.email.value = 'a@edu.cn';
  form.elements.password.value = 'secret123';
  for (let i = 0; i < clicks; i += 1) form.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await settle(1500);
  return went;
}

const extractRoute = (status = 200, payload = API.extract) => ({ '/api/v3/extract': async () => [status, structuredClone(payload)] });
async function imported(t, options = {}) {
  const app = await boot(t, { routes: extractRoute(), now: '2026-11-07T09:00:00+08:00', ...options });
  app.set('#noticeText', API.notice, 'input');
  app.submit('#noticeForm');
  await settle();
  return app;
}

test('a fresh list shows free time as undefined and asks the v3 calendar for the reference week', async t => {
  const app = await boot(t);
  assert.match(app.find('#windowState').textContent, /待书/);
  const request = app.calls.find(call => call.path === '/api/v3/calendar');
  assert.ok(request, 'calendar requested on load');
  assert.equal(request.body.snapshot.schema_version, 3);
  assert.match(request.body.range.from, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(app.find('#calendarView').textContent, /叠墨/);
});

test('the task starter uses only the supplied excerpt, never writes back, and clears when the text changes', async t => {
  // 有截止才是落笔，才出现在诸事里（没定日子的事在锦囊，.135）
  const snapshot = addTask(createTimeSnapshot({ referenceTime: '2026-11-22T09:00:00+08:00' }), { title: '写摄影分析报告', deadline_at: '2026-11-25T18:00:00+08:00' });
  const material = '至少选两张照片。<em>提交 PDF</em>';
  const app = await boot(t, {
    now: '2026-11-22T09:30:00+08:00',
    health: { capabilities: [...CAPABILITIES, 'starter_material_v1'] },
    initial: { [TIME_STORAGE_KEY]: serializeTimeSnapshot(snapshot) },
    routes: { '/api/v3/starter': async () => [200, { action: '选一条原文作为小节标题。', material_brief: { excerpts: [material] } }] },
  });
  const input = '[data-task-starter] textarea[name="material"]';
  app.set(input, material, 'input');
  app.submit('[data-task-starter]');
  await settle();
  const request = app.calls.find(call => call.path === '/api/v3/starter');
  assert.ok(request);
  assert.equal(request.body.material_text, material);
  assert.equal(request.body.mode, 'rules');
  assert.equal(request.body.snapshot, undefined);
  assert.equal(app.find('[data-starter-result]').hidden, false);
  assert.equal(app.find('[data-starter-result] li').textContent, material);
  assert.equal(app.find('[data-starter-result] li em'), null);
  assert.deepEqual(app.stored(), snapshot);
  // 起步卡不写清单；启动时给旧事项补记 first_seen_at（xieyi.itemMeta，第一阶段稳定性修复）不算写回。
  assert.deepEqual(app.writes.filter(w => w.key !== 'sixu.xieyi.v1'), []);
  app.click('[data-starter-copy]');
  await settle();
  const fallback = app.find('[data-starter-copy-fallback]');
  assert.equal(fallback.hidden, false);
  assert.ok(fallback.querySelector('textarea').value.includes(material));
  app.set(input, '修改后的材料', 'input');
  assert.equal(app.find('[data-starter-result]').hidden, true);
});

test('nav: 日常 / 安排 / 取舍 / 回看, 岁时 sits second and is a page of its own; 锦囊 and 青云 are pages too', async t => {
  const app = await boot(t);
  assert.deepEqual(app.all('.page-tabs a').map(tab => [tab.dataset.tab, tab.querySelector('.tab-name').textContent, tab.querySelector('.tab-sub').textContent]),
    [['today', '今朝', '今天要紧的'], ['calendar', '岁时', '日历与倒数'], ['notes', '锦囊', '随手记与笔记'], ['study', '伴读', '和知微坐一会儿'], ['items', '诸事', '全部事项'], ['time', '起居', '课表与作息'], ['council', '六司', '学身心亲财志'], ['goals', '青云', '立志与登山'], ['focus', '观澜', '专注与锻炼'], ['agent', '知己', '名帖与复盘']]);
  assert.deepEqual(app.all('.page-tabs .tab-group').map(group => [group.getAttribute('aria-label'), [...group.querySelectorAll('a')].map(a => a.dataset.tab)]),
    [['日常', ['today', 'calendar', 'notes', 'study']], ['安排', ['items', 'time']], ['取舍', ['council', 'goals']], ['回看', ['focus', 'agent']]]);
  assert.deepEqual(app.all('.dock > *').map(tab => tab.dataset.tab || (tab.hasAttribute('data-ink-open') && '研墨')), ['today', 'calendar', '研墨', 'notes', 'council'], 'phones keep 日历 one thumb away, 研墨 in the middle');
  for (const tab of app.all('.page-tabs a, .dock a')) assert.ok(app.find(`[data-page="${tab.dataset.tab}"]`), `${tab.dataset.tab} has a page`);
  assert.equal(app.find('[data-nav-scroll], .page-arrow, #zuohuaTab'), null, 'no folded scrolls, no page-turning arrows');
  assert.equal(app.find('#openCompanion'), null, '伴读 is a page of its own, not a button in the header');
  assert.equal(app.find('.ink-suggest'), null, '试一试 suggestion list removed from 研墨');
  assert.equal(app.find('a[href="./algorithm.html"]'), null, '计算说明 removed from navigation');
  assert.equal(app.find('[data-page="import"], .subpage-bar'), null, '研墨 is a panel over every page, and 诸事 no longer hangs under it');
  assert.ok(app.find('[data-page="items"] [data-roll="work"]') && app.find('[data-page="items"] [data-roll="event"]'), '诸事 renders double-scroll layout matching 起居');
  assert.ok(app.find('#addPersonal') && app.find('#addTask') && app.find('#addEvent') && app.find('#addAppointment'));
  assert.equal(app.find('.aux-nav'), null, '项目介绍 left the header; the brand mark still links to the landing');
  assert.equal(app.find('.brand-lockup').getAttribute('href'), '#/');
  assert.deepEqual(app.all('.next-step').map(link => link.getAttribute('href')).sort(), ['#/calendar', '#/calendar']);
  assert.deepEqual(app.all('.feature-card').map(card => card.getAttribute('href')), ['#/import', '#/calendar', '#/focus', '#/agent']);
  assert.equal(app.find('.hero-actions .cta').getAttribute('href'), '#/today');
  assert.equal(app.find('.hero-login').getAttribute('href'), '#/enter');
});

test('研墨 opens over whatever page is showing: from the pool, ⌘K or an old link, and keeps the draft when it closes', async t => {
  const app = await boot(t);
  const panel = app.find('#inkPanel');
  const open = () => !panel.hidden && app.window.document.documentElement.classList.contains('ink-open');
  const key = (target, name, extra = {}) => target.dispatchEvent(new app.window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...extra }));
  assert.equal(panel.hidden, true);
  app.click('#inkFab');
  assert.ok(open());
  assert.equal(app.window.document.activeElement.id, 'noticeText', 'ready to type');
  assert.deepEqual(app.all('[data-ink-open]').map(node => node.getAttribute('aria-expanded')), app.all('[data-ink-open]').map(() => 'true'));
  app.set('#noticeText', '写到一半', 'input');
  key(app.find('#noticeText'), 'Escape');
  assert.ok(!open());
  key(app.window.document.body, 'k', { metaKey: true });
  assert.ok(open());
  assert.equal(app.find('#noticeText').value, '写到一半', 'closing is not throwing away');
  app.click('#inkWide');
  assert.ok(app.window.document.documentElement.classList.contains('ink-wide'));
  app.click('#inkClose');
  assert.ok(!open());
  const link = app.window.document.createElement('a');
  link.href = '#/import';
  app.find('.workspace').append(link);
  app.window.document.documentElement.dataset.current = 'calendar';
  const before = app.window.location.href;
  link.click();
  assert.ok(open(), 'a link to the old address opens it on the spot');
  assert.equal(app.window.location.href, before);
});

test('今日 and 研墨 share one line: a daily note stays quiet, a plan calls 研墨 in, and undoing in one place undoes both', async t => {
  const app = await boot(t);
  app.window.document.documentElement.dataset.current = 'today';
  app.window.document.dispatchEvent(new app.window.CustomEvent('sixu:route', { detail: 'today' }));
  const say = text => { app.set('#todaySayInput', text, 'input'); app.submit('#todaySay'); };
  app.set('#noticeText', '没发出去的草稿', 'input');
  say('午饭 23');
  assert.match(app.find('#todaySaid').textContent, /记下 1 条/);
  assert.equal(app.find('#inkPanel').hidden, true, 'nothing to discuss, nothing pops up');
  assert.match(app.find('#inkThread').textContent, /午饭 23/, 'but it is in the same conversation');
  assert.equal(app.find('#noticeText').value, '没发出去的草稿');
  app.click('#todaySaid [data-td="undo-said"]');
  assert.match(app.find('#inkThread').textContent, /已经撤回/);
  say('明天下午三点到四点开组会');
  await settle(600);
  assert.equal(app.find('#inkPanel').hidden, false);
  assert.match(app.find('#inkThread').textContent, /组会/);
  assert.equal(app.find('#noticeText').value, '没发出去的草稿', 'the draft comes back once the line is sent');
});

test('an old service without time layers is explained instead of failing silently', async t => {
  const app = await boot(t, { health: { capabilities: ['snapshot_v2'] } });
  assert.match(app.find('#calendarView').textContent, /四层时间版本/);
  assert.equal(app.calls.some(call => call.path === '/api/v3/calendar'), false);
});

test('rules import adds events and tasks at once, explains what is still undefined and clears the box', async t => {
  const app = await imported(t);
  const call = app.calls.find(item => item.path === '/api/v3/extract');
  assert.deepEqual(call.body, { text: API.notice, reference_date: null, mode: 'rules' });
  const stored = app.stored();
  assert.deepEqual([stored.events.length, stored.tasks.length, stored.sources.length], [1, 2, 1]);
  assert.equal(stored.sources[0].kind, 'synthetic');
  assert.match(app.find('#importSummary').textContent, /已加入 1 件突发、2 件截止之事/);
  assert.match(app.find("#importSummary").textContent, /预计用时可以不填，只标截止/);
  assert.doesNotMatch(app.find("#importSummary").textContent, /预计用时还是待书/);
  assert.equal(app.find('#noticeText').value, '');
  assert.equal(app.all('#eventList [data-item-id]').length, 1);
  assert.equal(app.all('#taskList [data-item-id]').length, 2);
  // A missing estimate is optional now, so it no longer lights the 诸事 tab.
  assert.equal(app.find('#itemsCount').textContent, '');
  const last = app.calls.filter(item => item.path === '/api/v3/calendar').at(-1);
  assert.equal(last.body.snapshot.revision, stored.revision, 'calendar recomputed for the new list');
  assert.match(app.find("#taskList").textContent, /只标截止/);
});

test('诸事 keeps tier badge metadata, opens card editors when needed, and spreads 落笔 groups', async t => {
  const app = await imported(t);
  assert.equal(app.find('#eventCount').textContent, '1');
  assert.equal(app.find('#deadlineCount').textContent, '2');
  assert.equal(app.find('#appointmentCount').textContent, '0');
  const [first] = app.stored().tasks;
  let card = app.find(`#item-${first.id}`);
  assert.ok(card.classList.contains('is-deadline'));
  assert.equal(card.dataset.tier, 'deadline');
  assert.equal(card.querySelector('.pool-tier-badge').textContent, '定期限');
  // An estimate is optional: the card says so and stays folded; it is not 待书.
  assert.match(card.querySelector('[data-item-meta]').textContent, /用时选填/);
  assert.equal(card.querySelector('[data-item-state]').textContent, '只标截止');
  assert.equal(card.querySelector('.item-edit').open, false);
  card.querySelector('[data-estimate="30"]').click();
  await settle();
  card = app.find(`#item-${first.id}`);
  assert.match(card.querySelector('[data-item-meta]').textContent, /预计 30 分钟/);

  await visit(app, 'calendar');
  await visit(app, 'items');
  app.find('#addEvent').click();
  await settle();
  assert.equal(app.find('#eventList').lastElementChild.querySelector('.item-edit').open, true, 'a 突发 without a time opens its editor');
  card = app.find(`#item-${first.id}`);
  assert.equal(card.querySelector('.item-edit').open, false, 'a complete card folds after a re-render');
  card.querySelector('.item-edit > summary').click();
  await settle();
  assert.equal(card.querySelector('.item-edit').open, true);
  app.find('#addEvent').click();
  await settle();
  assert.equal(app.find(`#item-${first.id}`).querySelector('.item-edit').open, true, 'an editor the user opened stays open');
});

test('落笔 spreads one group into strips on 诸事 and clicking a block on 日历 jumps into its roll & group', async t => {
  const app = await imported(t);
  const routes = [];
  app.window.SixuRouter = { go: r => routes.push(r) };
  assert.equal(app.find('[data-group-count="deadline"]').textContent, '2');
  assert.equal(app.find('#taskSection').dataset.active, 'deadline', 'the group that has items spreads open first');
  assert.ok(app.find('[data-group="deadline"]').classList.contains('is-spread'));
  app.click('[data-group-open="appointment"]');
  assert.equal(app.find('#taskSection').dataset.active, 'appointment');
  assert.ok(!app.find('[data-group="deadline"]').classList.contains('is-spread'));
  const [task] = app.stored().tasks;
  app.find('#calendarView').insertAdjacentHTML('beforeend', `<button type="button" data-cal-item="${task.id}" data-cal-layer="task">t</button>`);
  app.find(`#calendarView [data-cal-item="${task.id}"]`).click();
  assert.deepEqual(routes, ['items']);
  assert.equal(app.find('#taskSection').dataset.active, 'deadline');
  assert.ok(app.find(`#item-${task.id}`).classList.contains('is-flash'));
});

test('1.26 notice diff: a change notice shows field changes instead of importing duplicates, and applies on one click', async t => {
  const routes = {
    ...extractRoute(),
    '/api/v3/notice-diff': async body => {
      const event = body.snapshot.events[0];
      const preview = structuredClone(body.snapshot);
      preview.events[0] = { ...preview.events[0], start_at: '2026-11-26T19:00:00+08:00', end_at: '2026-11-26T20:00:00+08:00', location: '学活305' };
      return [200, { summary: { updated: 1, cancelled: 0, added: 0, unchanged: 0 }, operations: [{ kind: 'event', action: 'update', target_id: event.id, target_title: event.title,
        changes: { location: { from: event.location, to: '学活305' } } }], impact: { conflicts_before: 1, conflicts_after: 0, free_delta_minutes: 30, work_shifts: [] }, preview_snapshot: preview }];
    },
  };
  const app = await imported(t, { routes, health: { capabilities: [...CAPABILITIES, 'notice_diff_v1'] } });
  const extracts = app.calls.filter(call => call.path === '/api/v3/extract').length;
  app.set('#noticeText', '【紧急变更】讲座地点改为学活305。', 'input');
  app.submit('#noticeForm');
  await settle();
  assert.match(app.find('#importSummary').textContent, /这像是一条变更通知/);
  assert.match(app.find('#importSummary').textContent, /学活305/);
  assert.equal(app.calls.filter(call => call.path === '/api/v3/extract').length, extracts, 'no duplicate import');
  app.find('[data-diff-apply]').click();
  await settle();
  assert.equal(app.stored().events.length, 1);
  assert.equal(app.stored().events[0].location, '学活305');
  assert.match(app.find('#importSummary').textContent, /已采用：改动 1 件/);
});

test('1.26 exact solver: 日历 offers 多方案对比 on demand and applies a whole plan', async t => {
  const app = await imported(t, { routes: { ...extractRoute(), '/api/v3/solve': async body => {
    const routine = body.snapshot.routines[0];
    const event = body.snapshot.events[0];
    return [200, { algorithm: { nodes_explored: 6, transit_minutes: 10 }, validation: { passed: true }, transit_warnings: [{ reason: '「甲」结束后仅隔 5 分钟就要到「乙」' }],
      pareto_plans: [{ name: '保作息与课表方案', summary: '叠墨清零', metrics: { remaining_conflicts: 0, skipped_routine_occurrences: 0, kept_temporary_events: 0, net_free_minutes: 600 },
        work_blocks: [], actions: [{ action: 'cancel_event', label: `不去「${event.title}」`, params: { event_id: event.id } }] }] }];
  } } });
  await visit(app, 'calendar');
  // The week is there at once; 解析 opens beside it and takes the place of 案头.
  assert.equal(app.find('#calendarView .is-analysis').hidden, true);
  app.click('#calendarView .cal-side-btn[data-cal-analyze]');
  assert.ok(app.find('#calendarView .cal-shell').classList.contains('is-analyzed'));
  assert.equal(app.find('#calendarView .is-analysis').hidden, false);
  assert.equal(app.find('#calendarView .is-desk'), null);
  app.find('#calendarView [data-solve]').click();
  await settle();
  assert.equal(app.calls.filter(call => call.path === '/api/v3/solve').at(-1).body.transit_minutes, 10);
  assert.match(app.find('#calendarView .plans').textContent, /保作息与课表方案/);
  assert.match(app.find('#calendarView .plans').textContent, /仅隔 5 分钟/);
  app.find('#calendarView [data-plan="0"]').click();
  await settle();
  assert.equal(app.stored().events[0].status, 'cancelled');
});

test('1.26 calibration: a capacity question is checked against the personal record and warns about optimism', async t => {
  const history = [{ kind: '写作', estimated_minutes: 30, actual_minutes: 45 }, { kind: '写作', estimated_minutes: 60, actual_minutes: 90 }];
  const app = await boot(t, {
    initial: { 'sixu.calibration': JSON.stringify(history) },
    health: { capabilities: [...CAPABILITIES, 'capacity_calibration_v1'] },
    routes: { '/api/v3/calibrate-capacity': async body => [200, { calibration: { factor: 1.5, sample_count: 2 }, nominal_minutes: body.nominal_minutes, calibrated_minutes: 135, reserve_minutes: body.reserve_minutes,
      nominal_verdict: { fits: true, summary: '排得下' }, calibrated_verdict: { fits: false, summary: '排不下' }, optimism_risk: true }] },
  });
  app.click('#presetWindow');
  app.submit('#windowForm');
  await settle();
  app.click('#inkFab');
  app.set('#noticeText', '这周再接1个半小时社团工作，留半小时休息，时间够吗？', 'input');
  app.submit('#noticeForm');
  await settle(600);
  const call = app.calls.find(item => item.path === '/api/v3/calibrate-capacity');
  assert.ok(call, 'calibration requested');
  assert.deepEqual([call.body.nominal_minutes, call.body.reserve_minutes, call.body.history.length], [90, 30, 2]);
  assert.match(app.find('#importSummary').textContent, /乐观偏差预警/);
});

test('1.26 group scheduling: codes carry only a 0/1 mask, and common slots come back from the service', async t => {
  const app = await boot(t, { routes: {
    '/api/v3/group/export-mask': async body => [200, { free_mask: '0'.repeat(300) + '1'.repeat(36), slots_total: 336, range: body.range }],
    '/api/v3/group/coordinate': async body => [200, { participant_count: body.participants.length, recommended_slots: [{ start: '2099-01-01T10:00:00+08:00', end: '2099-01-01T11:00:00+08:00', available_count: 2, conflict_count: 0 }] }],
  } });
  app.find('#groupExport').click();
  await settle();
  const code = app.find('#groupMine').value;
  assert.match(code, /^SX1\.\d{4}-\d{2}-\d{2}\.\d{4}-\d{2}-\d{2}\.30\.336\.[0-9a-f]+$/);
  assert.doesNotMatch(code, /[一-鿿]/);
  app.set('#groupOthers', code, 'input');
  app.find('#groupFind').click();
  await settle();
  const sent = app.calls.find(call => call.path === '/api/v3/group/coordinate').body;
  assert.equal(sent.participants.length, 2);
  assert.ok(sent.participants.every(item => /^[01]+$/.test(item.free_mask) && item.free_mask.length === 336));
  assert.match(app.find('#groupResult').textContent, /2\/2 人有空/);
});

test('an unreachable service is explained in plain words and the notice stays in the box', async t => {
  const app = await boot(t, { routes: { '/api/v3/extract': async () => { throw new TypeError('Failed to fetch'); } } });
  app.set('#noticeText', API.notice, 'input');
  app.submit('#noticeForm');
  await settle();
  assert.match(app.message(), /连不上计算服务/);
  assert.doesNotMatch(app.message(), /Failed to fetch/);
  assert.equal(app.find('#noticeText').value, API.notice);
});

test('the import reply separates what occupies time from what must be done, and takes an estimate in place', async t => {
  const app = await imported(t);
  const fixed = app.find('#importSummary .turn-group.is-fixed');
  const due = app.find('#importSummary .turn-group.is-due');
  assert.match(fixed.querySelector('h4').textContent, /要到场/);
  assert.equal(fixed.querySelectorAll('.turn-item.is-temporary').length, 1);
  assert.match(fixed.textContent, /占用 \d/);
  assert.match(due.querySelector('h4').textContent, /要完成/);
  assert.equal(due.querySelectorAll('.turn-item.is-deadline').length, 2);
  const task = app.stored().tasks[0];
  const chip = app.find(`#importSummary [data-turn-estimate="${task.id}:30"]`);
  assert.ok(chip, 'estimate chips sit on the deadline row');
  const before = app.calls.filter(call => call.path === '/api/v3/calendar').length;
  chip.click();
  await settle();
  assert.equal(app.stored().tasks.find(entry => entry.id === task.id).estimate_minutes, 30);
  assert.match(app.find('#importSummary').textContent, /预计 30 分钟/);
  assert.match(app.find("#importSummary").textContent, /预计用时可以不填/);
  assert.equal(app.all(`#importSummary [data-turn-estimate^="${task.id}:"]`).length, 0);
  assert.ok(app.calls.filter(call => call.path === '/api/v3/calendar').length > before, 'calendar recomputed');
});

test('the same notice is not imported twice and a failed import keeps the text', async t => {
  const app = await imported(t);
  app.set('#noticeText', API.notice, 'input');
  app.submit('#noticeForm');
  await settle();
  assert.match(app.message(), /已经导入过/);
  assert.equal(app.calls.filter(item => item.path === '/api/v3/extract').length, 1);

  const failing = await boot(t, { routes: extractRoute(400, { error: 'text 必须是非空通知原文' }) });
  failing.set('#noticeText', '一段通知', 'input');
  failing.submit('#noticeForm');
  await settle();
  assert.match(failing.message(), /处理未完成/);
  assert.equal(failing.find('#noticeText').value, '一段通知');
  assert.equal(failing.stored(), null);
});

test('model import is refused before sending when the service has no model', async t => {
  const app = await boot(t, { routes: extractRoute() });
  app.set('#extractionMode', 'model', 'input');
  app.set('#noticeText', API.notice, 'input');
  app.submit('#noticeForm');
  await settle();
  assert.match(app.message(), /没有启用模型提取/);
  assert.equal(app.calls.some(call => call.path === '/api/v3/extract'), false);
});

test('estimate chips, field edits and invalid input on a work card', async t => {
  const app = await imported(t);
  const card = app.all('#taskList [data-item-id]')[0];
  const id = card.dataset.itemId;
  card.querySelector('[data-estimate="60"]').click();
  await settle();
  assert.equal(app.stored().tasks.find(task => task.id === id).estimate_minutes, 60);
  assert.equal(card.querySelector('[data-estimate="60"]').getAttribute('aria-pressed'), 'true');
  assert.equal(card.querySelector('[data-field="estimate_minutes"]').value, '60');

  const priority = card.querySelector('[data-field="priority"]');
  priority.value = '150';
  priority.dispatchEvent(new app.window.Event('change', { bubbles: true }));
  assert.match(card.querySelector('[data-item-error]').textContent, /没有保存/);
  assert.equal(priority.getAttribute('aria-invalid'), 'true');
  assert.equal(app.stored().tasks.find(task => task.id === id).priority, null);

  const deadline = card.querySelector('[data-field="deadline_at"]');
  deadline.value = '2026-11-10T20:00';
  deadline.dispatchEvent(new app.window.Event('change', { bubbles: true }));
  await settle();
  const task = app.stored().tasks.find(item => item.id === id);
  assert.equal(task.deadline_at, '2026-11-10T20:00:00+08:00');
  assert.deepEqual(task.evidence.filter(item => item.field === 'deadline_at').map(item => item.origin), ['user_input']);
});

test('落笔只留还没到的，先到的排前；做完的、过了日子的收进旧墨，改好日子又回来', async t => {
  let snap = createTimeSnapshot({ referenceTime: '2026-11-07T09:00:00+08:00' });
  const task = (title, deadline_at, status = 'active') => { snap = addTask(snap, { title, deadline_at }); const id = snap.tasks.at(-1).id; if (status !== 'active') snap = updateTask(snap, id, { status }); return id; };
  const far = task('虚构远的', '2027-02-20T23:59:00+08:00'); const near = task('虚构近的', '2026-11-20T20:00:00+08:00');
  const late = task('虚构过了的', '2026-11-06T20:00:00+08:00'); task('虚构交了的', '2026-11-05T20:00:00+08:00', 'completed'); task('虚构不做的', '2026-12-05T20:00:00+08:00', 'cancelled');
  snap = addPersonalTask(snap, { title: '虚构昨天的待办', day: '2026-11-06', slot: 'chen' }); snap = addPersonalTask(snap, { title: '虚构今早的待办', day: '2026-11-07', slot: 'chen' });
  snap = addEvent(snap, { title: '虚构讲座' }); snap = updateEvent(snap, snap.events.at(-1).id, { start_at: '2026-11-03T14:00:00+08:00', end_at: '2026-11-03T16:00:00+08:00' });
  const app = await boot(t, { now: '2026-11-07T20:00:00+08:00', initial: { [TIME_STORAGE_KEY]: serializeTimeSnapshot(snap) } });
  await visit(app, 'items');
  const titles = list => app.all(`#${list} [data-field="title"]`).map(input => input.value);
  const card = id => app.find(`#item-${id}`); const press = async (id, action) => { card(id).querySelector(`[data-action="${action}"]`).click(); await settle(); };
  assert.deepEqual([titles('taskList'), titles('eventList')], [['虚构近的', '虚构远的'], []]);
  assert.match(app.find('#todoList').textContent, /今早的待办/, '今天上午的，到晚上还算今天的'); assert.doesNotMatch(app.find('#todoList').textContent, /昨天的待办/);
  assert.deepEqual(['missedList', 'doneList', 'overList', 'droppedList'].map(titles), [['虚构过了的', '虚构昨天的待办'], ['虚构交了的'], ['虚构讲座'], ['虚构不做的']]);
  assert.match(app.find('#rollSummary-work').textContent, /2 件截止之事 · 0 件突发/); assert.match(app.find('#rollSummary-past').textContent, /2 件过了没勾 · 1 件做完/);
  // 刚勾掉的先留在手边，还能记用时、能恢复；离开这一页才收走
  await press(near, 'complete'); assert.deepEqual(titles('taskList'), ['虚构近的', '虚构远的']); assert.ok(card(near).querySelector('.actual-ask'));
  await visit(app, 'calendar'); assert.deepEqual([titles('taskList'), titles('doneList')], [['虚构远的'], ['虚构近的', '虚构交了的']]);
  // 旧墨里改日子：改到一半不挪走，收起再回去
  await visit(app, 'items'); app.click('[data-roll-open="past"]');
  const due = card(late).querySelector('[data-field="deadline_at"]'); due.value = '2026-12-01T20:00'; due.dispatchEvent(new app.window.Event('change', { bubbles: true })); await settle();
  assert.match(app.message(), /回到原处/); assert.ok(app.find(`#missedList #item-${late}`));
  app.click('#roll-past [data-roll-close]'); await settle(); assert.deepEqual(titles('taskList'), ['虚构过了的', '虚构远的']);
  // 一次勾掉，也能撤回
  snap = app.stored(); app.click('#addTask'); await settle(); assert.equal(app.window.document.activeElement.value, '新的截止之事'); assert.deepEqual(titles('taskList').slice(-1), ['新的截止之事']);
  await press(far, 'cancel'); await visit(app, 'calendar'); await visit(app, 'items'); assert.ok(app.find(`#droppedList #item-${far}`));
  await press(far, 'cancel'); assert.ok(app.find(`#taskList #item-${far}`), '没过日子的，恢复了直接回到原处');
  assert.equal(app.find('#missedAllDone').hidden, true, '只剩一件，用不着一次勾掉');
});

test('旧墨里过了没勾的，可以一次勾掉，也能撤回', async t => {
  let snap = createTimeSnapshot({ referenceTime: '2026-11-07T09:00:00+08:00' });
  for (const day of ['2026-11-01', '2026-11-02', '2026-11-03']) snap = addPersonalTask(snap, { title: `虚构${day}`, day, slot: 'bu' });
  const app = await boot(t, { now: '2026-11-07T09:00:00+08:00', initial: { [TIME_STORAGE_KEY]: serializeTimeSnapshot(snap) } });
  const counts = () => ['missedCount', 'doneCount', 'todoCount'].map(id => app.find(`#${id}`).textContent);
  assert.deepEqual(counts(), ['3', '0', '0']);
  app.click('#missedAllDone'); await settle(); assert.deepEqual(counts(), ['0', '3', '0']); assert.match(app.message(), /3 件都勾掉了/);
  app.click('#appMessage .toast-action'); await settle(); assert.deepEqual(counts(), ['3', '0', '0']); assert.ok(app.stored().tasks.every(task => task.status === 'active'));
});

test('complete, cancel, delete and manual add on the items page', async t => {
  const app = await imported(t);
  const [first, second] = app.all('#taskList [data-item-id]').map(card => card.dataset.itemId);
  app.find(`[data-item-id="${first}"] [data-action="complete"]`).click();
  await settle();
  assert.equal(app.stored().tasks.find(task => task.id === first).status, 'completed');
  assert.match(app.find(`[data-item-id="${first}"]`).textContent, /恢复/);
  app.find(`[data-item-id="${second}"] [data-action="delete"]`).click();
  await settle();
  assert.equal(app.stored().tasks.some(task => task.id === second), false);
  const event = app.find('#eventList [data-item-id]').dataset.itemId;
  app.find(`[data-item-id="${event}"] [data-action="cancel"]`).click();
  await settle();
  assert.equal(app.stored().events[0].status, 'cancelled');
  app.click('#addTask');
  app.click('#addEvent');
  await settle();
  assert.equal(app.stored().tasks.at(-1).title, '新的截止之事');
  assert.equal(app.stored().events.at(-1).title, '新的突发事项');
  assert.match(app.find('#eventList').textContent, /时间待定/);
});

test('appointments are added under 落笔 and switching the kind moves the card', async t => {
  const app = await boot(t);
  app.click('#addAppointment');
  await settle();
  const stored = app.stored();
  assert.deepEqual([stored.events[0].kind, stored.events[0].title], ['appointment', '新的约定']);
  const id = stored.events[0].id;
  assert.ok(app.find(`#appointmentList [data-item-id="${id}"]`));
  const select = app.find(`[data-item-id="${id}"] [data-field="kind"]`);
  select.value = 'temporary';
  select.dispatchEvent(new app.window.Event('change', { bubbles: true }));
  await settle();
  assert.equal(app.stored().events[0].kind, 'temporary');
  assert.ok(app.find(`#eventList [data-item-id="${id}"]`), 'card moved to 突发');
  assert.equal(app.find(`#appointmentList [data-item-id="${id}"]`), null);
});

test('the daily window can be filled in one click, edited per day and cleared', async t => {
  const app = await boot(t);
  app.click('#presetWindow');
  await settle();
  assert.deepEqual(app.stored().daily_window[0], { start: '08:00', end: '23:00' });
  assert.deepEqual(app.stored().daily_window[6], { start: '09:00', end: '23:00' });
  app.find('[data-day-on="6"]').checked = false;
  app.set('[data-day-start="0"]', '07:30', 'input');
  app.submit('#windowForm');
  await settle();
  assert.equal(app.stored().daily_window[6], null);
  assert.equal(app.stored().daily_window[0].start, '07:30');
  app.set('[data-day-end="1"]', '06:00', 'input');
  app.submit('#windowForm');
  assert.match(app.find('#windowError').textContent, /晚于/);
  app.click('#clearWindow');
  await settle();
  assert.equal(app.stored().daily_window, null);
});

test('routines are added by hand and the routines-filled switch is saved', async t => {
  const app = await boot(t);
  app.click('#addRoutine');
  app.set('#routineTitle', '社团例会', 'input');
  app.find('#routineWeekdays input[value="2"]').checked = true;
  app.set('#routineStart', '19:00', 'input');
  app.set('#routineEnd', '20:00', 'input');
  app.submit('#routineForm');
  await settle();
  const routine = app.stored().routines[0];
  assert.deepEqual([routine.title, routine.weekdays, routine.start, routine.end, routine.week_interval], ['社团例会', [2], '19:00', '20:00', 1]);
  assert.equal(app.stored().routines_confirmed, true);
  assert.match(app.find('#routineList').textContent, /每周二 19:00–20:00/);
  app.find('#routineList [data-remove]').click();
  await settle();
  assert.equal(app.stored().routines.length, 0);
  assert.match(app.find('#routineList').textContent, /底色可以不铺/);
  app.click('#addRoutine');
  app.set('#routineTitle', '空', 'input');
  app.submit('#routineForm');
  assert.match(app.find('#routineError').textContent, /星期/);
});

test('free time can be added or removed for a period', async t => {
  const app = await boot(t);
  app.click('#addAdjustment');
  app.set('#adjustmentKind', 'remove', 'input');
  app.set('#adjustmentStart', '2026-11-14T13:00', 'input');
  app.set('#adjustmentEnd', '2026-11-14T18:00', 'input');
  app.set('#adjustmentNote', '回家', 'input');
  app.submit('#adjustmentForm');
  await settle();
  assert.deepEqual(app.stored().free_adjustments.map(item => [item.kind, item.start_at, item.note]), [['remove', '2026-11-14T13:00:00+08:00', '回家']]);
  assert.match(app.find('#adjustmentList').textContent, /扣除 · 回家/);
});

test('timetable: needs a configured key, sends parsed period times, previews and imports after review', async t => {
  const posted = [];
  const routes = { '/api/v3/timetable': async body => { posted.push(body); return [200, structuredClone(body.mode === 'convert' ? API.timetable : API.timetable)]; } };
  const missing = await boot(t, { routes });
  missing.set('#timetableText', API.timetable_text, 'input');
  missing.submit('#timetableForm');
  await settle();
  assert.match(missing.message(), /DeepSeek Key/);
  assert.equal(posted.length, 0);

  const app = await boot(t, { routes, health: { timetable_model: { configured: true } } });
  app.set('#timetableText', API.timetable_text, 'input');
  app.set('#termStart', '2026-09-07', 'input');
  app.submit('#timetableForm');
  await settle();
  assert.equal(posted[0].mode, 'model');
  assert.equal(posted[0].term_start, '2026-09-07');
  assert.deepEqual(posted[0].periods['1'], { start: '08:00', end: '08:50' });
  assert.equal(Object.keys(posted[0].periods).length, 12);
  assert.match(app.find('#timetablePreview').textContent, /整理出 2 处底色/);
  assert.equal(app.stored(), null, 'nothing is saved before the user imports');
  app.click('#reconvertTimetable');
  await settle();
  assert.equal(posted[1].mode, 'convert');
  assert.deepEqual(posted[1].courses, API.timetable.courses);
  app.click('#adoptTimetable');
  await settle();
  const stored = app.stored();
  assert.equal(stored.routines.length, 2);
  assert.equal(stored.routines_confirmed, true);
  assert.equal(stored.sources[0].kind, 'timetable');
  assert.match(app.find('#routineList').textContent, /高等数学/);
});

test('timetable notes are not shown as rejected courses; only real rejections are', async t => {
  const answer = { ...structuredClone(API.timetable), warnings: ['「某课」未采用：原文依据不在课表文字中。', '所有课程均未标注周次信息'] };
  const app = await boot(t, { routes: { '/api/v3/timetable': async () => [200, answer] }, health: { timetable_model: { configured: true } } });
  app.set('#timetableText', API.timetable_text, 'input');
  app.submit('#timetableForm');
  await settle();
  const preview = app.find('#timetablePreview').textContent;
  assert.match(preview, /没有采用的部分「某课」未采用/);
  assert.match(preview, /整理时的提醒所有课程均未标注周次信息/);
});

test('timetable screenshot: uploads the image, fills the transcript and offers the period times seen in it', async t => {
  const posted = [];
  const seen = { '1': { start: '08:00', end: '08:45' }, '2': { start: '08:55', end: '09:40' } };
  const answer = { ...structuredClone(API.timetable), mode: 'image', periods_seen: seen,
    source: { ...API.timetable.source, text: '周一 第1-2节 高等数学 @主楼301' } };
  const routes = { '/api/v3/timetable': async body => { posted.push(body); return [200, structuredClone(answer)]; } };
  const app = await boot(t, { routes, health: { capabilities: [...CAPABILITIES, 'timetable_image_v3'], timetable_model: { configured: true } } });
  const picker = app.find('#timetableImage');
  const file = new app.window.File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'grid.png', { type: 'image/png' });
  Object.defineProperty(picker, 'files', { value: [file], configurable: true });
  picker.dispatchEvent(new app.window.Event('change', { bubbles: true }));
  await settle();
  assert.equal(posted[0].mode, 'image');
  assert.match(posted[0].image, /^data:image\/png;base64,/);
  assert.equal(posted[0].text, undefined);
  assert.equal(app.find('#timetableText').value, '周一 第1-2节 高等数学 @主楼301');
  assert.match(app.find('#timetablePreview').textContent, /截图上的节次时间与下面填的不同/);
  app.click('#usePeriodsSeen');
  await settle();
  assert.match(app.find('#periodText').value, /^1 08:00-08:45\n2 08:55-09:40$/);
  assert.equal(posted[1].mode, 'convert');
  assert.equal(posted[1].text, '周一 第1-2节 高等数学 @主楼301');
  assert.deepEqual(posted[1].periods, seen);
});

test('timetable screenshot needs a service that can read images', async t => {
  const app = await boot(t, { health: { timetable_model: { configured: true } } });
  const picker = app.find('#timetableImage');
  Object.defineProperty(picker, 'files', { value: [new app.window.File([new Uint8Array([1])], 'grid.png', { type: 'image/png' })], configurable: true });
  picker.dispatchEvent(new app.window.Event('change', { bubbles: true }));
  await settle();
  assert.match(app.message(), /1\.15/);
  assert.equal(app.calls.some(call => call.path === '/api/v3/timetable'), false);
});

test('timetable period lines that cannot be read are reported before sending', async t => {
  const app = await boot(t, { health: { timetable_model: { configured: true } } });
  app.set('#timetableText', API.timetable_text, 'input');
  app.set('#periodText', '第一节 早上', 'input');
  app.submit('#timetableForm');
  await settle();
  assert.match(app.message(), /看不懂/);
  assert.equal(app.calls.some(call => call.path === '/api/v3/timetable'), false);
});

test('the calendar marks conflicts on the tab and a click opens the matching item', async t => {
  const snapshot = addImported(createTimeSnapshot({ referenceTime: '2026-11-09T08:00:00+08:00' }), {
    events: [{ id: 'e1', title: '讲座', start_at: '2026-11-09T09:00:00+08:00', end_at: '2026-11-09T11:00:00+08:00', location: null, status: 'active', source_id: null, evidence: [], notes: [] }] });
  const app = await boot(t, { now: '2026-11-09T08:10:00+08:00', initial: { [TIME_STORAGE_KEY]: serializeTimeSnapshot(snapshot) } });
  assert.equal(app.find('#conflictCount').textContent, '1');
  assert.match(app.find('#eventList').textContent, /叠墨：与他事相撞/);
  const card = app.find('#item-e1');
  app.find('#calendarView [data-cal-item="e1"]').click();
  assert.ok(card.classList.contains('is-flash'));
  const earlier = app.calls.filter(call => call.path === '/api/v3/calendar');
  app.click('#calendarView [data-cal-week="1"]');
  await settle();
  const after = app.calls.filter(call => call.path === '/api/v3/calendar');
  assert.equal(after.length, earlier.length + 1);
  // The shown week starts from today, so check the step rather than a fixed date.
  const shown = Date.parse(`${earlier.at(-1).body.range.from}T00:00:00Z`);
  const next = new Date(shown + 7 * 86400000).toISOString().slice(0, 10);
  assert.equal(after.at(-1).body.range.from, next);
  assert.equal(earlier.at(-1).body.range.from, weekRange(weekStart(Date.now())).from);
});

test('a v2 list in the browser is converted to v3 and the v2 bytes are kept', async t => {
  const v2 = { schema_version: 2, revision: 3, timezone: 'Asia/Shanghai', reference_time: '2026-11-09T08:00:00+08:00', sources: [],
    availability: [], tasks: [{ id: 'a', source_id: null, title: '报告', kind: 'flexible', status: 'confirmed', earliest_start_at: null, deadline_at: '2026-11-10T23:59:00+08:00', fixed_start_at: null, fixed_end_at: null, visit_windows: [], remaining_minutes: 90, splittable: true, min_block_minutes: 30, must_do: true, priority: 60, location: null, materials: [], depends_on: [], confirmed_fields: [], evidence: [], uncertainties: [] }] };
  const raw = JSON.stringify(v2);
  const app = await boot(t, { initial: { [V2_KEY]: raw } });
  assert.match(app.message(), /转换成四层时间格式/);
  assert.equal(app.stored().tasks[0].estimate_minutes, 90);
  assert.equal(app.data.get(V2_KEY), raw);
});

test('another tab saving the list stops this tab from overwriting it', async t => {
  const app = await boot(t);
  const event = new app.window.Event('storage');
  Object.assign(event, { key: TIME_STORAGE_KEY, newValue: '{}' });
  app.window.dispatchEvent(event);
  assert.equal(app.find('#storageConflict').hidden, false);
  const writes = app.writes.length;
  app.click('#presetWindow');
  await settle();
  assert.equal(app.writes.length, writes);
  assert.match(app.find('#saveState').textContent, /尚未保存/);
});

function ocrEngine(result) {
  const jobs = [];
  return { jobs, async createWorker(lang, oem, options) {
    return { async recognize(image) { jobs.push(image); options.logger({ status: 'recognizing text', progress: 1 }); return { data: { text: await result() } }; }, async terminate() {} };
  } };
}
function chooseImage(app, file) {
  const picker = app.find('#noticeImage');
  Object.defineProperty(picker, 'files', { value: [file], configurable: true });
  picker.dispatchEvent(new app.window.Event('change', { bubbles: true }));
}
const screenshot = () => ({ type: 'image/png', size: 2048, name: 'notice.png' });

test('a screenshot is recognised locally into the notice box without any request', async t => {
  const engine = ocrEngine(async () => '报 名 截 止 ： 2026 年 10 月 28 日 15:00');
  const app = await boot(t, { ocrEngine: engine });
  const before = app.calls.length;
  chooseImage(app, screenshot());
  await settle(20);
  assert.equal(app.find('#noticeText').value, '报名截止：2026年10月28日15:00');
  assert.equal(app.calls.length, before);
  assert.equal(app.find('#ocrPreview').hidden, false);
  assert.match(app.find('#ocrStatus').textContent, /对照截图/);
  app.find('#clearOcrPreview').click();
  assert.equal(app.find('#ocrPreview').hidden, true);
  assert.equal(app.find('#ocrAsTimetable').hidden, true);
  assert.equal(app.find('#ocrStatus').textContent, '');
});

test('starting a new thread clears any lingering screenshot preview', async t => {
  const engine = ocrEngine(async () => '2026年11月24日15:00举办主题大课');
  const app = await boot(t, { ocrEngine: engine });
  chooseImage(app, screenshot());
  await settle(20);
  assert.equal(app.find('#ocrPreview').hidden, false);
  app.find('#newThread').click();
  assert.equal(app.find('#ocrPreview').hidden, true);
  assert.equal(app.find('#ocrAsTimetable').hidden, true);
  assert.equal(app.find('#ocrStatus').textContent, '');
});

test('recognised text is appended, failures keep the text and non-images are refused', async t => {
  let attempt = 0;
  const engine = ocrEngine(async () => { attempt += 1; if (attempt === 2) throw new Error('wasm failed'); return '第二段'; });
  const app = await boot(t, { ocrEngine: engine });
  app.set('#noticeText', '第一段', 'input');
  chooseImage(app, screenshot());
  await settle(20);
  assert.equal(app.find('#noticeText').value, '第一段\n\n第二段');
  chooseImage(app, screenshot());
  await settle(20);
  assert.equal(app.find('#noticeText').value, '第一段\n\n第二段');
  assert.match(app.find('#ocrStatus').textContent, /未能识别/);
  chooseImage(app, { type: 'application/pdf', size: 100, name: 'a.pdf' });
  await settle(20);
  assert.equal(engine.jobs.length, 2);
  assert.match(app.find('#ocrStatus').textContent, /图片/);
});

test('a timetable screenshot pasted into the notice box is recognised as a timetable and can be sent to timetable reading', async t => {
  const posted = [];
  const engine = ocrEngine(async () => '第010周(非本周)\n和导三四五六日\n数据结由复变函');
  const routes = { '/api/v3/timetable': async body => { posted.push(body); return [200, structuredClone({ ...API.timetable, mode: 'image', periods_seen: null })]; } };
  const app = await boot(t, { ocrEngine: engine, routes, health: { capabilities: [...CAPABILITIES, 'timetable_image_v3'], timetable_model: { configured: true } } });
  app.set('#noticeText', '原来的通知', 'input');
  const picker = app.find('#noticeImage');
  const file = new app.window.File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'grid.png', { type: 'image/png' });
  Object.defineProperty(picker, 'files', { value: [file], configurable: true });
  picker.dispatchEvent(new app.window.Event('change', { bubbles: true }));
  await settle(20);
  assert.match(app.find('#ocrStatus').textContent, /像是一张课表/);
  const button = app.find('#ocrAsTimetable');
  assert.equal(button.hidden, false);
  button.click();
  await settle();
  assert.equal(app.find('#noticeText').value, '原来的通知', 'the garbled text is taken back out');
  assert.equal(posted[0].mode, 'image');
  assert.match(app.find('#timetablePreview').textContent, /整理出 2 处底色/);
  assert.equal(button.hidden, true);
});

test('an ordinary notice screenshot still offers the timetable route without warning about it', async t => {
  const app = await boot(t, { ocrEngine: ocrEngine(async () => '请于11月10日前提交报告') });
  const picker = app.find('#noticeImage');
  Object.defineProperty(picker, 'files', { value: [screenshot()], configurable: true });
  picker.dispatchEvent(new app.window.Event('change', { bubbles: true }));
  await settle(20);
  assert.doesNotMatch(app.find('#ocrStatus').textContent, /像是一张课表/);
  assert.equal(app.find('#ocrAsTimetable').hidden, false);
});

test('pasting an image recognises it; pasting text behaves normally', async t => {
  const engine = ocrEngine(async () => '粘 贴 的 通 知');
  const app = await boot(t, { ocrEngine: engine });
  const paste = items => {
    const event = new app.window.Event('paste', { bubbles: true, cancelable: true });
    event.clipboardData = { items };
    app.find('#noticeText').dispatchEvent(event);
    return event;
  };
  assert.equal(paste([{ kind: 'string', type: 'text/plain', getAsFile: () => null }]).defaultPrevented, false);
  assert.equal(paste([{ kind: 'file', type: 'image/png', getAsFile: () => screenshot() }]).defaultPrevented, true);
  await settle(20);
  assert.equal(app.find('#noticeText').value, '粘贴的通知');
});

test('起居 and 诸事 show two rolled cards; one unrolls at a time and 返回 rolls it up', async t => {
  const app = await boot(t);
  const group = app.find('[data-roll="routine"]').closest('[data-rolls]');
  assert.match(app.find('#rollSummary-routine').textContent, /没有底色也能算/);
  assert.match(app.find('#rollSummary-free').textContent, /作息未设定/);
  assert.match(app.find('#rollSummary-work').textContent, /0.*件约定/);
  app.click('[data-roll-open="routine"]');
  assert.equal(group.dataset.open, 'routine');
  assert.ok(app.find('[data-roll="routine"]').classList.contains('is-open'));
  assert.equal(app.find('[data-roll-open="routine"]').getAttribute('aria-expanded'), 'true');
  app.click('[data-roll="routine"] [data-roll-close]');
  assert.equal(group.dataset.open, undefined);
});

test('messages float and fade on their own; a click dismisses them', async t => {
  const app = await boot(t);
  app.submit('#noticeForm');
  app.find('#appMessage').hidden = false;
  app.find('#appMessage').textContent = '提示';
  app.click('#appMessage');
  assert.equal(app.find('#appMessage').hidden, true);
  assert.ok(app.find('#appMessage').classList.contains('toast'));
});

test('after import, 突发 with only a start are asked 大约几点结束 with a suggested time, saved on one click', async t => {
  const extract = structuredClone(API.extract);
  extract.events = [{ ...extract.events[0], id: 'e-open', title: '学术讲座', end_at: null, evidence: [] }];
  const estimates = [];
  const routes = {
    '/api/v3/extract': async () => [200, structuredClone(extract)],
    '/api/v3/estimate-end': async body => { estimates.push(body); return [200, { estimates: [{ id: 'e-open', minutes: 90, end_at: '2026-11-10T19:30:00+08:00', basis: body.mode, reason: '按常见讲座时长估计约1小时30分钟。' }] }]; },
  };
  const app = await boot(t, { routes, health: { capabilities: [...CAPABILITIES, 'end_estimate_v1'], timetable_model: { configured: true } } });
  app.set('#noticeText', API.notice, 'input');
  app.submit('#noticeForm');
  await settle();
  assert.match(app.find('#importSummary').textContent, /大约几点结束/);
  assert.equal(estimates[0].mode, 'rules');
  assert.equal(estimates[0].items[0].start_at, '2026-11-10T18:00:00+08:00');
  assert.match(estimates[0].items[0].context, /讲座/);
  assert.equal(app.find('[data-end-for="e-open"] [data-end-input]').value, '19:30');
  assert.equal(app.find('[data-end-model]').hidden, false);
  app.find('[data-end-for="e-open"] [data-end-input]').value = '20:00';
  app.click('[data-end-for="e-open"] [data-end-save]');
  await settle();
  assert.equal(app.stored().events.find(event => event.id === 'e-open').end_at, '2026-11-10T20:00:00+08:00');
  assert.match(app.find('[data-end-for="e-open"]').textContent, /已补上：20:00 结束/);
});

test('page styles never show one page on another: only the current page is displayed', () => {
  const css = readFileSync(new URL('../agent.css', import.meta.url), 'utf8');
  // A bare .page-* rule must not set display, or that page appears under every tab.
  for (const rule of css.match(/^\.page-(?:import|calendar|items|time)\s*\{[^}]*\}/gm) || []) assert.doesNotMatch(rule, /display\s*:/, rule);
});


test('on the public site a model call asks for the access code once, keeps it and sends it', async t => {
  let seen = 0;
  const routes = { '/api/v3/extract': async (body, headers) => {
    seen += 1;
    if (headers['X-Sixu-Access'] !== 'ink-and-paper') return [401, { error: '使用模型功能需要访问口令。', code: 'access_code_required' }];
    return [200, structuredClone(API.extract)];
  } };
  const app = await boot(t, { routes, health: { model_extraction: { configured: true } } });
  app.set('#noticeText', API.notice, 'input');
  app.set('#extractionMode', 'model', 'input');
  app.submit('#noticeForm');
  await settle();
  assert.equal(app.find('#accessAsk').hidden, false, 'the code is asked for');
  app.set('#accessCode', 'ink-and-paper', 'input');
  app.submit('#accessForm');
  await settle();
  assert.equal(app.find('#accessAsk').hidden, true);
  assert.equal(seen, 2, 'the call is retried once with the code');
  assert.equal(app.data.get('sixu.model-access'), 'ink-and-paper');
  assert.equal(app.stored().events.length + app.stored().tasks.length > 0, true, 'the notice was imported');
  const calendarCalls = app.calls.filter(call => call.path === '/api/v3/calendar');
  assert.ok(calendarCalls.every(call => !call.headers['X-Sixu-Access']), 'the code goes only with model calls');
});

test('cancelling the access code leaves the notice in the box and calls no model', async t => {
  const routes = { '/api/v3/extract': async () => [401, { error: '使用模型功能需要访问口令。', code: 'access_code_required' }] };
  const app = await boot(t, { routes, health: { model_extraction: { configured: true } } });
  app.set('#noticeText', API.notice, 'input');
  app.set('#extractionMode', 'model', 'input');
  app.submit('#noticeForm');
  await settle();
  app.click('#accessCancel');
  await settle();
  assert.match(app.message(), /没有输入访问口令/);
  assert.equal(app.find('#noticeText').value, API.notice);
});

test('a saved 教务网页 fills the timetable, period times and first Monday, then previews without a model', async t => {
  const posted = [];
  const routes = { '/api/v3/timetable': async body => { posted.push(body); return [200, { ...structuredClone(API.timetable), mode: 'convert' }]; } };
  const app = await boot(t, { routes });
  const html = readFileSync(new URL('./fixtures/jw-timetable.html', import.meta.url), 'utf8');
  const file = new app.window.File([html], '我的课表.html', { type: 'text/html', lastModified: Date.parse('2026-11-07T10:00:00+08:00') });
  const picker = app.find('#jwPage');
  Object.defineProperty(picker, 'files', { value: [file], configurable: true });
  picker.dispatchEvent(new app.window.Event('change', { bubbles: true }));
  await settle();
  assert.equal(posted.length, 1);
  assert.equal(posted[0].mode, 'convert', 'only the convert step, no model');
  assert.equal(posted[0].term_start, '2026-09-07');
  assert.deepEqual(posted[0].periods['1'], { start: '08:00', end: '08:50' });
  assert.equal(posted[0].courses.length, 4);
  assert.match(app.find('#timetableText').value, /^高等数学A 1-16周,星期1,08:00-09:50,主楼301/);
  assert.match(app.message(), /读出 4 种上课安排.*第9周.*2026-09-07.*1 个格子没读懂/);
});

test('a page that is not a timetable is refused with a hint', async t => {
  const app = await boot(t);
  const file = new app.window.File(['<p>请登录</p>'], 'login.html', { type: 'text/html' });
  const picker = app.find('#jwPage');
  Object.defineProperty(picker, 'files', { value: [file], configurable: true });
  picker.dispatchEvent(new app.window.Event('change', { bubbles: true }));
  await settle();
  assert.match(app.message(), /没有找到课表格子/);
});

test('日历 opens straight on the week, 解析 opens beside it, and conflicts are scoped strictly to the shown week', async t => {
  // Backend returns a conflict ONLY in next week (never in this week)
  const nextMon = weekRange(weekStart(Date.now()) + 7 * 86400000).from;
  const routes = {
    '/api/v3/calendar': async body => {
      const answer = structuredClone(CALENDAR);
      answer.revision = body.snapshot.revision;
      answer.range = body.range;
      answer.conflicts.forEach(c => {
        c.start = `${nextMon}T14:30:00+08:00`;
        c.end = `${nextMon}T15:00:00+08:00`;
      });
      return [200, answer];
    },
  };
  const app = await boot(t, { routes });
  // On current week, next week's conflict must NOT show on the tab badge or analysis panel
  assert.equal(app.find('#conflictCount').textContent, '');
  await visit(app, 'calendar');
  assert.ok(app.find('#calendarView .cal-week .cal-day'), 'days are on screen before any click');
  assert.equal(app.find('#calendarView .is-analysis').hidden, true);
  app.click('#calendarView .cal-side-btn[data-cal-analyze]');
  assert.equal(app.find('#calendarView .is-analysis').hidden, false);
  assert.match(app.find('#calendarView .is-analysis').textContent, /是干净的/);
  // Step to next week: now the conflict appears cleanly for next week
  app.click('#calendarView [data-cal-week="1"]');
  await settle();
  assert.equal(app.find('#conflictCount').textContent, '1');
  assert.match(app.find('#calendarView .is-analysis').textContent, /突发压在底色上/);
  assert.match(app.find('#calendarView .cal-side-btn[data-cal-analyze]').textContent, /解析1/, 'the button counts them too');
  app.click('#calendarView .cal-aside-close[data-cal-analyze]');
  assert.equal(app.find('#calendarView .is-analysis').hidden, true);
});

test('submitting a notice clears hidden #noticeDate so subsequent relative reminders use real today', async t => {
  const seenDates = [];
  const routes = {
    '/api/v3/extract': async body => {
      seenDates.push(body.reference_date);
      return [200, {
        source: { id: `src-${seenDates.length}`, kind: 'notice', text: body.text, published_at: null },
        events: [],
        tasks: [{
          id: `t-${seenDates.length}`, title: '健身',
          earliest_start_at: '2026-11-21T00:00:00+08:00',
          deadline_at: '2026-11-21T23:59:00+08:00',
          estimate_minutes: null, splittable: true, min_block_minutes: null,
          priority: null, status: 'active', location: null, materials: [],
          source_id: `src-${seenDates.length}`, evidence: [], notes: ['个人任务'],
        }],
        warnings: [],
      }];
    },
  };
  const app = await boot(t, { routes });
  app.find('#noticeDate').value = '2026-11-25';
  app.find('#noticeText').value = '【摄影社招新通知】2026年11月25日下午开会';
  assert.ok(app.find('#noticeDate').value, 'hidden #noticeDate pre-filled before submission');
  app.submit('#noticeForm');
  await settle();
  assert.equal(app.find('#noticeDate').value, '', 'hidden #noticeDate must reset after submission');
  app.find('#noticeText').value = '提醒我今天健身';
  app.submit('#noticeForm');
  await settle();
  // 第一阶段稳定性修复：自己说的话（非通知）按真实的今天换算，参照日显式传今天，而不是 null（null 会让后端拒绝换算「今天」「明天」）。
  assert.notEqual(seenDates[1], '2026-11-25', 'next message must not inherit stale future noticeDate');
  assert.equal(seenDates[1], new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10), 'a spoken reminder is dated from real today');
});

test('1.31 several activities in one question go to the planner, and a fitting plan can be written in as appointments', async t => {
  const plan = { tool: 'plan_activities', scope: { type: 'weekend', label: '本周末', from: '2099-01-03T00:00:00+08:00', to: '2099-01-05T00:00:00+08:00' },
    feasible: true, available_minutes: 900, leftover_minutes: 480, longest_free_minutes: 300, reserve_rest_minutes: 0, warnings: [], tradeoffs: [],
    placements: [
      { index: 0, title: '出去玩', status: 'placed', blocks: [{ start: '2099-01-03T09:00:00+08:00', end: '2099-01-03T13:00:00+08:00', minutes: 240, label: '1月3日 周六 09:00–13:00' }] },
      { index: 1, title: '写作业', status: 'placed', blocks: [{ start: '2099-01-03T14:00:00+08:00', end: '2099-01-03T17:00:00+08:00', minutes: 180, label: '1月3日 周六 14:00–17:00' }] },
    ], summary: '本周末排得开：2 项活动共需 7 小时，全部可放入。' };
  const app = await boot(t, {
    health: { capabilities: [...CAPABILITIES, 'capacity_plan_v1'] },
    routes: { '/api/v3/capacity/plan': async () => [200, plan] },
  });
  app.click('#presetWindow');
  app.submit('#windowForm');
  await settle();
  app.click('#inkFab');
  app.set('#noticeText', '这周末出去玩半天、写3小时作业，排得开吗', 'input');
  app.submit('#noticeForm');
  await settle(600);
  const call = app.calls.find(item => item.path === '/api/v3/capacity/plan');
  assert.ok(call, 'planner requested');
  assert.equal(call.body.scope, 'weekend');
  assert.deepEqual(call.body.activities.map(item => [item.title, item.minutes, item.category]), [['出去玩', 240, 'leisure'], ['写作业', 180, 'study']]);
  assert.match(app.find('#inkThread').textContent, /本周末排得开/);
  assert.match(app.find('#inkThread').textContent, /1月3日 周六 09:00–13:00/);
  const before = app.stored().events.length;
  app.click('[data-plan-adopt]');
  await settle();
  const added = app.stored().events.slice(before);
  assert.deepEqual(added.map(event => [event.kind, event.title, event.start_at]), [['appointment', '出去玩', '2099-01-03T09:00:00+08:00'], ['appointment', '写作业', '2099-01-03T14:00:00+08:00']]);
});

test('专注时段 follow-up: "常在下午专注" answers the weekend question and is never imported as a task', async t => {
  const app = await boot(t);
  const say = async text => { app.set('#noticeText', text, 'input'); app.submit('#noticeForm'); await settle(300); };
  await say('我需要在周末专注');
  assert.match(app.find('#inkThread').textContent, /周末常在几点到几点最能专注/);
  await say('常在下午专注');
  assert.equal(app.calls.filter(call => call.path === '/api/v3/extract').length, 0, 'the answer is not sent to /api/v3/extract');
  assert.equal(app.stored()?.tasks?.length ?? 0, 0, 'no task named 常在下午专注');
  const focus = JSON.parse(app.data.get('sixu.focus.v1'));
  assert.deepEqual(focus.windows.map(w => [w.id, w.start, w.end]), [['w-weekend', '14:00', '18:00']]);
  assert.match(app.find('#inkThread').textContent, /先按下午 14:00–18:00 记下，可以在「起居 · 留白」里微调/);
  await say('我需要在周末的全天专注');
  assert.deepEqual(JSON.parse(app.data.get('sixu.focus.v1')).windows.map(w => [w.id, w.start, w.end]), [['w-weekend', '09:00', '22:00']]);
});

test('chat proposal card and one-click model escalation commit only after user confirmation', async t => {
  const app = await boot(t, {
    health: { capabilities: [...CAPABILITIES, 'agenda_chat_v1', 'agenda_chat_tools_v1', 'agenda_chat_proposals_v1'], timetable_model: { configured: true } },
    routes: {
      '/api/v3/chat': async body => {
        const preview = structuredClone(body.snapshot);
        preview.revision = (preview.revision || 0) + 1;
        preview.tasks.push({
          id: 't-prop-1', title: '大创结题PPT', deadline_at: '2099-01-05T15:00:00+08:00',
          estimate_minutes: 180, splittable: true, min_block_minutes: null, earliest_start_at: null,
          priority: null, status: 'active', location: null, materials: [], source_id: null, evidence: [], notes: ['草案'],
        });
        return [200, {
          reply: '已整理好草案，点下方按钮确认即可记入清单。',
          proposal: {
            tool: 'propose_items', kind: 'add_items',
            items: [{ kind: 'task', title: '大创结题PPT', deadline_at: '2099-01-05T15:00:00+08:00', estimate_minutes: 180 }],
            preview_snapshot: preview, impact: { conflicts_before: 0, conflicts_after: 0, free_delta_minutes: -180 },
          },
        }];
      },
    },
  });
  // Step 1: default mode hits dead-end on vague sentence -> offers one-click escalation without calling model
  app.set('#noticeText', '我最近觉得大创结题PPT压力好大，不知道怎么排呢', 'input');
  app.submit('#noticeForm');
  await settle(200);
  assert.equal(app.calls.filter(c => c.path === '/api/v3/chat').length, 0);
  assert.ok(app.find('[data-escalate-chat]'), 'one-click model escalation button is shown');
  // Step 2: clicking escalation sends exact text to /api/v3/chat and shows proposal card WITHOUT mutating snapshot yet
  app.click('[data-escalate-chat]');
  await settle(300);
  assert.equal(app.calls.filter(c => c.path === '/api/v3/chat').length, 1);
  assert.equal(app.stored()?.tasks?.length ?? 0, 0, 'proposal must not silently mutate snapshot');
  assert.ok(app.find('[data-proposal-adopt]'), 'proposal confirmation button rendered');
  // Step 3: clicking confirm commits the validated preview snapshot
  app.click('[data-proposal-adopt]');
  await settle(100);
  assert.equal(app.stored().tasks.some(task => task.title === '大创结题PPT'), true);
});

test('user can switch a proposed item layer inline (突发/约定/截止/个人任务/临时打断) before confirming', async t => {
  const replans = [];
  const app = await boot(t, {
    health: { capabilities: [...CAPABILITIES, 'agenda_chat_v1', 'agenda_chat_tools_v1', 'agenda_chat_proposals_v1', 'replan_loop_v1'], timetable_model: { configured: true } },
    routes: {
      '/api/v3/chat': async body => {
        const preview = structuredClone(body.snapshot);
        preview.revision = (preview.revision || 0) + 1;
        return [200, {
          reply: '已整理好草案，归类不对可直接切换。',
          proposal: {
            tool: 'propose_items', kind: 'add_items',
            items: [
              { kind: 'task', layer: 'deadline', title: '复习高数', deadline_at: '2099-01-05T23:59:00+08:00', estimate_minutes: 60 },
              { kind: 'event', layer: 'appointment', title: '系里临时开会', start_at: '2099-01-05T15:00:00+08:00', end_at: '2099-01-05T16:30:00+08:00' },
            ],
            preview_snapshot: preview, impact: null,
          },
        }];
      },
      '/api/v3/replan/preview': async body => {
        replans.push(body);
        return [200, { status: 'clear', applied: true, decision_reason: '无冲突', candidate_plans: [], missing_windows: [] }];
      },
    },
  });
  app.set('#extractionMode', 'chat', 'change');
  app.set('#noticeText', '周五复习高数，下午三点系里临时开会', 'input');
  app.submit('#noticeForm');
  await settle(300);
  // Switch item 0 (deadline -> personal) and item 1 (appointment -> disruption)
  app.click('[data-prop-kind$=":0:personal"]');
  app.click('[data-prop-kind$=":1:disruption"]');
  assert.match(app.find('[data-proposal-adopt]').textContent, /确认记入并重算/);
  app.click('[data-proposal-adopt]');
  await settle(300);
  const savedTask = app.stored().tasks.find(task => task.title === '复习高数');
  assert.ok(savedTask, 'personal task saved');
  assert.ok(savedTask.notes.includes('个人任务'), 'marked as 个人任务 after inline toggle');
  assert.equal(replans.length, 1, 'switched disruption item triggered deterministic replan preview');
  assert.equal(replans[0].disruptions[0].title, '系里临时开会');
});

test('adopting a start-only event or unestimated task from chat proposal offers optional end-time and duration pickers', async t => {
  const app = await boot(t, {
    health: { capabilities: [...CAPABILITIES, 'agenda_chat_v1', 'agenda_chat_tools_v1', 'agenda_chat_proposals_v1', 'end_estimate_v1'], timetable_model: { configured: true } },
    routes: {
      '/api/v3/chat': async body => {
        const preview = structuredClone(body.snapshot);
        preview.revision = (preview.revision || 0) + 1;
        preview.events.push({
          id: 'e-open-chat', kind: 'temporary', title: '主题大课', start_at: '2099-01-05T15:00:00+08:00', end_at: null,
          location: '中传礼堂', status: 'active', source_id: null, evidence: [], notes: ['草案'],
        });
        preview.tasks.push({
          id: 't-unest-chat', title: '整理笔记', deadline_at: '2099-01-05T23:59:00+08:00', estimate_minutes: null,
          splittable: true, min_block_minutes: null, earliest_start_at: '2099-01-05T00:00:00+08:00',
          priority: null, status: 'active', location: null, materials: [], source_id: null, evidence: [], notes: ['个人任务'],
        });
        return [200, {
          reply: '已整理好草案。',
          proposal: {
            tool: 'propose_items', kind: 'add_items',
            items: [
              { kind: 'event', layer: 'temporary', title: '主题大课', start_at: '2099-01-05T15:00:00+08:00', end_at: null, location: '中传礼堂' },
              { kind: 'task', layer: 'personal', title: '整理笔记', deadline_at: '2099-01-05T23:59:00+08:00', estimate_minutes: null },
            ],
            preview_snapshot: preview, impact: null,
          },
        }];
      },
      '/api/v3/estimate-end': async () => [200, { estimates: [{ id: 'e-open-chat', minutes: 90, end_at: '2099-01-05T16:30:00+08:00', basis: 'rules', reason: '按常见讲座时长估计约1小时30分钟。' }] }],
    },
  });
  app.set('#extractionMode', 'chat', 'change');
  app.set('#noticeText', '周五三点中传礼堂大课，顺便整理笔记', 'input');
  app.submit('#noticeForm');
  await settle(300);
  app.click('[data-proposal-adopt]');
  await settle(300);
  // Both optional pickers appear right after adopting
  assert.match(app.find('#importSummary').textContent, /大约几点结束/);
  assert.ok(app.find('[data-turn-estimate="t-unest-chat:30"]'), 'optional 30-min preset shown for unestimated task');
  // Clicking optional preset & end-save updates snapshot cleanly
  app.click('[data-turn-estimate="t-unest-chat:30"]');
  app.click('[data-end-save]');
  await settle(100);
  assert.equal(app.stored().tasks.find(tk => tk.id === 't-unest-chat').estimate_minutes, 30);
  assert.equal(app.stored().events.find(ev => ev.id === 'e-open-chat').end_at, '2099-01-05T16:30:00+08:00');
});

test('a complex weekly poster screenshot can be sent to multimodal vision extraction and imported into the calendar', async t => {
  const posted = [];
  const engine = ocrEngine(async () => '14:00-17:00 乱码');
  const app = await boot(t, {
    ocrEngine: engine,
    health: { capabilities: [...CAPABILITIES, 'notice_image_v1', 'end_estimate_v1'], timetable_model: { configured: true } },
    routes: {
      '/api/v3/extract': async body => {
        posted.push(body);
        return [200, {
          source: { id: 's-poster', kind: 'pasted_notice', text: '【信息化实践与服务社】\nWED 11.25 14:00-17:00 智伴校园长者', published_at: null },
          events: [{ id: 'e-p1', kind: 'temporary', title: '智伴校园长者 · 共享信息服务', start_at: '2026-11-25T14:00:00+08:00', end_at: '2026-11-25T17:00:00+08:00', location: '艺术与传播大楼一层校园生活服务大厅', status: 'active', source_id: 's-poster', evidence: [], notes: [] }],
          tasks: [{ id: 't-p1', title: 'AI万象比赛报名截止', deadline_at: '2026-11-28T23:59:00+08:00', estimate_minutes: null, splittable: true, min_block_minutes: null, earliest_start_at: null, priority: null, status: 'active', location: null, materials: [], source_id: 's-poster', evidence: [], notes: [] }],
          warnings: ['以下事项由大模型直接识图整理，请对照原图核对日期、时刻与地点。'],
          mode: 'image',
        }];
      },
    },
  });
  const picker = app.find('#noticeImage');
  const file = new app.window.File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], 'poster.png', { type: 'image/png' });
  Object.defineProperty(picker, 'files', { value: [file], configurable: true });
  picker.dispatchEvent(new app.window.Event('change', { bubbles: true }));
  await settle(40);
  assert.equal(app.find('#ocrAsVision').hidden, false);
  app.click('#ocrAsVision');
  await settle(300);
  assert.equal(posted.length, 1);
  assert.equal(posted[0].mode, 'image');
  assert.match(posted[0].image, /^data:image\/png;base64,/);
  assert.equal(app.stored().events.some(ev => ev.title === '智伴校园长者 · 共享信息服务'), true);
  assert.equal(app.stored().tasks.some(tk => tk.title === 'AI万象比赛报名截止'), true);
  assert.equal(app.find('#ocrPreview').hidden, true);
});

test('encrypted recovery code seals in-browser snapshot, survives clear, and restores cleanly', async t => {
  const app = await imported(t);
  app.set('#vaultPassphrase', 'sixu-test-key', 'input');
  app.click('#makeVaultCode');
  await settle(250);
  const code = app.find('#vaultCodeBox').value;
  assert.ok(code.startsWith('SXV1.'), 'vault recovery code generated');
  const beforeCount = app.stored().tasks.length + app.stored().events.length;
  assert.ok(beforeCount >= 2);

  app.click('#clearSnapshot');
  await settle(100);
  assert.equal(app.stored().tasks.length + app.stored().events.length, 0);

  app.set('#vaultPassphrase', 'sixu-test-key', 'input');
  app.set('#vaultCodeBox', code, 'input');
  app.click('#restoreVaultCode');
  await settle(250);
  assert.equal(app.stored().tasks.length + app.stored().events.length, beforeCount);
  assert.match(app.find('#vaultStatus').textContent, /已从恢复码还原/);
});

test('日历 is one board: 案头 takes a 周志, 四时 takes a line for a part of a day, its menu gives it minutes, and the vault brings it all back', async t => {
  const app = await imported(t, { now: '2026-11-02T09:00:00+08:00' });
  await visit(app, 'calendar');
  assert.ok(app.find('#calendarView .cal-week .cal-ridge'), 'the week\'s hills sit on the heads of its days');
  assert.equal(app.find('.scroll, .scroll-cover, .ov, [data-scroll-open]'), null, 'no cover, no scroll to unroll');
  assert.equal(app.all('#calendarView .cal-all').length, 7, 'a 当日 cell on top of each day');
  assert.equal(app.window.SixuCalendarFlip.step(1), true);
  await settle(400);
  assert.notEqual(app.find('#calendarHeading').textContent, '', 'arrow keys turn weeks');
  app.click('#calendarView [data-cal-week="0"]');
  await settle(400);

  // 案头: this week's 志, right beside the days
  if (!app.find('#calendarView .is-desk')) app.click('#calendarView .cal-side-btn[data-cal-desk]');
  const goalForm = app.find('#calendarView .is-desk [data-xy-goal-form]');
  goalForm.querySelector('input[name="title"]').value = '完成本周文献精读';
  goalForm.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await settle(60);
  assert.match(app.find('#calendarView .is-desk').textContent, /周志0 \/ 1[\s\S]*完成本周文献精读/);

  // 四时: a line written in 晨 gets that part of the day as its bounds (NOT 23:59)
  app.click('[data-cal-mode="quarter"]');
  assert.deepEqual(app.all('#calendarView .qt-name b').map(b => b.textContent), ['晨', '午', '晡', '暮']);
  const beforeTasks = app.stored().tasks.length;
  const addForm = app.find('#calendarView .qt-band.is-chen [data-ca-add]');
  addForm.querySelector('input[name="title"]').value = '整理相机标定公式';
  addForm.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await settle(100);
  assert.equal(app.stored().tasks.length, beforeTasks + 1);
  const created = app.stored().tasks.at(-1);
  assert.equal(created.title, '整理相机标定公式');
  assert.match(created.earliest_start_at, /T06:00:00\+08:00$/);
  assert.match(created.deadline_at, /T12:00:00\+08:00$/);
  assert.equal(app.find(`#item-${created.id}`), null, 'a light 定日 to-do is 点墨, not a 落笔 card');
  assert.match(app.find('#todoList').textContent, /整理相机标定公式/, 'it sits in 点墨 · 待办');

  // 一周 shows the same line on top of its day; its menu gives it an hour and keeps the 06:00–12:00 bounds
  app.click('[data-cal-mode="week"]');
  await settle(60);
  assert.match(app.find('#calendarView .cal-all').textContent, /整理相机标定公式/);
  app.click(`#calendarView [data-ca-open="${created.id}"]`);
  await settle(40);
  app.click(`#calendarView .ca-menu [data-xy-upgrade="${created.id}:60"]`);
  await settle(100);
  const upgraded = app.stored().tasks.find(item => item.id === created.id);
  assert.equal(upgraded.estimate_minutes, 60);
  assert.match(upgraded.deadline_at, /T12:00:00\+08:00$/);
  assert.ok(app.find(`#personalList #item-${created.id}`), 'with an estimate it becomes a 落笔 card');
  assert.doesNotMatch(app.find('#todoList').textContent, /整理相机标定公式/);
  if (!app.find('#calendarView .ca-menu')) app.click(`#calendarView [data-ca-open="${created.id}"]`);
  await settle(40);
  app.click(`#calendarView .ca-menu [data-xy-upgrade="${created.id}:0"]`);
  await settle(80);
  assert.equal(app.stored().tasks.find(item => item.id === created.id).estimate_minutes, null, 'and back to a timeless line');
  // another part of the day, then back to 案头: still one task
  if (!app.find('#calendarView .ca-menu')) app.click(`#calendarView [data-ca-open="${created.id}"]`);
  app.click(`#calendarView .ca-menu [data-ca-slot="${created.id}:mu"]`);
  await settle(80);
  assert.match(app.stored().tasks.find(item => item.id === created.id).earliest_start_at, /T18:00:00\+08:00$/);
  app.click(`#calendarView [data-ca-open="${created.id}"]`);
  app.click(`#calendarView .ca-menu [data-ca-shelve="${created.id}"]`);
  await settle(80);
  assert.equal(app.stored().tasks.find(item => item.id === created.id).earliest_start_at, null);
  assert.ok(app.find(`#calendarView .is-desk [data-dk-open="task:${created.id}"]`), 'it waits on 案头 without a day');
  assert.equal(app.stored().tasks.filter(item => item.title === '整理相机标定公式').length, 1, 'never two copies');

  // Sending natural-language rough scheduling in 研墨 inserts slotted tasks directly into 待办卷
  app.window.location.hash = '#/import';
  await settle(60);
  app.set('#noticeText', '请帮我在待办中安排明天上午学英语，下午写实验报告45分钟');
  await app.submit('#noticeForm');
  await settle(100);
  const enTask = app.stored().tasks.find(item => item.title === '学英语');
  const repTask = app.stored().tasks.find(item => item.title === '写实验报告');
  assert.ok(enTask && repTask, '研墨 created both 待办 items');
  assert.match(enTask.deadline_at, /T12:00:00\+08:00$/);
  assert.equal(repTask.estimate_minutes, 45);
  assert.match(repTask.earliest_start_at, /T13:30:00\+08:00$/);
  assert.match(repTask.deadline_at, /T18:00:00\+08:00$/);
  assert.ok(app.find('[data-open-scroll]'), 'the reply jumps to the day it was put on');
  app.click('[data-open-scroll]');
  // On a Sunday 「明天」 is next week: the jump changes week and the calendar recomputes (250 ms debounce), so wait it out.
  await settle(500);
  assert.ok(app.all('#calendarView .cal-all').some(cell => /学英语/.test(cell.textContent)));

  // 专注 and 锻炼 are written down on 观澜; what 伴读 counts is only what it logged itself
  await visit(app, 'focus');
  for (const [kind, field, value, minutes] of [['study', 'title', '三维视觉阅读', '45'], ['move', 'activity', '跑步', '30']]) {
    const form = app.find('#focusView [data-xy-log-form]');
    form.querySelector('select[name="kind"]').value = kind;
    form.querySelector('select[name="kind"]').dispatchEvent(new app.window.Event('change', { bubbles: true }));
    assert.equal(form.dataset.kind, kind);
    form.querySelector(`[name="${field}"]`).value = value;
    form.querySelector('input[name="minutes"]').value = minutes;
    form.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
    await settle(60);
  }
  assert.equal(app.find('#focusView [data-open-companion], #focusView .gl-desk'), null, '观澜 only looks back; sitting down happens on 伴读');
  assert.equal(app.find('#focusView .gw-key a').getAttribute('href'), '#/study');
  await visit(app, 'study');
  app.click('[data-sm="drawer"][data-id="slips"]');
  assert.match(app.find('#smDrawer').textContent, /每坐完一炷，她会抄一句旧诗文/);
  await visit(app, 'focus');
  assert.equal(app.find('#companionStage').hidden, true, 'going to another page leaves the study');

  // Vault bundle preserves both snapshot and xieyi state
  app.set('#vaultPassphrase', 'bundle-2026', 'input');
  app.click('#makeVaultCode');
  await settle(200);
  const code = app.find('#vaultCodeBox').value;
  assert.ok(code.startsWith('SXV1.'));

  app.click('#clearSnapshot');
  await settle(100);
  app.set('#vaultPassphrase', 'bundle-2026', 'input');
  app.set('#vaultCodeBox', code, 'input');
  app.click('#restoreVaultCode');
  await settle(250);
  // the goal and the logs come back with the bundle (on a Sunday they sit in next week, so check the restored state, not the shown week)
  const restored = JSON.parse(app.window.localStorage.getItem('sixu.xieyi.v1'));
  assert.ok(restored.goals.some(g => g.title === '完成本周文献精读'));
  assert.deepEqual(restored.logs.map(l => [l.kind, l.minutes, l.title]).sort(), [['study', 45, '三维视觉阅读']]);
});

test('伴读 is its own page: the rail stays in reach, 收起 goes back where you came from, a sitting needs a full minute to log, and the ripples on 观澜 widen with each log', async t => {
  const app = await imported(t);
  app.window.document.dispatchEvent(new app.window.CustomEvent('sixu:route', { detail: 'focus' }));
  await settle(80);
  assert.equal(app.find('#focusView .gw-days').children.length, 7, '一片水，七天各有位置');
  assert.equal(JSON.parse(app.find('#focusView [data-lake]').dataset.lake).length ?? 7, 7);
  assert.ok(app.find('#focusView .gl-ridgeline'), '四周墨痕 grid drawn');
  assert.match(app.find('#focusView .gw-head').textContent, /还很平静/);
  const went = []; app.window.SixuRouter = { ...(app.window.SixuRouter || {}), go: page => { went.push(page); void visit(app, page); } };
  await visit(app, 'study');
  const stage = app.find('#companionStage');
  assert.equal(stage.hidden, false);
  assert.match(stage.textContent, /坐多久/);
  const root = app.find('[data-app]');
  assert.equal(root.inert || root.hasAttribute('inert'), false);
  assert.deepEqual([...root.children].filter(node => !node.hasAttribute('inert')).map(node => node.id).sort(), ['sideNav', 'sideNavEdge'], 'only the rail can still be reached behind the study');

  const fsCalledOn = [];
  stage.requestFullscreen = async () => { fsCalledOn.push('stage'); };
  app.click('[data-sm="full"]');
  assert.deepEqual(fsCalledOn, ['stage'], 'fullscreen targets outer #companionStage so inner re-renders never detach fullscreen');

  app.click('[data-sm="drawer"][data-id="light"]');
  app.click('[data-sm="light"][data-id="night"]');
  assert.equal(app.find('.sm').dataset.light, 'night');

  // After only 1 second, wrapping up MUST NOT add a fake 1-minute entry
  app.click('[data-sm="begin"]');
  await settle(1100);
  app.click('[data-sm="wrap"]');
  await settle(40);
  assert.equal((JSON.parse(app.window.localStorage.getItem('sixu.xieyi.v1') || '{}').logs || []).length, 0);
  assert.equal(app.find('.sm').dataset.pose, 'write', 'still sitting');

  app.click('[data-sm="leave"]');
  app.click('[data-sm="close"]');
  await settle(100);
  assert.deepEqual(went, ['focus'], '收起 goes back to 观澜, where this visit started');
  assert.equal(stage.hidden, true);
  assert.equal(app.find('#studyChip').hidden, true);
  assert.equal(app.all('[data-app] > [inert]').length, 0, 'the page behind is usable again');

  // 轻坐 is 25 minutes, with its own rest
  await visit(app, 'study');
  app.click('[data-sm="seat"][data-id="light"]');
  app.click('[data-sm="begin"]');
  assert.match(app.find('#smTime').textContent, /25:00/);
  app.click('[data-sm="leave"]');
  app.click('[data-sm="close"]');

  // Logging on 观澜 widens the ripples and the foot of 四时 follows
  const logForm = app.find('#focusView [data-xy-log-form]');
  logForm.querySelector('select[name="kind"]').value = 'study';
  logForm.querySelector('input[name="minutes"]').value = '35';
  logForm.querySelector('input[name="title"]').value = '电路实验整理';
  logForm.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await settle(60);
  assert.match(app.find('#focusView .gl-title').textContent, /本周砚耕 35分/);
  assert.match(app.find('#focusView .gl-journal').textContent, /电路实验整理/);

  // 锻炼 shares one book with 司身: written here it is there, written there it is here
  const move = fields => { const form = app.find('#focusView [data-xy-log-form]'); for (const [name, value] of Object.entries({ kind: 'move', ...fields })) form.elements[name].value = value; form.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true })); return settle(60); };
  await move({ activity: '游泳', minutes: '40' });
  assert.match(app.find('#focusView .gl-sub').textContent, /锻炼 40分，这一周还差 1小时50分/);
  assert.match(app.find('#focusView .gw-days .is-today').textContent, /练40分/);
  assert.deepEqual(JSON.parse(app.window.localStorage.getItem('sixu.life.v1:guest')).records.filter(record => record.kind === 'move').map(record => [record.data.activity, record.data.minutes]), [['游泳', 40]]);
  assert.equal(JSON.parse(app.window.localStorage.getItem('sixu.xieyi.v1')).logs.length, 1, 'not written a second time in the study ledger');
  await move({ activity: '跑步', minutes: '30', date: '2099-01-01' });
  assert.doesNotMatch(app.find('#focusView .gl-journal').textContent, /跑步 *30/, 'a day that has not come cannot be written down');
  await visit(app, 'calendar');
  app.click('[data-cal-mode="quarter"]');
  assert.match(app.find('#calendarView .qt-foot').textContent, /学 35 分 · 练 40 分/);
  await visit(app, 'focus');
  app.click('#focusView [data-gl-move-del]');
  await settle(40);
  assert.doesNotMatch(app.find('#focusView .gw-days').textContent, /练/);
});

test('知己 is 省 (校准 · 消息 · 记得 · 巡检) while 量力 — goal check, rival commitment and adoption — lives on 青云 (.112)', async t => {
  const app = await boot(t);
  // Top header keeps login pill, while export/clear sit under #settingsPanel
  assert.ok(app.find('#headerAccount #hdrAccountBtn'));
  assert.ok(app.find('#settingsPanel #exportSnapshot'));
  assert.ok(app.find('#settingsPanel #clearSnapshot'));
  assert.equal(app.find('.site-header #exportSnapshot'), null);

  assert.match(app.find('#hdrAccountBtn').textContent, /登录/);
  assert.equal(app.find('#accountPopover'), null, 'signing in is a page of its own, not a pop-up');

  app.click('[data-tab="agent"]');
  await settle(60);
  assert.match(app.find('#siceView .sc-eyebrow').textContent, /知己 · 复盘与提醒/);
  assert.ok(app.find('#siceView .sc-cal'), '校准 leads the page');
  assert.equal(app.find('#siceView [data-sice-goal-form]'), null, '拆志向 no longer on 知己');
  assert.equal(app.find('#siceView .sc-brief'), null, 'no duplicate stats strip');

  // Memory: save profile and add one fact
  const profForm = app.find('#siceView [data-sice-profile-form]');
  profForm.querySelector('input[name="major"]').value = '智能科学与技术';
  profForm.querySelector('input[name="primary_goals"]').value = '多智能体论文, 具身智能';
  profForm.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await settle(40);
  const factForm = app.find('#siceView [data-sice-fact-form]');
  factForm.querySelector('input[name="text"]').value = '上午只排硬核推导任务';
  factForm.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await settle(40);
  assert.match(app.find('#siceView .sc-fact-list').textContent, /上午只排硬核推导任务/);
  const savedProf = JSON.parse(app.window.localStorage.getItem('sixu.profile.v1'));
  assert.equal(savedProf.major, '智能科学与技术');
  assert.deepEqual(savedProf.primary_goals, ['多智能体论文', '具身智能']);

  // Weekly report lands in the inbox
  app.click('#siceView [data-sice-weekly-report]');
  await settle(80);
  assert.match(app.find('#siceView .sc-report-box').textContent, /司序周报/);
  assert.match(app.find('#siceView .sc-inbox').textContent, /复盘周报/);

  // 量力 on 青云: check a goal against a rival commitment, then adopt it
  await visit(app, 'goals');
  const goalForm = app.find('#goalsView [data-pk-new]');
  goalForm.querySelector('input[name="title"]').value = '完成传播模型实验'; goalForm.querySelector('[value="week"]').checked = true;
  goalForm.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await settle(60);
  assert.equal(app.all('#goalsView .pk[data-pk]').length, 1, 'a goal raises a peak');
  assert.equal(app.find('#goalsView .pk-detail h3').textContent, '完成传播模型实验', 'and is opened at once');
  const planForm = app.find('#goalsView [data-pk-plan]');
  assert.ok(planForm, '量力 sits inside the goal');
  planForm.querySelector('input[name="weekly_hours_hint"]').value = '5';
  planForm.querySelector('input[name="compare_title"]').value = '参加学院智能体竞赛';
  planForm.querySelector('input[name="compare_hours"]').value = '6';
  planForm.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await settle(120);
  assert.match(app.find('#goalsView .sc-verdict-box').textContent, /列出要做的几件|想清楚做到什么样算成|做一套摸摸底|列出提纲/);
  assert.equal(app.all('#goalsView .sc-sim-card').length, 2, 'goal and rival side by side');
  app.click('#goalsView [data-pk-adopt="calendar"]');
  await settle(80);
  const xieyi = () => JSON.parse(app.window.localStorage.getItem('sixu.xieyi.v1')); const goal = () => xieyi().goals.find(g => g.title === '完成传播模型实验');
  assert.equal(goal().steps.length, 4); assert.equal(goal().hours, 5);
  const placed = app.stored().tasks.filter(task => goal().steps.some(step => step.taskId === task.id));
  assert.equal(placed.length, 4, 'adopted steps become personal tasks');
  assert.equal(app.find('#goalsView .sc-verdict-box'), null, 'verdict clears once adopted');
  // 走一步：步骤与日历里那件事是同一件，两头一起算完成
  app.click('#goalsView .pk-steps li:first-child .pk-tick'); await settle(60);
  assert.equal(app.stored().tasks.find(task => task.id === goal().steps[0].taskId).status, 'completed');
  assert.match(app.find('#goalsView .pk-detail header').textContent, /走了 1 步，共 4 步/);
  app.click('#goalsView [data-pk-done]'); await settle(60);
  assert.equal(goal().done, true); assert.ok(app.find('#goalsView .pk.is-done .pk-slip i'), 'the summit is sealed');
});

// A fake 司序 cloud: one workspace per user with a revision counter, the same 409 rule as auth.py.
function fakeCloud(seed = null) {
  const cloud = { revision: 0, ws: null, registers: 0, syncs: [], webhook: '', feedVersion: 0, digest: true, tests: 0 };
  const reachState = () => ({
    feed_path: `/api/v3/calendar/feed/u1.${cloud.feedVersion}.sig.ics`,
    push: { configured: Boolean(cloud.webhook), kind: cloud.webhook ? 'serverchan' : '', label: cloud.webhook ? 'Server酱（微信）' : '', masked_url: cloud.webhook ? 'https://sctapi.ftqq.com/…send' : '' },
    settings: { digest: cloud.digest, soon: true, lead_minutes: 30 },
    digest_hour: 7,
  });
  if (seed) { cloud.revision = seed.revision; cloud.ws = seed; }
  const workspace = () => (cloud.ws ? { ...cloud.ws, revision: cloud.revision } : { revision: 0, snapshot: null, xieyi: null });
  const routes = {
    '/api/v3/auth/register': async () => { cloud.registers += 1; await sleep(30); return [200, { token: 'tok', user: { id: 'u1', email: 'a@edu.cn', display_name: '阿墨' } }]; },
    '/api/v3/auth/login': async () => [200, { token: 'tok', user: { id: 'u1', email: 'a@edu.cn', display_name: '阿墨' } }],
    '/api/v3/workspace': async () => [200, workspace()],
    '/api/v3/workspace/sync': async body => {
      cloud.syncs.push(body.base_revision);
      if (cloud.revision > body.base_revision && body.merge_strategy !== 'client_wins') return [409, { error: '云端已有更新版本的工作区数据。', code: 'workspace_conflict', server_workspace: workspace() }];
      cloud.revision = Math.max(cloud.revision, body.base_revision) + 1;
      cloud.ws = { snapshot: body.snapshot, xieyi: body.xieyi, focus: body.focus, calibration: body.calibration, memory: body.memory };
      return [200, { revision: cloud.revision, updated_at: 'now' }];
    },
    '/api/v3/agent/profile': async () => [200, { profile: {} }],
    '/api/v3/agent/inbox': async () => [200, { items: [] }],
    '/api/v3/agent/subscriptions': async () => [200, { subscriptions: [] }],
    '/api/v3/reach': async () => [200, reachState()],
    '/api/v3/reach/settings': async body => {
      if ('webhook_url' in body) cloud.webhook = body.webhook_url;
      if (body.rotate_feed) cloud.feedVersion += 1;
      if ('digest' in body) cloud.digest = body.digest;
      return [200, reachState()];
    },
    '/api/v3/reach/test': async () => { cloud.tests += 1; return [200, { ok: true, error: '', kind: 'serverchan', label: 'Server酱（微信）' }]; },
  };
  return { cloud, routes };
}

test('signing in is its own page: 注册 clicked three times sends one request, then goes back to where you came from (.113)', async t => {
  const { cloud, routes } = fakeCloud();
  const app = await boot(t, { routes });
  await visit(app, 'notes');
  assert.equal(app.find('.hero-login').hidden, false);
  const went = await signIn(app, { mode: 'register', clicks: 3 });
  assert.equal(cloud.registers, 1, 'one register request however often it is clicked');
  assert.match(app.find('#hdrAccountBtn').textContent, /阿墨/);
  assert.deepEqual(went, ['enter', 'notes'], '从锦囊来，回锦囊去');
  assert.equal(app.find('#enter .en-slip'), null, 'the form is gone, password and all');
  assert.equal(app.find('.hero-login').hidden, true, 'the landing stops asking you to sign in');
});

test('the sign-in page says what is wrong on the spot and keeps what was typed', async t => {
  const { cloud, routes } = fakeCloud();
  routes['/api/v3/auth/login'] = async () => [401, { error: '邮箱或密码不正确。' }];
  const app = await boot(t, { routes });
  await visit(app, 'enter');
  const submit = async () => { app.find('#enter [data-enter-form]').dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true })); await settle(80); };
  const said = () => app.find('#enter .en-error').textContent;
  await submit();
  assert.match(said(), /还没写邮箱/);
  app.find('#enter input[name="email"]').value = 'a@edu.cn';
  app.find('#enter input[name="password"]').value = '123';
  await submit();
  assert.match(said(), /至少 6 位/);
  assert.equal(app.calls.some(call => call.path.startsWith('/api/v3/auth')), false, 'nothing leaves the page until it could work');
  app.find('#enter input[name="password"]').value = 'wrong-one';
  await submit();
  assert.match(said(), /邮箱或密码不正确/);
  assert.equal(app.find('#enter .en-go').disabled, false, 'try again at once');
  app.click('#enter [data-enter-mode="register"]');
  assert.equal(app.find('#enter input[name="email"]').value, 'a@edu.cn', 'switching to 注册 keeps the address');
  assert.equal(app.find('#enter input[name="password"]').value, '', 'but never the password');
  assert.equal(cloud.registers, 0);
});

test('a 409 from another device heals itself: the cloud copy is merged in and the push retried, no reload (.113)', async t => {
  const { cloud, routes } = fakeCloud();
  const app = await boot(t, { routes });
  await signIn(app);
  const firstRevision = cloud.revision;
  // Meanwhile a phone adds a task and bumps the revision.
  const phoneSnapshot = addPersonalTask(structuredClone(cloud.ws.snapshot || app.stored()), { title: '手机上记的实验报告', day: '2026-12-02', slot: 'bu' });
  cloud.ws = { ...cloud.ws, snapshot: phoneSnapshot };
  cloud.revision = firstRevision + 3;
  app.click('#hdrAccountBtn');
  await settle(30);
  app.click('#accountLayer [data-sice-sync="now"]');
  await settle(250);
  assert.ok(app.stored().tasks.some(task => task.title === '手机上记的实验报告'), 'the phone task was merged into this device');
  assert.equal(cloud.revision, firstRevision + 4, 'the retried push landed on top of the phone revision');
  assert.ok(cloud.ws.snapshot.tasks.some(task => task.title === '手机上记的实验报告'), 'and the cloud kept it');
});

test('after clearing browser data, signing in brings the whole workspace back from the cloud (.113)', async t => {
  const saved = addPersonalTask(createTimeSnapshot({ referenceTime: '2026-11-30T09:00:00+08:00' }), { title: '答辩 PPT 定稿', day: '2026-12-03', slot: 'chen' });
  const { routes } = fakeCloud({ revision: 6, snapshot: saved, xieyi: { version: 1, goals: [{ id: 'g1', horizon: 'week', periodKey: '2026-W49', title: '交完大创中期', done: false }], notes: [], logs: [], slots: {} } });
  const app = await boot(t, { routes });
  assert.equal(app.stored()?.tasks?.length || 0, 0, 'a cleared browser starts empty');
  await signIn(app);
  assert.ok(app.stored().tasks.some(task => task.title === '答辩 PPT 定稿'));
  assert.ok(JSON.parse(app.data.get('sixu.xieyi.v1')).goals.some(g => g.title === '交完大创中期'));
});

test('提醒 on 知己: the calendar subscription and phone push work with the page closed; signed-in users stop seeing the export nudge (.114)', async t => {
  const { cloud, routes } = fakeCloud();
  const app = await boot(t, { routes });
  app.click('[data-tab="agent"]');
  await settle(60);
  assert.match(app.find('#siceView .sc-reach').textContent, /需要先登录/);
  assert.ok(app.find('#siceView [data-reach-ics-once]'), 'guests can still download a one-off calendar file');
  await signIn(app);
  const subscribe = app.find('#siceView [data-reach-subscribe]');
  assert.ok(subscribe, 'subscription link shown after sign-in');
  assert.match(subscribe.getAttribute('href'), /^webcal:\/\/.+\/api\/v3\/calendar\/feed\/u1\.0\.sig\.ics$/);
  assert.equal(app.find('#backupNudge').hidden, true, 'the cloud is the backup now');

  const push = app.find('#siceView [data-reach-push-form]');
  push.querySelector('input[name="webhook_url"]').value = 'https://sctapi.ftqq.com/SCTabc.send';
  push.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await settle(80);
  assert.equal(cloud.webhook, 'https://sctapi.ftqq.com/SCTabc.send');
  assert.match(app.find('#siceView .sc-reach').textContent, /已接入 Server酱（微信）/);
  app.click('#siceView [data-reach-test]');
  await settle(80);
  assert.equal(cloud.tests, 1);
  assert.match(app.find('#siceView .sc-reach-test').textContent, /已发出/);
  const digest = app.find('#siceView [data-reach-toggle="digest"]');
  digest.checked = false;
  digest.dispatchEvent(new app.window.Event('change', { bubbles: true }));
  await settle(80);
  assert.equal(cloud.digest, false);
});

test('收 · 待收: an opportunity the backend caught shows in 研墨, and 收进砚池 hands its text to the same import pipeline (.115)', async t => {
  const inbox = [{ id: 'inb-1', kind: 'opportunity', title: '2026 具身智能挑战赛报名通知', summary: '命中关键词：具身智能。报名截止12月15日18:00，在线提交。', status: 'unread', created_at: '2026-11-30', payload: { url: 'https://ai.example.edu.cn/n/1', source_name: '人工智能学院通知', matched: ['具身智能'] } },
    { id: 'inb-2', kind: 'deadline_alert', title: '48小时内截止：实验报告', summary: '截止时间 12月01日 23:59', status: 'unread', created_at: '2026-11-30', payload: {} }];
  const app = await boot(t, { initial: { 'sixu.sice.local.v1': JSON.stringify({ serverRevision: 0, inbox, subscriptions: [], report: null }) } });
  assert.equal(app.find('#catchCount').textContent, '1', '研墨 carries the caught-opportunity count');
  assert.equal(app.find('#agentInboxCount').textContent, '1', '知己 keeps only the deadline alert');
  assert.equal(app.find('#railCatchBlock').hidden, false);
  assert.match(app.find('#railCatch').textContent, /具身智能挑战赛/);
  app.click('#railCatch [data-catch-take="inb-1"]');
  await settle(40);
  const text = app.find('#noticeText').value;
  assert.match(text, /2026 具身智能挑战赛报名通知/);
  assert.match(text, /报名截止12月15日18:00/);
  assert.match(text, /https:\/\/ai\.example\.edu\.cn\/n\/1/);
  assert.doesNotMatch(text, /命中关键词/, 'the matching note is not part of the notice');
  assert.equal(app.find('#railCatchBlock').hidden, true, 'taken, so no longer waiting');
  assert.equal(app.find('#catchCount').textContent, '');
  app.click('[data-tab="agent"]');
  await settle(60);
  assert.doesNotMatch(app.find('#siceView').textContent, /具身智能挑战赛/);
});

test('the demo line closes the loop: two 观澜 logs linked to estimated 写作 tasks turn into a ×1.42 bias on 知己 · 复盘与提醒 (.115)', async t => {
  let snap = createTimeSnapshot({ referenceTime: '2026-11-30T09:00:00+08:00' });
  snap = addPersonalTask(snap, { title: '实验报告', day: '2026-11-30', slot: 'chen', estimate_minutes: 60 });
  snap = addPersonalTask(snap, { title: '读书心得', day: '2026-11-30', slot: 'bu', estimate_minutes: 30 });
  const app = await boot(t, { initial: { [TIME_STORAGE_KEY]: serializeTimeSnapshot(snap) } });
  const [report, essay] = app.stored().tasks;
  app.window.document.dispatchEvent(new app.window.CustomEvent('sixu:route', { detail: 'focus' }));
  await settle(80);
  for (const [task, minutes] of [[report, 90], [essay, 40]]) {
    const form = app.find('#focusView .gl-log-form');
    form.querySelector('select[name="kind"]').value = 'study';
    form.querySelector('input[name="minutes"]').value = String(minutes);
    form.querySelector('select[name="taskId"]').value = task.id;
    form.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
    await settle(60);
  }
  const calibration = JSON.parse(app.data.get('sixu.calibration'));
  assert.deepEqual(calibration.map(e => [e.kind, e.estimated_minutes, e.actual_minutes]), [['写作', 60, 90], ['写作', 30, 40]]);
  app.window.document.dispatchEvent(new app.window.CustomEvent('sixu:route', { detail: 'agent' }));
  await settle(60);
  const card = app.find('#siceView .sc-cal').textContent;
  assert.match(card, /比预想多花 42%/);
  assert.match(card, /写作/);
  assert.match(card, /×1\.42/);
});

test('落笔 is everything with a time (约定 · 个人任务 · 截止之事 · 突发), 点墨 is the untimed 待办 and the 目标 (.116)', async t => {
  let snap = createTimeSnapshot({ referenceTime: '2026-11-30T09:00:00+08:00' });
  snap = addPersonalTask(snap, { title: '整理读书笔记', day: '2026-12-01', slot: 'mu', estimate_minutes: null });
  snap = addPersonalTask(snap, { title: '写实验报告', day: '2026-12-01', slot: 'chen', estimate_minutes: 90 });
  const xieyi = { version: 1, goals: [{ id: 'g1', horizon: 'month', periodKey: '2026-12', title: '六级 550', done: false }], notes: [], logs: [], slots: {} };
  const app = await boot(t, { now: '2026-11-30T09:10:00+08:00', initial: { [TIME_STORAGE_KEY]: serializeTimeSnapshot(snap), 'sixu.xieyi.v1': JSON.stringify(xieyi) } });
  const workRoll = app.find('[data-roll="work"]');
  assert.ok(workRoll.querySelector('#eventList'), '突发 now sits inside the 落笔 roll');
  assert.match(workRoll.querySelector('#rollGloss-work').textContent, /突发事项/);
  const dianmo = app.find('[data-roll="event"]');
  assert.equal(dianmo.querySelector('#rollName-event').textContent, '点墨');
  assert.match(dianmo.querySelector('#todoList').textContent, /整理读书笔记/);
  assert.doesNotMatch(dianmo.querySelector('#todoList').textContent, /写实验报告/, 'a task with an estimate is 落笔, not 点墨');
  assert.match(dianmo.querySelector('#goalList').textContent, /六级 550/);
  assert.match(app.find('#rollSummary-event').textContent, /1 件待办 · 1 个目标/);
  assert.equal(app.find('[data-roll="event"] [data-goto-scroll="xingyun"]').getAttribute('href'), '#/calendar');
});

test('研墨 default mode: a goal sentence lands in 青云 and a 记一下 lands in 当日事 as an untimed 待办, neither becomes a 落笔 截止之事 (.118)', async t => {
  const app = await boot(t);
  app.find('#noticeText').value = '这学期要把六级过了';
  app.submit('#noticeForm');
  await settle(120);
  const xieyi = JSON.parse(app.data.get('sixu.xieyi.v1'));
  assert.ok(xieyi.goals.some(g => g.title === '过六级' && g.horizon === 'term'), 'a 学期志 cloud');
  assert.match(app.find('#inkThread').textContent, /立下一个志向/);
  assert.equal((app.stored()?.tasks || []).some(task => /六级/.test(task.title)), false, 'no 截止之事 without a deadline');
  app.find('#noticeText').value = '记一下买牙膏';
  app.submit('#noticeForm');
  await settle(120);
  const todo = app.stored().tasks.find(task => task.title === '买牙膏');
  assert.ok(todo, 'saved as a task');
  assert.ok(todo.earliest_start_at && todo.deadline_at, 'routed to 当日事 today rather than 锦囊');
  assert.equal(todo.estimate_minutes, null);
  assert.match(app.find('#inkThread').textContent, /已记进当日事/);
  assert.match(app.find('#todoList').textContent, /买牙膏/, 'dated today as 点墨待办, shown in 当日事 / 诸事');
  assert.equal(app.find(`#personalList #item-${todo.id}`), null, 'not a 落笔 card');
});

test('锦囊 is a page of its own: jot a line, then 加截止 → 日历, 开始做 → 当日事, 定目标 → 青云 (.122)', async t => {
  const app = await boot(t);
  await visit(app, 'notes');
  assert.equal(app.find('#notesView h2').textContent, '锦囊');
  const jot = async (title, detail = '') => {
    const form = app.find('#notesView [data-wy-add]');
    form.querySelector('input[name="title"]').value = title;
    if (detail) form.querySelector('textarea[name="detail"]').value = detail;
    form.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
    await settle(60);
  };
  await jot('电路实验报告还没交');
  await jot('想打数学建模比赛');
  await jot('想学 CS231n');
  await jot('高数第三章易错点', '泰勒展开记得写余项');
  const wishes = () => JSON.parse(app.data.get('sixu.xieyi.v1')).wishes;
  assert.deepEqual(wishes().map(w => w.kind), ['todo', 'want', 'want', 'note'], 'sorted by itself');
  const id = title => wishes().find(w => w.title === title).id;

  app.click(`[data-wy-pick="${id('电路实验报告还没交')}"]`);
  await settle(40);
  app.click(`[data-wy-open="${id('电路实验报告还没交')}:deadline"]`);
  await settle(40);
  const dl = app.find('[data-wy-form="deadline"]');
  dl.querySelector('input[name="deadline"]').value = '2026-12-04T18:00';
  dl.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await settle(80);
  const task = app.stored().tasks.find(item => item.title === '电路实验报告还没交');
  assert.equal(task.deadline_at, '2026-12-04T18:00:00+08:00', '落笔 · 截止之事');

  app.click(`[data-wy-pick="${id('想学 CS231n')}"]`);
  await settle(40);
  app.click(`[data-wy-open="${id('想学 CS231n')}:start"]`);
  await settle(40);
  app.find('[data-wy-form="start"]').dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await settle(80);
  const todo = app.stored().tasks.find(item => item.title === '想学 CS231n');
  assert.equal(todo.estimate_minutes, null, '点墨 · 待办 in 当日事');

  app.click(`[data-wy-pick="${id('想打数学建模比赛')}"]`);
  await settle(40);
  app.click(`[data-wy-open="${id('想打数学建模比赛')}:goal"]`);
  await settle(40);
  app.find('[data-wy-form="goal"]').dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await settle(80);
  const x = JSON.parse(app.data.get('sixu.xieyi.v1'));
  assert.ok(x.goals.some(g => g.title === '想打数学建模比赛' && g.horizon === 'term'), '点墨 · 目标 in 青云');
  assert.deepEqual(x.wishes.map(w => w.status), ['scheduled', 'goaled', 'started', 'open']);

  // the 笔记 is pushed to hand when a related thing is arranged in 研墨
  app.window.location.hash = '#/import';
  await settle(60);
  app.find('#noticeText').value = '记一下复习高数第三章';
  app.submit('#noticeForm');
  await settle(120);
  assert.match(app.find('#inkThread').textContent, /锦囊里有相关的[\s\S]*高数第三章易错点/);
});

/** 鼠标按住一件、挪到一处、松手。jsdom 没有排版，落点与列高由这里给定。 */
async function dragTo(app, source, target, { y = 0, rect = null } = {}) {
  const { window } = app;
  window.requestAnimationFrame = () => 0; window.cancelAnimationFrame = () => {};
  window.document.elementFromPoint = () => target;
  if (rect) target.getBoundingClientRect = () => rect;
  const fire = (node, type, x, clientY) => { const event = new window.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY }); Object.defineProperty(event, 'pointerType', { value: 'mouse' }); node.dispatchEvent(event); };
  fire(source, 'pointerdown', 0, 0); fire(window.document, 'pointermove', 40, y); fire(window.document, 'pointerup', 40, y);
  await settle(100);
}

test('拖一条锦囊：放到当日栏定哪天，放到时间轴定几点，拖回案头又是原来那一条，从不留下两份', async t => {
  const app = await boot(t);
  await visit(app, 'notes');
  const form = app.find('#notesView [data-wy-add]');
  form.querySelector('input[name="title"]').value = '想学 CS231n';
  form.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await settle(60);
  await visit(app, 'calendar');
  if (!app.find('#calendarView .is-desk')) app.click('#calendarView .cal-side-btn[data-cal-desk]');
  const wish = () => JSON.parse(app.data.get('sixu.xieyi.v1')).wishes[0];
  const mine = () => (app.stored()?.tasks || []).filter(task => task.title === '想学 CS231n');
  const cell = () => app.all('#calendarView .cal-all').at(-1);
  await dragTo(app, app.find(`#calendarView [data-drag="wish:${wish().id}"]`), cell());
  assert.equal(mine().length, 1);
  assert.equal(mine()[0].earliest_start_at.slice(0, 10), cell().dataset.dropDay);
  assert.equal(mine()[0].estimate_minutes, null, '只定了哪天，没替你编用时');
  assert.equal(wish().status, 'started');

  const column = app.all('#calendarView .cal-day').at(-1);
  const hours = Number(column.dataset.daySpan) / 3600000;
  const at = 10 - (Number(column.dataset.dayTop) + 8 * 3600000) % 86400000 / 3600000; // 列顶起第几个小时是十点
  await dragTo(app, app.find(`#calendarView [data-drag="task:${mine()[0].id}"]`), column, { y: at * 60 + 7, rect: { top: 0, height: hours * 60, left: 0, width: 100 } });
  assert.match(mine()[0].earliest_start_at, /T10:00:00\+08:00$/, '对齐到一刻钟');
  assert.match(mine()[0].deadline_at, /T11:00:00\+08:00$/);
  assert.equal(mine()[0].estimate_minutes, 60);
  assert.equal(app.all('#calendarView .cal-deadline').filter(line => /CS231n/.test(line.title)).length, 0, '钉住的事不再另画一条截止线');

  await dragTo(app, app.find(`#calendarView [data-drag="task:${mine()[0].id}"]`), app.find('#calendarView .is-desk'));
  assert.deepEqual([mine().length, wish().status, JSON.parse(app.data.get('sixu.xieyi.v1')).wishes.length], [0, 'open', 1]);
  app.find('#appMessage button').click(); // 撤回
  await settle(60);
  assert.deepEqual([mine().length, wish().status], [1, 'started']);
});

async function dragKeepsDeadline(t, from) {
  const monday = weekStart(Date.now()); const day = index => new Date(monday + (index * 24 + 8) * 3600000).toISOString().slice(0, 10);
  const due = `${day(4)}T18:00:00+08:00`;
  let snapshot = addPersonalTask(createTimeSnapshot({ referenceTime: `${day(0)}T07:00:00+08:00` }), { title: '写实验报告' });
  const id = snapshot.tasks[0].id;
  snapshot = { ...snapshot, tasks: [{ ...snapshot.tasks[0], estimate_minutes: 60, deadline_at: due, ...(from === '通知里来的' ? { notes: [] } : {}) }] };
  const block = body => { const own = body.snapshot.tasks[0]; const start = own.earliest_start_at || `${day(1)}T09:00:00+08:00`; return { task_id: id, title: own.title, start, end: new Date(Date.parse(start) + 3600000).toISOString(), deadline_at: own.deadline_at }; };
  const app = await boot(t, { initial: { [TIME_STORAGE_KEY]: serializeTimeSnapshot(snapshot) }, routes: { '/api/v3/calendar': async body => { const answer = calendarAnswer(body); answer.layers = { ...answer.layers, work: [block(body)] }; return [200, answer]; } } });
  await visit(app, 'calendar');
  if (!app.find('#calendarView .is-desk')) app.click('#calendarView .cal-side-btn[data-cal-desk]');
  const task = () => app.stored().tasks[0];
  const piece = () => app.find(`#calendarView [data-drag="task:${id}"]`);
  const put = async (index, hour) => { const column = app.all('#calendarView .cal-day')[index]; const span = Number(column.dataset.daySpan) / 3600000; const top = (Number(column.dataset.dayTop) + 8 * 3600000) % 86400000 / 3600000; await dragTo(app, piece(), column, { y: (hour - top) * 60, rect: { top: 0, height: span * 60, left: 0, width: 100 } }); await settle(400); };
  await put(2, 14);
  assert.deepEqual([task().earliest_start_at, task().deadline_at], [`${day(2)}T14:00:00+08:00`, due]);
  assert.match(app.message(), /14:00起做，截止不变/);
  await put(5, 10);
  assert.equal(task().earliest_start_at, `${day(2)}T14:00:00+08:00`, '周六已过周五的截止，不挪');
  assert.match(app.message(), /截止，挪到那时就迟了/);
  await dragTo(app, piece(), app.find('#calendarView .is-desk'));
  assert.deepEqual([task().deadline_at, task().estimate_minutes], [due, 60]);
  assert.match(app.message(), /放不回案头/);
}
test('自己记的、有截止的事，拖动只挪开始：截止一分不动，拖过截止会被拦下，也丢不回案头', t => dragKeepsDeadline(t, '自己记的'));
test('通知里来的事也能拖，同样只挪开始', t => dragKeepsDeadline(t, '通知里来的'));

test('研墨不写锦囊：待办直入当日事，而已有待定事项可在锦囊排哪天进当日事', async t => {
  const seeded = addPersonalTask(createTimeSnapshot({ referenceTime: new Date().toISOString() }), { title: '整理书架' });
  const app = await boot(t, { initial: { [TIME_STORAGE_KEY]: serializeTimeSnapshot(seeded) } });
  app.window.location.hash = '#/import';
  await settle(60);
  app.find('#noticeText').value = '记一下买牙膏';
  app.submit('#noticeForm');
  await settle(120);
  const tooth = () => app.stored().tasks.find(item => item.title.includes('牙膏'));
  const shelf = () => app.stored().tasks.find(item => item.title.includes('整理书架'));
  assert.ok(tooth()?.earliest_start_at, '研墨的待办直接定在今日当日事，不写锦囊');
  assert.ok(JSON.parse(app.data.get('sixu.xieyi.v1')).slots[tooth().id], '研墨待办已入四时手札槽位');
  assert.equal((JSON.parse(app.data.get('sixu.xieyi.v1')).wishes || []).length, 0, '研墨不写入锦囊');

  await visit(app, 'calendar');
  assert.match(app.find('#calendarView .cal-side-btn[data-cal-desk]').textContent, /案头1/, '日历旁也看得见还有一件没定哪天');
  await visit(app, 'notes');
  assert.ok(app.find(`#notesView [data-wy-task-card="${shelf().id}"]`), 'the undated 待办 sits in 锦囊');
  app.click(`[data-wy-pick="${shelf().id}"]`);
  await settle(40);
  app.click(`[data-wy-open="${shelf().id}:start"]`);
  await settle(40);
  const form = app.find('[data-wy-form="start"][data-wy-target="task"]');
  form.querySelector('select[name="slot"]').value = 'mu';
  form.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await settle(80);
  assert.ok(shelf().earliest_start_at, 'it now has a day');
  assert.equal(JSON.parse(app.data.get('sixu.xieyi.v1')).slots[shelf().id], 'mu');
  assert.equal(app.find(`#notesView [data-wy-task-card="${shelf().id}"]`), null, 'and left 锦囊');
});

test('知己 surfaces dropped in-app loose threads for 1-click defer/complete and toggles Quiet Path & graduated trust (.129)', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-09T14:00:00+08:00') });
  const pastYmd = new Date(Date.now() + 8 * 3600000 - 2 * 86400000).toISOString().slice(0, 10);
  const app = await boot(t, {
    initial: {
      'sixu.xieyi.v1': JSON.stringify({
        goals: [],
        notes: [{ id: 'xn-old', date: pastYmd, slot: 'chen', title: '给导师发周进展', done: false }],
        logs: [],
        slots: {},
        wishes: [],
      }),
    },
  });
  app.click('[data-tab="agent"]');
  await settle(80);
  assert.match(app.find('#siceView .gov-threads').textContent, /给导师发周进展/);
  assert.match(app.find('#siceView .gov-card').textContent, /静默路径与渐进信任/);

  // Toggle Quiet Path mode
  app.click('#siceView [data-gov-quiet="strict"]');
  await settle(40);
  const savedProf = JSON.parse(app.data.get('sixu.profile.v1'));
  assert.equal(savedProf.governance.quiet_mode, 'strict');
  assert.equal(app.find('#siceView [data-gov-quiet="strict"]').getAttribute('aria-pressed'), 'true');

  // Defer dropped handnote to tomorrow -> resolves loose thread cleanly (note was migrated into snapshot.tasks on boot)
  app.click('#siceView [data-gov-thread-act="defer_tomorrow"]');
  await settle(60);
  const updatedTime = JSON.parse(app.data.get(TIME_STORAGE_KEY));
  const tomorrow = new Date(Date.now() + 8 * 3600000 + 86400000).toISOString().slice(0, 10);
  const movedTask = updatedTime.tasks.find(item => item.title === '给导师发周进展');
  assert.ok(movedTask);
  assert.ok((movedTask.deadline_at || '').startsWith(tomorrow) || (movedTask.earliest_start_at || '').startsWith(tomorrow));
  assert.equal(app.find('#siceView .gov-threads'), null);
});

test('月历 reads the list on this device: every day of the month, 案头 turns to 月志, and a day opens its week', async t => {
  const app = await boot(t);
  await visit(app, 'calendar');
  app.click('[data-cal-mode="month"]');
  await settle(60);
  const days = app.all('#calendarView .mo-day');
  assert.equal(days.length % 7, 0);
  assert.equal(app.all('#calendarView .mo-day.is-today').length, 1);
  if (!app.find('#calendarView .is-desk')) app.click('#calendarView .cal-side-btn[data-cal-desk]');
  assert.match(app.find('#calendarView .is-desk').textContent, /月志/);
  const last = days.at(-1).dataset.dropDay;
  app.click(`#calendarView [data-mo-day="${last}"]`);
  await settle(400);
  assert.equal(app.all('#calendarView .cal-all').at(-1).dataset.dropDay, last, 'the week that ends the month');
  assert.equal(app.find('[data-cal-mode="week"]').getAttribute('aria-pressed'), 'true');
});

test('诸事 keeps 锦囊 out: 研墨 记一下 goes to 当日事; legacy undated 待办 stays in 锦囊 and an old week\'s goal is gone (.141)', async t => {
  const app = await boot(t);
  app.window.location.hash = '#/import';
  await settle(60);
  app.find('#noticeText').value = '记一下买牙膏';
  app.submit('#noticeForm');
  await settle(120);
  // Also add a legacy dateless personal task to verify 锦囊 vs 诸事 isolation
  const old = { id: 'g-old', horizon: 'week', periodKey: '2025-W01', title: '旧的周志', done: false };
  const snap = app.stored();
  snap.tasks.push({ id: 't-legacy-undated', title: '想去植物园', deadline_at: null, estimate_minutes: null, splittable: true, min_block_minutes: null, earliest_start_at: null, priority: null, status: 'active', location: null, materials: [], source_id: null, evidence: [], notes: ['个人任务'] });
  app.data.set(TIME_STORAGE_KEY, JSON.stringify({ ...snap, revision: snap.revision + 1 }));
  const x = JSON.parse(app.data.get('sixu.xieyi.v1') || '{}');
  x.goals = [...(x.goals || []), old];
  app.data.set('sixu.xieyi.v1', JSON.stringify(x));
  app.window.dispatchEvent(new app.window.StorageEvent('storage', { key: TIME_STORAGE_KEY }));
  app.window.dispatchEvent(new app.window.StorageEvent('storage', { key: 'sixu.xieyi.v1' }));
  await settle(60);
  assert.match(app.find('#todoList').textContent, /买牙膏/, '研墨 todo lands in 当日事 (dated today)');
  assert.doesNotMatch(app.find('#todoList').textContent, /想去植物园/, 'legacy undated task stays in 锦囊');
  assert.doesNotMatch(app.find('#goalList').textContent, /旧的周志/, 'a past week is not this week');
  assert.equal(app.find('#itemsCount').textContent, '', 'dateless 锦囊 item does not light 诸事 待书 badge');
  assert.match(app.find('#rollSummary-event').textContent, /1 件待办 · 0 个目标/, '点墨 cover matches current-period counts');
  assert.equal(app.find('#addEvent').textContent, '添加突发');
});

test('伴读 lists 今天 / 有截止的 / 锦囊 on the desk with zero duplicates, and ticking one there finishes the task', async t => {
  let snap = createTimeSnapshot({ referenceTime: '2026-11-30T09:00:00+08:00' });
  snap = addPersonalTask(snap, { title: '健身', day: '2026-12-01', slot: 'mu', estimate_minutes: null });
  snap = addPersonalTask(snap, { title: '学习信号与系统', day: '2026-12-02', slot: 'chen', estimate_minutes: 90 });
  snap = addPersonalTask(snap, { title: '去买胶卷', day: null, estimate_minutes: null });
  const app = await boot(t, { initial: { [TIME_STORAGE_KEY]: serializeTimeSnapshot(snap) } });
  await visit(app, 'study');
  app.click('[data-sm="drawer"][data-id="desk"]');
  const groups = Object.fromEntries([...app.find('#smDrawer').querySelectorAll('section')].map(group => [group.querySelector('h3').textContent, [...group.querySelectorAll('.sm-pick span')].map(node => node.textContent)]));
  assert.deepEqual(groups['锦囊'], ['去买胶卷']);
  const shown = Object.values(groups).flat();
  assert.equal(new Set(shown).size, shown.length, 'no task is listed twice');
  app.click('#smDrawer section:last-of-type .sm-tick');
  await settle(40);
  assert.equal(app.stored().tasks.find(task => task.title === '去买胶卷').status, 'completed');
  assert.doesNotMatch(app.find('#smDrawer').textContent, /去买胶卷/);
});

test('a click on 留白 in 日历 opens 落笔 at that time; an 约定 written there lands as an event (.139)', async t => {
  const app = await boot(t);
  await visit(app, 'calendar');
  // the fixture's 留白 lies in the week of 2026-11-09; step back to it
  for (let i = 0; i < 8 && !app.find('#calendarView .cal-free'); i += 1) { app.click('#calendarView [data-cal-week="-1"]'); await settle(120); }
  const free = app.find('#calendarView .cal-free');
  assert.ok(free, 'the week shows 留白');
  free.dispatchEvent(new app.window.MouseEvent('click', { bubbles: true, clientY: 0 }));
  await settle(20);
  const form = app.find('#penStage [data-pen-form]');
  assert.ok(form, '落笔 window opened');
  assert.equal(form.querySelector('input[name="start"]').value.length, 5);
  form.querySelector('input[name="title"]').value = '和导师面谈';
  app.find('#penStage [data-pen-kind="appointment"]').click();
  form.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await settle(80);
  assert.equal(app.find('#penStage'), null, 'the window closes');
  const event = app.stored().events.find(e => e.title === '和导师面谈');
  assert.ok(event && event.kind === 'appointment' && Date.parse(event.end_at) - Date.parse(event.start_at) > 0, '约定 written with a start and an end');

  for (const [kind, title] of [['task', '写实验报告'], ['deadline', '交作业']]) {
    for (let i = 0; i < 20 && !app.find('#calendarView .cal-free'); i += 1) await settle(60);
    app.find('#calendarView .cal-free').dispatchEvent(new app.window.MouseEvent('click', { bubbles: true, clientY: 0 }));
    await settle(20);
    app.find('#penStage input[name="title"]').value = title;
    app.find(`#penStage [data-pen-kind="${kind}"]`).click();
    app.find('#penStage [data-pen-form]').dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
    await settle(80);
  }
  const task = app.stored().tasks.find(x => x.title === '写实验报告');
  assert.ok(task.estimate_minutes > 0 && task.earliest_start_at && task.deadline_at, '个人任务 is pinned into that span');
  const due = app.stored().tasks.find(x => x.title === '交作业');
  assert.ok(due.deadline_at && !due.earliest_start_at, '截止 is a moment');
});

test('赏画与日历同源：截止的金星、专注的暖光一样；无多余「去知己调整」，作息选填默认隐藏', async t => {
  const hiddenSnap = addTask(createTimeSnapshot({ referenceTime: new Date().toISOString() }), {
    title: '轻待办隐星',
    layer: 'personal',
    deadline_at: `${new Date().toISOString().slice(0, 10)}T20:00:00+08:00`,
  });
  const app = await boot(t, { initial: { [TIME_STORAGE_KEY]: serializeTimeSnapshot(hiddenSnap) } });
  // By default without saving focus/constraints, 研墨 hides the rhythm bar.
  assert.equal(app.find('#inkRhythmBar').hidden, true);

  // Set custom focus window + constraint on 知己 -> appears in 研墨 & 日历 without 去知己调整 links.
  app.click('[data-tab="agent"]');
  await settle(60);
  const form = app.find('[data-sice-rhythm-form]');
  form.querySelector('input[name="wd_on"]').checked = true;
  form.querySelector('input[name="constraints"]').value = '23:30 必睡';
  form.dispatchEvent(new app.window.Event('submit', { bubbles: true, cancelable: true }));
  await settle(80);
  assert.equal(app.find('#inkRhythmBar').hidden, false);
  assert.doesNotMatch(app.find('#inkRhythmBar').textContent, /去知己调整/);

  await visit(app, 'calendar');
  const lines = app.all('#calendarView .cal-deadline').filter(line => /截止/.test(line.title)).length;
  app.click('#calendarView [data-cal-painting]');
  await settle(40);
  const art = app.find('#paintStage').innerHTML;
  assert.equal((art.match(/class="ss-star"/g) || []).length, lines, '画上的金星与格子里的截止线一样多');
  assert.ok((art.match(/class="ss-glow"/g) || []).length > 0, '标过专注时段的日子，峰顶有暖光');
  app.window.document.dispatchEvent(new app.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(app.find('#paintStage'), null, 'Esc 合上');
  assert.doesNotMatch(app.find('#calendarView .cal-rhythm-strip').textContent, /去知己调整/);

  // Clearing rhythm memory resets focus windows and constraints, hides glow/haze — but leaves 起居's daily_window (留白) alone (.145).
  app.click('[data-tab="agent"]');
  await settle(60);
  const windowBefore = JSON.stringify(app.stored().daily_window);
  app.click('[data-sice-rhythm-clear]');
  await settle(80);
  assert.equal(JSON.stringify(app.stored().daily_window), windowBefore, '起居作息范围不受「清空作息记忆」影响');
  const clearedFocus = JSON.parse(app.data.get('sixu.focus.v1'));
  assert.deepEqual(clearedFocus.windows, []);
  assert.deepEqual(clearedFocus.lowWindows || [], []);
  const clearedProfile = JSON.parse(app.data.get('sixu.profile.v1'));
  assert.deepEqual(clearedProfile.preferred_focus_slots, []);
  assert.equal(clearedProfile.rhythm_customized, false);
  assert.equal(app.find('#inkRhythmBar').hidden, true);
  await visit(app, 'calendar');
  app.click('#calendarView [data-cal-painting]');
  const cleanCover = app.find('#paintStage').innerHTML;
  assert.equal((cleanCover.match(/class="ss-glow"/g) || []).length, 0);
  assert.equal((cleanCover.match(/class="ss-haze"/g) || []).length, 0);
});

test('a bedtime sentence in 研墨 only proposes the 起居 change; 写进起居 applies it, and 12 点睡 never cuts 留白 to the morning (.145)', async t => {
  const app = await boot(t);
  app.window.location.hash = '#/import';
  await settle(60);
  const before = JSON.stringify(app.stored()?.daily_window ?? null);
  app.find('#noticeText').value = '我平时12点睡，8点起';
  app.submit('#noticeForm');
  await settle(120);
  assert.equal(JSON.stringify(app.stored()?.daily_window ?? null), before, 'nothing written before confirming');
  assert.ok(app.find('#inkThread [data-sleep-apply]'), 'asks first');
  app.click('#inkThread [data-sleep-apply]');
  await settle(80);
  const win = app.stored().daily_window;
  assert.ok(win.every(day => day.start === '08:00' && day.end === '23:59'), JSON.stringify(win));
});

// ---- 第一阶段稳定性修复（2026-12-12）· Codex 实测复现 ---------------------------------------------------------------
const SAID = '明天下午三点到四点在图书馆开摄影社例会。明晚八点前提交摄影作业。';
const bjToday = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
const bjDayAfter = (n = 1) => new Date(Date.now() + 8 * 3600000 + n * 86400000).toISOString().slice(0, 10);
/** 行为与后端 1.28 规则提取一致：整段混说时只剩「明提交摄影作业」；没有参照日时拒绝换算「明天」；单句各自正确。 */
function realisticExtract(body) {
  const src = { id: `s-${body.text.length}`, kind: 'pasted_notice', text: body.text, published_at: null };
  const ev = { title: '图书馆开摄影社例会', start_at: `${bjDayAfter()}T15:00:00+08:00`, end_at: `${bjDayAfter()}T16:00:00+08:00`, location: null, kind: 'appointment', status: 'active', notes: [] };
  const task = { title: '提交摄影作业', deadline_at: `${bjDayAfter()}T20:00:00+08:00`, estimate_minutes: null, splittable: true, min_block_minutes: null, earliest_start_at: null, priority: null, status: 'active', location: null, materials: [], notes: ['个人任务'] };
  const withEvidence = (item, id, quote) => ({ ...item, id, source_id: src.id, evidence: [{ field: 'title', origin: 'source_text', source_id: src.id, quote }] });
  if (!body.reference_date) return { source: src, events: [], tasks: [withEvidence({ ...task, title: '明提交摄影作业', deadline_at: null }, 't-bad', '提交摄影作业')], warnings: ['未采纳时间「明天」：相对日期缺少 reference_date；需指定原通知发布日或用户确认的参照日'], mode: 'rules' };
  if (body.text === SAID) return { source: src, events: [withEvidence(ev, 'e-1', '图书馆开摄影社例会')], tasks: [withEvidence({ ...task, title: '明提交摄影作业', deadline_at: null }, 't-bad', '提交摄影作业')], warnings: ['缺少日期，不能直接排入日历。'], mode: 'rules' };
  if (body.text.includes('例会')) return { source: src, events: [withEvidence(ev, 'e-1', '明天下午三点到四点在图书馆开摄影社例会')], tasks: [], warnings: [], mode: 'rules' };
  if (body.text.includes('摄影作业')) return { source: src, events: [], tasks: [withEvidence(task, 't-1', '明晚八点前提交摄影作业')], warnings: [], mode: 'rules' };
  return { source: src, events: [], tasks: [], warnings: [], mode: 'rules' };
}

test('P1 研墨: 「例会 + 作业」两句都进清单（按今天换算、逐句提取），标题不残留「明」，界面不露 reference_date', async t => {
  const app = await boot(t, { routes: { '/api/v3/extract': async body => [200, realisticExtract(body)] } });
  app.set('#noticeText', SAID + '顺便想想周末干嘛。', 'input');
  app.submit('#noticeForm');
  await settle(600);
  const extracts = app.calls.filter(call => call.path === '/api/v3/extract');
  assert.equal(extracts.length, 3, '三句逐句提取');
  assert.ok(extracts.every(call => call.body.reference_date === bjToday()), '自己说的话按今天换算');
  const saved = app.stored();
  assert.deepEqual(saved.events.map(e => e.title), ['图书馆开摄影社例会']);
  assert.deepEqual(saved.tasks.map(task => [task.title, task.deadline_at]), [['提交摄影作业', `${bjDayAfter()}T20:00:00+08:00`]]);
  assert.equal(saved.sources.length, 1, '一段话一个来源');
  const reply = app.find('#importSummary').textContent;
  assert.doesNotMatch(reply + app.message(), /reference_date|additionalProperties/);
  assert.match(reply, /按今天/);
  assert.match(reply, /顺便想想周末干嘛/, '没认出的句子原样保留');
  app.click('[data-ink-retry]');
  assert.equal(app.find('#noticeText').value, '顺便想想周末干嘛。', '点补写放回输入框');
});

test('P1 研墨: 转发的通知含「明天」又没选日期时先问，不导入半成品；点「按今天算」再按今天提取', async t => {
  const app = await boot(t, { routes: { '/api/v3/extract': async body => [200, realisticExtract(body)] } });
  const notice = '【通知】各位同学：明天下午三点到四点在图书馆开摄影社例会。';
  app.set('#noticeText', notice, 'input');
  app.submit('#noticeForm');
  await settle();
  assert.equal(app.calls.filter(call => call.path === '/api/v3/extract').length, 0);
  assert.ok(app.find('[data-ref-today]') && app.find('[data-ref-pick]'), '给出「按今天算」「选择通知日期」');
  assert.equal((app.stored()?.events || []).length, 0);
  app.click('[data-ref-today]');
  await settle(500);
  const call = app.calls.find(c => c.path === '/api/v3/extract');
  assert.equal(call?.body.reference_date, bjToday());
  assert.deepEqual(app.stored().events.map(e => e.title), ['图书馆开摄影社例会']);
});

test('P1 研墨: 后端报错不露字段名，输入仍在，可直接重发', async t => {
  const app = await boot(t, { routes: { '/api/v3/extract': async () => [400, { error: "data must NOT have additionalProperties ('reference_date')" }] } });
  app.set('#noticeText', '明晚八点前提交摄影作业', 'input');
  app.submit('#noticeForm');
  await settle();
  assert.doesNotMatch(app.message(), /additionalProperties|reference_date/);
  assert.match(app.message(), /输入内容仍在/);
  assert.equal(app.find('#noticeText').value, '明晚八点前提交摄影作业');
  assert.equal(app.find('#parseNotice').disabled, false, '发送按钮可再次点击');
});

test('P1 待书: 新建的事项记下 created_at（存在 xieyi.itemMeta，快照里不加字段），之后编辑不改它；旧数据只记 first_seen_at', async t => {
  const legacy = addTask(createTimeSnapshot({ referenceTime: '2026-11-22T09:00:00+08:00' }), { title: '旧任务', deadline_at: null });
  const app = await boot(t, { initial: { [TIME_STORAGE_KEY]: serializeTimeSnapshot(legacy) }, routes: { '/api/v3/extract': async body => [200, realisticExtract(body)] } });
  const xieyi = () => JSON.parse([...app.data.entries()].find(([key]) => /xieyi/.test(key))?.[1] || '{}');
  const legacyId = legacy.tasks[0].id;
  assert.ok(xieyi().itemMeta?.[legacyId]?.first_seen_at, '旧数据记 first_seen_at');
  assert.equal(xieyi().itemMeta[legacyId].created_at, undefined, '不伪造创建时间');
  app.set('#noticeText', '明晚八点前提交摄影作业', 'input');
  app.submit('#noticeForm');
  await settle(500);
  const task = app.stored().tasks.find(item => item.title === '提交摄影作业');
  assert.ok(task);
  assert.equal(Object.hasOwn(task, 'created_at'), false, 'v3 快照契约不变');
  const createdAt = xieyi().itemMeta?.[task.id]?.created_at;
  assert.match(createdAt || '', /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+08:00$/);
  await sleep(1100);
  app.data.set(TIME_STORAGE_KEY, app.data.get(TIME_STORAGE_KEY)); // no-op; edits go through commit below
  const card = app.find(`[data-item-id="${task.id}"]`);
  if (card) {
    const title = card.querySelector('[data-field="title"]');
    if (title) { title.value = '提交摄影作业（终稿）'; title.dispatchEvent(new app.window.Event('change', { bubbles: true })); await settle(); }
  }
  assert.equal(xieyi().itemMeta[task.id].created_at, createdAt, '编辑之后创建时间不变');
});

test('P2 网络: 日历算失败时保留这一周上次算好的结果并标明时刻，给出重试；重试成功后提示消失', async t => {
  let fail = false;
  const app = await boot(t, { routes: { '/api/v3/calendar': async body => (fail ? [503, { error: 'upstream timeout' }] : [200, calendarAnswer(body)]) } });
  app.window.location.hash = '#/calendar';
  await settle();
  const before = app.all('#calendarView [data-cal-item]').length;
  assert.ok(before > 0, '先有一卷算好的日历');
  app.click('[data-cal-week="1"]');
  await settle(500);
  fail = true;
  app.click('[data-cal-week="-1"]'); // 翻回来要重算，这一回连不上
  await settle(500);
  assert.equal(app.all('#calendarView [data-cal-item]').length, before, '失败时不清空日历');
  const note = app.find('#calendarView .cal-stale');
  assert.ok(note, '标明正在看的是旧结果');
  assert.match(note.textContent, /\d{2}:\d{2} 算好的日历/);
  assert.doesNotMatch(note.textContent, /upstream|HTTP/);
  fail = false;
  app.click('[data-cal-retry]');
  await settle(500);
  assert.equal(app.find('#calendarView .cal-stale'), null);
});

test('P2 竞态: 切到下一周后，上一周迟到的计算结果不会盖到新的一周上', async t => {
  const pending = [];
  const app = await boot(t, { routes: { '/api/v3/calendar': body => new Promise(resolve => pending.push({ body, resolve })) } });
  await settle();
  while (pending.length) { const p = pending.shift(); p.resolve([200, calendarAnswer(p.body)]); }
  await settle();
  app.click('[data-cal-week="1"]'); // 立刻又切回本周：第一次的（下一周）请求还没回来
  await settle(400);
  app.click('[data-cal-week="-1"]');
  await settle(400);
  const [slow, fast] = pending.splice(0, 2);
  assert.ok(slow && fast);
  assert.notEqual(slow.body.range.from, fast.body.range.from);
  fast.resolve([200, calendarAnswer(fast.body)]);
  await settle();
  slow.resolve([200, calendarAnswer(slow.body)]); // 迟到的旧周结果
  await settle();
  const heading = app.find('#calendarHeading').textContent;
  const [y, m, d] = fast.body.range.from.split('-').map(Number);
  assert.match(heading, new RegExp(`${m}月${d}日`), '标题仍是当前这一周');
  const traces = app.window.__sixuTraces.filter(trace => trace.path === '/api/v3/calendar');
  assert.ok(traces.length >= 3 && traces.every(trace => Number.isFinite(trace.ms)), '每次计算都留下耗时');
});

test('P1 研墨: 后端已能拆多句口述（multi_clause_personal_v1）时整段一次发送，仍按今天换算', async t => {
  const app = await boot(t, { health: { capabilities: [...CAPABILITIES, 'multi_clause_personal_v1', 'task_created_at_v1'] }, routes: { '/api/v3/extract': async body => [200, { ...realisticExtract({ ...body, text: body.text.includes('例会') ? '明天下午三点到四点在图书馆开摄影社例会' : body.text }), reference_context: { reference_date: body.reference_date, source: 'explicit', input_style: 'personal' }, pending_confirmations: [] }] } });
  app.set('#noticeText', SAID, 'input');
  app.submit('#noticeForm');
  await settle(500);
  const extracts = app.calls.filter(call => call.path === '/api/v3/extract');
  assert.equal(extracts.length, 1);
  assert.equal(extracts[0].body.text, SAID);
  assert.equal(extracts[0].body.reference_date, bjToday());
});

test('P1 研墨: 后端回 pending_confirmations（参照日未定）时不导入，给出两个快捷入口', async t => {
  const pendingAnswer = body => [200, { source: { id: 's-p', kind: 'pasted_notice', text: body.text, published_at: null }, events: [{ id: 'e-p', title: '例会', start_at: null, end_at: null, location: null, kind: 'appointment', status: 'active', notes: [], source_id: 's-p', evidence: [] }], tasks: [], warnings: [], mode: 'rules', reference_context: { reference_date: null, source: 'unresolved', input_style: 'notice' }, pending_confirmations: [{ kind: 'missing_reference_date', item_id: 'e-p', item_kind: 'event', title: '例会', quote: '15号下午开会', raw_date: '15号', reason: '…', suggested_actions: ['use_today', 'pick_reference_date'] }] }];
  const app = await boot(t, { health: { capabilities: [...CAPABILITIES, 'multi_clause_personal_v1'] }, routes: { '/api/v3/extract': async body => pendingAnswer(body) } });
  app.set('#noticeText', '【通知】各位同学：15号下午三点开会。', 'input');
  app.submit('#noticeForm');
  await settle(500);
  assert.equal((app.stored()?.events || []).length, 0, '没有导入缺日期的半成品');
  assert.ok(app.find('[data-ref-today]') && app.find('[data-ref-pick]'));
});
