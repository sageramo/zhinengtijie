// 换版：先开手上这版，新版在后台取齐了再换。用假的缓存与网络跑真的 sw.js。
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const SCOPE = 'https://example.test/app/';
const SW = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
const indexOf = version => `<meta name="sixu-ui-version" content="${version}"><link rel="stylesheet" href="./a.css?v=${version}"><link rel="modulepreload" href="./b.js?v=${version}"><script type="importmap">{"imports":{"./b.js":"./b.js?v=${version}"}}</script><script src="./c.js?v=${version}"></script>`;
const filesOf = version => ['a.css', 'b.js', 'c.js'].map(name => `${SCOPE}${name}?v=${version}`);

function worker(online) {
  const store = new Map(); const listeners = {}; const said = []; const asked = []; let now = 1e6;
  const urlOf = request => new URL(typeof request === 'string' ? request : request.url, SCOPE).href;
  const cache = {
    match: async request => store.get(urlOf(request))?.clone(), put: async (request, response) => { store.set(urlOf(request), response); },
    delete: async request => store.delete(urlOf(request)), keys: async () => [...store.keys()].map(url => ({ url })),
  };
  const context = vm.createContext({
    URL, Response, Promise, setTimeout, clearTimeout, console, Date: { now: () => now },
    caches: { open: async () => cache, keys: async () => ['sixu-static-v2'], delete: async () => true },
    fetch: async request => { const url = urlOf(request); asked.push(url); return online(url); },
    self: {
      registration: { scope: SCOPE }, location: new URL(SCOPE), skipWaiting() {}, addEventListener: (type, run) => { listeners[type] = run; },
      clients: { claim: async () => {}, matchAll: async () => [{ postMessage: message => said.push({ ...message }) }] },
    },
  });
  vm.runInContext(SW, context);
  return {
    store, said, asked,
    async keep(version, files = filesOf(version)) { store.set(SCOPE, new Response(indexOf(version))); for (const url of files) store.set(url, new Response(`${version} ${url}`)); },
    /** 打开一次：交出的那一页，和后台那摊活做完的时刻。 */
    open(path = '', gap = 120000) {
      now += gap; const later = []; let answer;
      listeners.fetch({ request: { url: SCOPE + path, method: 'GET', mode: 'navigate', headers: new Headers() }, respondWith: promise => { answer = promise; }, waitUntil: promise => later.push(promise) });
      return { page: answer.then(response => response.text()), settled: async () => { await answer; for (let i = 0; i < later.length; i += 1) await later[i]; } };
    },
    async look() { now += 120000; let job; listeners.message({ data: { type: 'sixu:look-for-release' }, waitUntil: promise => { job = promise; } }); await job; },
    async file(url) { let answer; listeners.fetch({ request: { url, method: 'GET', mode: 'cors', headers: new Headers() }, respondWith: promise => { answer = promise; }, waitUntil() {} }); return (await answer).text(); },
  };
}
const site = version => url => new Response([SCOPE, `${SCOPE}index.html`].includes(url) ? indexOf(version) : `${version} ${url}`);

test('旧版齐全就马上打开，网络再慢也不等；新版取齐之后，下次打开才换', async () => {
  let release; const gate = new Promise(resolve => { release = resolve; });
  const sw = worker(async url => { await gate; return site('2026.1.2.2')(url); });
  await sw.keep('2026.1.2.1');
  const first = sw.open('?x=1'); assert.match(await first.page, /2026\.1\.2\.1/, '网络还卡着，页面已经出来');
  assert.equal(await sw.file(filesOf('2026.1.2.1')[1]), `2026.1.2.1 ${filesOf('2026.1.2.1')[1]}`);
  release(); await first.settled();
  assert.deepEqual(sw.said, [{ type: 'sixu:release-ready', version: '2026.1.2.2' }]);
  for (const url of [...filesOf('2026.1.2.1'), ...filesOf('2026.1.2.2')]) assert.ok(sw.store.has(url), '开着的旧版，文件还留着');
  const second = sw.open(); assert.match(await second.page, /2026\.1\.2\.2/); await second.settled();
  assert.deepEqual([...sw.store.keys()].filter(url => url.includes('?v=')).sort(), filesOf('2026.1.2.2').sort(), '换过之后旧文件清掉');
  assert.equal(sw.said.length, 1, '没有更新的，不再说');
});

test('取到一半断了：照旧开旧版；下次只补缺的，不从头来', async () => {
  let broken = true;
  const sw = worker(async url => { if (broken && url.includes('c.js')) throw new TypeError('offline'); return site('2.0')(url); });
  await sw.keep('1.0'); await sw.open().settled();
  const again = sw.open(); assert.match(await again.page, /content="1\.0"/); assert.equal(sw.said.length, 0);
  broken = false; sw.asked.length = 0; await again.settled();
  assert.deepEqual(sw.asked.filter(url => url.includes('?v=')), [filesOf('2.0')[2]]);
  assert.match(await sw.open().page, /content="2\.0"/);
});

test('取的时候又发了一版：那批可能是混的，全扔掉，不切过去', async () => {
  let version = '2.0';
  const sw = worker(async url => { const answer = site(version)(url); if (url.includes('c.js')) version = '3.0'; return answer; });
  await sw.keep('1.0'); await sw.open().settled();
  assert.equal(filesOf('2.0').some(url => sw.store.has(url)), false); assert.equal(sw.said.length, 0);
  const next = sw.open(); assert.match(await next.page, /content="1\.0"/); await next.settled();
  assert.match(await sw.open().page, /content="3\.0"/);
  assert.equal(await sw.file(filesOf('3.0')[1]), `3.0 ${filesOf('3.0')[1]}`);
});

test('登录墙、报错页、比手上还旧的页面，都不当新版', async () => {
  for (const reply of [() => new Response('<h1>请先登录校园网</h1>'), () => new Response('x', { status: 503 }), site('0.9'), async () => { throw new TypeError('offline'); }]) {
    const sw = worker(reply); await sw.keep('1.0'); await sw.open().settled();
    assert.match(await sw.open().page, /content="1\.0"/); assert.equal(sw.said.length, 0);
    for (const url of filesOf('1.0')) assert.ok(sw.store.has(url));
  }
  const sw = worker(site('2026.12.24.1')); await sw.keep('2026.12.23.10'); await sw.open().settled(); assert.equal(sw.said.length, 1);
  const ten = worker(site('2026.12.23.10')); await ten.keep('2026.12.23.9'); await ten.open().settled(); assert.equal(ten.said.length, 1, '10 比 9 新，按数比，不按字比');
});

test('刚打开过又刷新，照样去问有没有新版', async () => {
  let version = '1.0'; const sw = worker(url => site(version)(url)); await sw.keep('1.0'); await sw.open().settled();
  version = '2.0'; await sw.open('', 500).settled(); assert.equal(sw.said.length, 1); assert.match(await sw.open('', 500).page, /content="2\.0"/);
});

test('手上那版缺文件，就不硬开它：先走网络', async () => {
  const sw = worker(site('2.0')); await sw.keep('1.0', filesOf('1.0').slice(0, 2));
  assert.match(await sw.open('index.html').page, /content="2\.0"/);
});

test('第一次来：页面催一声，整版先存好，也不吵人', async () => {
  const sw = worker(site('1.0')); await sw.look();
  for (const url of [SCOPE, ...filesOf('1.0')]) assert.ok(sw.store.has(url)); assert.equal(sw.said.length, 0);
});

test('真的 index.html：每个带版本号的文件都数得到', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8'); const context = vm.createContext({ URL, Response, Promise, self: { registration: { scope: SCOPE }, addEventListener() {} } });
  vm.runInContext(`${SW}; this.found = releaseOf(${JSON.stringify(html)});`, context);
  const doc = new JSDOM(html).window.document; const needed = [...doc.querySelectorAll('link[rel="stylesheet"], link[rel="modulepreload"], script[src]')].map(node => new URL(node.getAttribute('href') || node.getAttribute('src'), SCOPE).href);
  needed.push(...Object.values(JSON.parse(doc.querySelector('script[type="importmap"]').textContent).imports).map(path => new URL(path, SCOPE).href));
  assert.equal(context.found.version, doc.querySelector('meta[name="sixu-ui-version"]').content);
  assert.deepEqual([...context.found.files].sort(), [...new Set(needed)].sort());
});

test('页面这头：取好了说一句，给个「现在换上」；同一版不说；别的话没说完就等着', async () => {
  const dom = new JSDOM('<meta name="sixu-ui-version" content="1.0"><div id="appMessage" hidden></div>', { url: SCOPE, runScripts: 'outside-only' });
  const { window } = dom; const sent = []; let hear;
  Object.defineProperty(window.navigator, 'serviceWorker', { value: { ready: Promise.resolve({ active: { postMessage: message => sent.push(message.type) } }), addEventListener: (type, run) => { hear = run; } } });
  Object.defineProperty(window.document, 'hidden', { value: false });
  const waits = []; window.setTimeout = run => waits.push(run);
  window.eval(readFileSync(new URL('../release.js', import.meta.url), 'utf8'));
  if (window.document.readyState !== 'complete') window.dispatchEvent(new window.Event('load'));
  await new Promise(resolve => setTimeout(resolve, 20)); assert.deepEqual(sent, ['sixu:look-for-release']);
  window.document.dispatchEvent(new window.Event('visibilitychange')); await new Promise(resolve => setTimeout(resolve, 5)); assert.equal(sent.length, 1, '半小时内不重复问');
  const line = window.document.getElementById('appMessage');
  hear({ data: { type: 'sixu:release-ready', version: '1.0' } }); assert.equal(line.hidden, true);
  line.hidden = false; line.textContent = '已记下。'; hear({ data: { type: 'sixu:release-ready', version: '2.0' } }); assert.equal(line.textContent, '已记下。');
  line.hidden = true; waits.shift()(); assert.equal(line.hidden, false); assert.match(line.textContent, /新版已经取好.*现在换上/);
  waits.shift()(); assert.equal(line.hidden, true); window.close();
});
