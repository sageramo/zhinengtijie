/** 面板接线：内存里的页面和假服务，不碰浏览器、画布和网络。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { countEntries, createLifeStore, emptyLife, putRecord, serializeLife, setSetting } from '../life-core.js';

const HTML = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const NOW = Date.parse('2026-12-22T14:00:00+08:00');
const paper = { id: '2612.00001', title: 'Imitation learning for robot manipulation', summary: 'A policy for robot manipulation.', authors: ['A. Author'], author_count: 1, primary: 'cs.RO', categories: ['cs.RO'], published: '2026-12-21T00:00:00Z', updated: '2026-12-21T00:00:00Z', url: 'https://arxiv.org/abs/2612.00001' };
const packed = () => { let life = setSetting(emptyLife(), 'topics', ['robot-learning', '模仿学习'], NOW); [life] = putRecord(life, { kind: 'mood', data: { score: 4 }, at: NOW }, NOW); return life; };

async function mount(t, { page = 'today', initial = {}, session = null, full = null } = {}) {
  const dom = new JSDOM(HTML, { url: 'http://localhost:8873/' }); const { window } = dom;
  window.HTMLElement.prototype.scrollIntoView = function () {};
  window.HTMLCanvasElement.prototype.getContext = () => null;
  window.HTMLMediaElement.prototype.play = async () => {}; window.HTMLMediaElement.prototype.pause = () => {}; window.HTMLMediaElement.prototype.load = () => {};
  const globals = { window, document: window.document, navigator: window.navigator, FormData: window.FormData, requestAnimationFrame: () => 0, cancelAnimationFrame: () => {} };
  const original = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  t.after(async () => { await sleep(20); window.close(); for (const [key, descriptor] of original) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; } });
  const data = new Map(Object.entries(initial)); const state = { full, session };
  const storage = { getItem: key => data.get(key) ?? null, setItem(key, value) { if (state.full?.(key)) throw new Error('存满了'); data.set(key, String(value)); }, removeItem: key => data.delete(key) };
  const requests = []; const told = [];
  window.document.documentElement.dataset.current = page;
  const { createLifePanel } = await import('../life-panel.js');
  const snapshot = { revision: 1, routines: [], events: [], tasks: [], daily_window: null };
  const panel = createLifePanel({
    storage, session: () => state.session, tell: text => told.push(text),
    request: async path => { requests.push(path); if (path.startsWith('/api/v3/papers')) return { papers: [paper] }; if (path.startsWith('/api/v3/life/vault')) return { exists: false }; throw new Error('没有这个接口'); },
    calendar: async () => { throw new Error('服务没醒'); }, snapshot: () => snapshot, commitSnapshot() {}, xieyi: () => ({ goals: [], logs: [] }), commitXieyi() {}, useDefaultWindow() {}, openFocus() {}, openInk() {}, say: () => ({ entries: [], newcomers: [] }), wakeClock: () => null,
  }, { clock: () => NOW });
  await sleep(10);
  return { panel, data, storage, state, requests, told, find: selector => window.document.querySelector(selector) };
}
const paperCalls = app => app.requests.filter(path => path.startsWith('/api/v3/papers')).length;

test('restoring a backup brings its interests along, so today’s papers are fetched without leaving the page', async t => {
  const app = await mount(t);
  assert.equal(paperCalls(app), 0, '没说过关心什么，不去取');
  assert.equal(app.panel.unpack(JSON.parse(serializeLife(packed()))), 1);
  await sleep(20);
  assert.equal(paperCalls(app), 1);
  assert.match(app.find('.td-wendao').textContent, /Imitation learning/);
  app.panel.render(); await sleep(10);
  assert.equal(paperCalls(app), 1, '方向没变就不重复取');
});
test('restoring merges with what is already here, and doing it twice adds nothing', async t => {
  const app = await mount(t);
  app.panel.capture('昨晚睡了 7 小时');
  const own = app.panel.size(); assert.ok(own >= 1);
  const raw = JSON.parse(serializeLife(packed()));
  app.panel.unpack(raw); app.panel.unpack(raw);
  assert.equal(app.panel.size(), own + 1);
});
test('what was logged before signing in is offered on both pages and moves over whole', async t => {
  const guest = serializeLife(packed());
  const app = await mount(t, { page: 'council', initial: { 'sixu.life.v1:guest': guest }, session: { token: 't', user: { id: 'u1' } } });
  assert.match(app.find('#councilBanner').textContent, /1 条登录前记的日常/);
  app.find('[data-cn="guest-in"]').click();
  assert.equal(app.panel.size(), 1);
  assert.equal(countEntries(createLifeStore({ storage: app.storage, scope: 'guest' }).read()), 0);
  assert.equal(app.find('#councilBanner').textContent, '');
});
test('if the merged copy cannot be written, the original is left exactly as it was', async t => {
  const guest = serializeLife(packed());
  const app = await mount(t, { page: 'council', initial: { 'sixu.life.v1:guest': guest }, session: { token: 't', user: { id: 'u1' } }, full: key => key.startsWith('sixu.life.v1:') && !key.endsWith(':guest') });
  app.find('[data-cn="guest-in"]').click();
  assert.equal(app.data.get('sixu.life.v1:guest'), guest);
  assert.match(app.told.join(' '), /没能存进浏览器/);
});
test('a sentence that is not a daily record is handed on, not swallowed', async t => {
  const app = await mount(t);
  const result = app.panel.capture('下周三下午三点在主楼开组会');
  assert.equal(result.entries.length, 0);
  assert.equal(app.panel.size(), 0);
});
test('the button for this moment fits what is on: no “start focusing” in the middle of a meeting', async t => {
  await mount(t);
  const { bodyMarkup } = await import('../today-view.js');
  const { nowCard } = await import('../day-plan.js');
  const during = type => { const items = [{ type, id: 'x', title: '某件事', start: NOW - 6e5, end: NOW + 36e5 }]; return bodyMarkup({ card: nowCard({ items, now: NOW }), hasWindow: true, items, loose: [], deadlines: [], now: NOW, today: [], habits: [], slept: true, wakeGuess: {}, states: [], wendao: { papers: [], topics: [], state: 'idle' } }); };
  assert.doesNotMatch(during('appointment'), /data-td="focus"/);
  assert.match(during('work'), /data-td="focus"/);
});

test('七天以外的截止在「再往后」里看得见，写着还有几天；没有就不占地方', async () => {
  const { bodyMarkup } = await import('../today-view.js'); const { deadlinesAhead, deadlinesLater, nowCard } = await import('../day-plan.js');
  const task = (id, deadline_at, status = 'active') => ({ id, title: `虚构作业${id}`, status, deadline_at, estimate_minutes: null });
  const snapshot = { tasks: [task('远', '2027-02-20T23:59:00+08:00'), task('近', '2026-12-25T18:00:00+08:00'), task('交了', '2027-01-10T18:00:00+08:00', 'completed'), task('下月', '2027-01-08T18:00:00+08:00'), task('没定', null)] };
  assert.deepEqual([deadlinesAhead(snapshot, NOW), deadlinesLater(snapshot, NOW)].map(list => list.map(item => item.id)), [['近'], ['下月', '远']]);
  const draw = later => { const page = new JSDOM(bodyMarkup({ card: nowCard({ items: [], now: NOW }), hasWindow: true, items: [], loose: [], deadlines: [], later, now: NOW, offline: false, today: [], habits: [], slept: true, wakeGuess: { from: '23:30', to: '07:30' }, states: [], wendao: { papers: [], topics: [], state: 'idle', open: 0 } })); return page.window.document.querySelector('.td-plan').textContent.replace(/\s+/g, ' '); };
  assert.match(draw(deadlinesLater(snapshot, NOW)), /再往后 ?虚构作业下月还有 17 天，一月八日 18:00 前虚构作业远还有 60 天，二月二十日 23:59 前/);
  assert.doesNotMatch(draw([]), /再往后/);
});
