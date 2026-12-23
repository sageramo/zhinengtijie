// 四处加上你自己（v5）：今朝；岁时＝日历、诸事、起居；书房＝观澜、伴读、锦囊；青云＝志向、六司；知己（头像）＝名帖、培养方案、复盘、设置。
// 一页一个地址：#/today、#/calendar、#/items、#/time、#/focus、#/study、#/notes、#/goals、#/council、#/agent、#/courses、#/recap、#/settings。#/ 是首页，#/enter 是登录。
// 研墨不是一页而是抽屉（ink-panel.js）：#/import 仍然有效，落在手边这一页上，再把研墨唤出来。
// Old links #/review and #/plan open their unified replacements.
// The current page is html[data-current]; CSS shows only that page, so back/forward and reload all work.
(() => {
  const root = document.documentElement;
  const NAMES = { today: '今朝', calendar: '日历', items: '诸事', time: '起居', focus: '观澜', study: '伴读', notes: '锦囊', goals: '志向', council: '六司', agent: '名帖', courses: '培养方案', recap: '复盘', settings: '设置', enter: '登录' };
  // 每一页归在哪一处；每一处的第一页是它的门口。
  const PLACES = { today: ['today'], year: ['calendar', 'items', 'time'], room: ['focus', 'study', 'notes'], cloud: ['goals', 'council'], me: ['agent', 'courses', 'recap', 'settings'] };
  const placeOf = route => Object.keys(PLACES).find(place => PLACES[place].includes(route)) || '';
  const titles = { home: '司序 Marshal · 知所先后', ...Object.fromEntries(Object.entries(NAMES).map(([route, name]) => [route, `${name} · 司序`])) };
  const aliases = { review: 'items', plan: 'calendar', memo: 'notes', login: 'enter' };
  const routeOf = hash => {
    if (!hash.startsWith('#/')) return hash && root.dataset.current ? root.dataset.current : 'home';
    const raw = hash.slice(2).split('?')[0];
    if (raw === 'import') return 'import';
    const name = aliases[raw] || raw;
    return Object.hasOwn(titles, name) && name ? name : 'home';
  };

  const veil = document.getElementById('routeVeil');
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  let pointer = null;
  let ready = false;
  document.addEventListener('pointerdown', event => { pointer = [event.clientX, event.clientY]; }, true);

  // 墨韵: three ink washes bloom from the click, deep blue, sky blue, then paper white, and the
  // white settles into the workbench. The ragged blot is drawn once on a canvas and used as a mask,
  // so the animation itself is only a transform. Fixed seeds keep every bloom the same.
  let blots = null;
  function blot(seed) {
    const size = 384;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const context = canvas.getContext('2d');
    if (!context) return '';
    let state = seed;
    const random = () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 4294967296; };
    // Rounded lobes, a few mid ripples and a fine fringe: ink bleeding into paper, not a starburst.
    const waves = [
      ...[3, 4, 5, 7].map(k => ({ k, amp: 0.035 + random() * 0.025 })),
      ...[9, 11, 13, 17, 19].map(k => ({ k, amp: 0.008 + random() * 0.008 })),
      ...[29, 37, 43, 53, 61, 71].map(k => ({ k, amp: 0.002 + random() * 0.003 })),
    ].map(wave => ({ ...wave, phase: random() * Math.PI * 2 }));
    const image = context.createImageData(size, size);
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const dx = x / size * 2 - 1;
        const dy = y / size * 2 - 1;
        const radius = Math.hypot(dx, dy);
        const angle = Math.atan2(dy, dx);
        let edge = 0.62;
        for (const wave of waves) edge += wave.amp * Math.sin(wave.k * angle + wave.phase);
        // Feathered, fibrous rim: the outer band thins out like ink soaking into paper.
        const t = (edge - radius) / 0.11;
        const fibre = 0.5 + 0.5 * Math.sin(angle * 151 + radius * 70 + waves[0].phase) * Math.sin(angle * 37 + waves[1].phase);
        const alpha = t >= 1 ? 1 : t <= 0 ? 0 : Math.pow(t, 1.4) * (0.7 + 0.3 * fibre);
        image.data[(y * size + x) * 4 + 3] = Math.round(alpha * 255);
      }
    }
    context.putImageData(image, 0, 0);
    return canvas.toDataURL('image/png');
  }

  // Three uses of the same veil, all on timers rather than animationend so the page switches even if
  // an animation never runs; each run invalidates the timers of the one before it.
  //   playVeil   landing -> workbench: ink blooms from the click, then melts onto the workbench.
  //   playIntro  opening the site: ink blooms from the centre over paper, the mark and name appear,
  //              then it melts onto the landing. Returns a skip function (click, key or wheel).
  //   playRecede workbench -> landing: the veil gathers, then the washes shrink back into the click
  //              in reverse order, white first, deep blue last.
  let run = 0;
  function prepare(at) {
    if (!blots) {
      blots = [blot(7), blot(23), blot(51)];
      veil.querySelectorAll('.ink').forEach((ink, index) => { if (blots[index]) ink.style.setProperty('--blot', `url("${blots[index]}")`); });
    }
    veil.style.setProperty('--x', at ? `${at[0]}px` : '50%');
    veil.style.setProperty('--y', at ? `${at[1]}px` : '50%');
    return ++run;
  }
  const later = (ticket, ms, step) => window.setTimeout(() => { if (ticket === run) step(); }, ms);
  function playVeil(done, at = null) {
    const ticket = prepare(at || pointer);
    veil.className = 'route-veil is-on';
    later(ticket, 700, done);
    later(ticket, 1250, () => { veil.className = 'route-veil is-on is-out'; });
    later(ticket, 1850, () => { veil.className = 'route-veil'; });
  }
  function playIntro(done) {
    const ticket = prepare(null);
    let finished = false;
    const melt = () => {
      if (finished || ticket !== run) return;
      finished = true;
      veil.className = 'route-veil is-on is-intro is-out';
      done();
      later(ticket, 650, () => { veil.className = 'route-veil'; });
    };
    veil.className = 'route-veil is-on is-intro';
    later(ticket, 1900, melt);
    return melt;
  }
  function playRecede(done) {
    const ticket = prepare(pointer);
    veil.className = 'route-veil is-back';
    later(ticket, 270, done);
    later(ticket, 300, () => { veil.className = 'route-veil is-back is-recede'; });
    later(ticket, 1020, () => { veil.className = 'route-veil'; });
  }
  window.SixuVeil = { intro: done => (veil && !calm.matches ? playIntro(done) : (done(), () => {})) };

  const WORKBENCH = Object.keys(NAMES).filter(route => route !== 'enter');

  // A link click fires both hashchange and popstate; the veil already on its way absorbs the second.
  let pending = null;
  // 谁把人送到 #/import 的：快捷指令带着 text，系统分享带着 shared，群里的链接带着 from=link。agent.js 用 takeInk() 取走。
  let caller = null;
  function summon(query = '') {
    const under = WORKBENCH.includes(root.dataset.current) ? root.dataset.current : 'today';
    caller = { query };
    history.replaceState(null, '', `${location.pathname}${location.search}#/${under}`);
    apply(under, { landed: () => document.dispatchEvent(new CustomEvent('sixu:ink')) });
  }
  function arrive(options) { const route = routeOf(location.hash); if (route === 'import') summon(location.hash.split('?')[1]); else apply(route, options); }

  function apply(route, options = {}) {
    if (pending === route) return;
    const landed = options.landed || (() => {});
    const from = root.dataset.current;
    if (ready && veil && !calm.matches && from === 'home' && route !== 'home' && route !== 'enter') { // 登录页自己有落墨的开场
      pending = route;
      const enter = () => { pending = null; show(route, options); };
      // 墨鱼入砚 (koi.js): the painting fades into the page as the fish dives into whichever 研墨 entrance is in sight.
      if (window.SixuKoi?.supported()) window.SixuKoi.cross(enter, landed);
      else playVeil(() => { enter(); landed(); });
      ready = true;
      return;
    } else if (ready && veil && !calm.matches && WORKBENCH.includes(from) && route === 'home') {
      pending = route;
      playRecede(() => { pending = null; show(route, options); });
    } else show(route, options);
    ready = true;
    landed();
  }

  // 日历上，← → 换周（或换月）。别的页面不再用方向键翻页：那会把正在读的人带走。
  document.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key) || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented) return;
    const companion = document.getElementById('companionStage');
    if (companion && !companion.hidden) return;
    const target = event.target;
    if (target instanceof Element && target.closest('input, textarea, select, [contenteditable]')) return;
    if (document.querySelector('[aria-modal="true"]:not([hidden])')) return;
    if (root.dataset.current === 'calendar' && window.SixuCalendarFlip?.step?.(event.key === 'ArrowRight' ? 1 : -1)) event.preventDefault();
  });

  function show(route, { focus = false } = {}) {
    const changed = root.dataset.current !== route;
    root.dataset.current = route;
    const place = placeOf(route);
    if (place) root.dataset.place = place; else delete root.dataset.place;
    document.title = titles[route];
    for (const tab of document.querySelectorAll('[data-tab]')) {
      if (tab.dataset.tab === route) tab.setAttribute('aria-current', 'page'); else tab.removeAttribute('aria-current');
    }
    for (const door of document.querySelectorAll('[data-place]')) {
      if (door === root) continue;
      if (door.dataset.place === place) door.setAttribute('aria-current', PLACES[place].length > 1 ? 'true' : 'page'); else door.removeAttribute('aria-current');
    }
    if (route !== 'calendar') root.classList.remove('cal-mobile-board');
    if (!changed) return;
    window.scrollTo(0, 0);
    if (focus) {
      const heading = document.querySelector(`:is([data-page="${route}"], [data-face="${route}"]) :is(h1, h2)`);
      if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
    }
    document.dispatchEvent(new CustomEvent('sixu:route', { detail: route }));
  }

  window.SixuRouter = {
    go(route) {
      const normalized = aliases[route] || route;
      if (normalized === 'import') { summon(); return; }
      const hashTarget = normalized === 'home' ? '#/' : `#/${normalized}`;
      if (location.hash !== hashTarget) history.pushState(null, '', hashTarget);
      apply(normalized, { focus: true });
    },
    current: () => root.dataset.current,
    placeOf, pagesOf: place => PLACES[place] || [],
    /** 研墨被地址唤出时，取走来人带的话；取过就没有了。 */
    takeInk() { const held = caller; caller = null; return held; },
  };
  window.addEventListener('hashchange', () => arrive({ focus: true }));
  window.addEventListener('popstate', () => arrive({ focus: true }));
  arrive({});
})();
