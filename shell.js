/**
 * 外壳（v5）：顶上一行常驻的导航，四处加一个你；手机上是底栏加本处的小页。页面归在哪一处写在 router.js。
 * 这里只管三件事：往下滚时给顶栏垫上纸、回到一处时回到上次看的那一页、头像和同步的那一点。
 */
import { avatarMarkup } from './card.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
export function syncTone(status = '') {
  const text = String(status);
  if (/过期|失败|不可达|冲突|离线/.test(text)) return 'warn';
  if (/稍后|待同步|同步中/.test(text)) return 'pending';
  return 'ok';
}
/** 右上角的你：头像（没放就是名字的印）、名字、同步好没好；没登录时旁边多一个「登录」。 */
export function faceMarkup({ card = {}, auth = null, syncStatus = '' } = {}) {
  const name = card.name || auth?.user?.display_name || '';
  const tone = auth?.user ? syncTone(syncStatus) : 'off';
  const said = auth?.user ? syncStatus || '云端已连接' : '只存在这台设备上';
  return `<a class="top-face is-${tone}" href="#/agent" data-place="me" title="${esc(said)}"><span class="top-face-pic">${avatarMarkup(card, name)}<i aria-hidden="true"></i></span><span class="top-face-name">${esc(name || '知己')}</span><span class="sr-only">，${esc(said)}</span><b class="tab-count" id="agentInboxCount"></b></a>
    <div class="top-menu is-right" aria-label="知己"><a href="#/agent">名帖<small>你是谁，习惯和作息</small></a><a href="#/courses">培养方案<small>过了几门，还缺什么</small></a><a href="#/recap">复盘<small>消息，估得准不准</small></a><a href="#/settings">设置<small>账号、提醒、备份</small></a></div>
    ${auth?.user ? '' : '<button type="button" class="top-login" data-sice-open-auth>登录</button>'}`;
}

export function createShell({ doc = document, win = window } = {}) {
  const root = doc.documentElement; const router = win.SixuRouter; const last = {};
  const settle = () => root.classList.toggle('is-scrolled', win.scrollY > 12);
  win.addEventListener('scroll', settle, { passive: true });
  const arrive = route => { const place = router?.placeOf(route); if (place) last[place] = route; settle(); };
  doc.addEventListener('sixu:route', event => arrive(event.detail));
  arrive(root.dataset.current);
  // 点一处的名字：从别处来，回到上次看的那一页；已经在这一处，回到它的第一页。
  doc.addEventListener('click', event => {
    const door = event.target.closest?.('.top-main [data-place], .dock [data-place]');
    if (!door || event.metaKey || event.ctrlKey || event.shiftKey) return;
    const place = door.dataset.place; const [first] = router.pagesOf(place);
    const to = root.dataset.place === place ? first : last[place] || first;
    event.preventDefault();
    if (to === root.dataset.current) win.scrollTo({ top: 0, behavior: 'smooth' }); else router.go(to);
    door.blur?.();
  });
  // 点过以后，那张小纸片先收起来，等鼠标离开再来才重新打开。
  doc.addEventListener('click', event => { const item = event.target.closest?.('.top-item'); if (!item) return; item.classList.add('is-spent'); doc.activeElement?.blur?.(); item.addEventListener('pointerleave', () => item.classList.remove('is-spent'), { once: true }); });
  return { settle };
}
