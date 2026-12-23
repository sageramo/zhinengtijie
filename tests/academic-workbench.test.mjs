// 第二阶段 · 学业规划的页面测试（jsdom）。后端回答是共享样例或手写的假回答；真实后端联调另见交接文档。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { TIME_STORAGE_KEY } from '../time-state.js';

const HTML = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const SAMPLE = JSON.parse(readFileSync(new URL('./fixtures/academic-v1.json', import.meta.url), 'utf8'));
const PATH = '/api/v3/academic/progress';
const AUTH = 'sixu.auth.v1';
const account = name => JSON.stringify({ token: `token-${name}`, user: { id: name, email: `${name}@example.invalid`, display_name: name } });
const wait = async (ms = 60) => { await new Promise(resolve => setTimeout(resolve, ms)); };
let instance = 0;

async function boot(t, { data = new Map(), caps = ['time_layers_v3', 'academic_progress_v1'], progress = async () => [200, SAMPLE.response], confirm = () => true } = {}) {
  const { window } = new JSDOM(HTML, { url: 'http://localhost:8873/', runScripts: 'outside-only' });
  window.CAMPUS_AGENT_API = 'https://sixu-api.invalid';
  const saved = [];
  window.URL.createObjectURL = blob => { saved.push(blob); return 'blob:x'; };
  window.URL.revokeObjectURL = () => {};
  window.HTMLElement.prototype.scrollIntoView = () => {};
  window.scrollTo = () => {};
  window.confirm = confirm;
  const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, String(value)), removeItem: key => data.delete(key) };
  Object.defineProperty(window, 'localStorage', { value: storage });
  Object.defineProperty(window.navigator, 'locks', { value: { request: async (name, options, callback) => callback() } });
  const calls = [];
  const fetch = async (url, options = {}) => {
    const path = new URL(url).pathname;
    const body = options.body ? JSON.parse(options.body) : undefined;
    calls.push({ path, body, headers: options.headers || {} });
    let status = 503; let payload = { error: '测试里没有这个接口' };
    if (path === '/api/health') [status, payload] = [200, { version: '1.32', capabilities: caps, model_extraction: {}, timetable_model: {} }];
    else if (path === PATH) [status, payload] = await progress(body, calls.filter(call => call.path === PATH).length);
    return { ok: status < 300, status, text: async () => JSON.stringify(payload) };
  };
  const globals = { window, document: window.document, location: window.location, navigator: window.navigator, fetch, DOMParser: window.DOMParser };
  const original = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  const errors = [];
  window.addEventListener('error', event => { errors.push(event.error || event.message); event.preventDefault(); });
  let closed = false;
  const close = async () => {
    if (closed) return; closed = true;
    await wait(350); window.close();
    for (const [key, descriptor] of original) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; }
    assert.deepEqual(errors, []);
  };
  t.after(close);
  await import(`../agent.js?academic=${++instance}`);
  await wait();
  const find = selector => window.document.querySelector(selector);
  const all = selector => [...window.document.querySelectorAll(selector)];
  const click = selector => { assert.ok(find(selector), selector); find(selector).click(); };
  const set = (selector, value, type = 'input') => { const el = find(selector); assert.ok(el, selector); el.value = value; el.dispatchEvent(new window.Event(type, { bubbles: true })); };
  const submit = selector => { assert.ok(find(selector), selector); find(selector).dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })); };
  const ac = (name, id) => `[data-ac="${name}"]${id === undefined ? '' : `[data-id="${id}"]`}`;
  // 培养方案单独一页：整理（导入、改记录）与核算（看缺口）是其中两栏，要翻过去才在页面上。
  const view = name => { if (find(`[data-pl-view="${name}"]`)) click(`[data-pl-view="${name}"]`); };
  const manage = () => view('manage'); const board = () => view('audit');
  const importText = text => { manage(); if (!find('[data-ac-import]')) click(ac('toggle-import')); set('[data-ac-import]', text); click(ac('preview-text')); };
  const importSample = (change = () => {}) => { const request = structuredClone(SAMPLE.request); change(request); importText(JSON.stringify(request)); click(ac('confirm-draft')); };
  const tasks = () => JSON.parse(data.get(TIME_STORAGE_KEY) || '{"tasks":[]}').tasks;
  const academic = () => [...data].filter(([key]) => key.startsWith('sixu.academic.v1:'));
  return { window, data, calls, saved, find, all, click, set, submit, ac, importText, importSample, manage, board, tasks, academic, close, text: selector => find(selector)?.textContent || '', message: () => find('#appMessage').textContent, sent: () => calls.filter(call => call.path === PATH) };
}

async function toBreadth(app) {
  app.importSample(); app.board();
  app.click(app.ac('run')); await wait();
  app.click(app.ac('open-group', 'breadth'));
}

test('验收主线：样例 → 缺口 1.5 学分 → 预览 → 一条本周待办 → 追溯回课程组与版本', async t => {
  const app = await boot(t, { data: new Map([[AUTH, account('A')]]) });
  app.importSample(); app.board();
  assert.equal(app.sent().length, 0, '没点核算之前什么都不发');
  assert.match(app.text('.ac-scope'), /会发送.*8 门课.*5 条修读记录.*不发送.*姓名、学号/s);
  app.click(app.ac('run')); await wait();
  assert.deepEqual(app.sent()[0].body, SAMPLE.request);
  assert.equal(app.sent()[0].headers.Authorization, 'Bearer token-A');
  assert.deepEqual(app.all('.ac-item .ac-state').map(el => el.textContent), ['在修可覆盖', '已满足', '仍缺']);
  assert.deepEqual([...app.all('.ac-item')[2].querySelectorAll('dd')].map(el => el.textContent), ['1 门', '0 门', '1.5 学分', '0 项']);
  assert.doesNotMatch(app.text('#academicBoard'), /毕业资格/);
  app.click(app.ac('open-group', 'breadth'));
  assert.match(app.text('#acDetail'), /2026-A/);
  assert.match(app.text('#acDetail'), /认定依据.*艺术导论.*候选课.*视觉文化/s);
  app.click('[data-ac="preview-todo"]');
  assert.equal(app.tasks().length, 0, '预览不写入');
  app.click(app.ac('cancel-todo'));
  app.click('[data-ac="preview-todo"]');
  assert.match(app.text('.ac-todo'), /随日程同步到云端/);
  app.submit('[data-ac-form="todo"]'); await wait();
  const [task, ...rest] = app.tasks();
  assert.equal(rest.length, 0);
  assert.equal(task.title, '查询《视觉文化》下学期开课安排');
  assert.equal(task.estimate_minutes, null, '不占时间，也不进课表');
  assert.deepEqual(task.notes, ['个人任务', '学业来源：拓展选修 · 2026-A']);
  assert.doesNotMatch(app.data.get(TIME_STORAGE_KEY), /传播学概论|艺术导论|passed/, '日程里没有修读记录与方案');
  assert.match(app.text('.ac-todo.is-added'), /已加入/);
  app.click('.ac-todo [data-ac-goto="xieyi"]');
  app.click('[data-ac-trace]');
  assert.match(app.text('#acTrace'), /拓展选修.*2026-A/s);
  assert.ok(app.find('#acDetail'), '直接展开对应的课程组');
});

test('同一行动反复确认、重启浏览器后再确认，都只有一条；撤下后可以重加', async t => {
  const data = new Map([[AUTH, account('A')]]);
  const first = await boot(t, { data });
  await toBreadth(first);
  first.click('[data-ac="preview-todo"]');
  const form = first.find('[data-ac-form="todo"]');
  for (let i = 0; i < 3; i += 1) form.dispatchEvent(new first.window.Event('submit', { bubbles: true, cancelable: true }));
  await wait();
  assert.equal(first.tasks().length, 1);
  await first.close();
  const second = await boot(t, { data });
  second.board();
  second.click(second.ac('open-group', 'breadth'));
  assert.equal(second.sent().length, 0, '重启后沿用本机保存的结果，不自动上传');
  assert.ok(second.find('.ac-todo.is-added') && !second.find('[data-ac="preview-todo"]'));
  second.click('[data-ac="remove-todo"]'); await wait();
  assert.equal(second.tasks().length, 0);
  second.click('[data-ac="preview-todo"]'); second.submit('[data-ac-form="todo"]'); await wait();
  assert.equal(second.tasks().length, 1);
});

test('未登录可整理、导出、删除；核算改为请登录，且不发请求', async t => {
  const app = await boot(t);
  app.importSample(); app.manage();
  assert.match(app.text('.ac-local'), /暂不同步.*未登录/s);
  app.board();
  assert.equal(app.find(app.ac('run')), null);
  app.click(app.ac('login'));
  assert.equal(app.sent().length, 0);
  app.manage(); app.click(app.ac('export'));
  assert.equal(app.saved.length, 1);
  app.click(app.ac('delete-all'));
  assert.equal(app.academic().length, 0);
  assert.match(app.text('#academicPlan'), /怎么把培养方案放进来/);
});

test('旧后端：说清不支持，本机内容照常', async t => {
  const app = await boot(t, { data: new Map([[AUTH, account('A')]]), caps: ['time_layers_v3'] });
  app.importSample(); app.board(); app.click(app.ac('run')); await wait();
  assert.equal(app.sent().length, 0);
  assert.match(app.text('.ac-status'), /还不支持学业核算/);
  assert.equal(app.all('.ac-item').length, 3);
});

test('断网后重试成功；失败不清掉本机内容', async t => {
  const app = await boot(t, { data: new Map([[AUTH, account('A')]]), progress: async (body, n) => { if (n === 1) throw new TypeError('network'); return [200, SAMPLE.response]; } });
  app.importSample(); app.board(); app.click(app.ac('run')); await wait();
  assert.ok(app.find('.ac-status.is-error'));
  assert.equal(app.text(app.ac('run')), '重试核算');
  app.click(app.ac('run')); await wait();
  assert.equal(app.text('.ac-item.is-gap .ac-state'), '仍缺');
});

test('改动记录后旧结果立即失效；不展示旧缺口，也不能再据此加行动', async t => {
  const app = await boot(t, { data: new Map([[AUTH, account('A')]]) });
  await toBreadth(app);
  app.manage(); app.click(app.ac('delete-attempt', 'a5')); app.board();
  assert.match(app.text('.ac-status'), /不再适用/);
  assert.equal(app.find('.ac-item.is-gap'), null);
  assert.equal(app.find('[data-ac="preview-todo"]'), null);
});

test('方案切换：核算途中切到另一版本，迟到的结果不会贴到新方案上', async t => {
  let release;
  const app = await boot(t, { data: new Map([[AUTH, account('A')]]), progress: () => new Promise(resolve => { release = () => resolve([200, SAMPLE.response]); }) });
  app.importSample();
  app.importSample(request => { request.plan.version = '2026-B'; request.attempts = []; });
  app.manage(); assert.equal(app.all('[data-ac="switch-plan"]').length, 2);
  app.board(); app.click(app.ac('run')); await wait();
  app.manage(); app.all('[data-ac="switch-plan"]')[0].click();
  release(); await wait(); app.board();
  assert.match(app.text('#academicBoard header'), /2026-A/);
  assert.match(app.text('.ac-status'), /还没有核算/);
  app.manage(); app.all('[data-ac="switch-plan"]')[1].click(); app.board();
  assert.match(app.text('.ac-status'), /还没有核算/);
});

test('跨账号：另一账号看不到方案、草稿与来源关系', async t => {
  const data = new Map([[AUTH, account('A')]]);
  const first = await boot(t, { data });
  await toBreadth(first);
  first.importText(JSON.stringify({ ...SAMPLE.request, attempts: [] }));
  assert.ok(first.find('#acDraft'));
  first.find('#hdrAccountBtn')?.click();
  const logout = first.find('[data-sice-logout]') || first.all('button').find(el => /退出/.test(el.textContent));
  assert.ok(logout, '找到退出按钮');
  logout.click(); await wait();
  assert.equal(first.find('#acDraft'), null, '草稿跟着账号走');
  assert.match(first.text('#academicPlan'), /怎么把培养方案放进来/);
  assert.doesNotMatch(first.text('#planView'), /拓展选修/);
  await first.close();
  data.set(AUTH, account('B'));
  const second = await boot(t, { data });
  assert.doesNotMatch(second.text('#planView'), /拓展选修|视觉文化/);
  second.importSample(request => { request.plan.id = 'plan-b'; });
  await second.close();
  data.set(AUTH, account('A'));
  const third = await boot(t, { data });
  third.manage(); assert.match(third.text('#academicPlan'), /拓展选修/);
  assert.equal(third.academic().length, 2);
});

test('预览里补齐缺的课程号后才能确认；取消则什么都不写', async t => {
  const app = await boot(t);
  const broken = structuredClone(SAMPLE.request); broken.plan.courses[7].id = ''; broken.plan.groups[2].course_ids = ['B1'];
  app.importText(JSON.stringify(broken));
  assert.equal(app.find(app.ac('confirm-draft')).disabled, true);
  assert.equal(app.academic().length, 0);
  const cell = '[data-ac-cell="courses"][data-row="7"][data-field="id"]';
  const before = app.find(cell);
  app.set(cell, 'B2');
  assert.equal(app.find(cell), before, '打字时不换掉输入框');
  assert.equal(app.find(app.ac('confirm-draft')).disabled, false);
  app.set('[data-ac-cell="courses"][data-row="7"][data-field="group"]', 'breadth', 'change');
  app.click(app.ac('cancel-draft'));
  assert.equal(app.academic().length, 0);
  app.importText('{"schema_version":1,"plan":{"id":"x"');
  assert.match(app.text('.ac-panel [role="alert"]'), /截断/);
});

test('手动录入一份方案与记录，更正后删除', async t => {
  const app = await boot(t);
  const fill = (type, values) => { const form = app.find(`[data-ac-form="${type}"]`); for (const [name, value] of Object.entries(values)) form.elements[name].value = value; app.submit(`[data-ac-form="${type}"]`); };
  app.click(app.ac('new-plan')); fill('plan', { label: '手写方案', version: '2024 级' });
  app.click(app.ac('add-group')); fill('group', { label: '<b>必修</b>', kind: 'all' });
  app.click(app.ac('add-course')); fill('course', { id: '0012', title: '高等数学', credits: '5' });
  app.click(app.ac('add-attempt')); fill('attempt', { course_id: '0012', term: '2025-1', status: 'failed' });
  assert.match(app.text('#academicPlan'), /0012.*未通过/s);
  assert.equal(app.find('#academicPlan h4 b'), null, '输入按文字显示');
  app.click('[data-ac="edit-attempt"]'); fill('attempt', { status: 'passed' });
  assert.match(app.text('.ac-tag'), /已通过/);
  app.click('[data-ac="delete-attempt"]');
  assert.match(app.text('#academicPlan'), /还没有修读记录/);
});

test('待核：原因写成人能看懂的话，编号换成课名', async t => {
  const response = { schema_version: 1, plan_id: 'demo-plan', plan_version: '2026-A', suggestions: [],
    groups: [SAMPLE.response.groups[0], { id: 'elective', state: 'pending', counted: [], in_progress: [], missing_courses: null, missing_credits: null }, { id: 'breadth', state: 'pending', counted: ['a5'], in_progress: [], missing_courses: null, missing_credits: null }],
    pending: [{ code: 'cross_group_ambiguity', group_ids: ['breadth', 'elective'], attempt_ids: ['a4'], message: '课程「P2」同时属于多个课程组，未指定唯一归属前不得重复计入或按顺序分配。' }] };
  const app = await boot(t, { data: new Map([[AUTH, account('A')]]), progress: async () => [200, response] });
  app.importSample(request => request.plan.groups[2].course_ids.push('P2'));
  app.board(); app.click(app.ac('run')); await wait();
  app.click(app.ac('open-group', 'breadth'));
  assert.match(app.text('#acDetail'), /「影像创作」同时属于多个课程组/);
  assert.match(app.text('#acDetail'), /没有计入的记录.*影像创作/s);
  assert.match([...app.all('.ac-item')[2].querySelectorAll('dd')][2].textContent, /算不出/);
});

const acceptance = name => readFileSync(new URL(`./fixtures/academic-acceptance/${name}.json`, import.meta.url), 'utf8');
test('替代声明进了预览与请求；替代目标不在方案里就不核算，删掉声明后恢复', async t => {
  const app = await boot(t, { data: new Map([[AUTH, account('A')]]) });
  app.importText(acceptance('02'));
  assert.match(app.text('#acDraft'), /替代声明.*标成待核/s);
  app.click(app.ac('confirm-draft')); app.manage();
  assert.match(app.text('#academicPlan'), /影像创作 替代 视觉文化.*审核中/s);
  app.board();
  assert.match(app.text('.ac-scope'), /哪门课声明替代哪门课/);
  app.click(app.ac('run')); await wait();
  assert.deepEqual(app.sent()[0].body, JSON.parse(acceptance('02')));
  const lost = JSON.parse(acceptance('02')); lost.substitutions[0].to_course_id = 'X404';
  app.importText(JSON.stringify(lost)); app.click(app.ac('confirm-draft')); app.board();
  assert.match(app.text('.ac-status'), /不给结论.*影像创作.*X404/s);
  assert.equal(app.find(app.ac('run')).disabled, true);
  assert.equal(app.find('.ac-item.is-met'), null, '旧结果不再展示');
  assert.equal(app.sent().length, 1);
  app.manage(); app.all('[data-ac="delete-substitution"]').at(-1).click(); app.board();
  assert.equal(app.find(app.ac('run')).disabled, false);
});

test('学分与方案不同的同一门课：两条都在、都发出，能在表单里更正学分', async t => {
  const app = await boot(t, { data: new Map([[AUTH, account('A')]]) });
  app.importText(acceptance('03'));
  assert.match(app.text('#acDraft'), /两条不同的记录/);
  app.click(app.ac('confirm-draft')); app.board(); app.click(app.ac('run')); await wait();
  assert.equal(app.sent()[0].body.attempts.filter(item => item.course_id === 'P2').length, 2);
  app.manage(); app.click(app.ac('edit-attempt', 'a6'));
  app.find('[data-ac-form="attempt"]').elements.credits.value = '2.0';
  app.submit('[data-ac-form="attempt"]');
  app.board(); app.click(app.ac('run')); await wait();
  assert.equal(app.sent()[1].body.attempts.find(item => item.id === 'a6').credits, '2.0');
});

test('归组对不上：能导入，不核算、不留旧建议；定下来后恢复，再切回去也不改判', async t => {
  const app = await boot(t, { data: new Map([[AUTH, account('A')]]) });
  await toBreadth(app);
  app.click('[data-ac="preview-todo"]');
  app.importText(acceptance('12'));
  assert.match(app.text('#acDraft'), /指定归入「专业必修」.*核算会停下/s);
  app.click(app.ac('confirm-draft')); app.board();
  assert.match(app.text('.ac-status'), /不给结论.*影像创作.*专业必修/s);
  assert.equal(app.find(app.ac('run')).disabled, true);
  assert.ok(!app.find('.ac-item.is-met') && !app.find('[data-ac-form="todo"]') && !app.find('[data-ac="preview-todo"]'), '旧结论与旧建议都撤下');
  assert.equal(app.sent().length, 1);
  const form = '[data-ac-form="assign"]'; app.manage();
  app.submit(form);
  assert.ok(app.find(form), '没选就不算定下来');
  app.find(form).elements.group_id.value = 'id:elective';
  app.submit(form);
  assert.equal(app.find(form), null);
  app.board(); app.click(app.ac('run')); await wait();
  assert.equal(app.sent()[1].body.attempts.find(item => item.id === 'a4').group_id, 'elective');
});

test('预览里就能改归组；取消指定后按方案核算', async t => {
  const app = await boot(t, { data: new Map([[AUTH, account('A')]]) });
  app.importText(acceptance('08'));
  app.set('[data-ac-cell="substitutions"][data-field="group_id"]', 'breadth', 'change');
  assert.doesNotMatch(app.text('#acDraft'), /核算会停下/);
  app.click(app.ac('confirm-draft')); app.board(); app.click(app.ac('run')); await wait();
  assert.equal(app.sent()[0].body.substitutions[0].group_id, 'breadth');
});
