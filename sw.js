// Service worker with three jobs:
// 1. Share target: Android's share sheet POSTs text and screenshots to ./share-target. They are parked
//    in a one-shot cache and the page opens 研墨, which reads them (OCR runs in the page) and clears it.
// 2. Notifications: a click on a reminder brings the workbench back to 日历.
// 3. A static cache, so a second visit does not wait on the network for files it already has:
//    - files whose URL carries ?v= never change under that URL: served from the cache, fetched once;
//    - other same-origin files (images, fonts, the OCR engine): the cached copy at once, refreshed behind it;
//    - the page: if the release kept here is whole, it opens at once, whatever the network does. The next
//      release is fetched behind it, and takes over only when every one of its files has arrived, so the page
//      never waits for a release and never runs a mix of two. With nothing whole kept: the network first, the
//      kept page if that fails or takes longer than 4 seconds.
//    The API (another origin), POSTs and video ranges pass through.
const SCOPE = self.registration.scope;
const SHARE_PATH = new URL('./share-target', SCOPE).pathname;
const STATIC = 'sixu-static-v2';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith('sixu-static-') && name !== STATIC) await caches.delete(name);
  await self.clients.claim();
})()));

async function versioned(request) {
  const cache = await caches.open(STATIC);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok) {
    const { pathname, search } = new URL(request.url);
    // Scripts and styles belong to a release and leave with it (sweep); a picture just replaces its older self.
    if (!CODE.test(pathname)) for (const old of await cache.keys()) { const u = new URL(old.url); if (u.pathname === pathname && u.search && u.search !== search) await cache.delete(old); }
    await cache.put(request, response.clone());
  }
  return response;
}

// ---- Releases --------------------------------------------------------------------------------
const CODE = /\.(js|css)$/;
/** What a page needs to run: its version, and every script and style it names with ?v=. Null for anything that is not our page. */
function releaseOf(html) {
  const version = html.match(/<meta name="sixu-ui-version" content="([\d.]+)"/)?.[1];
  const files = [...new Set([...html.matchAll(/["'](\.\/[\w./-]+\.(?:js|css)\?v=[\d.]+)["']/g)].map(found => new URL(found[1], SCOPE).href))];
  return version && files.length ? { version, files } : null;
}
function older(a, b) {
  const [left, right] = [a, b].map(version => version.split('.').map(Number));
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) if ((left[i] || 0) !== (right[i] || 0)) return (left[i] || 0) < (right[i] || 0);
  return false;
}
const heldUrls = async cache => new Set((await cache.keys()).map(request => request.url));
/** The page kept here, if all its files are here too. */
async function keptRelease(cache) {
  const page = await cache.match(SCOPE);
  const html = page ? await page.clone().text() : '';
  const release = releaseOf(html);
  if (!release) return null;
  const held = await heldUrls(cache);
  return release.files.every(url => held.has(url)) ? { ...release, html, page } : null;
}
/** Scripts and styles of releases that are neither open nor on their way. */
async function sweep(cache, ...releases) {
  const keep = new Set(releases.flatMap(release => release.files));
  for (const request of await cache.keys()) { const url = new URL(request.url); if (CODE.test(url.pathname) && url.searchParams.has('v') && !keep.has(request.url)) await cache.delete(request); }
}
let looking = null;
let lookedAt = 0;
/** Look for a newer release and bring it in behind the open page. A broken download keeps what it got and goes on from there next time. */
function takeNewRelease({ opened = false } = {}) {
  if (looking) return looking;
  if (!opened && Date.now() - lookedAt < 60000) return Promise.resolve(); // the page asks again right after it opened
  lookedAt = Date.now();
  looking = (async () => {
    const cache = await caches.open(STATIC);
    const ask = async () => { const response = await fetch(SCOPE, { cache: 'no-cache' }); return response.ok && response.status === 200 ? response : null; };
    const kept = await keptRelease(cache);
    const page = await ask();
    const html = page ? await page.clone().text() : '';
    const next = releaseOf(html);
    if (!next || (kept && older(next.version, kept.version))) return; // a sign-in wall, an error page, a stale edge
    await sweep(cache, next, ...(kept ? [kept] : []));
    if (kept?.html === html) return;
    const held = await heldUrls(cache);
    const missing = next.files.filter(url => !held.has(url));
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (missing.length) {
        const url = missing.shift();
        const response = await fetch(url, { priority: 'low' });
        if (!response.ok) { missing.length = 0; throw new Error(`${response.status} ${url}`); }
        await cache.put(url, response);
      }
    }));
    // Another release may have landed while these came in: then some of them could be its files under our names.
    const again = await ask();
    if (!again || await again.text() !== html) { for (const url of next.files) if (!kept?.files.includes(url)) await cache.delete(url); return; }
    await cache.put(SCOPE, page);
    if (kept && kept.version !== next.version) for (const client of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) client.postMessage({ type: 'sixu:release-ready', version: next.version });
  })().catch(() => { /* offline or cut short: the kept release stays */ }).finally(() => { looking = null; });
  return looking;
}
self.addEventListener('message', event => { if (event.data?.type === 'sixu:look-for-release') event.waitUntil(takeNewRelease()); });

async function refreshed(event) {
  const cache = await caches.open(STATIC);
  const hit = await cache.match(event.request);
  const update = fetch(event.request).then(response => { if (response.ok && response.status === 200) return cache.put(event.request, response.clone()).then(() => response); return response; });
  if (hit) { event.waitUntil(update.catch(() => {})); return hit; }
  return update;
}
async function page(event) {
  const cache = await caches.open(STATIC);
  const key = new URL(event.request.url); key.search = ''; key.hash = ''; key.pathname = key.pathname.replace(/\/index\.html$/, '/');
  if (key.href === SCOPE) {
    const kept = await keptRelease(cache);
    if (kept) { event.waitUntil(takeNewRelease({ opened: true })); return kept.page; }
  }
  const network = fetch(event.request).then(response => {
    if (response.ok && response.status === 200) event.waitUntil(cache.put(key.href, response.clone()));
    return response;
  });
  network.catch(() => {});
  const late = new Promise(resolve => setTimeout(resolve, 4000)).then(() => cache.match(key.href));
  try {
    return (await Promise.race([network, late])) || await network;
  } catch {
    return (await cache.match(key.href)) || Response.error();
  }
}

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method === 'GET' && url.origin === self.location.origin && url.pathname.startsWith(new URL(SCOPE).pathname)
    && !event.request.headers.has('range') && !/\.(mp4|webm)$/.test(url.pathname) && !url.pathname.endsWith('/sw.js')) {
    if (event.request.mode === 'navigate') event.respondWith(page(event));
    else if (url.searchParams.has('v')) event.respondWith(versioned(event.request));
    else event.respondWith(refreshed(event));
    return;
  }
  if (event.request.method !== 'POST' || url.pathname !== SHARE_PATH) return;
  event.respondWith((async () => {
    const form = await event.request.formData();
    const text = ['title', 'text', 'url'].map(key => form.get(key)).filter(value => typeof value === 'string' && value.trim()).join('\n');
    const files = form.getAll('images').filter(file => file && typeof file !== 'string' && file.type.startsWith('image/')).slice(0, 9);
    await caches.delete('sixu-share');
    const cache = await caches.open('sixu-share');
    await cache.put(new URL('share/meta', SCOPE), new Response(JSON.stringify({ text, count: files.length }), { headers: { 'Content-Type': 'application/json' } }));
    await Promise.all(files.map((file, index) => cache.put(new URL(`share/file-${index}`, SCOPE), new Response(file, { headers: { 'Content-Type': file.type } }))));
    return Response.redirect(new URL('./#/import?shared=1', SCOPE).href, 303);
  })());
});

self.addEventListener('push', event => {
  let data = {};
  if (event.data) {
    try { data = event.data.json(); }
    catch { data = { title: '司序提醒', body: event.data.text() }; }
  }
  const title = String(data.title || '司序提醒').slice(0, 120);
  const options = {
    body: String(data.body || '').slice(0, 300),
    icon: new URL('./assets/icon-192.png', SCOPE).href,
    badge: new URL('./assets/icon-192.png', SCOPE).href,
    tag: String(data.tag || 'sixu-reach'),
    renotify: true,
    data: { url: String(data.url || './#/calendar') },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || './#/calendar', SCOPE).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = windows.find(client => client.url.startsWith(SCOPE));
    if (open) { await open.focus(); return open.navigate ? open.navigate(target) : undefined; }
    return self.clients.openWindow(target);
  })());
});
