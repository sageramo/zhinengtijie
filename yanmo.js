/**
 * 研墨的样子（v5）：一只由墨化成的小龙灵。画在 assets/yanmo/poses.webp，八个姿态一张图。
 * 这里只管它此刻是什么神情：听、想、写、高兴、带路、打盹。神情写在 html[data-ym]，页面上每一处的它一起变。
 * 谁想让它动，就发一个 sixu:mood 事件：detail 为 [神情, 毫秒]；毫秒为 0 表示一直到下一次改变。
 */
export const MOODS = ['idle', 'listen', 'think', 'write', 'joy', 'sleep', 'lead'];
const POOL = '<svg class="ink-pool" viewBox="0 0 40 40" aria-hidden="true"><path class="ink-pool-stain" d="M20 2.6c5.6.4 9.3 2 12.6 5.5 3.3 3.6 5 7.5 4.7 12.3-.3 5.2-2 9.1-5.6 12.4-3.5 3.1-7.3 4.8-12 4.6-5.2-.2-9-1.9-12.2-5.5C4.3 28.3 2.7 24.6 2.8 19.8c.1-5 1.9-8.8 5.3-12C11.5 4.4 15.2 2.3 20 2.6z"/></svg>';
/** 坐在墨池里的半身：入口都是这一枚。index.html 里右下角、抽屉抬头、手机底栏写的是同一段。 */
export const seatMarkup = `<span class="ym-seat" aria-hidden="true">${POOL}<span class="ym-cut"><i class="ym"></i></span></span>`;
/** 深夜它也犯困：十一点半到清早六点，没人说话就打盹。 */
export const drowsy = ms => { const hour = ((ms + 8 * 3600000) % 86400000) / 3600000; return hour >= 23.5 || hour < 6; };

export function createYanmo({ doc = document, win = window, clock = Date.now } = {}) {
  const root = doc.documentElement; const box = doc.getElementById('noticeText');
  let timer = 0; let held = false; // held：正忙着（在想），别的小动作不打断它
  const show = mood => { if (mood === 'idle') delete root.dataset.ym; else root.dataset.ym = mood; };
  const rest = () => { held = false; show(box && doc.activeElement === box && box.value.trim() ? 'listen' : drowsy(clock()) && !root.classList.contains('ink-open') ? 'sleep' : 'idle'); };
  function set(mood, ms = 0) {
    if (!MOODS.includes(mood)) return;
    win.clearTimeout(timer); held = mood === 'think';
    if (mood === 'idle') { rest(); return; }
    show(mood); if (ms) timer = win.setTimeout(rest, ms);
  }
  doc.addEventListener('sixu:mood', event => { const [mood, ms = 0] = [].concat(event.detail); set(mood, ms); });
  const settle = () => { if (!held && !['joy', 'write', 'lead'].includes(root.dataset.ym)) rest(); };
  for (const kind of ['input', 'focus', 'blur']) box?.addEventListener(kind, settle);
  doc.addEventListener('visibilitychange', settle);
  doc.addEventListener('sixu:route', settle);
  win.setInterval(settle, 5 * 60000);
  rest();
  return { set, rest };
}
