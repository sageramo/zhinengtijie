/**
 * 日历写在哪张纸上（v4.3）。
 *
 * 画不再藏在格子底下：整页就是一张信笺，画在右侧和下沿，格子是半透明的，字落在纸上。
 * 「花信」随你正在看的那一周换季：立春起柳燕，立夏起荷，立秋起芦雁，立冬起红梅。翻到四月就是四月的纸。
 */
import { sunLongitude } from './almanac.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
export const SEASONS = { spring: '柳燕', summer: '荷', autumn: '芦雁', winter: '红梅' };
/** 四季按四立分，不按月份：太阳黄经 315° 是立春。 */
export const seasonOf = ms => Object.keys(SEASONS)[Math.floor(((sunLongitude(ms) - 315 + 360) % 360) / 90)];
export const PAPERS = [['season', '花信'], ['bamboo', '竹影'], ['hills', '远山'], ['green', '青绿'], ['clean', '素笺'], ['custom', '自选']];
export const PAPER_KEY = 'sixu.paper.v2';
const KINDS = new Set(PAPERS.map(([key]) => key));
export const DEPTH = { min: 0.2, max: 1, start: 0.6 };

/** 上一版的底纹被格子盖住，看不见，所以旧的选择不算数；只有自己传过图片的照旧用那张。 */
export function readPaper(storage, { phone = false, photo = '' } = {}) {
  try {
    const saved = JSON.parse(storage?.getItem(PAPER_KEY) || 'null');
    if (saved && KINDS.has(saved.paper) && (saved.paper !== 'custom' || photo)) return { paper: saved.paper, depth: Math.min(DEPTH.max, Math.max(DEPTH.min, Number(saved.depth) || DEPTH.start)) };
    if (storage?.getItem('sixu.cal-bg.v1') === 'custom' && photo) return { paper: 'custom', depth: 0.5 };
  } catch { /* 读不出来就用默认的纸 */ }
  return { paper: phone ? 'clean' : 'season', depth: DEPTH.start };
}
export function writePaper(storage, { paper, depth }) { try { storage?.setItem(PAPER_KEY, JSON.stringify({ paper, depth })); return true; } catch { return false; } }
/** 真正铺上去的那一张：花信按日子换成当季的。 */
export const sheetOf = (paper, at) => (paper === 'season' ? seasonOf(at) : paper);

export function paperMenuMarkup({ paper, photo = '', depth = DEPTH.start, at }) {
  const season = seasonOf(at);
  const cards = PAPERS.map(([key, name]) => {
    const on = paper === key; const note = key === 'season' ? `随季节换 · 这周是${SEASONS[season]}` : key === 'custom' ? (photo ? '你的图片' : '传一张图片') : '';
    return `<button type="button" role="radio" aria-checked="${on}" class="pp-card" data-cal-bg-pick="${key}"><i class="pp-sheet" data-sheet="${sheetOf(key, at)}"${key === 'custom' && photo ? ` style="background-image:url('${esc(photo)}')"` : ''} aria-hidden="true">${key === 'custom' && !photo ? '＋' : ''}</i><b>${name}</b>${note ? `<small>${note}</small>` : ''}</button>`;
  }).join('');
  return `<div class="pp" role="group" aria-label="日历写在哪张纸上"><div class="pp-cards" role="radiogroup" aria-label="纸">${cards}</div>
    <div class="pp-foot"><label class="pp-depth"${paper === 'clean' ? ' hidden' : ''}><span>浓淡</span><input type="range" min="${DEPTH.min}" max="${DEPTH.max}" step="0.05" value="${depth}" data-cal-bg-depth aria-label="画的浓淡"></label>${paper === 'custom' ? '<button type="button" data-cal-bg-upload>换一张图片</button>' : ''}</div></div>`;
}
