/** 六司议事页的标记（v4）：六幅立轴、议序过程、逐条采用、应不应、各司案卷、加密同步。 */
import { DAY, EXPENSE_KINDS, HOUR, OFFICES, OFFICE_IDS, beijingClock, beijingDay, dayStart, minutesText, moneyText, officeOf, recordsOf } from './life-core.js';
import { PERIODS, blockTime, minutesOfCouncil, scarcity, weekdayOf } from './council.js';
import { entryText } from './life-parse.js';
import { nights } from './life-state.js';
import { cnDate, esc, moodDots, seal } from './today-view.js';

export const councilShell = () => `
  <section class="cn-hero" aria-labelledby="councilTitle">
    <video class="cn-video" muted loop playsinline preload="none" poster="./assets/life/council-poster.webp" disablepictureinpicture tabindex="-1" aria-hidden="true"><source src="./assets/life/council.webm" type="video/webm"><source src="./assets/life/council.mp4" type="video/mp4"></video>
    <div class="cn-hero-copy"><h1 id="councilTitle">六司议事</h1><p>学、身、心、亲、财、志，各有一司替你惦记。空闲就那么多，每周让它们坐下来，用同一把尺子把时间议出来。</p><p class="cn-hero-act"><button type="button" class="lf-primary is-large" data-cn="hold">开议这七天</button><span id="councilLead"></span></p></div>
  </section>
  <div class="cn-body"><div id="councilBanner"></div><div id="councilSeats"></div><div id="councilTable"></div><div id="councilOffer"></div><div id="councilDossier"></div><div id="councilSeal"></div></div>`;

const pct = value => `${Math.round(value * 100)}%`;
/** 六幅立轴：画心、从容度、看重几分。 */
export function seatsMarkup({ states, settings, voices, open, art = './assets/life/' }) {
  const loudest = Math.max(...Object.values(voices).map(voice => voice.value));
  return `<ul class="cn-seats" aria-label="六司">${states.map(state => {
    const voice = voices[state.id]; const weight = settings.weights[state.id];
    return `<li class="cn-seat${open === state.id ? ' is-open' : ''}" style="--c:${state.color}"><button type="button" class="cn-seat-face" data-cn="dossier" data-id="${state.id}" aria-expanded="${open === state.id}" aria-controls="councilDossier"><span class="cn-seat-art"><img src="${art}office-${state.art}.webp" alt="" width="560" height="560" loading="lazy" decoding="async"></span><span class="cn-seat-char" aria-hidden="true">${state.char}</span><span class="cn-seat-text"><b>${state.name}</b><span>${esc(state.headline)}</span></span></button>
      <span class="cn-calm" title="从容度：这一摊照看得怎么样"><i style="--p:${state.score === null ? 0 : state.score.toFixed(3)}"></i><small>${state.score === null ? '未知' : `从容 ${pct(state.score)}`}</small></span>
      <span class="cn-voice" title="声量 = 看重程度 × (1 + 1.4 × 此刻亏欠 + 0.5 × 攒下的亏欠)"><i style="--p:${(voice.value / loudest).toFixed(3)}"></i><small>声量 ${voice.value.toFixed(1)}</small></span>
      <span class="cn-weight" role="group" aria-label="${state.name}：看重几分">${[1, 2, 3, 4, 5].map(n => `<button type="button" data-cn="weight" data-id="${state.id}" data-v="${n}" aria-pressed="${n === weight}" aria-label="${n} 分"${n <= weight ? ' class="is-on"' : ''}></button>`).join('')}<small>看重</small></span></li>`;
  }).join('')}</ul>
  <div class="cn-reserve"><label for="cnReserve">留白线<b id="cnReserveOut">${pct(settings.reserve)}</b></label><input type="range" id="cnReserve" min="10" max="80" step="5" value="${Math.round(settings.reserve * 100)}" data-cn-range="reserve"><p>空闲里至少这么多谁也不许动，议事只分剩下的。</p></div>`;
}

export const share = (row, order) => { const total = row.reduce((a, b) => a + b, 0) || 1; return order.map((id, i) => ({ id, value: row[i] / total })); };
export const sharesMarkup = (row, order, minutes = null) => share(row, order).map((item, i) => `<i style="--c:${officeOf(item.id).color};flex-grow:${Math.max(0.0001, item.value).toFixed(4)}"><span>${item.value > 0.05 ? officeOf(item.id).char : ''}</span>${minutes && item.value > 0.16 ? `<small>${minutesText(minutes[i])}</small>` : ''}</i>`).join('');
/** 时价表：七天 × 四时。墨越浓越抢手，格里的色条是各司分到的份额。 */
export function heatMarkup(council, prices = council.prices, settled = true) {
  const days = [...new Set(council.slots.map(slot => slot.day))]; const contest = scarcity({ prices, idle: settled ? council.idle : 0 });
  const cell = (day, period) => {
    const j = council.slots.findIndex(slot => slot.day === day && slot.period === period.key); if (j < 0) return '<td><span class="cn-cell is-none"></span></td>';
    const parts = settled ? council.offices.map(row => ({ id: row.id, value: row.bySlot[j] })).filter(part => part.value >= 5) : [];
    const label = `${weekdayOf(day)}${period.name}，可议 ${council.slots[j].capacity} 分钟${parts.length ? `：${parts.map(part => `${officeOf(part.id).name} ${Math.round(part.value)}`).join('，')}` : ''}`;
    return `<td><span class="cn-cell" style="--v:${contest.tone[j].toFixed(3)}" title="${esc(label)}" aria-label="${esc(label)}">${parts.length ? `<span>${parts.map(part => `<i style="--c:${officeOf(part.id).color};flex-grow:${part.value.toFixed(1)}"></i>`).join('')}</span>` : ''}</span></td>`;
  };
  return `<table class="cn-heat"><caption>${settled && contest.ratio < 1.15 ? '时价：各时段都一样，这周不用抢' : '时价：墨越浓的时段越抢手'}</caption><thead><tr><th scope="col"><span class="sr-only">时段</span></th>${days.map(day => `<th scope="col">${day === dayStart(council.from) ? '今天' : weekdayOf(day)}</th>`).join('')}</tr></thead><tbody>${PERIODS.map(period => `<tr><th scope="row">${period.name}</th>${days.map(day => cell(day, period)).join('')}</tr>`).join('')}</tbody></table>`;
}
export function tableMarkup({ council, adopted, phase, step, undefinedDays, planned = 0 }) {
  if (undefinedDays) return `<section class="cn-table"><h2>先定一下每天几点开始、几点收工</h2><p>不知道哪些时间真的空着，六司就没有东西可议。</p><div class="lf-actions"><button type="button" class="lf-primary" data-cn="window">平日 8 点、周末 9 点到 23 点，先这么算</button><a class="lf-quiet" href="#/time">去铺纸细定</a></div></section>`;
  if (!council) return '';
  if (!council.slots.length || !council.order?.length) return `<section class="cn-table"><h2>这次不用议</h2><p>${!council.slots.length ? '接下来七天没有能上桌的空闲。' : '六司都没有要添的事。记几笔日常，或者写下一个志向，它们才有话说。'}</p></section>`;
  const running = phase === 'running'; const frame = running ? council.history[Math.min(step, council.history.length - 1)] : null;
  const order = council.order; const last = council.offices.map(row => row.minutes);
  const words = minutesOfCouncil(council, id => officeOf(id).name);
  return `<section class="cn-table" aria-labelledby="cnTableTitle"><header><h2 id="cnTableTitle">${running ? '正在议' : '议定了'}</h2><p id="cnRound">${running ? `第 ${frame.round} 轮` : `${esc(words.lead)}`}</p></header>
    <div class="cn-share" id="cnShare" aria-hidden="true">${sharesMarkup(running ? frame.share : last, order, running ? null : last)}</div>
    <div class="cn-two"><div id="cnHeat">${heatMarkup(council, running ? frame.prices : council.prices, !running)}</div>
    <div class="cn-words">${running ? '<p>每一司只看上一轮从哪个时段得了好处，就往那里多出一点价；时价由此浮动，谁也不知道别人的底细。</p>' : `${words.lines.map(line => `<p>${esc(line)}</p>`).join('')}${planned && !order.includes('xue') ? `<p>司学这次没开口：有截止的 ${planned} 件事，日历已经排进空闲里了。</p>` : ''}<details><summary>怎么知道这样分最好</summary><p>这是一个比例公平的市场均衡：任何别的分法，各司按声量加权的相对得失加起来都不会更好。算法跑了 ${council.rounds} 轮，留下的证书是对偶间隙 <b>${council.gap < 1e-6 ? '< 0.000001' : council.gap.toFixed(6)}</b>，等于零就是最优；它只用结果就能复核。草案另由独立的检查器核过：不重叠、不占已有安排、没动留白线。</p></details>`}</div></div>
    ${running ? '' : blocksMarkup(council, adopted)}</section>`;
}
function blocksMarkup(council, adopted) {
  if (!council.blocks.length) return `<p class="lf-empty">${council.problems.length ? `草案没有通过检查（${esc(council.problems[0])}），这次不给建议。` : '各司议到的时间太零碎，凑不出完整的一段，这周就让它空着。'}</p>`;
  const left = council.blocks.filter(block => !adopted.has(block.id));
  return `<div class="cn-draft"><header><h3>草案 ${council.blocks.length} 条，采用哪条由你定</h3>${left.length > 1 ? '<button type="button" class="lf-quiet" data-cn="adopt-all">全部采用</button>' : ''}</header><ol>${council.blocks.map(block => { const office = officeOf(block.office); const on = adopted.has(block.id); return `<li class="${on ? 'is-on' : ''}" style="--c:${office.color}">${seal(office)}<span><b>${esc(block.title)}</b><small>${esc(block.why)}</small></span><time>${blockTime(block, council.from)}</time><button type="button" class="${on ? 'lf-link' : 'lf-quiet'}" data-cn="${on ? 'unadopt' : 'adopt'}" data-id="${esc(block.id)}">${on ? '已入画，撤回' : '采用'}</button></li>`; }).join('')}</ol></div>`;
}

export function offerMarkup({ form, verdict, day }) {
  const field = (name, label, attrs) => `<label>${label}<input name="${name}" value="${esc(form[name] ?? '')}" ${attrs}></label>`;
  return `<section class="cn-offer" aria-labelledby="cnOfferTitle"><header><h2 id="cnOfferTitle">应不应</h2><p>别人开口、自己心动的时候，先看看这件事真正要拿什么换。</p></header>
    <form data-cn-form="offer">${field('what', '什么事', 'maxlength="40" required placeholder="周末帮社团搬物料"')}${field('date', '哪天', `type="date" min="${day}"`)}${field('from', '从', 'type="time"')}${field('to', '到', 'type="time"')}${field('minutes', '或者大约几小时', 'type="number" min="0.5" max="60" step="0.5" inputmode="decimal" placeholder="没定时间就填这个"')}${field('cost', '要花多少钱', 'type="number" min="0" max="100000" step="1" inputmode="numeric" placeholder="选填"')}<button type="submit" class="lf-primary">掂量一下</button></form>
    <div id="cnVerdict" role="status" aria-live="polite">${verdict ? verdictMarkup(verdict) : ''}</div></section>`;
}
/** 「3 小时」后面接汉字要空一格，「17 分」不用。 */
const near = minutes => { const text = minutesText(minutes); return text.endsWith('分') ? text : `${text} `; };
export function verdictMarkup({ what, weigh, canAdopt }) {
  const { minutes, clash, open, share: part, blank, squeezed, lostBlocks, displaced = [], wallet } = weigh; const lost = blank.before - blank.after;
  const lines = [];
  if (clash >= 5) lines.push(`<li class="is-warn"><b>撞上了 ${minutesText(clash)}</b><span>这段时间已有安排，或超出了你的作息。</span></li>`);
  if (part !== null) lines.push(`<li><b>${pct(part)} 的空闲</b><span>七天里一共空着 ${minutesText(open)}，它要拿走 ${minutesText(minutes - clash)}。</span></li>`);
  if (lost >= 5) lines.push(`<li><b>留白少 ${minutesText(lost)}</b><span>从 ${near(blank.before)}变成 ${minutesText(blank.after)}。先被吃掉的往往是休息。</span></li>`);
  if (displaced.length) lines.push(`<li><b>${displaced.length} 段要另找时候</b><span>${displaced.map(block => `${beijingClock(block.start)} ${esc(block.title)}`).join('、')}，六司本来想放在这段时间里。</span></li>`);
  for (const row of squeezed.slice(0, 3)) lines.push(`<li style="--c:${officeOf(row.id).color}">${seal(officeOf(row.id))}<b>${officeOf(row.id).name}少 ${minutesText(row.lost)}</b><span>原本能议到 ${minutesText(row.before)}，现在 ${minutesText(row.after)}。</span></li>`);
  if (lostBlocks.length) lines.push(`<li><b>这些可能做不成</b><span>${lostBlocks.map(block => esc(block.title)).join('、')}</span></li>`);
  if (wallet) lines.push(`<li><b>${moneyText(wallet.cost)}</b><span>${wallet.left === null ? '还没定月度预算，不知道这笔钱重不重。' : wallet.left < 0 ? `花掉之后这个月就超了 ${moneyText(-wallet.left)}。` : `之后每天可用从 ${moneyText(Math.max(0, wallet.was))} 变成 ${moneyText(Math.max(0, wallet.perDay))}。`}</span></li>`);
  const light = clash < 5 && !squeezed.length && lost < 60;
  const lead = clash >= 5 ? '时间上就不成立，要应得先挪别的' : squeezed.length ? `应下它，${officeOf(squeezed[0].id).name}让得最多` : light ? '几乎不耽误什么，想去就去' : '该做的都做得完，让出来的是休息';
  return `<article class="cn-verdict"><h3>${esc(what)}<small>${lead}</small></h3><ul>${lines.join('') || '<li><b>没有看得见的代价</b><span>这几天有足够的空。</span></li>'}</ul><div class="lf-actions">${canAdopt && clash < 5 ? '<button type="button" class="lf-primary" data-cn="offer-yes">应下，放进日历</button>' : clash < 5 ? '<button type="button" class="lf-primary" data-cn="offer-ink">应下，去研墨定时间</button>' : ''}<button type="button" class="lf-quiet" data-cn="offer-no">不应</button></div></article>`;
}

// ---- 案卷：每一司的底细与设置 ---------------------------------------------------------------------
const setting = (key, label, value, unit, attrs) => `<label class="cn-set">${label}<span><input type="number" data-cn-set="${key}" value="${value ?? ''}" ${attrs}><i>${unit}</i></span></label>`;
const facts = state => (state.facts.length ? `<dl class="cn-facts">${state.facts.map(fact => `<div><dt>${esc(fact.label)}</dt><dd>${esc(fact.value)}</dd></div>`).join('')}</dl>` : '');
function sleepChart(life, now, need) {
  const list = nights(life, now, 14); if (!list.length) return '<p class="lf-empty">记下第一夜，这里就有十四天的长短。</p>';
  const today = dayStart(now); const by = new Map(list.map(night => [night.day, night.minutes])); const top = 660;
  return `<div class="cn-nights" role="img" aria-label="近十四夜睡眠：${list.map(night => `${beijingDay(night.day).slice(5)} ${minutesText(night.minutes)}`).join('，')}" style="--need:${(need / top).toFixed(3)}">${Array.from({ length: 14 }, (_, i) => today - (13 - i) * DAY).map(day => { const minutes = by.get(day); return `<i style="--h:${minutes ? Math.min(1, minutes / top).toFixed(3) : 0}" class="${!minutes ? 'is-none' : minutes < need - 45 ? 'is-short' : ''}" title="${beijingDay(day).slice(5)} ${minutes ? minutesText(minutes) : '没记'}"><span>${Number(beijingDay(day).slice(8))}</span></i>`; }).join('')}</div>`;
}
function moodChart(life, now) {
  const list = recordsOf(life, 'mood').filter(record => record.at > now - 30 * DAY); if (!list.length) return '';
  const points = list.map(record => [20 + 560 * (1 - (now - record.at) / (30 * DAY)), 96 - (record.data.score - 1) * 20]);
  return `<svg class="cn-mood" viewBox="0 0 600 110" role="img" aria-label="近三十天心情：${list.map(record => record.data.score).join('、')}">${[16, 56, 96].map(y => `<path d="M10 ${y}H590"/>`).join('')}<polyline points="${points.map(point => point.map(v => v.toFixed(1)).join(',')).join(' ')}"/>${points.map(([x, y]) => `<circle cx="${x.toFixed(1)}" cy="${y}" r="5"/>`).join('')}</svg>`;
}
const removeButton = (id, name) => `<button type="button" class="lf-x" data-cn="drop" data-id="${esc(id)}" aria-label="删去：${esc(name)}">×</button>`;
function habitsBlock(id, habits) {
  const list = habits.filter(habit => habit.office === id);
  return `<div class="cn-block"><h3>习惯<small>断一天不清零，强度慢慢涨、慢慢落</small></h3>${list.length ? `<ul class="cn-habits">${list.map(habit => `<li><b>${esc(habit.name)}</b><span class="cn-strength" style="--p:${habit.strength.toFixed(3)}" title="强度 ${pct(habit.strength)}"></span><span class="cn-days" aria-label="近十四天做到 ${habit.recent.filter(Boolean).length} 天">${habit.recent.map(on => `<i class="${on ? 'is-on' : ''}"></i>`).join('')}</span><small>本周 ${habit.thisWeek}/${habit.perWeek}</small>${removeButton(habit.id, habit.name)}</li>`).join('')}</ul>` : ''}<form class="cn-add" data-cn-form="routine"><input type="hidden" name="office" value="${id}"><label>新习惯<input name="name" maxlength="24" required placeholder="${{ shen: '睡前不看手机', xin: '写三件好事', qin: '给家里打电话', cai: '记当天的账', zhi: '读半小时论文', xue: '复盘一遍笔记' }[id]}"></label><label>每周几天<input type="number" name="perWeek" min="1" max="7" value="5" required></label><button type="submit" class="lf-quiet">添上</button></form></div>`;
}
const recent = (life, kinds, now, limit = 8) => { const list = kinds.flatMap(kind => recordsOf(life, kind)).filter(record => record.at <= now + DAY).sort((a, b) => b.at - a.at).slice(0, limit); return list.length ? `<div class="cn-block"><h3>近来的记录</h3><ul class="cn-log">${list.map(record => `<li><time>${beijingDay(record.at).slice(5).replace('-', '/')} ${beijingClock(record.at)}</time><span>${esc(entryText(record))}</span>${removeButton(record.id, entryText(record))}</li>`).join('')}</ul></div>` : ''; };
const BODY = {
  xue: ({ state }) => `<div class="cn-block"><h3>七天内要交的</h3>${state.due?.length ? `<ul class="cn-log">${state.due.map(task => `<li><time>${cnDate(Date.parse(task.deadline_at))} ${beijingClock(Date.parse(task.deadline_at))}</time><span>${esc(task.title)}</span><small>${task.estimate_minutes ? minutesText(task.estimate_minutes) : '没填用时'}</small></li>`).join('')}</ul>` : '<p class="lf-empty">七天内没有截止。</p>'}<div class="lf-actions"><a class="lf-quiet" href="#/import">把通知交给研墨</a><a class="lf-quiet" href="#/items">去笔墨改细节</a></div></div>`,
  shen: ({ life, settings, now }) => `<div class="cn-block"><h3>近十四夜</h3>${sleepChart(life, now, settings.sleepNeed)}</div><div class="cn-block cn-sets">${setting('sleepNeed', '每晚想睡', settings.sleepNeed / 60, '小时', 'min="5" max="11" step="0.25" data-scale="60"')}${setting('moveTarget', '每周想动', settings.moveTarget, '分钟', 'min="0" max="1200" step="10"')}</div>${recent(life, ['sleep', 'move'], now)}`,
  xin: ({ life, settings, now }) => `<div class="cn-block"><h3>现在心情几分</h3>${moodDots()}${moodChart(life, now)}</div><div class="cn-block cn-sets">${setting('restTarget', '每周留给休息', settings.restTarget, '分钟', 'min="0" max="1200" step="10"')}</div>${recent(life, ['diary', 'mood'], now)}`,
  qin: ({ state }) => `<div class="cn-block"><h3>惦记着的人</h3>${state.people?.length ? `<ul class="cn-people">${state.people.map(person => `<li><b>${esc(person.name)}</b><small>${esc(person.relation)}</small><span class="cn-warm" style="--p:${(person.warmth ?? 0).toFixed(3)}" title="想每 ${person.cadence} 天联系一次"></span><small>${person.days === null ? '还没记过' : person.days === 0 ? '今天刚联系' : `${person.days} 天前`}${person.birthdayIn !== null && person.birthdayIn <= 30 ? ` · ${person.birthdayIn ? `${person.birthdayIn} 天后` : '今天'}生日` : ''}</small><button type="button" class="lf-quiet" data-cn="met" data-name="${esc(person.name)}">刚联系过</button>${removeButton(person.id, person.name)}</li>`).join('')}</ul>` : '<p class="lf-empty">写下想常联系的人，久了没联系会提醒你。</p>'}<form class="cn-add" data-cn-form="person"><label>怎么称呼<input name="name" maxlength="20" required placeholder="外婆"></label><label>关系<input name="relation" maxlength="20" placeholder="家人"></label><label>几天联系一次<input type="number" name="cadence" min="1" max="365" value="7" required></label><label>生日<input name="birthday" maxlength="5" pattern="\\d{1,2}-\\d{1,2}" placeholder="3-15"></label><button type="submit" class="lf-quiet">添上</button></form></div>`,
  cai: ({ life, state, now }) => { const book = state.book; const top = book.categories[0]?.[1] || 1; return `<div class="cn-block cn-sets">${setting('monthBudget', '一个月打算花', book.budget, '元', 'min="1" max="1000000" step="50" placeholder="还没定"')}</div>${book.categories.length ? `<div class="cn-block"><h3>这个月花在哪</h3><ul class="cn-cats">${book.categories.map(([name, value]) => `<li><span>${name}</span><i style="--p:${(value / top).toFixed(3)}"></i><b>${moneyText(value)}</b></li>`).join('')}</ul></div>` : ''}<div class="cn-block"><h3>固定开支<small>到日子前先从余额里扣出来</small></h3>${book.bills.length ? `<ul class="cn-log">${book.bills.map(bill => `<li><time>每月 ${bill.day} 日</time><span>${esc(bill.name)} ${moneyText(bill.amount)}</span><small>${book.pending.some(item => item.id === bill.id) ? '待付' : '本月已过'}</small>${removeButton(bill.id, bill.name)}</li>`).join('')}</ul>` : ''}<form class="cn-add" data-cn-form="bill"><label>什么<input name="name" maxlength="24" required placeholder="话费"></label><label>多少<input type="number" name="amount" min="0.01" max="1000000" step="0.01" required></label><label>每月几号<input type="number" name="day" min="1" max="31" value="1" required></label><button type="submit" class="lf-quiet">添上</button></form></div><div class="cn-block"><h3>补一笔</h3><form class="cn-add" data-cn-form="expense"><label>多少<input type="number" name="amount" min="0.01" max="1000000" step="0.01" required></label><label>类别<select name="category">${EXPENSE_KINDS.map(kind => `<option>${kind}</option>`).join('')}</select></label><label>备注<input name="note" maxlength="60"></label><button type="submit" class="lf-quiet">记账</button></form></div>${recent(life, ['expense', 'income'], now, 12)}`; },
  zhi: ({ life, state, settings, now }) => `<div class="cn-block"><h3>在走的志向</h3>${state.goals?.length ? `<ul class="cn-log">${state.goals.map(goal => `<li><span>${esc(goal.title)}</span></li>`).join('')}</ul>` : '<p class="lf-empty">还没写下志向。没有方向，司志就没有话说。</p>'}<form class="cn-add" data-cn-form="goal"><label>想走到哪里<input name="title" maxlength="40" required placeholder="这学期复现一篇 VLA 论文"></label><label>多久<select name="horizon"><option value="month">这个月</option><option value="term" selected>这学期</option></select></label><button type="submit" class="lf-quiet">立志</button></form></div><div class="cn-block cn-sets">${setting('aspireTarget', '每周想投入', settings.aspireTarget, '分钟', 'min="0" max="2400" step="30"')}</div>${recordsOf(life, 'read').some(record => record.data.verdict === 'later') ? `<div class="cn-block"><h3>留着读的</h3><ul class="cn-log">${recordsOf(life, 'read').filter(record => record.data.verdict === 'later').reverse().slice(0, 10).map(record => `<li><span lang="en">${record.data.url ? `<a href="${esc(record.data.url)}" target="_blank" rel="noopener noreferrer">${esc(record.data.title)}</a>` : esc(record.data.title)}</span><button type="button" class="lf-link" data-cn="read" data-id="${esc(record.id)}">读完了</button>${removeButton(record.id, record.data.title)}</li>`).join('')}</ul></div>` : ''}${recent({ ...life, records: Object.fromEntries(Object.entries(life.records).filter(([, record]) => record.data?.verdict !== 'later' && record.data?.verdict !== 'skip')) }, ['read'], now)}`,
};
export function dossierMarkup({ id, states, life, settings, habits, now }) {
  const state = states.find(item => item.id === id); if (!state) return '';
  return `<section class="cn-dossier" style="--c:${state.color}" aria-labelledby="cnDossierTitle"><header>${seal(state)}<div><h2 id="cnDossierTitle" tabindex="-1">${state.name}<small>${esc(state.gloss)}</small></h2><p>${esc(state.headline)}</p></div><button type="button" class="lf-x" data-cn="dossier-close" aria-label="合上案卷">×</button></header>${facts(state)}<div class="cn-blocks">${BODY[id]({ state, life, settings, now })}${habitsBlock(id, habits)}</div></section>`;
}

export function sealMarkup({ signedIn, status, busy, reset, count }) {
  const intro = '<p>六司记的比通知私密得多。设一句口令，记录先在这台设备上锁好再上云，服务器只存得到打不开的密文。换设备时用同一句口令打开。</p>';
  const form = (name, title, hint, button, extra = '') => `<form class="cn-seal-form" data-cn-form="${name}"><label>${title}<input type="password" name="phrase" minlength="${name === 'seal-open' ? 1 : 8}" maxlength="200" autocomplete="${name === 'seal-open' ? 'current-password' : 'new-password'}" required></label><button type="submit" class="lf-primary"${busy ? ' disabled' : ''}>${busy ? '正在锁…' : button}</button>${extra}</form><p class="lf-hint">${hint}</p>`;
  let body;
  if (!signedIn) body = `${intro}<p class="lf-hint">现在只存在这台设备的浏览器里，共 ${count} 条。登录之后才能同步。</p>`;
  else if (reset) body = `<p>换一方新印会清空云端那份密文，用这台设备上的 ${count} 条重新来过。其他设备要用新口令再打开一次。</p>${form('seal-reset', '新的口令', '至少 8 个字，一句话最容易记。', '清空云端，换新印', '<button type="button" class="lf-link" data-cn="seal-back">算了</button>')}`;
  else if (status.state === 'open') body = `<p class="cn-seal-on"><b>已加密同步</b>${count} 条${status.waiting ? `，${status.waiting} 条待上传` : '，都已上云'}${status.at ? `，${beijingClock(status.at)} 对过一遍` : ''}。</p>${status.error ? `<p class="lf-warn">${esc(status.error)}</p>` : ''}<div class="lf-actions"><button type="button" class="lf-quiet" data-cn="seal-sync">现在对一遍</button><button type="button" class="lf-link" data-cn="seal-forget">这台设备不再记住口令</button><button type="button" class="lf-link" data-cn="seal-reset">换一方新印</button><button type="button" class="lf-link" data-cn="seal-remove">关掉同步，删除云端密文</button></div>`;
  else if (status.state === 'locked') body = `<p>云端已经有一份锁好的记录，输入当初的口令就能打开。</p>${status.error ? `<p class="lf-warn">${esc(status.error)}</p>` : ''}${form('seal-open', '口令', '口令只在这台设备上用来开锁，不会发出去。', '打开', '<button type="button" class="lf-link" data-cn="seal-reset">忘了口令</button>')}`;
  else body = `${intro}${status.error ? `<p class="lf-warn">${esc(status.error)}</p>` : ''}${form('seal-new', '设一句口令', '至少 8 个字，一句话最容易记。口令丢了，云端那份谁也打不开，本机的不受影响。', '落印，开始同步')}`;
  return `<section class="cn-seal" aria-labelledby="cnSealTitle"><i class="cn-seal-mark" aria-hidden="true">${status?.state === 'open' ? '印' : '封'}</i><div><h2 id="cnSealTitle">印信</h2>${body}</div></section>`;
}
export const councilOffices = { OFFICES, OFFICE_IDS, HOUR };
