/**
 * 研墨当主管的那一半（v5）：给模型看的“案头”、它调出来的卡片、带路的按钮、请用户点头的小差事。只产出数据和 HTML。
 *
 * 分界在这里：desk 是会发出去的，只有所在页面、目标标题和几个有没有；睡眠、花销、心情、亲友、培养方案不在里面。
 * 模型只说“看睡眠”，卡片里的数字由 cardMarkup 用本机数据填，不经过服务器。
 */
import { DAY, beijingClock, beijingDay, dayStart, minutesText, moneyText } from './life-core.js';
import { nights } from './life-state.js';
import { esc, weekdayText } from './today-view.js';
import { dayItems, deadlinesAhead } from './day-plan.js';
import { leftText } from './days.js';
import { RANGES, progressOf, sortGoals } from './peaks.js';

export const PLACES = {
  today: '今朝', calendar: '日历', items: '诸事', time: '起居', focus: '观澜', study: '伴读',
  notes: '锦囊', goals: '志向', council: '六司', courses: '培养方案', agent: '名帖', recap: '复盘', settings: '设置',
};
const ALSO = { 岁时: 'calendar', 日程: 'calendar', 清单: 'items', 待办: 'items', 课表: 'time', 作息: 'time', 自习: 'study', 笔记: 'notes', 随手记: 'notes', 青云: 'goals', 目标: 'goals', 书房: 'focus', 方案: 'courses', 知己: 'agent', 周报: 'recap', 消息: 'recap', 提醒: 'settings', 备份: 'settings', 账号: 'settings', 首页: 'today', 今天: 'today' };
const NAMED = { ...Object.fromEntries(Object.entries(PLACES).map(([route, name]) => [name, route])), ...ALSO };
/** 「去观澜」「打开课表」：一听就懂的带路，不必问模型。 */
export function directTo(text) {
  const found = String(text).trim().match(/^(?:请|麻烦)?(?:带我去|带我到|带我看看?|打开|进入|跳到|回到|去|到)\s*(?:一下)?\s*([^\s，。,.!！?？]{2,5}?)(?:那?一?页|页面|里)?(?:看看|吧|一下)?[。.!！]?$/);
  return found && NAMED[found[1]] ? NAMED[found[1]] : '';
}
const NOTICE = /^(?:提醒我|帮我记|记得|别忘了|待办)|【|各位同学|通知[:：]/;
/** 是在问，不是在记：问句、「看看……」「……怎么弄」。这样的话一个字也不写进清单。 */
export const isAsking = text => {
  const line = String(text).trim();
  if (!line || line.length > 400 || NOTICE.test(line)) return false;
  return /[？?]\s*$/.test(line) || /(?:吗|呢|怎么办|怎么样|如何|多少|几门|几天|几点|哪些|哪个|哪天|什么)$/.test(line)
    || /^(?:怎么|如何|哪里|在哪|为什么|为啥|是不是|能不能|有没有|帮我(?:看|想|分析|总结|挑|选)|给我(?:看|讲|说)|看看|看一?下|讲讲|说说|我想知道)/.test(line)
    || /(?:怎么(?:弄|用|放|导|改|看|设|走)|在哪(?:里|儿)?(?:看|改|找|设|弄)|是什么意思|有什么用)/.test(line);
};
/** 该交给研墨想的话：问的，加上要主意、说心事的。通知和要记的事照旧走规则。 */
export const wantsSteward = text => isAsking(text) || (String(text).trim().length <= 400 && !NOTICE.test(String(text).trim())
  && /^(?:可以|帮我(?:理|规划|安排)|聊|陪我|你(?:是|能|会|觉得|好)|我(?:觉得|感觉|不知道|该|最近|好累|不太))/.test(String(text).trim()));

export function deskOf({ route, goals = [], now, signedIn, timetable, routineWindow, degreePlan, lifeRecords, notes }) {
  return {
    page: PLACES[route] ? route : 'today',
    goals: sortGoals(goals, now).now.slice(0, 8).map(goal => goal.title.slice(0, 60)),
    has: { signed_in: Boolean(signedIn), timetable: Boolean(timetable), routine_window: Boolean(routineWindow), degree_plan: Boolean(degreePlan), life_records: Boolean(lifeRecords), notes: Boolean(notes) },
  };
}

// ---- 卡片 --------------------------------------------------------------------------------------------------
const row = (left, right, mark = '') => `<li${mark ? ` class="${mark}"` : ''}><span>${left}</span><b>${right}</b></li>`;
const list = (rows, empty) => (rows.length ? `<ul class="st-list">${rows.join('')}</ul>` : `<p class="st-none">${empty}</p>`);
/** 七天一排小柱。goal 是一条横线，超过它的柱子颜色深一些。 */
function bars(days, { goal = 0, unit }) {
  const top = Math.max(goal, ...days.map(day => day.value), 1);
  return `<div class="st-bars" role="img" aria-label="${esc(days.map(day => `${day.name}${day.value ? unit(day.value) : '没记'}`).join('，'))}"${goal ? ` style="--at:${(goal / top).toFixed(3)}"` : ''}>${days.map(day => `<span class="${day.value ? (goal && day.value >= goal ? 'is-full' : '') : 'is-none'}${day.now ? ' is-now' : ''}"><i style="height:${(day.value / top * 100).toFixed(1)}%"></i><small>${day.name}</small></span>`).join('')}</div>${goal ? `<p class="st-key">虚线是${unit(goal)}</p>` : ''}`;
}
const KIND = { routine: '课', temporary: '突发', appointment: '约定', work: '落笔', deadline: '截止', start: '开始' };
const week = (now, valueOf) => Array.from({ length: 7 }, (_, i) => { const day = dayStart(now) - (6 - i) * DAY; return { name: weekdayText(day).slice(1), value: valueOf(day), now: i === 6 }; });
const noun = item => (item.on ? '正在考' : item.left === 0 ? '今天' : item.left === 1 ? '明天' : `${Math.abs(item.left)} 天${item.left < 0 ? '前' : '后'}`);

const CARDS = {
  today({ snapshot, result, now }) {
    const items = dayItems({ result, snapshot, day: dayStart(now) });
    return { title: '今天的行程', open: 'today', body: list(items.map(item => row(`<em>${beijingClock(item.start)}</em>${esc(item.title)}`, KIND[item.type] || '', item.end < now && item.type !== 'deadline' ? 'is-over' : '')), '今天没有定了时间的事。') };
  },
  week({ snapshot, result, now }) {
    const days = Array.from({ length: 7 }, (_, i) => { const day = dayStart(now) + i * DAY; const items = dayItems({ result, snapshot, day }).filter(item => item.type !== 'routine'); return row(`<em>${i ? weekdayText(day) : '今天'}</em>${items.length ? esc(items.slice(0, 2).map(item => item.title).join('、')) + (items.length > 2 ? '等' : '') : '空着'}`, items.length ? `${items.length} 件` : '', items.length ? '' : 'is-over'); });
    return { title: '这七天', open: 'calendar', body: list(days, '') };
  },
  deadlines({ snapshot, now }) {
    const tasks = deadlinesAhead(snapshot, now, 60).slice(0, 7);
    return { title: '还没交的', open: 'items', body: list(tasks.map(task => { const left = Math.round((dayStart(task.due) - dayStart(now)) / DAY); return row(`<em>${beijingDay(task.due).slice(5).replace('-', '/')}</em>${esc(task.title)}`, task.due < now ? '过了' : left === 0 ? '今天' : `${left} 天`, task.due < now ? 'is-late' : left <= 2 ? 'is-near' : ''); }), '没有等着交的事。') };
  },
  exams({ days }) {
    const ahead = (days?.ahead || []).slice(0, 6); const past = (days?.past || []).slice(0, 3);
    return { title: '考试与倒数日', open: 'calendar', body: list([...ahead.map(item => row(esc(item.title), esc(leftText(item)).replace(/^(\d+)$/, '还有 $1 天'), item.left <= 3 ? 'is-near' : '')), ...past.map(item => row(esc(item.title), `已经 ${noun(item).replace(/ 天前$/, ' 天')}`, 'is-over'))], '还没有考试和倒数日。') };
  },
  sleep({ life, settings, now }) {
    const held = new Map(nights(life, now, 7).map(night => [night.day, night.minutes])); const known = [...held.values()];
    if (!known.length) return { title: '近七晚的睡眠', open: 'today', body: '<p class="st-none">这七晚都没记。在今朝的「收卷」里填昨晚几点睡、几点起。</p>' };
    return { title: '近七晚的睡眠', open: 'council', lead: `平均 ${minutesText(Math.round(known.reduce((sum, value) => sum + value, 0) / known.length))}`, body: bars(week(now, day => held.get(day) || 0), { goal: settings.sleepNeed, unit: minutesText }) };
  },
  money({ state }) {
    const book = state('cai')?.book; if (!book?.count) return { title: '这个月的花销', open: 'council', body: '<p class="st-none">这个月还没记过账。说一句「午饭 18」就记下。</p>' };
    const most = Math.max(...book.categories.map(([, value]) => value));
    return { title: '这个月的花销', open: 'council', lead: `${moneyText(book.spent)}${book.budget !== null ? `，还剩 ${moneyText(book.left)}` : ''}`, body: `<ul class="st-shares">${book.categories.slice(0, 5).map(([name, value]) => `<li><span>${esc(name)}</span><i style="--w:${(value / most * 100).toFixed(1)}%"></i><b>${moneyText(value)}</b></li>`).join('')}</ul>` };
  },
  mood({ state, records }) {
    const list_ = records('mood').slice(-10); if (!list_.length) return { title: '近来的心情', open: 'today', body: '<p class="st-none">还没记过。今朝的「收卷」里点一下就好。</p>' };
    return { title: '近来的心情', open: 'council', lead: state('xin')?.headline || '', body: `<div class="st-moods" role="img" aria-label="从早到近：${list_.map(record => `${record.data.score} 分`).join('，')}">${list_.map(record => `<i style="--s:${record.data.score}"></i>`).join('')}</div><p class="st-key">越大越深，心情越好；右边是最近一次</p>` };
  },
  move({ moves, moveTarget, now }) {
    const byDay = new Map(); for (const item of moves) byDay.set(item.date, (byDay.get(item.date) || 0) + item.minutes);
    const days = week(now, day => byDay.get(beijingDay(day)) || 0); const sum = days.reduce((total, day) => total + day.value, 0);
    return { title: '这七天的锻炼', open: 'focus', lead: `共 ${minutesText(sum)}${moveTarget ? `，一周想动 ${minutesText(moveTarget)}` : ''}`, body: sum ? bars(days, { unit: minutesText }) : '<p class="st-none">这七天还没动。说一句「跑步 30 分钟」就记下。</p>' };
  },
  people({ state }) {
    const people = state('qin')?.people || [];
    return { title: '惦记的人', open: 'council', body: list(people.slice(0, 6).map(person => row(esc(person.name), person.birthdayIn !== null && person.birthdayIn <= 14 ? (person.birthdayIn ? `${person.birthdayIn} 天后生日` : '今天生日') : person.days === null ? '还没记过' : person.days ? `${person.days} 天没联系` : '今天联系过', person.overdue ? 'is-near' : '')), '还没写下想常联系的人。去六司的司亲里加。') };
  },
  goals({ xieyi, snapshot, now }) {
    const tasks = new Map((snapshot.tasks || []).map(task => [task.id, { done: task.status === 'completed' }])); const goals = sortGoals(xieyi.goals, now).now;
    return { title: '在走的志向', open: 'goals', body: goals.length ? `<ul class="st-goals">${goals.map(goal => { const step = progressOf(goal, tasks); return `<li><span><b>${esc(goal.title)}</b><small>${RANGES.find(item => item.key === goal.horizon)?.name || ''}${step.total ? `，走了 ${step.walked} / ${step.total} 步` : ''}${step.next ? `，下一步 ${esc(step.next.title)}` : ''}</small></span><i style="--w:${(step.share * 100).toFixed(0)}%"></i></li>`; }).join('')}</ul>` : '<p class="st-none">还没有立下这段时间的志向。</p>' };
  },
  focus({ xieyi, now }) {
    const byDay = new Map(); for (const log of xieyi.logs || []) if (log.kind === 'study') byDay.set(log.date, (byDay.get(log.date) || 0) + log.minutes);
    const days = week(now, day => byDay.get(beijingDay(day)) || 0); const sum = days.reduce((total, day) => total + day.value, 0);
    return { title: '这七天的专注', open: 'focus', lead: `共 ${minutesText(sum)}`, body: sum ? bars(days, { unit: minutesText }) : '<p class="st-none">这七天还没坐下过。去伴读坐一会儿就会记上。</p>' };
  },
  courses({ plan }) {
    if (!plan) return { title: '培养方案', open: 'courses', body: '<p class="st-none">方案还没放进来。</p>' };
    const lost = plan.list.filter(course => course.status === 'failed');
    return { title: '培养方案', open: 'courses', lead: `必修过了 ${plan.passed} / ${plan.required.length} 门${plan.doing ? `，在修 ${plan.doing} 门` : ''}`, body: `<i class="st-meter" style="--w:${plan.required.length ? (plan.passed / plan.required.length * 100).toFixed(1) : 0}%"></i>${list([...plan.waiting.map(set => row(`${esc(set.name)}还没选修哪一组`, '去选', 'is-near')), ...lost.slice(0, 4).map(course => row(esc(course.title), '没过', 'is-late')), ...(plan.overdue.length ? [row('以前学期还没记录的', `${plan.overdue.length} 门`)] : [])], '以前学期的都记清楚了。')}` };
  },
};
export const CARD_NAMES = Object.keys(CARDS);
/** going：这句回话已经给了去那一页的按钮，卡片里就不再写一遍。 */
export function cardMarkup(name, data, going = '') {
  if (!CARDS[name]) return '';
  const { title, lead = '', body, open } = CARDS[name](data);
  return `<section class="st-card" aria-label="${title}"><header><h4>${title}</h4>${lead ? `<p>${lead}</p>` : ''}</header>${body}${open === going ? '' : `<a class="st-more" href="#/${open}">去${PLACES[open]}</a>`}</section>`;
}

// ---- 带路与差事 ----------------------------------------------------------------------------------------------
export const guideMarkup = route => (PLACES[route] ? `<a class="st-go" href="#/${route}"><span>去${PLACES[route]}</span><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg></a>` : '');
const ERRANDS = {
  sit: errand => ({ ask: `${errand.title ? `「${esc(errand.title)}」，` : ''}坐 ${errand.minutes} 分钟`, yes: '坐下，开始' }),
  life: errand => ({ ask: `记一笔：${esc(errand.text)}`, yes: '记下' }),
  note: errand => ({ ask: `收进锦囊：${esc(errand.text)}`, yes: '收下' }),
};
export const errandMarkup = (errand, id) => { const words = ERRANDS[errand?.kind]?.(errand); return words ? `<div class="st-do"><p>${words.ask}</p><button type="button" class="primary-button" data-st-do="${id}">${words.yes}</button></div>` : ''; };
