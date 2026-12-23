// One page per function, addressed by hash. 日常：#/today 今朝、#/calendar 岁时、#/notes 锦囊、#/study 伴读；安排：#/items 诸事、#/time 起居；
// 取舍：#/council 六司、#/goals 青云；回看：#/focus 观澜、#/agent 知己（从它翻开 #/courses 培养方案）。#/ 是首页，#/enter 是登录。
// 研墨不是一页而是抽屉（ink-panel.js）：#/import 仍然有效，落在手边这一页上，再把研墨唤出来。
// Old links #/review and #/plan open their unified replacements.
// The current page is html[data-current]; CSS shows only that page, so back/forward and reload all work.
(() => {
  const root = document.documentElement;
  const NAMES = { today: '今朝', calendar: '岁时', notes: '锦囊', study: '伴读', items: '诸事', time: '起居', council: '六司', goals: '青云', focus: '观澜', agent: '知己', courses: '培养方案', enter: '登录' };
  // 培养方案是从知己翻开的一页，导航里仍算在知己名下。
  const UNDER = { courses: 'agent' };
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

  // 起居 → 日历 is the one step that reads as the next page of a book, so only these two turn; every other page just appears.
  const TURNING = ['time', 'calendar'];
  const WORKBENCH = Object.keys(NAMES).filter(route => route !== 'enter');

  // A link click fires both hashchange and popstate; the veil already on its way absorbs the second.
  let pending = null;
  let turn = 0;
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
    } else if (ready && !calm.matches && from !== route && TURNING.includes(from) && TURNING.includes(route) && document.startViewTransition) {
      // 下一页: the page leaves to the left and the next comes in from the right; 上一页 mirrors it.
      // Only the latest turn may clear the direction, so a quick second turn keeps its own.
      const ticket = ++turn;
      root.dataset.dir = TURNING.indexOf(route) > TURNING.indexOf(from) ? 'next' : 'prev';
      const transition = document.startViewTransition(() => show(route, options));
      transition.ready.catch(() => { /* a skipped transition (a newer route won) is not an error */ });
      transition.finished.finally(() => { if (ticket === turn) delete root.dataset.dir; });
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
    document.title = titles[route];
    for (const tab of document.querySelectorAll('[data-tab]')) {
      // On phones the tab strip scrolls sideways; bring the current tab into it.
      if (tab.dataset.tab === (UNDER[route] || route)) { tab.setAttribute('aria-current', 'page'); const strip = tab.closest('nav'); if (strip) strip.scrollLeft = Math.max(0, tab.offsetLeft - (strip.clientWidth - tab.offsetWidth) / 2); }
      else tab.removeAttribute('aria-current');
    }
    if (route !== 'calendar') root.classList.remove('cal-mobile-board');
    if (!changed) return;
    window.scrollTo(0, 0);
    if (focus) {
      const heading = document.querySelector(`[data-page="${route}"] h1, [data-page="${route}"] h2`);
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
    /** 研墨被地址唤出时，取走来人带的话；取过就没有了。 */
    takeInk() { const held = caller; caller = null; return held; },
  };
  window.addEventListener('hashchange', () => arrive({ focus: true }));
  window.addEventListener('popstate', () => arrive({ focus: true }));
  arrive({});
})();
