/**
 * 诸事（v5）：还要做的事排成一张单子，按日子分段；类别只用来筛，不用来分家。
 * 这里只做分段、筛选条和开头那句话；每张卡片的样子和改动在 agent.js。
 */
const DAY = 86400000; const OFFSET = 8 * 3600000;
const dayOf = ms => Math.floor((ms + OFFSET) / DAY);
const WEEK = ['周四', '周五', '周六', '周日', '周一', '周二', '周三']; // 1970-01-01 是周四
const dateText = day => { const at = new Date(day * DAY); return `${at.getUTCMonth() + 1}月${at.getUTCDate()}日`; };
export const KINDS = [['all', '全部'], ['deadline', '截止'], ['personal', '任务'], ['appointment', '约定'], ['temporary', '考试、讲座']];
/** 一件事什么时候轮到它：截止按截止那天，约定和突发按开始那天。没有就是还缺时间。 */
export const momentOf = item => { const at = Date.parse((item.deadline_at === undefined ? item.start_at : item.deadline_at) || ''); return Number.isFinite(at) ? at : null; };
/** entries: [{ item, kind }]，回 [{ key, name, note, entries }]，空的段不出现。 */
export function groupByDay(entries, now = Date.now()) {
  const today = dayOf(now); const rows = new Map();
  const put = (key, name, note, order, entry) => { if (!rows.has(key)) rows.set(key, { key, name, note, order, entries: [] }); rows.get(key).entries.push(entry); };
  for (const entry of entries) {
    const at = momentOf(entry.item);
    if (at === null) { put('open', '还缺时间', '补上日子，才排得进日历', -1, entry); continue; }
    const day = dayOf(at); const ahead = day - today;
    if (ahead <= 0) put('0', '今天', `${dateText(today)} ${WEEK[today % 7]}`, 0, entry);
    else if (ahead === 1) put('1', '明天', `${dateText(day)} ${WEEK[day % 7]}`, 1, entry);
    else if (ahead < 7) put(String(ahead), WEEK[day % 7], dateText(day), ahead, entry);
    else if (ahead < 31) put('month', '一个月内', '', 8, entry);
    else put('far', '更远', '', 9, entry);
  }
  for (const row of rows.values()) row.entries.sort((a, b) => (momentOf(a.item) ?? 0) - (momentOf(b.item) ?? 0));
  return [...rows.values()].sort((a, b) => a.order - b.order);
}
export function filterMarkup(counts, picked) {
  return KINDS.filter(([key]) => key === 'all' || counts[key] || key === picked).map(([key, name]) => `<button type="button" data-items-kind="${key}" aria-pressed="${key === picked}">${name}<b>${counts[key] || 0}</b></button>`).join('');
}
/** 开头那句话：只说数得出来的。 */
export function leadText(entries, { missed = 0, memo = 0 } = {}, now = Date.now()) {
  const today = dayOf(now); const soon = entries.filter(({ item }) => { const at = momentOf(item); return at !== null && dayOf(at) - today < 7; }).length;
  const bits = [entries.length ? `还有 ${entries.length} 件，七天内 ${soon} 件` : '眼下没有要做的事', missed ? `${missed} 件过了没勾` : '', memo ? `${memo} 件没定日子，在锦囊里` : ''];
  return `${bits.filter(Boolean).join('；')}。`;
}
