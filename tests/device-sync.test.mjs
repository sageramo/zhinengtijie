/**
 * 两台设备共用一个云端账号：在一处删、勾、改，另一处要跟上，而且不会再放回来（2026-12-23）。
 * 内存里的假云端，同一个 409 规则；“另一台设备”就是直接改云端那份。不连网，不开浏览器。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { TIME_STORAGE_KEY, addPersonalTask, createTimeSnapshot, serializeTimeSnapshot, updateTask } from '../time-state.js';

const HTML = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const XIEYI = 'sixu.xieyi.v1'; const BASE_KEY = 'sixu.cloud-base.v1';
const AUTH = JSON.stringify({ token: 'tok', user: { id: 'u1', email: 'a@example.com', display_name: '虚构' } });
const wish = id => ({ id, kind: 'homework', title: `虚构心愿${id}`, detail: '', status: 'open', linkId: null, createdAt: 1 });
const xieyi = ids => ({ version: 2, mode: 'gongbi', goalTab: 'week', goals: [], slots: {}, notes: [], logs: [], wishes: ids.map(wish), wishOrder: ids, itemMeta: {} });
const list = () => addPersonalTask(createTimeSnapshot({ referenceTime: '2026-12-01T08:00:00+08:00' }), { title: '虚构任务', day: '2026-12-02' });
let instance = 0;

function cloudWith(seed) {
  const cloud = { revision: seed ? 5 : 0, ws: seed || null, pushes: 0 };
  const now = () => (cloud.ws ? { ...structuredClone(cloud.ws), revision: cloud.revision } : { revision: 0, snapshot: null, xieyi: null });
  cloud.routes = {
    '/api/v3/workspace': () => [200, now()],
    '/api/v3/workspace/sync': body => {
      if (cloud.revision > body.base_revision) return [409, { error: '云端已有更新版本的工作区数据。', code: 'workspace_conflict', server_workspace: now() }];
      cloud.revision = body.base_revision + 1; cloud.pushes += 1;
      cloud.ws = structuredClone({ snapshot: body.snapshot, xieyi: body.xieyi, focus: body.focus, calibration: body.calibration, memory: body.memory });
      return [200, { revision: cloud.revision }];
    },
  };
  /** 另一台设备推上来一版。 */
  cloud.elsewhere = change => { const next = structuredClone(cloud.ws); change(next); cloud.ws = next; cloud.revision += 1; };
  cloud.wishes = () => cloud.ws.xieyi.wishes.map(w => w.id).join('');
  return cloud;
}

async function open(t, cloud, data = new Map()) {
  const dom = new JSDOM(HTML, { url: 'http://localhost:8873/', runScripts: 'outside-only' });
  const { window } = dom;
  window.CAMPUS_AGENT_API = 'https://sixu-api.invalid';
  window.HTMLElement.prototype.scrollIntoView = () => {};
  window.confirm = () => true;
  Object.defineProperty(window, 'localStorage', { configurable: true, value: { getItem: key => data.get(key) ?? null, setItem: (key, value) => { data.set(key, String(value)); }, removeItem: key => { data.delete(key); } } });
  Object.defineProperty(window.navigator, 'locks', { configurable: true, value: { request: async (name, options, run) => run() } });
  Object.defineProperty(window.document, 'visibilityState', { configurable: true, value: 'visible' });
  const fetch = async (url, options = {}) => {
    const route = cloud.routes[new URL(url).pathname];
    const [status, body] = route && !cloud.down ? route(options.body ? JSON.parse(options.body) : undefined) : [503, { error: '虚构的服务不可用' }];
    return { ok: status < 300, status, text: async () => JSON.stringify(body) };
  };
  for (const [key, value] of Object.entries({ window, document: window.document, location: window.location, navigator: window.navigator, DOMParser: window.DOMParser, fetch })) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  const errors = [];
  window.addEventListener('error', event => { errors.push(event.error || event.message); event.preventDefault(); });
  const close = async () => { await sleep(60); window.close(); assert.deepEqual(errors, []); };
  t.after(() => window.close());
  await import(`../agent.js?device=${++instance}`);
  await sleep(250);
  const app = {
    data, close, window, find: selector => window.document.querySelector(selector),
    wishes: () => (JSON.parse(data.get(XIEYI) || '{}').wishes || []).map(w => w.id).join(''), tasks: () => JSON.parse(data.get(TIME_STORAGE_KEY)).tasks,
    /** 切回这个窗口。两次之间至少隔 4 秒，用时钟拨过去。 */
    async back() { const real = Date.now; Date.now = () => real() + (app.ahead += 5000); window.dispatchEvent(new window.Event('focus')); Date.now = real; await sleep(120); },
    ahead: 0,
async drop(id) {
      window.document.documentElement.dataset.current = 'notes'; window.document.dispatchEvent(new window.CustomEvent('sixu:route', { detail: 'notes' })); await sleep(30);
      const press = selector => { const button = app.find(selector); assert.ok(button, selector); button.click(); };
      press(`[data-wy-pick="${id}"]`); await sleep(30); press(`[data-wy-del="${id}"]`); await sleep(1100);
    },
  };
  return app;
}
const signedIn = (snapshot, ids, more = {}) => new Map(Object.entries({ 'sixu.auth.v1': AUTH, [TIME_STORAGE_KEY]: serializeTimeSnapshot(snapshot), [XIEYI]: JSON.stringify(xieyi(ids)), ...more }));

test('别处删掉、勾掉的，切回这个窗口就跟上；之后在这里再改，也不会把删掉的推回云端', async t => {
  const snapshot = list();
  const cloud = cloudWith({ snapshot, xieyi: xieyi([...'abcdef']) });
  const app = await open(t, cloud, signedIn(snapshot, [...'abcdef']));
  assert.ok(app.data.get(BASE_KEY), '第一次对上就记下基线');
  assert.equal(app.find('#cloudChoice').hidden, true);
  await sleep(1100); // 打开时补传一次：事项最早见到的时间、专注设置
  cloud.elsewhere(ws => { ws.xieyi = { ...xieyi(['a', 'f']), itemMeta: ws.xieyi.itemMeta }; ws.snapshot = updateTask(ws.snapshot, ws.snapshot.tasks[0].id, { status: 'completed' }); });
  await app.back();
  assert.equal(app.wishes(), 'af'); assert.equal(app.tasks()[0].status, 'completed');
  assert.match(app.find('#appMessage').textContent, /别处的改动.*删去 4 条.*改了 1 条/);
  const quiet = cloud.pushes; await sleep(1100);
  assert.equal(cloud.pushes, quiet, '只是跟上，不用再推一遍');
  await app.drop('a');
  assert.equal(app.wishes(), 'f'); assert.equal(cloud.wishes(), 'f'); assert.equal(cloud.ws.snapshot.tasks[0].status, 'completed');
  await app.close();
});

test('这里删掉以后关掉重开，云端又有别处的新内容：删的还是删了，新的进来', async t => {
  const snapshot = list();
  const cloud = cloudWith({ snapshot, xieyi: xieyi([...'abc']) });
  const first = await open(t, cloud, signedIn(snapshot, [...'abc']));
  cloud.down = true; await first.drop('b'); await first.close();
  assert.equal(cloud.wishes(), 'abc', '断网时没传上去');
  cloud.down = false; cloud.elsewhere(ws => { ws.xieyi = xieyi([...'abcd']); });
  const again = await open(t, cloud, first.data);
  await sleep(1100);
  assert.equal(again.wishes(), 'acd'); assert.equal(cloud.wishes(), 'acd', '断网时删的，重开后补传');
  await again.close();
});

test('旧版本留下的多余内容：先问照哪边来，没选之前一个字也不推', async t => {
  const snapshot = list();
  const cloud = cloudWith({ snapshot, xieyi: xieyi(['a', 'b']) });
  const old = () => signedIn(snapshot, [...'abcde'], { 'sixu.sice.local.v1': JSON.stringify({ serverRevision: 4 }) });
  const app = await open(t, cloud, old());
  assert.equal(app.find('#cloudChoice').hidden, false);
  assert.match(app.find('#cloudChoiceText').textContent, /只有这里还有：「虚构心愿c」「虚构心愿d」「虚构心愿e」/);
  await app.drop('e'); assert.equal(cloud.pushes, 0); assert.equal(cloud.wishes(), 'ab');
  app.find('#cloudChoiceCloud').click(); await sleep(1100);
  assert.equal(app.find('#cloudChoice').hidden, true); assert.equal(app.wishes(), 'ab'); assert.equal(cloud.wishes(), 'ab');
  app.find('#appMessage .toast-action').click(); await sleep(1100);
  assert.equal([...app.wishes()].sort().join(''), 'abcd', '反悔：都留着'); assert.equal([...cloud.wishes()].sort().join(''), 'abcd');
  await app.close();
  const same = await open(t, cloud, signedIn(cloud.ws.snapshot, ['a'], { 'sixu.sice.local.v1': JSON.stringify({ serverRevision: 4 }) }));
  assert.equal(same.find('#cloudChoice').hidden, true, '只是云端多了东西，不用问'); assert.equal([...same.wishes()].sort().join(''), 'abcd');
  await same.close();
});

test('第一次在这台设备登录：两边都留下，不问', async t => {
  const snapshot = list();
  const cloud = cloudWith({ snapshot, xieyi: xieyi(['a']) });
  const app = await open(t, cloud, signedIn(snapshot, ['z']));
  await sleep(1100);
  assert.equal(app.find('#cloudChoice').hidden, true); assert.equal([...app.wishes()].sort().join(''), 'az'); assert.equal([...cloud.wishes()].sort().join(''), 'az');
  await app.close();
});

test('正在打字时不重画，写完再跟上；同一浏览器的另一个窗口改了，直接换上', async t => {
  const snapshot = list();
  const cloud = cloudWith({ snapshot, xieyi: xieyi(['a', 'b']) });
  const app = await open(t, cloud, signedIn(snapshot, ['a', 'b']));
  const box = app.find('#noticeText'); app.window.document.documentElement.dataset.current = 'import'; box.closest('[hidden]')?.removeAttribute('hidden'); box.focus(); box.value = '写到一半';
  assert.equal(app.window.document.activeElement, box);
  cloud.elsewhere(ws => { ws.xieyi = xieyi(['a']); });
  await app.back(); assert.equal(app.wishes(), 'ab');
  box.blur(); await app.back(); assert.equal(app.wishes(), 'a');

  const before = app.data.get(TIME_STORAGE_KEY);
  const after = serializeTimeSnapshot(addPersonalTask(JSON.parse(before), { title: '另一个窗口加的', day: '2026-12-03' }));
  const tell = (key, oldValue, newValue) => { app.data.set(key, newValue); app.window.dispatchEvent(new app.window.StorageEvent('storage', { key, oldValue, newValue })); };
  tell(TIME_STORAGE_KEY, before, after); await sleep(30);
  assert.equal(app.find('#storageConflict').hidden, true, '这边没有没存的，不用拦');
  await app.drop('a'); assert.equal(app.tasks().length, 2, '再存一次也没盖掉另一个窗口加的');
  await app.close();
});

test('只用过锦囊、清单从没存过的设备也记得下基线，关掉重开照样跟得上', async t => {
  const cloud = cloudWith(null);
  const data = signedIn(list(), ['a', 'b', 'c']); data.delete(TIME_STORAGE_KEY);
  const first = await open(t, cloud, data); await sleep(1100);
  assert.equal(cloud.wishes(), 'abc'); assert.ok(data.get(BASE_KEY)); await first.close();
  cloud.elsewhere(ws => { ws.xieyi = xieyi(['a']); });
  const again = await open(t, cloud, data); await sleep(1100);
  assert.equal(again.wishes(), 'a'); assert.equal(cloud.wishes(), 'a'); assert.equal(again.find('#cloudChoice').hidden, true);
  await again.close();
});
