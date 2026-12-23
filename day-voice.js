/**
 * 今日的那句话（v4.3）：看今天到底是什么日子，挑最要紧的一件来说。
 * 只说清单、日历、天气和睡眠记录里真有的事；没有特别的事就不说，页面照旧显示那行安排。纯函数，不联网。
 */
import { HOUR, MINUTE, beijingClock, beijingHour, dayStart } from './life-core.js';

const list = exams => [...new Set(exams.map(exam => exam.name))].join('、');
const at = exam => `${beijingClock(exam.start)}${exam.location ? `，${exam.location}` : ''}`;
/** 返回 { seal, text, more }；没什么可说的返回 null。先后就是轻重。 */
export function dayVoice({ now, exams = [], days = [], name = '', items = [], done = 0, holiday = null, festival = '', term = null, weather = null, sleptMinutes = null }) {
  const hour = beijingHour(now);
  const today = exams.filter(exam => exam.daysLeft === 0); const left = today.filter(exam => !exam.over); const later = exams.filter(exam => exam.daysLeft > 0);
  const on = left.find(exam => exam.on);
  if (on) return { seal: '考', text: '沉住气，慢慢写', more: `${on.name}考到 ${beijingClock(on.end)}` };
  if (left.length) {
    const next = left[0]; const gap = Math.round((next.start - now) / MINUTE);
    if (today.length > left.length) return { seal: '考', text: '考完的先放下，下一场顺利', more: `${next.name}，${at(next)}` };
    return { seal: '考', text: '祝考试顺利', more: `${next.name}，${at(next)}${gap <= 90 ? `，还有 ${gap} 分钟，证件和笔带好` : left.length > 1 ? `；今天共 ${left.length} 场` : ''}` };
  }
  if (today.length) return later.length
    ? { seal: '考', text: `${list(today)}考完了，歇一会儿`, more: `下一场${later[0].name}，还有 ${later[0].daysLeft} 天` }
    : { seal: '毕', text: '考完了，辛苦了', more: '往后四十五天里没有别的考试' };
  const tomorrow = later.filter(exam => exam.daysLeft === 1);
  if (tomorrow.length) return { seal: '考', text: hour >= 21 ? '书合上，早点睡' : '明天考试，今天只过重点', more: `${list(tomorrow)}，明天 ${at(tomorrow[0])}` };
  const marked = days.filter(day => day.left === 0);
  if (marked.some(day => day.self)) return { seal: '寿', text: `${name ? `${name}，` : ''}生日快乐`, more: '今天的事不急，先吃顿好的' };
  if (marked.length) return { seal: '记', text: marked[0].person ? `今天是${marked[0].title}，记得联系` : `今天是${marked[0].title}`, more: marked.length > 1 ? `还有${marked.slice(1).map(day => day.title).join('、')}` : marked[0].years > 0 ? `第 ${marked[0].years} 年` : '' };
  const due = items.filter(item => item.type === 'deadline' && item.start > now).sort((a, b) => a.start - b.start)[0];
  if (due && due.start - now <= 6 * HOUR) return { seal: '急', text: '先把这件交了', more: `${due.title}，${beijingClock(due.start)} 截止` };
  if (festival) return { seal: '节', text: festival === '除夕' ? '除夕，今晚守岁' : `${festival}快乐`, more: holiday?.off === 'rest' ? holiday.about : '' };
  if (holiday?.off === 'work') return { seal: '班', text: '今天调休，要上课上班', more: holiday.about };
  if (holiday?.off === 'rest') return { seal: '休', text: '放假，慢慢来', more: holiday.about };
  if (sleptMinutes !== null && sleptMinutes < 330 && hour >= 5 && hour < 18) return { seal: '歇', text: '昨晚睡得少，今天少排一点', more: `记下的是 ${Math.floor(sleptMinutes / 60)} 小时 ${Math.round(sleptMinutes % 60)} 分` };
  if (term?.isToday) return { seal: '令', text: term.line.replace(/。$/, ''), more: '' };
  if (later[0]?.daysLeft <= 3) return { seal: '考', text: `离${later[0].name}还有 ${later[0].daysLeft} 天`, more: '有空的时段先给它' };
  if (days[0]?.left > 0 && days[0].left <= 3) return { seal: '记', text: `离${days[0].title}还有 ${days[0].left} 天`, more: '' };
  if (weather?.snow) return { seal: '雪', text: '外面在下雪，路上慢些', more: '' };
  if (weather?.rain) return { seal: '雨', text: '外面有雨，出门带伞', more: '' };
  if (done >= 5) return { seal: '成', text: `今天已经做完 ${done} 件`, more: '' };
  const first = items.filter(item => item.type !== 'deadline' && item.end > now).sort((a, b) => a.start - b.start)[0];
  if (first && hour < 8.5 && first.start - dayStart(now) <= 8.5 * HOUR) return { seal: '早', text: '早上有事，早饭别省', more: `${first.title}，${beijingClock(first.start)}` };
  return null;
}
