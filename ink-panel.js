/**
 * 研墨抽屉（v4.2）。研墨不再是一页，而是每一页都能唤出的智能体：右下角的墨池、手机底栏正中、今日的落笔框、⌘K，唤的都是它。
 * 这里只管开合、位置和焦点；说的话怎么听懂、怎么落笔，仍在 agent.js。
 *
 * 三种样子：宽屏贴在右侧（日历会让出位置，边说边看它落下去）；「展开」铺满工作台，适合读长通知；手机是整屏的一张纸。
 */
const PLACEHOLDERS = {
  calendar: '比如：周四下午三点到四点开组会；也可以整条通知贴进来',
  items: '比如：后天晚上八点前交摄影作业',
  time: '比如：我平时晚上九点到十一点专注',
  council: '比如：这周再接4小时的社团工作，留6小时休息，时间够吗？',
  focus: '比如：下午四点半到五点半想歇会儿',
  '': '说一件事、贴一条通知，或者问问这周还有多少空',
};
export const inkPlaceholder = route => PLACEHOLDERS[route] || PLACEHOLDERS[''];

export function createInkPanel({ doc = document, win = window, onOpen = () => {}, onRail = () => {} } = {}) {
  const $ = id => doc.getElementById(id);
  const root = doc.documentElement;
  const panel = $('inkPanel');
  const box = $('noticeText');
  const matches = query => Boolean(win.matchMedia?.(query)?.matches);
  const covers = () => matches('(max-width: 1099px)'); // 盖住整页的时候，去别的页就该收起来
  let isOpen = false;
  let opener = null;
  let leaving = 0;
  let stacked = false; // 手机上压了一层历史，返回键先收研墨

  const visible = node => { const rect = node?.getBoundingClientRect?.(); return Boolean(rect && rect.width > 0 && rect.bottom > 0 && rect.top < win.innerHeight); };
  /** 此刻看得见的那个入口：墨从它那里漫开，进门时那尾鱼也游向它。 */
  const entry = () => [...doc.querySelectorAll('[data-ink-open]')].find(node => !panel.contains(node) && visible(node)) || null;

  function label() {
    for (const node of doc.querySelectorAll('[data-ink-open]')) node.setAttribute('aria-expanded', String(isOpen));
  }
  function suggest() { box.placeholder = inkPlaceholder(root.dataset.current); }

  function open({ from = null, focus = true } = {}) {
    const start = from || entry();
    win.clearTimeout(leaving);
    panel.classList.remove('is-leaving');
    if (!isOpen) {
      isOpen = true;
      opener = start || doc.activeElement;
      panel.hidden = false;
      const rect = start?.getBoundingClientRect?.();
      const home = panel.getBoundingClientRect();
      const at = rect?.width ? [rect.left + rect.width / 2 - home.left, rect.top + rect.height / 2 - home.top] : [home.width, home.height];
      panel.style.setProperty('--ix', `${Math.round(at[0])}px`);
      panel.style.setProperty('--iy', `${Math.round(at[1])}px`);
      root.classList.add('ink-open');
      root.classList.remove('ink-waiting');
      if (covers() && !stacked) { win.history.pushState({ ink: true }, '', win.location.href); stacked = true; }
      win.dispatchEvent(new win.Event('resize'));
      onOpen();
    }
    suggest();
    label();
    if (focus) box.focus({ preventScroll: true });
  }
  function close({ back = true } = {}) {
    if (!isOpen) return;
    isOpen = false;
    onRail(false);
    const inside = panel.contains(doc.activeElement);
    root.classList.remove('ink-open');
    panel.classList.add('is-leaving');
    leaving = win.setTimeout(() => { panel.hidden = true; panel.classList.remove('is-leaving'); }, 240);
    label();
    if (inside) { doc.activeElement.blur?.(); if (opener?.isConnected && visible(opener)) opener.focus?.({ preventScroll: true }); }
    if (stacked) { stacked = false; if (back && win.history.state?.ink) win.history.back(); }
    win.dispatchEvent(new win.Event('resize'));
  }
  const toggle = from => (isOpen ? close() : open({ from }));
  function widen(on) {
    root.classList.toggle('ink-wide', on);
    const button = $('inkWide');
    button.setAttribute('aria-pressed', String(on));
    button.title = on ? '收窄，贴回右侧' : '展开，铺满工作台';
    onRail(false);
    win.dispatchEvent(new win.Event('resize'));
  }

  doc.addEventListener('click', event => {
    const plain = !event.metaKey && !event.ctrlKey && !event.shiftKey && event.button === 0;
    const button = event.target.closest?.('[data-ink-open]');
    if (button) { toggle(button); return; }
    // 页面里写着 #/import 的链接（待收、试算……）：就地唤出，不必绕一趟地址栏。首页的那一枚仍走进门的动画。
    const link = event.target.closest?.('a[href^="#/import"]');
    if (link && plain && root.dataset.current !== 'home') { event.preventDefault(); open({ from: link }); return; }
    // 盖着整页的时候点了「看日历」一类的链接，要看的东西就在底下。
    if (isOpen && plain && (covers() || root.classList.contains('ink-wide')) && panel.contains(event.target) && event.target.closest('a[href^="#/"]')) close({ back: false });
  });
  $('inkClose').addEventListener('click', () => close());
  $('inkWide').addEventListener('click', () => widen(!root.classList.contains('ink-wide')));
  doc.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'k') {
      if (['home', 'enter'].includes(root.dataset.current) || doc.querySelector('[aria-modal="true"]:not([hidden])')) return;
      event.preventDefault();
      toggle(entry());
    } else if (event.key === 'Escape' && isOpen && !event.defaultPrevented && panel.contains(doc.activeElement)) close();
  });
  win.addEventListener('popstate', () => { if (stacked && !win.history.state?.ink) { stacked = false; close(); } });
  doc.addEventListener('sixu:route', event => {
    if (['home', 'enter'].includes(event.detail)) close({ back: false });
    else if (isOpen && covers()) close({ back: false });
    else if (isOpen && root.classList.contains('ink-wide')) widen(false); // 铺满时点了别的页，是要看那一页
    watchSay();
    suggest();
  });

  // 今日的落笔框就是研墨伸出来的一截：它在眼前时，右下角的墨池先隐去，同一件事不摆两个入口。
  // 今日的壳是第一次走到那一页才画的，所以每次换页都看一眼。
  let watched = null;
  function watchSay() {
    const say = $('todaySay');
    if (!say || say === watched || typeof win.IntersectionObserver !== 'function') return;
    watched = say;
    new win.IntersectionObserver(([seen]) => root.classList.toggle('say-in-view', seen.isIntersecting), { threshold: 0.6 }).observe(say);
  }
  watchSay();

  const key = $('inkKey');
  if (key) key.textContent = /mac|iphone|ipad/i.test(win.navigator.platform || '') ? '⌘K' : 'Ctrl K';
  suggest();
  label();
  return {
    open, close, toggle, entry, isOpen: () => isOpen,
    /** 回话到了而抽屉收着：墨池上亮一点朱砂。 */
    knock() { if (!isOpen) root.classList.add('ink-waiting'); },
  };
}
