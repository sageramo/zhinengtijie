/**
 * 知己顶上的「关于你」（v4.3）：记住的习惯与偏好、一天的作息，和去培养方案那一页的入口。只产出 HTML，不碰存储。
 */
import { cardMarkup, emptyCard } from './card.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const minutes = clock => { const [hour, minute] = String(clock).split(':').map(Number); return hour * 60 + minute; };
const SLOTS = { chen: '上午', wu: '中午', bu: '下午', mu: '晚上' };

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

export function aboutMarkup({ card = emptyCard(), account = '', cardUi = {}, now = Date.now(), profile, rhythm, focus, windows, plan = '', profileOpen = false, rhythmOpen = false }) {
  return `<section class="ab" ${cardUi.editing ? 'aria-label="名帖"' : 'aria-labelledby="aboutTitle"'}>
    <header>${cardMarkup({ card, profile, account, now, ...cardUi })}</header>
    <div class="ab-cols">
      <section class="ab-col sc-memory" aria-labelledby="aboutMemory"><h3 id="aboutMemory">习惯与偏好</h3>${memoryColumn({ profile, profileOpen })}</section>
      <section class="ab-col sc-rhythm" aria-labelledby="aboutRhythm"><h3 id="aboutRhythm">作息</h3>${rhythmColumn({ profile, rhythm, focus, windows, rhythmOpen })}</section>
      <section class="ab-col ab-plan" aria-labelledby="aboutPlan"><h3 id="aboutPlan">培养方案</h3>${plan}</section>
    </div></section>`;
}
