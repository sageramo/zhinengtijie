/**
 * 考试（v4.3）：从清单里认出哪些是考试，叫得出科目，数得清还有几天。
 * 学校同步来的写作「考试 · 高等数学」，自己记的多半是「概率论期末考试」「下午考英语六级」，两种都认。
 * 复习、报名、查成绩这些沾边的事不算考试。纯函数。
 */
import { DAY, dayStart } from './life-core.js';
import { isPinned } from './day-plan.js';

const EXAM = /考试|期末考|期中考|测验|补考|缓考|笔试|口试|机考|上机考|四六级|[四六]级|统考|会考|^考(?![虑勤察研古核评量])/;
const AROUND = /复习|备考|报名|缴费|安排|通知|成绩|出分|总结|资料|准考证|打印|准备|查|讨论|提醒|监考/;
export const isExam = title => { const text = String(title || '').trim(); return EXAM.test(text) && !AROUND.test(text); };
/** 只剩科目：题签和倒计时里地方小，不必每条都写一遍“考试”。 */
export function examName(title) {
  const text = String(title || '').trim();
  const bare = text.replace(/^考试\s*[·:：\-—]\s*/, '').replace(/[《》]/g, '').replace(/(?:的)?(?:课程)?(?:期[末中])?(?:考试|测验|笔试|口试|机考|上机考|考)$/, '').replace(/^考(?=.)/, '').trim();
  return bare || text;
}
/** 今天还没考完的，加上往后 days 天里的，按时间排。daysLeft 数的是隔几个半夜，不是几个二十四小时。 */
export function examsAhead(snapshot, now, days = 45) {
  const today = dayStart(now); const until = today + (days + 1) * DAY;
  const events = (snapshot?.events || []).filter(event => event.status === 'active' && event.start_at).map(event => ({ id: event.id, title: event.title, location: event.location, start: Date.parse(event.start_at), end: Date.parse(event.end_at || event.start_at) }));
  const pinned = (snapshot?.tasks || []).filter(task => task.status === 'active' && isPinned(task)).map(task => ({ id: task.id, title: task.title, location: task.location, start: Date.parse(task.earliest_start_at), end: Date.parse(task.deadline_at) }));
  return [...events, ...pinned].filter(item => isExam(item.title) && item.start >= today && item.start < until)
    .map(item => ({ ...item, name: examName(item.title), location: item.location || '', daysLeft: Math.round((dayStart(item.start) - today) / DAY), over: item.end <= now, on: item.start <= now && item.end > now }))
    .sort((a, b) => a.start - b.start || a.name.localeCompare(b.name));
}
