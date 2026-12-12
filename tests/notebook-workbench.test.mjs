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
  await import(`../agent.js?notebook=${++instance}`); await wait();
  window.document.documentElement.dataset.current = 'calendar';
  const find = selector => window.document.querySelector(selector);
  const click = async selector => { assert.ok(find(selector), selector); find(selector).click(); await wait(30); };
  const logs = () => [...data.values()].filter(value => value.includes('"logs"')).flatMap(value => JSON.parse(value).logs);
  const start = async () => { const open = window.document.createElement('button'); open.dataset.openCompanion = '25'; find('#focusView').append(open); open.click(); await wait(30); };
  return { window, data, calls, ticks, find, click, logs, start };
}

test('收香：账先记好，笔记存不了也不影响；入口只在学习时有，点开不落空笔记', async t => {
  const app = await boot(t); await app.start();
  await app.click('[data-cmp-toggle]'); const tick = app.ticks.at(-1); for (let second = 0; second < 61; second += 1) tick();
  await app.click('[data-cmp-finish]');
  assert.equal(app.logs().length, 1); assert.equal(app.logs()[0].minutes, 1);
  await app.click('[data-cmp-note]');
  assert.equal(app.find('#companionStage').hidden, true); assert.equal(app.find('#notebookView').hidden, false);
  assert.match(app.find('.nb-source').textContent, /专注 1 分钟/);
  const area = app.find('.nb-text'); area.value = 'SIXU_PRIVATE_72A'; area.dispatchEvent(new app.window.Event('input', { bubbles: true })); await wait(1000);
  assert.match(app.find('#nbNotice').textContent, /没有存下/); assert.equal(app.logs().length, 1);
  assert.doesNotMatch(JSON.stringify([...app.data]) + app.calls.join(''), /SIXU_PRIVATE_72A/);
});

test('拾遗和笔记互不打扰：画卷重画时正在写的框还是同一个，切回去随手记都在', async t => {
  const app = await boot(t);
  app.find('[data-nav-scroll="woyou"]').click(); await wait(); if (app.find('[data-scroll-open]')) await app.click('[data-scroll-open]');
  assert.ok(app.find('[data-wy-add]')); await app.click('[data-wy-view="notes"]'); await app.click('.nb-dir [data-nb="new"]');
  const area = app.find('.nb-text'); area.focus(); area.value = '写到一半';
  app.window.document.dispatchEvent(new app.window.CustomEvent('sixu:route', { detail: 'calendar' }));
  assert.equal(app.find('.nb-text'), area); assert.equal(app.window.document.activeElement, area);
  assert.equal(app.window.SixuCalendarFlip.step(1), true); assert.equal(app.find('.nb-text'), area, '写笔记时不翻页');
  await app.click('[data-wy-view="board"]'); assert.ok(app.find('[data-wy-add]')); assert.equal(app.find('#notebookView').hidden, true);
});
