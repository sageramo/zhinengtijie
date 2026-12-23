/**
 * 名帖（v4.4）：头像、昵称、个签、生日。存在 xieyi.card 里随云端走，两台设备看到同一张。
 * 头像在浏览器里裁成小方图再存，原图不上传、不留底。纯函数与 HTML 片段；裁图那一个函数要用到画布。
 */
import { beijingDay } from './life-core.js';
import { lunarDate } from './almanac.js';
import { whenOf } from './days.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const AVATAR = /^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/;
export const AVATAR_LIMIT = 48000; // 字符数，约 36 KB
const text = (value, max) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');
export const emptyCard = () => ({ name: '', motto: '', birthday: '', lunar: false, place: '', avatar: '' });
export function normalizeCard(raw) {
  const card = emptyCard(); if (!raw || typeof raw !== 'object') return card;
  const born = text(raw.birthday, 10); const ms = /^\d{4}-\d{2}-\d{2}$/.test(born) ? Date.parse(`${born}T00:00:00+08:00`) : NaN;
  return { name: text(raw.name, 20), motto: text(raw.motto, 60), birthday: Number.isFinite(ms) && beijingDay(ms) === born ? born : '', lunar: Boolean(raw.lunar), place: text(raw.place, 40), avatar: typeof raw.avatar === 'string' && raw.avatar.length <= AVATAR_LIMIT && AVATAR.test(raw.avatar) ? raw.avatar : '' };
}
export const hasCard = card => Boolean(card && (card.name || card.motto || card.birthday || card.place || card.avatar));

/** 没放头像时，用名字的最后一个字刻一方印。 */
export const sealOf = name => [...String(name || '').replace(/[^\p{L}\p{N}]/gu, '')].at(-1)?.toUpperCase() || '我';
const face = (card, name, cls = '') => (card.avatar ? `<img class="${cls}" src="${card.avatar}" alt="" width="112" height="112">` : `<i class="${cls}" aria-hidden="true">${esc(sealOf(name))}</i>`);
export const avatarMarkup = face;

export function birthdayText(card, now = Date.now()) {
  if (!card.birthday) return '';
  const ms = Date.parse(`${card.birthday}T00:00:00+08:00`); const { left } = whenOf({ date: card.birthday, repeat: 'year', lunar: card.lunar }, now);
  const said = card.lunar ? `农历${lunarDate(ms)}` : `${Number(card.birthday.slice(5, 7))}月${Number(card.birthday.slice(8))}日`;
  return `${said}生日${left === 0 ? '，就是今天' : `，还有 ${left} 天`}`;
}
/** 知己顶上的名帖。没填的不占位置，只在一处提一句可以填。 */
export function cardMarkup({ card, profile = {}, account = '', editing = false, draft = null, busy = false, error = '', now = Date.now() }) {
  const shown = editing && draft ? draft : card; const name = shown.name || account || '';
  const lines = [birthdayText(card, now), card.place, ...[profile.major, profile.grade].filter(Boolean)].filter(Boolean);
  const goals = profile.primary_goals || [];
  if (editing) return `<form class="nc is-editing" data-card-form aria-label="改名帖">
      <div class="nc-face"><button type="button" data-card-pick aria-label="${shown.avatar ? '换头像' : '放一张头像'}">${face(shown, name)}<span>${busy ? '正在裁…' : shown.avatar ? '换一张' : '放头像'}</span></button><input type="file" accept="image/*" data-card-file hidden>${shown.avatar ? '<button type="button" class="text-button" data-card-noface>不用头像</button>' : ''}</div>
      <div class="nc-fields">
        <label>昵称<input name="name" type="text" maxlength="20" autocomplete="off" value="${esc(shown.name)}" placeholder="${esc(account || '想让它怎么称呼你')}"></label>
        <label class="is-wide">个签<input name="motto" type="text" maxlength="60" autocomplete="off" value="${esc(shown.motto)}" placeholder="一句话，写给自己看"></label>
        <label>生日<input name="birthday" type="date" min="1920-01-01" max="${beijingDay(now)}" value="${esc(shown.birthday)}"></label>
        <label class="nc-tick"><input name="lunar" type="checkbox"${shown.lunar ? ' checked' : ''}>按农历过</label>
        <label class="is-wide">在哪儿<input name="place" type="text" maxlength="40" autocomplete="off" value="${esc(shown.place)}" placeholder="学校、院系或城市，可以不填"></label>
        ${error ? `<p class="nc-error" role="alert">${esc(error)}</p>` : ''}
        <div class="nc-foot"><button type="submit" class="primary-button">收好</button><button type="button" class="text-button" data-card-cancel>算了</button></div>
      </div></form>`;
  return `<div class="nc"><button type="button" class="nc-face" data-card-edit aria-label="改名帖">${face(card, name)}</button>
    <div class="nc-text"><h2 id="aboutTitle">${name ? esc(name) : '还没写名字'}</h2>${card.motto ? `<p class="nc-motto">${esc(card.motto)}</p>` : ''}${lines.length ? `<p class="nc-line">${lines.map(line => `<span>${esc(line)}</span>`).join('')}</p>` : ''}${goals.length ? `<p class="nc-line"><span>在做：${goals.map(esc).join('、')}</span></p>` : ''}</div>
    <button type="button" class="nc-edit" data-card-edit>${hasCard(card) ? '改名帖' : '写名帖'}</button></div>`;
}

/** 取中间最大的正方形，缩到 224，压到放得进云端那一格为止。 */
export async function shrinkAvatar(file, doc = document) {
  if (!/^image\//.test(file?.type || '')) throw new Error('要选一张图片。');
  const url = URL.createObjectURL(file);
  try {
    const image = new Image(); image.src = url;
    await image.decode().catch(() => { throw new Error('这张图浏览器读不了，换成 JPG 或 PNG 再试。'); });
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    for (const [size, quality] of [[224, 0.86], [224, 0.7], [176, 0.72], [128, 0.7]]) {
      const canvas = doc.createElement('canvas'); canvas.width = size; canvas.height = size; const pen = canvas.getContext('2d');
      pen.fillStyle = '#f5efe2'; pen.fillRect(0, 0, size, size); pen.imageSmoothingQuality = 'high';
      pen.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, size, size);
      const out = canvas.toDataURL('image/jpeg', quality);
      if (out.length <= AVATAR_LIMIT) return out;
    }
    throw new Error('这张图压不小，换一张试试。');
  } finally { URL.revokeObjectURL(url); }
}
