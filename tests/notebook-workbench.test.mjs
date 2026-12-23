// 第三阶段 · 草堂笔记在整页里的接线（jsdom 没有 IndexedDB，正好当作“浏览器存不了笔记”的环境）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const HTML = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const wait = (ms = 60) => new Promise(resolve => setTimeout(resolve, ms));
let instance = 0;

async function boot(t) {
  const { window } = new JSDOM(HTML, { url: 'http://localhost:8873/', runScripts: 'outside-only' });
  const data = new Map(); const calls = []; const ticks = [];
  window.CAMPUS_AGENT_API = 'https://sixu-api.invalid';
  window.HTMLElement.prototype.scrollIntoView = () => {}; window.scrollTo = () => {}; window.confirm = () => true;
  window.setInterval = (callback, ms) => { if (ms === 1000) ticks.push(callback); return 0; };
  Object.defineProperty(window, 'localStorage', { value: { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, String(value)), removeItem: key => data.delete(key) } });
  Object.defineProperty(window.navigator, 'locks', { value: { request: async (name, options, callback) => callback() } });
  const fetch = async (url, options = {}) => { calls.push(`${url}${options.body || ''}`); return { ok: false, status: 503, text: async () => '{}' }; };
  const globals = { window, document: window.document, location: window.location, navigator: window.navigator, fetch, DOMParser: window.DOMParser };
  const original = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  t.after(async () => { await wait(350); window.close(); for (const [key, descriptor] of original) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; } });
  const visit = route => { window.document.documentElement.dataset.current = route; window.document.dispatchEvent(new window.CustomEvent('sixu:route', { detail: route })); };
  await import(`../agent.js?notebook=${++instance}`); await wait();
  window.document.documentElement.dataset.current = 'calendar';
  window.SixuRouter = { go: visit };
  const find = selector => window.document.querySelector(selector);
  const click = async selector => { assert.ok(find(selector), selector); find(selector).click(); await wait(30); };
  const logs = () => [...data.values()].filter(value => value.includes('"logs"')).flatMap(value => JSON.parse(value).logs);
  const start = async () => { const open = window.document.createElement('button'); open.dataset.openCompanion = '25'; find('#focusView').append(open); open.click(); await wait(30); };
  return { visit, window, data, calls, ticks, find, click, logs, start };
}

test('收香：账先记好，笔记存不了也不影响；入口只在学习时有，点开不落空笔记', async t => {
  const app = await boot(t); await app.start();
  await app.click('[data-sm="custom"]'); await app.click('[data-key="loops"][data-by="-1"]'); // 只坐一轮，收了就是坐满
  await app.click('[data-sm="begin"]'); const real = Date.now; t.after(() => { Date.now = real; }); Date.now = () => real() + 61000;
  await app.click('[data-sm="wrap"]'); Date.now = real;
  assert.equal(app.logs().length, 1); assert.equal(app.logs()[0].minutes, 1);
  await app.click('[data-sm="note"]');
  assert.equal(app.find('#companionStage').hidden, true); assert.equal(app.find('#notebookView').hidden, false);
  assert.match(app.find('.nb-source').textContent, /专注 1 分钟/);
  const area = app.find('.nb-text'); area.value = 'SIXU_PRIVATE_72A'; area.dispatchEvent(new app.window.Event('input', { bubbles: true })); await wait(1000);
  assert.match(app.find('#nbNotice').textContent, /没有存下/); assert.equal(app.logs().length, 1);
  assert.doesNotMatch(JSON.stringify([...app.data]) + app.calls.join(''), /SIXU_PRIVATE_72A/);
});

test('拾遗和笔记互不打扰：日历重画时正在写的框还是同一个，切回去随手记都在', async t => {
  const app = await boot(t);
  app.visit('notes'); await wait();
  assert.ok(app.find('[data-wy-add]')); await app.click('[data-wy-view="notes"]'); await app.click('.nb-dir [data-nb="new"]');
  const area = app.find('.nb-text'); area.focus(); area.value = '写到一半';
  app.window.dispatchEvent(new app.window.StorageEvent('storage', { key: 'sixu.xieyi.v1' })); await wait(30); // 别的标签页改了东西，整页跟着重画
  assert.equal(app.find('.nb-text'), area); assert.equal(app.window.document.activeElement, area);
  area.value = '写到一半，去看眼日历'; area.dispatchEvent(new app.window.Event('input', { bubbles: true }));
  app.visit('calendar'); await wait(30); assert.equal(app.find('#notebookView').hidden, true);
  app.visit('notes'); await wait(30);
  assert.equal(app.find('.nb-text').value, '写到一半，去看眼日历', '回来还停在这篇，一个字不少');
  await app.click('[data-wy-view="board"]'); assert.ok(app.find('[data-wy-add]')); assert.equal(app.find('#notebookView').hidden, true);
});
