// Router behaviour that needs no service: addresses, titles, the lit tab, arrow keys and the ink veil.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const HTML = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const ROUTER = readFileSync(new URL('../router.js', import.meta.url), 'utf8');

function boot(hash) {
  const dom = new JSDOM(HTML, { url: `http://localhost:8873/${hash}`, runScripts: 'outside-only' });
  const { window } = dom;
  window.matchMedia = () => ({ matches: false, addEventListener() {} });
  window.scrollTo = () => {};
  window.eval(ROUTER);
  const doc = window.document;
  const key = (target, name) => target.dispatchEvent(new window.KeyboardEvent('keydown', { key: name, bubbles: true }));
  return { window, doc, key, current: () => doc.documentElement.dataset.current, find: selector => doc.querySelector(selector) };
}

test('every page in the nav has its own address, its own title and lights its own tab', () => {
  const app = boot('#/today');
  for (const [route, name] of Object.entries({ calendar: '日历', notes: '拾遗', items: '笔墨', time: '铺纸', council: '六司', goals: '青云', focus: '观澜', agent: '题跋' })) {
    app.window.SixuRouter.go(route);
    assert.equal(app.current(), route);
    assert.equal(app.window.location.hash, `#/${route}`);
    assert.equal(app.doc.title, `${name} · 司序`);
    assert.deepEqual([...app.doc.querySelectorAll('.page-tabs [aria-current="page"]')].map(tab => tab.dataset.tab), [route]);
  }
  app.window.SixuRouter.go('enter');
  assert.equal(app.doc.title, '登录 · 司序');
  assert.equal(app.find('.page-arrow'), null, 'no side arrows left to trip over');
});

test('← → turn weeks on 日历 and nothing anywhere else; old addresses still open', () => {
  const app = boot('#/time');
  const flipped = [];
  app.window.SixuCalendarFlip = { step: s => { flipped.push(s); return true; } };
  app.key(app.doc.body, 'ArrowRight');
  assert.equal(app.current(), 'time', 'a reader on 铺纸 is not carried off');
  app.window.SixuRouter.go('calendar');
  app.key(app.doc.body, 'ArrowRight');
  app.key(app.find('#noticeText'), 'ArrowLeft');
  app.doc.body.dispatchEvent(new app.window.KeyboardEvent('keydown', { key: 'ArrowLeft', altKey: true, bubbles: true }));
  app.key(app.doc.body, 'ArrowLeft');
  assert.deepEqual(flipped, [1, -1], 'not while typing, not with a modifier');
  assert.equal(app.current(), 'calendar');

  for (const [old, now] of [['plan', 'calendar'], ['review', 'items'], ['memo', 'notes'], ['login', 'enter']]) assert.equal(boot(`#/${old}`).current(), now);
});

test('研墨 is not a page: #/import stays on the page at hand, hands over what it was sent with, and leaves no trace in the address', () => {
  const app = boot('#/notes');
  let rung = 0;
  app.doc.addEventListener('sixu:ink', () => { rung += 1; });
  app.window.history.replaceState(null, '', '#/import?from=link&text=%E7%8F%AD%E4%BC%9A');
  app.window.dispatchEvent(new app.window.Event('hashchange'));
  assert.equal(app.current(), 'notes', 'the reader is not carried off');
  assert.equal(app.window.location.hash, '#/notes');
  assert.equal(rung, 1);
  assert.equal(new URLSearchParams(app.window.SixuRouter.takeInk().query).get('text'), '班会');
  assert.equal(app.window.SixuRouter.takeInk(), null, 'handed over once');
  const cold = boot('#/import?shared=1');
  assert.equal(cold.current(), 'today', 'opened from the share sheet: 今日 underneath');
  assert.equal(cold.window.location.hash, '#/today');
  assert.equal(cold.window.SixuRouter.takeInk().query, 'shared=1');
  cold.window.SixuRouter.go('import');
  assert.equal(cold.current(), 'today');
  assert.ok(cold.window.SixuRouter.takeInk());
});

test('the line of script in <head> knows every page the router knows, so opening one directly never flashes the landing', () => {
  const head = HTML.match(/<script>(\{ const h = location\.hash;[\s\S]*?)<\/script>/)[1];
  const names = ROUTER.match(/const NAMES = \{([^}]*)\}/)[1].match(/(\w+):/g).map(name => name.slice(0, -1));
  assert.ok(names.includes('calendar') && names.includes('enter'));
  for (const [hash, expected] of [...names.map(name => [name, name]), ['plan', 'calendar'], ['review', 'items'], ['memo', 'notes'], ['login', 'enter'], ['import', 'today'], ['nowhere', 'home']]) {
    const { window } = new JSDOM('<!doctype html>', { url: `http://localhost:8873/#/${hash}`, runScripts: 'outside-only' });
    window.matchMedia = () => ({ matches: false });
    window.eval(head);
    assert.equal(window.document.documentElement.dataset.current, expected, hash);
    assert.equal(window.document.documentElement.classList.contains('intro'), expected === 'home');
  }
});

test('the root URL opens the landing page (home)', () => {
  const app = boot('');
  assert.equal(app.current(), 'home');
  app.window.close();
});

test('on the landing the arrow keys do nothing', () => {
  const app = boot('#/');
  assert.equal(app.current(), 'home');
  app.key(app.doc.body, 'ArrowRight');
  assert.equal(app.current(), 'home');
});

test('from the landing, 登录 opens at once: that page has an opening of its own', () => {
  const app = boot('#/');
  app.window.SixuRouter.go('enter');
  assert.equal(app.current(), 'enter');
  assert.equal(app.find('#routeVeil').className.includes('is-on'), false);
});

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

test('leaving the workbench for the landing gathers the ink veil, switches, then lets it recede', async () => {
  const app = boot('#/calendar');
  app.window.SixuRouter.go('home');
  const veil = app.find('#routeVeil');
  assert.equal(veil.className, 'route-veil is-back');
  assert.equal(app.current(), 'calendar', 'the page switches only once the veil covers it');
  await sleep(330);
  assert.equal(app.current(), 'home');
  assert.equal(veil.className, 'route-veil is-back is-recede');
  await sleep(800);
  assert.equal(veil.className, 'route-veil');
});

test('the opening plays the same ink veil and can be skipped', async () => {
  const app = boot('');
  let opened = 0;
  const skip = app.window.SixuVeil.intro(() => { opened += 1; });
  const veil = app.find('#routeVeil');
  assert.equal(veil.className, 'route-veil is-on is-intro');
  skip();
  skip();
  assert.equal(opened, 1, 'skipping twice opens once');
  assert.equal(veil.className, 'route-veil is-on is-intro is-out');
  await sleep(700);
  assert.equal(veil.className, 'route-veil');
});
