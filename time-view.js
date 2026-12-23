/**
 * 起居（v5）：先看一周的样子，再改它。每天一列，亮的是起居范围，墨块是每周固定的事，边上一道是清醒与易倦的时段。只产出 HTML。
 */
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const minutes = clock => { const [hour, minute] = String(clock).split(':').map(Number); return hour * 60 + minute; };
const DAYS = ['一', '二', '三', '四', '五', '六', '日'];
const TONES = 6;
/** 同名的课同一个颜色，按第一次出现的次序轮着取，换一次刷新不会变。 */
export function toneOf(titles) { const seen = new Map(); return title => { if (!seen.has(title)) seen.set(title, titles.indexOf(title) % TONES); return seen.get(title); }; }
/** 同一天里撞在一起的（单双周、分段上的课）并排放。 */
export function lanes(list) {
  const rows = [...list].sort((a, b) => a.from - b.from || b.to - a.to); let group = []; let edge = -1; const out = [];
  const close = () => { const ends = []; for (const item of group) { let lane = ends.findIndex(end => end <= item.from); if (lane < 0) { lane = ends.length; ends.push(0); } ends[lane] = item.to; item.lane = lane; } for (const item of group) out.push({ ...item, of: ends.length }); group = []; };
  for (const item of rows) { if (item.from >= edge && group.length) close(); if (!group.length) edge = item.to; edge = Math.max(edge, item.to); group.push({ ...item }); }
  if (group.length) close();
  return out;
}
export function weekSheetMarkup({ routines = [], windows = null, focusWindows = [], lowWindows = [], today = 0, nowMinutes = null } = {}) {
  const starts = [...routines.map(item => minutes(item.start)), ...(windows || []).filter(Boolean).map(item => minutes(item.start))];
  const from = Math.max(0, Math.floor(Math.min(8 * 60, ...starts) / 60) * 60); const to = 24 * 60; const span = to - from;
  const y = value => `${((value - from) / span * 100).toFixed(2)}%`; const h = (a, b) => `${((b - a) / span * 100).toFixed(2)}%`;
  const tone = toneOf([...new Set(routines.map(item => item.title))]);
  const clip = (a, b) => [Math.max(from, a), Math.min(to, b)];
  const columns = DAYS.map((name, index) => {
    const day = index + 1; const awake = windows?.[index];
    const bands = (list, cls, word) => list.filter(item => item.weekdays.includes(day)).map(item => { const [a, b] = clip(minutes(item.start), minutes(item.end)); return b > a ? `<i class="${cls}" style="top:${y(a)};height:${h(a, b)}" title="${word} ${esc(item.start)}–${esc(item.end)}"></i>` : ''; }).join('');
    const own = lanes(routines.filter(item => item.weekdays.includes(day)).map(item => ({ item, from: minutes(item.start), to: minutes(item.end) })).filter(entry => entry.to > entry.from));
    const blocks = own.map(({ item, from: a, to: b, lane, of }) => `<button type="button" class="ws-block is-${tone(item.title)}${b - a < 60 ? ' is-short' : ''}" data-week-routine="${esc(item.id)}" style="top:${y(a)};height:${h(a, b)};--lane:${lane};--of:${of}" title="${esc(`${item.title} ${item.start}–${item.end}${item.location ? ` · ${item.location}` : ''}${item.week_interval === 2 ? '（隔周）' : ''}`)}"><b>${esc(item.title)}</b><span>${esc(item.start)}${item.location ? ` ${esc(item.location)}` : ''}</span></button>`).join('');
    const now = day === today && nowMinutes !== null && nowMinutes >= from ? `<u style="top:${y(nowMinutes)}"></u>` : '';
    return `<li class="${day === today ? 'is-today' : ''}"><strong>${name}</strong><div class="ws-day" role="group" aria-label="周${name}${awake ? `，起居 ${esc(awake.start)} 到 ${esc(awake.end)}` : ''}，${own.length} 处固定">${awake ? `<i class="ws-awake" style="top:${y(minutes(awake.start))};height:${h(minutes(awake.start), minutes(awake.end))}"></i>` : ''}${bands(lowWindows, 'ws-low', '易倦')}${bands(focusWindows, 'ws-focus', '清醒')}${blocks}${now}</div></li>`;
  }).join('');
  const hours = []; for (let hour = Math.ceil(from / 60 / 2) * 2; hour <= 22; hour += 2) hours.push(`<span style="top:${y(hour * 60)}">${hour}</span>`);
  return `<section class="week-sheet" aria-label="一周的样子"><div class="ws-hours" aria-hidden="true">${hours.join('')}</div><ol>${columns}</ol>${routines.length ? '' : '<div class="ws-empty"><p>课表还空着</p><button type="button" class="primary-button" data-week-import>导入课表</button></div>'}</section>
    <p class="ws-key" aria-hidden="true"><span class="is-awake">起居范围</span><span class="is-block">每周固定</span>${focusWindows.length ? '<span class="is-focus">清醒</span>' : ''}${lowWindows.length ? '<span class="is-low">易倦</span>' : ''}</p>`;
}
export function leadText({ routines = [], windows = null } = {}) {
  const hours = routines.reduce((sum, item) => sum + (minutes(item.end) - minutes(item.start)) * item.weekdays.length / (item.week_interval === 2 ? 2 : 1), 0) / 60;
  const said = [routines.length ? `每周有 ${Number(hours.toFixed(1))} 小时已经定下` : '还没有课表，导入以后这里就有样子了', windows ? '' : '作息还没定，定了才算得出哪些时间空着'].filter(Boolean);
  return `${said.join('；')}。`;
}
