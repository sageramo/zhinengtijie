/**
 * 题跋顶上的「关于你」（v4.3）：记住的习惯与偏好、一天的作息、培养方案查询，合在一处。
 * 只产出 HTML 与查询结果，不碰存储。查课只看本机已有的方案与修读记录，差几学分、够不够毕业仍以服务核算为准。
 */
import { STATUS_LABEL } from './academic-import.js';
import { GROUP_STATES } from './academic-progress.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const minutes = clock => { const [hour, minute] = String(clock).split(':').map(Number); return hour * 60 + minute; };
const SLOTS = { chen: '上午', wu: '中午', bu: '下午', mu: '晚上' };

// ---- 培养方案：每门课现在怎样 ----------------------------------------------------------------------------
const RANK = { passed: 0, in_progress: 1, failed: 2, withdrawn: 3 };
/** 方案里的每门课连上它的修读记录；方案外修过的也列出来，标明不在方案里。 */
export function courseRecords(plan, attempts = [], substitutions = []) {
  const courses = plan?.courses || []; const known = new Set(courses.map(course => course.id));
  const own = id => attempts.filter(item => item.course_id === id || item.substitute_for === id).sort((a, b) => RANK[a.status] - RANK[b.status]);
  const inPlan = courses.map(course => {
    const records = own(course.id); const stand = substitutions.find(item => item.to_course_id === course.id && item.status !== 'rejected');
    return { id: course.id, title: course.title, credits: course.credits, term: course.term || '', groups: plan.groups.filter(group => group.course_ids.includes(course.id)).map(group => ({ label: group.label, required: group.kind === 'all' })), records, status: records[0]?.status || 'none', substituted: Boolean(stand), inPlan: true };
  });
  const seen = new Map();
  for (const item of attempts) {
    if (item.course_id ? known.has(item.course_id) : false) continue;
    const key = item.course_id || item.title; if (!key) continue;
    const held = seen.get(key) || { id: item.course_id || '', title: item.title || item.course_id, credits: item.credits || '', term: '', groups: [], records: [], status: 'none', substituted: false, inPlan: false };
    held.records.push(item); held.records.sort((a, b) => RANK[a.status] - RANK[b.status]); held.status = held.records[0].status; seen.set(key, held);
  }
  return [...inPlan, ...seen.values()];
}
const KINDS = [
  { test: /还缺|没修|未修|还差|剩下|还没上/, title: '还没有修读记录的课', pick: course => course.inPlan && course.status === 'none' && !course.substituted, required: true },
  { test: /没过|未通过|挂科|重修|不及格/, title: '没通过、还没补上的课', pick: course => course.status === 'failed' },
  { test: /在修|这学期|本学期|正在上/, title: '正在修的课', pick: course => course.status === 'in_progress' },
  { test: /修过|已通过|过了的|修完/, title: '已经通过的课', pick: course => course.status === 'passed' },
];
const TAIL = /(这门课|的?学分|几学分|多少学分|过了没有?|过了吗|修过吗|修了吗|修过没有?|什么时候上|哪个?学期上?|是必修吗|要修吗|必须修吗|吗|呢|[?？。\s])+$/;
/** 查一句：课名、课程号、课程组名，或者“还缺什么”“在修什么”。查不到就照实说。 */
export function lookUp(plan, attempts, substitutions, query, limit = 12) {
  const asked = String(query || '').trim(); if (!asked) return null;
  const all = courseRecords(plan, attempts, substitutions); const word = asked.replace(TAIL, '').trim().toLowerCase() || asked.toLowerCase();
  const cut = (title, list) => ({ title, total: list.length, courses: list.slice(0, limit) });
  const byName = all.filter(course => course.title.toLowerCase().includes(word) || course.id.toLowerCase().includes(word))
    .sort((a, b) => (b.title.toLowerCase() === word) - (a.title.toLowerCase() === word) || b.title.toLowerCase().startsWith(word) - a.title.toLowerCase().startsWith(word) || b.inPlan - a.inPlan);
  if (byName.length) return cut('', byName);
  const group = plan?.groups.find(item => item.label.toLowerCase() === word) || plan?.groups.find(item => item.label.toLowerCase().includes(word));
  if (group) return cut(group.label, all.filter(course => group.course_ids.includes(course.id)).sort((a, b) => (RANK[a.status] ?? 9) - (RANK[b.status] ?? 9)));
  const kind = KINDS.find(item => item.test.test(asked));
  if (kind) { const list = all.filter(kind.pick); return cut(kind.title, kind.required ? list.sort((a, b) => b.groups.some(item => item.required) - a.groups.some(item => item.required) || a.term.localeCompare(b.term)) : list); }
  return { title: '', total: 0, courses: [] };
}
const STATE = { ...STATUS_LABEL, none: '没有记录' };
const courseMarkup = course => {
  const latest = course.records[0];
  const where = course.groups.length ? course.groups.map(group => esc(group.label)).join('、') : course.inPlan ? '没归到课程组' : '不在这份方案里';
  return `<li><span><b>${esc(course.title)}</b><small>${[course.credits && `${esc(course.credits)} 学分`, where, latest ? `${esc(latest.term)} ${STATUS_LABEL[latest.status]}` : course.term && `建议 ${esc(course.term)}`].filter(Boolean).join(' · ')}${course.substituted ? ' · 有替代声明' : ''}</small></span><em class="ab-state is-${course.status}">${STATE[course.status]}</em></li>`;
};
export function answerMarkup(plan, attempts, substitutions, query) {
  const found = lookUp(plan, attempts, substitutions, query);
  if (!found) return '';
  if (!found.total) return `<p class="ab-none">${found.title ? `${esc(found.title)}：一门也没有。` : `方案和修读记录里没有「${esc(String(query).trim())}」。换个简称，或者打课程号试试。`}</p>`;
  return `${found.title ? `<p class="ab-found">${esc(found.title)}，${found.total} 门</p>` : ''}<ul class="ab-courses">${found.courses.map(courseMarkup).join('')}</ul>${found.total > found.courses.length ? `<p class="ab-none">还有 ${found.total - found.courses.length} 门，打具体一点就能找到。</p>` : ''}`;
}
/** 每个课程组一行：服务核算过就写它的结论，没核算过只数记录，不替学校下结论。 */
export function groupRows(plan, attempts, substitutions, result = null) {
  const all = new Map(courseRecords(plan, attempts, substitutions).filter(course => course.inPlan).map(course => [course.id, course]));
  return (plan?.groups || []).map(group => {
    const courses = group.course_ids.map(id => all.get(id)).filter(Boolean); const passed = courses.filter(course => course.status === 'passed').length; const doing = courses.filter(course => course.status === 'in_progress').length;
    const verdict = result?.groups.find(item => item.id === group.id) || null;
    const aim = group.kind === 'choose' ? Number(group.min_courses) || courses.length : courses.length;
    const gap = verdict && (verdict.missing_courses !== null ? `还缺 ${verdict.missing_courses} 门` : verdict.missing_credits !== null ? `还缺 ${verdict.missing_credits} 学分` : '');
    const text = verdict ? (verdict.state === 'gap' && gap ? gap : GROUP_STATES[verdict.state]) : `${group.kind === 'credits' ? `要修满 ${group.min_credits} 学分` : group.kind === 'choose' ? `要选 ${aim} 门` : `共 ${courses.length} 门`}，过了 ${passed} 门${doing ? `，在修 ${doing} 门` : ''}`;
    return { id: group.id, label: group.label, text, state: verdict?.state || 'none', passed: aim ? Math.min(1, passed / aim) : 0, doing: aim ? Math.min(1, (passed + doing) / aim) : 0, sized: group.kind !== 'credits' };
  });
}
function planColumn({ plan, attempts = [], substitutions = [], result = null, stale = false, error = '' } = {}, planOpen) {
  const manage = text => `<button type="button" class="ab-link" data-about-plan aria-expanded="${planOpen}" aria-controls="academicPlan">${planOpen ? '收起方案' : text}</button>`;
  if (error) return `<p class="ab-none">${esc(error)}</p>${manage('打开方案')}`;
  if (!plan) return `<p class="ab-none">把培养方案和修读记录放进来，这里就能直接查：某门课过没过、属于哪一组、还缺什么。</p>${manage('放进培养方案')}`;
  const rows = groupRows(plan, attempts, substitutions, result);
  return `<div class="ab-ask"><label class="sr-only" for="aboutAsk">查一门课</label><input id="aboutAsk" type="search" data-about-ask maxlength="60" autocomplete="off" placeholder="查一门课，或者问还缺什么"></div>
    <div class="ab-chips">${['还缺什么', '在修什么', '没过的'].map(word => `<button type="button" data-about-word="${word}">${word}</button>`).join('')}</div>
    <div class="ab-answer" data-about-answer aria-live="polite"></div>
    <ul class="ab-groups">${rows.map(row => `<li class="is-${row.state}"><button type="button" data-about-word="${esc(row.label)}"><b>${esc(row.label)}</b><small>${esc(row.text)}</small>${row.sized ? `<i style="--p:${row.passed.toFixed(3)};--d:${row.doing.toFixed(3)}" aria-hidden="true"></i>` : ''}</button></li>`).join('')}</ul>
    <p class="ab-foot"><span>${result ? '按上次核算的结论写。' : stale ? '记录改过，上次的结论不算数了。' : '这里只数记录，不判断够不够毕业。'}<a class="ab-link" href="#/goals" data-ac-goto="xingyun">${result ? '看明细' : '去青云核算'}</a></span>${manage('管理方案与修读记录')}</p>`;
}

// ---- 作息：一天的墨条 -----------------------------------------------------------------------------------
const span = (from, to, kind, name) => `<i class="is-${kind}" style="--from:${(minutes(from) / 14.4).toFixed(2)}%;--to:${(100 - minutes(to) / 14.4).toFixed(2)}%" title="${esc(`${name} ${from}–${to}`)}"></i>`;
/** 几天的起居一样就算一样；不一样就只认第一天的样子，并说明各天不同。 */
export function commonWindow(windows, days) {
  if (!Array.isArray(windows)) return { on: false, start: '', end: '', mixed: false };
  const list = days.map(day => windows[day] || null); const first = list.find(Boolean) || null;
  return { on: Boolean(first), start: first?.start || '', end: first?.end || '', mixed: list.some(item => item?.start !== list[0]?.start || item?.end !== list[0]?.end) };
}
function band(name, day, { windows, focusWindows, lowWindows }) {
  const awake = windows?.[day - 1]; const here = list => (list || []).filter(item => item.weekdays.includes(day));
  const bits = [awake && span(awake.start, awake.end, 'awake', '起居'), ...here(lowWindows).map(item => span(item.start, item.end, 'low', '易倦')), ...here(focusWindows).map(item => span(item.start, item.end, 'focus', '专注'))].filter(Boolean);
  const said = [awake ? `起居 ${awake.start} 到 ${awake.end}` : '没定起居', ...here(focusWindows).map(item => `专注 ${item.start} 到 ${item.end}`), ...here(lowWindows).map(item => `易倦 ${item.start} 到 ${item.end}`)].join('，');
  return `<div class="ab-band"><b>${name}</b><span role="img" aria-label="${name}：${said}">${bits.join('')}</span></div>`;
}
function rhythmColumn({ profile, rhythm = {}, focus = null, windows = null, rhythmOpen }) {
  const find = id => focus?.windows?.find(item => item.id === id) || null; const wd = find('w-weekday'); const we = find('w-weekend'); const low = focus?.lowWindows?.[0] || null;
  const homeWd = commonWindow(windows, [0, 1, 2, 3, 4]); const homeWe = commonWindow(windows, [5, 6]);
  const slots = new Set(profile.rhythm_customized ? profile.preferred_focus_slots || [] : []);
  const saved = Boolean(wd || we || low || slots.size || profile.constraints || focus?.states?.length);
  const row = (on, name, checked, start, end, note = '') => `<label class="sc-rhythm-row"><span><input type="checkbox" name="${on}_on"${checked ? ' checked' : ''}>${name}</span><input type="time" name="${on}_start" value="${esc(start)}" aria-label="${name}开始"><i>–</i><input type="time" name="${on}_end" value="${esc(end)}" aria-label="${name}结束">${note ? `<small>${note}</small>` : ''}</label>`;
  const any = Boolean(windows || rhythm.focusWindows?.length || rhythm.lowWindows?.length);
  return `<div class="ab-day${any ? '' : ' is-empty'}">${band('平日', 1, { windows, ...rhythm })}${band('周末', 6, { windows, ...rhythm })}<p class="ab-hours" aria-hidden="true">${[0, 6, 12, 18, 24].map(hour => `<span>${hour}</span>`).join('')}</p></div>
    <p class="ab-key"><span class="is-awake">起居</span><span class="is-focus">专注</span><span class="is-low">易倦</span></p>
    ${any ? '' : '<p class="ab-none">还没定作息。定了起居，日历才算得出哪些时间真的空着。</p>'}
    ${profile.constraints ? `<p class="ab-rule">${esc(profile.constraints)}</p>` : ''}
    ${rhythm.learned ? `<p class="ab-none">从观澜的记录看，你在 ${esc(rhythm.learned.start)} 到 ${esc(rhythm.learned.end)} 最容易入定。</p>` : ''}
    <details class="sc-rhythm-edit"${rhythmOpen ? ' open' : ''}><summary>${any || saved ? '改作息' : '定作息'}</summary>
    <form class="sc-rhythm-form" data-sice-rhythm-form>
      <div class="sc-rhythm-rows">
        ${row('hw', '平日起居', homeWd.on, homeWd.start || '08:00', homeWd.end || '23:00', homeWd.mixed ? '各天不同，改了会统一' : '')}
        ${row('hh', '周末起居', homeWe.on, homeWe.start || '09:00', homeWe.end || '23:00', homeWe.mixed ? '两天不同，改了会统一' : '')}
        ${row('wd', '平日专注', wd, wd?.start || '19:00', wd?.end || '21:00')}
        ${row('we', '周末专注', we, we?.start || '09:00', we?.end || '11:00')}
        ${row('low', '易倦时段', low, low?.start || '13:30', low?.end || '14:30')}
      </div>
      <div class="sc-rhythm-slots" role="group" aria-label="喜欢在什么时候做难的事"><span>难的事喜欢放在</span>${Object.entries(SLOTS).map(([key, label]) => `<label class="sc-slot-chk"><input type="checkbox" name="preferred_focus_slots" value="${key}"${slots.has(key) ? ' checked' : ''}><span>${label}</span></label>`).join('')}</div>
      <label class="sc-rhythm-constraints">底线与要避开的时候<input name="constraints" type="text" maxlength="240" value="${esc(profile.constraints)}" placeholder="如：23:30 必睡，周三晚不开新坑"></label>
      <div class="sc-form-foot"><button type="submit" class="primary-button">记住作息</button>${saved ? '<button type="button" class="text-button" data-sice-rhythm-clear>清空专注与易倦</button>' : ''}<a class="text-button" href="#/time">逐天细改</a></div>
    </form></details>`;
}

// ---- 记住的习惯与偏好 --------------------------------------------------------------------------------------
function memoryColumn({ profile, profileOpen }) {
  const facts = (profile.memory_facts || []).map(fact => `<li class="sc-fact-item"><span>${esc(fact.text)}</span><button type="button" class="xy-del" data-sice-fact-del="${esc(fact.id)}" aria-label="忘掉：${esc(fact.text)}">×</button></li>`).join('');
  const field = (name, label, value, placeholder, max) => `<label>${label}<input name="${name}" type="text" maxlength="${max}" value="${esc(value)}" placeholder="${placeholder}"></label>`;
  return `${facts ? `<ul class="sc-fact-list">${facts}</ul>` : '<p class="ab-none">还没有记下什么。写一条，或者在研墨里说「记住……」。</p>'}
    <form class="sc-inline-add" data-sice-fact-form><label class="sr-only" for="siceFactInput">新增一条习惯或偏好</label><input id="siceFactInput" name="text" type="text" maxlength="140" placeholder="如：论文精读要连续 90 分钟" required><button type="submit">记住</button></form>
    <details class="sc-profile"${profileOpen ? ' open' : ''}><summary>专业、主线与目标</summary>
      <form data-sice-profile-form><div class="ab-fields">
        ${field('major', '专业方向', profile.major, '如：智能科学与技术', 60)}${field('grade', '年级阶段', profile.grade, '如：大三上', 40)}${field('stage', '当前主线', profile.stage, '如：科研产出与升学准备', 60)}
        ${field('primary_goals', '长期目标，用逗号分开', (profile.primary_goals || []).join(', '), '如：多智能体论文, 六级', 200)}${field('interests', '关注的方向，用逗号分开', (profile.interests || []).join(', '), '如：具身智能, 机器人竞赛', 160)}
      </div><div class="sc-form-foot"><button type="submit" class="primary-button">保存</button></div></form></details>`;
}

export function aboutMarkup({ profile, rhythm, focus, windows, academic, profileOpen = false, rhythmOpen = false, planOpen = false }) {
  const who = [profile.major, profile.grade, profile.stage].filter(Boolean);
  const goals = profile.primary_goals || [];
  return `<section class="ab" aria-labelledby="aboutTitle">
    <header><h2 id="aboutTitle">关于你，它记得这些</h2>${who.length || goals.length ? `<p>${who.map(esc).join('，')}${goals.length ? `${who.length ? '。' : ''}在做的事：${goals.map(esc).join('、')}` : ''}。</p>` : '<p>研墨说话、排日程、筛通知时都会照着这些来。你写的才算，随时能改能删。</p>'}</header>
    <div class="ab-cols">
      <section class="ab-col sc-memory" aria-labelledby="aboutMemory"><h3 id="aboutMemory">习惯与偏好</h3>${memoryColumn({ profile, profileOpen })}</section>
      <section class="ab-col sc-rhythm" aria-labelledby="aboutRhythm"><h3 id="aboutRhythm">作息</h3>${rhythmColumn({ profile, rhythm, focus, windows, rhythmOpen })}</section>
      <section class="ab-col ab-plan" aria-labelledby="aboutPlan"><h3 id="aboutPlan">培养方案</h3>${planColumn(academic, planOpen)}</section>
    </div></section>`;
}
