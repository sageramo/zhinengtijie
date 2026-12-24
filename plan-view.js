/**
 * 培养方案页的样子（v4.5）：一株老梅，一根枝是一个学期，一门必修课是一朵花，过了就点红。只产出 HTML。
 * 枝干与花是底图（assets/mei/），花落在哪由下面量好的枝条走向算；坐标都是底图宽高的百分比。
 */
import { compareTerms } from './academic-import.js';
import { amount, courseRecords, lookUp, readTerm, termName } from './plan-core.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

// ---- 梅图 --------------------------------------------------------------------------------------------------
/** 九根枝，从树根到梢头。line 的第一条是主枝，其余是小杈；spare 是枝上挤不下时再开到老干上的几处；label 是学期名落笔的地方。 */
const LIMBS = [
  { line: [[[6.7, 81], [7, 68.9], [5.3, 62], [4.4, 56], [4.4, 51.2]], [[7.3, 73.2], [9.2, 68], [9.7, 66.3], [12.1, 64.6], [14.8, 61.7]], [[5.2, 82.7], [4.6, 77.5], [3.4, 72.8]]], label: [5.4, 45.4] },
  { line: [[[15.4, 74.1], [15.4, 68.5], [17.2, 65], [18.9, 56.8], [21.3, 51.7], [23.6, 46.5], [24.5, 40.1], [25.4, 33.6]], [[18.2, 59.4], [17.8, 53.4], [18, 49.1]], [[17.9, 64.2], [20.1, 61.6], [21.2, 59.6]]], label: [25.4, 28] },
  { line: [[[25.9, 74.5], [27.7, 68], [28, 62.9], [29.3, 59.9], [30.3, 56.2]], [[28, 67.2], [30.5, 64.2], [31.7, 59.9], [33.7, 56.6]], [[29.3, 56.8], [29, 52.5], [29.2, 48.8]]], spare: [[[27.6, 75.2], [30.6, 73], [33.4, 70], [35.6, 67.2]], [[24.6, 75.4], [22.6, 76.6], [20.4, 77.4]]], label: [31.4, 43.4] },
  { line: [[[39.5, 60.3], [39.5, 53.4], [41.7, 47.4], [42.6, 43.1], [45.1, 40.5], [47.2, 37], [49.2, 35.3], [50.6, 31], [51.6, 27.1]], [[39.5, 51.7], [38.8, 46.5], [37.8, 43.5], [36.2, 41.3]], [[45.1, 41.2], [47.7, 41.3], [50, 39.6]]], label: [51.6, 21.4] },
  { line: [[[40.2, 70.6], [44.1, 68.9], [46.5, 71.1], [49.2, 74.5], [50.4, 74.9], [51.8, 81], [55.2, 84.8], [57.7, 87.4], [60.1, 88.3]], [[46.5, 71.9], [47.2, 76.2], [48.9, 79.4]], [[45.1, 69.1], [47.7, 67.4], [49.4, 68], [52.3, 70.5]], [[52.7, 83.1], [54.4, 88.7]]], label: [66.4, 88.8] },
  { line: [[[55.2, 52.5], [57.7, 46.5], [58.9, 42.2], [62.5, 38.8], [65.4, 36.6], [67.6, 34], [69.8, 28.4], [71.5, 24.1], [73.4, 14.6]], [[58.8, 41.3], [59.2, 35.3], [60.3, 32.3]], [[65.4, 37.5], [68.6, 37.7], [72.9, 34]], [[58.4, 46.9], [61, 46.1], [63.1, 44.2]]], label: [73.4, 8.8] },
  { line: [[[64.2, 61.2], [65.4, 65.5], [66.4, 69.8], [69.8, 72.8], [73.2, 78.4], [77.5, 80.5], [81.9, 82.5], [83.8, 82.1]], [[67.1, 71.5], [67.6, 77.5], [69.5, 81.8]], [[70.7, 73.2], [73.6, 73.9]], [[74, 79.2], [75.6, 82.5]]], label: [88.4, 82.2] },
  { line: [[[69.8, 60.3], [73.2, 57.3], [77.5, 57.7], [80.4, 59], [83.3, 62], [88.1, 63.9]], [[83.1, 60.7], [85.3, 60.3]]], label: [92.6, 65.6] },
  { line: [[[74.4, 65], [76.8, 61.2], [79.5, 57.3], [83.1, 54.3], [86.7, 52.5], [88.7, 50.1], [91.6, 43.5], [93.5, 40.1], [95, 35.7]], [[76.6, 60.3], [77.5, 54.3], [80.3, 47.5]], [[86.5, 53.1], [89.6, 53.4], [92.4, 51.5]]], label: [94.4, 29.6] },
];
const TALL = 9 / 16; // 底图高比宽
/** 学期不满九个时，先用哪几根枝：挑站得开的。 */
const ORDER = [3, 1, 5, 8, 0, 4, 6, 7, 2];
export const limbsFor = count => ORDER.slice(0, Math.min(count, LIMBS.length)).sort((a, b) => a - b);
const POSES = [0, 1, 3, 2, 0, 4, 1, 6, 2, 0, 5, 1, 2];
const seeded = text => { let hash = 2166136261; for (const char of text) hash = Math.imul(hash ^ char.codePointAt(0), 16777619); return () => { hash = Math.imul(hash ^ (hash >>> 15), 2246822507) >>> 0; hash ^= hash >>> 13; return (hash >>> 0) / 4294967296; }; };
const measure = line => { const steps = []; let total = 0; for (let index = 1; index < line.length; index += 1) { const [x0, y0] = line[index - 1]; const [x1, y1] = line[index]; const size = Math.hypot(x1 - x0, (y1 - y0) * TALL); steps.push({ x0, y0, x1, y1, size, from: total }); total += size; } return { steps, total }; };
function along({ steps, total }, at) {
  const goal = Math.min(total, Math.max(0, at)); const step = steps.find(item => goal <= item.from + item.size) || steps[steps.length - 1]; const part = step.size ? (goal - step.from) / step.size : 0;
  return { x: step.x0 + (step.x1 - step.x0) * part, y: step.y0 + (step.y1 - step.y0) * part, nx: -((step.y1 - step.y0) * TALL) / (step.size || 1), ny: (step.x1 - step.x0) / (step.size || 1) };
}
/** 一根枝上排 count 朵花：少就开在梢头，多就顺着主枝与小杈铺开，左右错落。 */
export function seatFlowers(limb, count) {
  const { line, spare = [] } = LIMBS[limb]; const lines = line.map(measure); const main = lines[0]; const seats = [];
  if (!count) return { seats, size: 3 };
  const extra = spare.map(measure); const few = count <= 3; const lead = path => (extra.includes(path) ? 0 : path === main ? .2 : .3) * path.total;
  const length = list => list.reduce((sum, path) => sum + path.total - lead(path), 0); let paths = few ? [main] : lines;
  if (!few && length(lines) / count < 2.4) paths = [...lines, ...extra];
  const room = few ? main.total * .62 : length(paths); const gap = room / count;
  if (few) for (let index = 0; index < count; index += 1) seats.push({ path: main, at: main.total - gap * (index + .12), end: index === 0 });
  else {
    let carry = gap / 2;
    for (const path of paths) { let at = lead(path) + carry; while (at < path.total + .001 && seats.length < count) { seats.push({ path, at, end: at > path.total - gap * .5 }); at += gap; } carry = at - path.total; if (carry > gap) carry = gap / 2; }
    while (seats.length < count) seats.push({ path: main, at: main.total * (.24 + .1 * (count - seats.length)), end: false });
  }
  const size = Math.max(2.05, Math.min(3.3, gap * 1.18));
  return { size, seats: seats.map(({ path, at, end }, index) => { const spot = along(path, at); const off = end ? 0 : (index % 2 ? 1 : -1) * size * .27; return { x: spot.x + spot.nx * off, y: spot.y + (spot.ny * off) / TALL }; }) };
}
/** 把学期分到枝上；多过九个时，小学期并进前一根枝，再多就都落在最后一根。 */
export function branchesOf(terms) {
  const out = terms.filter(term => term.courses.length || term.waiting.length).map(term => ({ key: term.key, name: term.name, terms: [term] }));
  while (out.length > LIMBS.length) {
    const small = out.findIndex((branch, index) => index && readTerm(branch.key)?.n >= 3); const at = small > 0 ? small : out.length - 1;
    out[at - 1].terms.push(...out[at].terms); out.splice(at, 1);
  }
  const limbs = limbsFor(out.length);
  return out.map((branch, index) => ({ ...branch, limb: limbs[index], now: branch.terms.some(term => term.now), courses: branch.terms.flatMap(term => term.courses), waiting: branch.terms.flatMap(term => term.waiting) }));
}
export const SAID = { passed: '过了', in_progress: '在修', failed: '没过', none: '没记录' };
const petals = '<i></i><i class="is-red"></i>';
export const flower = (status, pose = 0) => `<span class="mei-f is-${status}" style="--k:${pose}" aria-hidden="true">${petals}</span>`;
/** compact：知己里的缩影，只有枝和花，不能点。 */
export function treeMarkup(model, { term = '', compact = false } = {}) {
  let order = 0;
  const branches = model ? branchesOf(model.terms) : [];
  const flowers = branches.map(branch => {
    const items = [...branch.waiting.map(set => ({ set })), ...branch.courses.map(course => ({ course }))]; const { seats, size } = seatFlowers(branch.limb, items.length);
    return items.map(({ course, set }, index) => {
      const id = course?.id || `set:${set.key}`; const random = seeded(id); const pose = set ? 6 : POSES[Math.floor(random() * POSES.length)]; const turn = Math.round((random() - .5) * (pose > 3 ? 36 : 140)); order += 1;
      const style = `left:${seats[index].x.toFixed(2)}%;top:${seats[index].y.toFixed(2)}%;--s:${size.toFixed(2)};--r:${turn}deg;--k:${pose};--i:${order}`;
      if (compact) return `<span class="mei-f is-${course?.status || 'choice'}" style="${style}">${petals}</span>`;
      const name = course ? `${course.title} · ${SAID[course.status]}` : `${set.name} · 还没选`;
      return `<button type="button" tabindex="-1" class="mei-f is-${course?.status || 'choice'}${course && !course.required ? ' is-extra' : ''}" style="${style}" data-pl-flower="${esc(id)}" data-name="${esc(name)}">${petals}</button>`;
    }).join('');
  }).join('');
  const labels = compact ? '' : branches.map(branch => { const [x, y] = LIMBS[branch.limb].label; const all = branch.courses.length; const done = branch.courses.filter(course => course.status === 'passed').length;
    return `<button type="button" class="mei-term${branch.now ? ' is-now' : ''}" style="left:${x}%;top:${y}%" data-pl-term="${esc(branch.key)}" aria-pressed="${branch.terms.some(item => item.key === term)}"><b>${esc(branch.name)}</b><small>${done}/${all}${branch.now ? ' · 现在' : ''}</small></button>`; }).join('');
  return `<div class="mei${compact ? ' is-compact' : ''}"${compact ? ' aria-hidden="true"' : ''}><img class="mei-branch" src="./assets/mei/branch.webp" width="2000" height="1125" alt="" decoding="async"><div class="mei-flowers"${compact ? '' : ' aria-hidden="true"'}>${flowers}</div>${labels}</div>`;
}
/** 树的骨架：骨架没变就只改花的颜色，花才有得开。 */
export const treeShape = model => (model ? branchesOf(model.terms).map(branch => `${branch.key}:${branch.waiting.map(set => set.key)}:${branch.courses.map(course => course.id)}`).join('|') : 'bare');

// ---- 一门课 ------------------------------------------------------------------------------------------------
const poseOf = id => POSES[Math.floor(seeded(id)() * POSES.length)];
/** here：正看着哪个学期，那个学期就不必每行再写一遍。 */
const whereOf = (course, entry, here = '') => {
  const latest = course.records[0]; const at = latest && course.status !== 'none' ? `${termName(latest.term, entry)}${SAID[course.status]}` : '';
  return [course.credits && `${esc(course.credits)} 学分`, course.groups.length ? course.groups.map(group => esc(group.label)).join('、') : course.inPlan === false ? '不在这份方案里' : '', esc(at || (course.term && course.term !== here ? `学校排在${termName(course.term, entry)}` : '')), course.substituted ? '有替代声明' : ''].filter(Boolean).join(' · ');
};
/** 三种状态和「重置」都明着写出来：行里、树上点开的花，是同一组按钮。 */
const statusButtons = course => ['passed', 'in_progress', 'failed'].map(name => `<button type="button" data-pl-mark="${name}" data-id="${esc(course.id)}" aria-pressed="${course.status === name}" aria-label="${esc(course.title)}，${SAID[name]}">${SAID[name]}</button>`).join('')
  + `<button type="button" class="pl-reset" data-pl="reset" data-id="${esc(course.id)}" aria-label="${esc(course.title)}，重置成没记录"${course.status === 'none' ? ' disabled' : ''}>重置</button>`;
export function courseRow(course, { entry = 0, fresh = null, here = '' } = {}) {
  const words = `<div><b>${esc(course.title)}</b><small>${whereOf(course, entry, here)}</small></div>`;
  if (!course.id || course.inPlan === false) return `<li class="pl-course is-${course.status}">${flower(course.status, poseOf(course.title))}${words}</li>`;
  return `<li class="pl-course is-${course.status}${fresh?.has(course.id) ? ' is-fresh' : ''}"><span class="pl-dot" aria-hidden="true">${flower(course.status, poseOf(course.id))}</span>${words}<span class="pl-ops" role="group" aria-label="${esc(course.title)}修得怎样">${statusButtons(course)}</span></li>`;
}
const rows = (courses, context) => `<ul class="pl-rows">${courses.map(course => courseRow(course, context)).join('')}</ul>`;
/** 树上点开一朵花 */
export function flowerCard(course, entry) {
  return `<p><b>${esc(course.title)}</b><small>${whereOf(course, entry)}</small></p><div>${statusButtons(course)}</div>`;
}
export function answerMarkup(plan, attempts, substitutions, query, entry = 0) {
  const found = lookUp(plan, attempts, substitutions, query);
  if (!found) return '';
  if (!found.total) return `<p class="pl-none">${found.title ? `${esc(found.title)}：一门也没有。` : `方案和修读记录里没有「${esc(String(query).trim())}」。换个简称，或者打课程号试试。`}</p>`;
  return `${found.title ? `<p class="pl-found">${esc(found.title)}，${found.total} 门</p>` : ''}${rows(found.courses, { entry })}${found.total > found.courses.length ? `<p class="pl-none">还有 ${found.total - found.courses.length} 门，打具体一点就能找到。</p>` : ''}`;
}

// ---- 页头与要用户定的事 --------------------------------------------------------------------------------------
const picker = set => `<span class="pl-pick" role="group" aria-label="${esc(set.name)}修哪一组">${set.options.map(option => `<button type="button" data-pl-pick="${esc(option.id)}" aria-pressed="${option.id === set.picked}" title="${esc(option.label)}">${esc(option.short)}</button>`).join('')}</span>`;
const listed = names => (names.length > 2 ? `${names[0]}到${names[names.length - 1]}` : names.join('和'));
export function askMarkup(model, hushed, doubts = []) {
  const lines = doubts.length ? [`<li><p><b>有 ${doubts.length} 处，两台设备记得不一样。</b>先照这台的：${doubts.map(item => `${esc(item.what)}这台是${esc(item.mine)}，另一台是${esc(item.theirs)}`).join('；')}。不对的话，点那一门改过来。</p><span class="pl-acts"><button type="button" class="primary-button" data-pl="doubts-seen">核对过了</button></span></li>`] : [];
  lines.push(...model.waiting.map(set => `<li><p><b>${esc(set.name)}是${'零一二三四五六七八九十'[set.options.length] || set.options.length}选一。</b>你修的是哪一组？选好以后，其余几组不算缺。</p>${picker(set)}</li>`));
  if (model.overdue.length && !hushed.has('overdue')) {
    const names = [...new Set([...model.overdue].sort((a, b) => compareTerms(a.term, b.term)).map(course => termName(course.term, model.entry)))];
    lines.push(`<li><p><b>${esc(listed(names))}还有 ${model.overdue.length} 门没记录。</b>都过了就一次点红；有没过的，先单独点出来。</p><span class="pl-acts"><button type="button" class="primary-button" data-pl="all-passed">都过了，点红</button><button type="button" class="text-button" data-pl-hush="overdue">先不点</button></span></li>`);
  }
  if (model.matched.length && !hushed.has('matched')) lines.push(`<li><p><b>课表里有 ${model.matched.length} 门对得上。</b>${esc(model.matched.slice(0, 3).map(course => course.title).join('、'))}${model.matched.length > 3 ? '等' : ''}，这学期正在上。</p><span class="pl-acts"><button type="button" class="primary-button" data-pl="all-doing">标成在修</button><button type="button" class="text-button" data-pl-hush="matched">先不标</button></span></li>`);
  return lines.length ? `<ul class="pl-asks">${lines.join('')}</ul>` : '';
}
export function headMarkup(model, { query = '' } = {}) {
  if (!model) return `<h2>培养方案</h2><p class="pl-lead">放进来以后，这里会长成一株梅：一根枝是一个学期，一门必修课是一朵花，过了就点红。</p>`;
  return `<h2>培养方案</h2><p class="pl-lead">${esc(model.plan.label)} · ${esc(model.plan.version)}</p>
    <p class="pl-sum"><span><b data-pl-count="passed">${model.passed}</b><i>/ ${model.required.length}</i>门必修过了</span><span><b data-pl-count="doing">${model.doing}</b>门在修</span>${model.extra ? `<span><b data-pl-count="extra">${model.extra}</b>门选修过了</span>` : ''}</p>
    <div class="pl-ask"><label class="sr-only" for="planAsk">查一门课</label><input id="planAsk" type="search" data-pl-ask maxlength="60" autocomplete="off" value="${esc(query)}" placeholder="查一门课，或者问还缺什么"></div>`;
}
export const legend = `<p class="mei-key" aria-hidden="true">${flower('passed')}过了${flower('in_progress')}在修${flower('none')}没记录</p>`;
const VIEWS = { term: '按学期', group: '按课组', audit: '核算', manage: '整理方案' };
export const tabsMarkup = (view, { marked = 0, sure = false } = {}) => `<div class="pl-tabs" role="group" aria-label="怎么看">${Object.entries(VIEWS).map(([key, name]) => `<button type="button" data-pl-view="${key}" aria-pressed="${key === view}">${name}</button>`).join('')}${marked ? `<button type="button" class="pl-wipe${sure ? ' is-sure' : ''}" data-pl="reset-all">${sure ? `再点一次，清掉 ${marked} 门的标记` : '全部重置'}</button>` : ''}</div>`;

// ---- 按学期 ------------------------------------------------------------------------------------------------
export function termMarkup(model, { term: key, openElective = {}, fresh = null }) {
  const term = model.terms.find(item => item.key === key) || model.terms[0];
  if (!term) return '<p class="pl-none">这份方案还没有课程。去「整理方案」里加。</p>';
  const context = { entry: model.entry, fresh, here: term.key }; const required = term.courses.filter(course => course.required); const extra = term.courses.filter(course => !course.required);
  const credits = amount(required.reduce((sum, course) => sum + (Number(course.credits) || 0), 0)); const left = term.courses.filter(course => !['passed', 'failed'].includes(course.status));
  const open = openElective[term.key] ?? term.now; const place = model.terms.indexOf(term); const beside = [model.terms[place - 1], model.terms[place + 1]];
  return `<section class="pl-term" aria-labelledby="planTerm"><header><div><h3 id="planTerm">${esc(term.name)}</h3><p>${required.length ? `必修 ${required.length} 门，共 ${credits} 学分` : '没有排必修课'}${term.now ? '，就是这学期' : ''}</p></div>
    <span class="pl-acts">${(term.past || term.now) && left.length ? `<button type="button" class="text-button" data-pl="term-passed" data-id="${esc(term.key)}">这学期都过了</button>` : ''}${term.courses.some(course => course.status !== 'none') ? `<button type="button" class="text-button is-quiet" data-pl="term-reset" data-id="${esc(term.key)}">这学期重置</button>` : ''}${beside.map((next, index) => (next ? `<button type="button" class="pl-turn" data-pl-term="${esc(next.key)}">${index ? '' : '‹ '}${esc(next.name)}${index ? ' ›' : ''}</button>` : '')).join('')}</span></header>
    ${term.waiting.map(set => `<div class="pl-set"><p><b>${esc(set.name)}</b><small>几组里只修一组，先选你的</small></p>${picker(set)}</div>`).join('')}
    ${required.length ? rows(required, context) : ''}${extra.length ? `<h4>选修，已经记下的</h4>${rows(extra, context)}` : ''}
    ${term.elective.length ? `<button type="button" class="pl-more" data-pl-elective="${esc(term.key)}" aria-expanded="${open}">学校建议这学期选的，${term.elective.length} 门</button>${open ? rows(term.elective, context) : ''}` : ''}</section>`;
}

// ---- 按课组 ------------------------------------------------------------------------------------------------
const goal = group => (group.kind === 'credits' ? `要修满 ${amount(group.aim)} 学分` : group.kind === 'choose' ? `要选 ${group.aim} 门` : group.kind === 'all' ? `${group.courses.length} 门全修，共 ${amount(group.credits)} 学分` : group.rule || '这一组的规则没有认出来，要看学校说明');
const tally = group => { const unit = group.unit === 'credits' ? '学分' : '门'; return `${group.aim ? `<b>${amount(group.passed)}</b> / ${amount(group.aim)} ${unit}` : group.passed ? `<b>${amount(group.passed)}</b> ${unit}` : ''}${group.doing ? `<small>在修 ${amount(group.doing)}</small>` : ''}`; };
const STATE = { passed: 0, in_progress: 1, failed: 2, none: 3 };
export function groupMarkup(model, { openGroup = '', filter = '', result = null, fresh = null, states = {} }) {
  const context = { entry: model.entry, fresh };
  const block = group => {
    const open = openGroup === group.id; const verdict = result?.groups.find(item => item.id === group.id); const share = group.aim ? [group.passed, group.passed + group.doing].map(value => Math.min(1, value / group.aim).toFixed(3)) : null;
    const gap = verdict && (verdict.state === 'gap' && verdict.missing_courses !== null ? `还缺 ${verdict.missing_courses} 门` : verdict.state === 'gap' && verdict.missing_credits !== null ? `还缺 ${verdict.missing_credits} 学分` : states[verdict.state]);
    const word = filter.trim().toLowerCase(); const sorted = [...group.courses].sort((a, b) => STATE[a.status] - STATE[b.status] || compareTerms(a.term || '9', b.term || '9')); const hit = word ? sorted.filter(course => `${course.title}${course.id}`.toLowerCase().includes(word)) : sorted;
    const body = !open ? '' : `<div class="pl-inside">${group.rule && group.kind !== 'manual_rule' ? `<p class="pl-none">学校另有要求：${esc(group.rule)}</p>` : ''}${group.courses.length > 12 ? `<label class="sr-only" for="planFilter">在这一组里找</label><input id="planFilter" type="search" data-pl-filter maxlength="40" autocomplete="off" value="${esc(filter)}" placeholder="在这 ${group.courses.length} 门里找">` : ''}<div data-pl-hits>${hitsMarkup(hit, context)}</div></div>`;
    return `<li class="pl-group is-${group.kind}${open ? ' is-open' : ''}"><button type="button" class="pl-group-head" data-pl-group="${esc(group.id)}" aria-expanded="${open}"><span><b>${esc(group.label)}</b><small>${esc(goal(group))}</small></span><em>${tally(group)}${gap ? `<small class="is-${verdict.state}">核算：${esc(gap)}</small>` : ''}</em>
      ${group.kind === 'all' && group.courses.length <= 24 ? `<span class="pl-buds">${group.courses.map(course => flower(course.status, poseOf(course.id))).join('')}</span>` : share ? `<span class="pl-ink" style="--p:${share[0]};--d:${share[1]}"></span>` : ''}</button>${body}</li>`;
  };
  const sets = model.sets.map(set => `<div class="pl-set is-wide"><p><b>${esc(set.name)}</b><small>${set.options.length} 组只修 1 组${set.picked ? '，选错了可以改' : '，先选你的'}</small></p>${picker(set)}</div>`).join('');
  const must = model.groups.filter(group => group.kind === 'all'); const choose = model.groups.filter(group => ['credits', 'choose'].includes(group.kind)); const vague = model.groups.filter(group => !must.includes(group) && !choose.includes(group));
  const part = (name, note, list, lead = '') => (list.length || lead ? `<section class="pl-part"><header><h3>${name}</h3><p>${note}</p></header>${lead}<ul class="pl-groups">${list.map(block).join('')}</ul></section>` : '');
  return part('必修', '每一门都要过。', must, sets) + part('选修', '修够数就行，挑哪几门由你。', choose) + part('学校没写清的', '方案里没写要修多少，或者规则没认出来，以学校说明为准。', vague);
}
/** 组里的课一次最多摆 40 门，再多就靠找 */
export const hitsMarkup = (courses, context) => (courses.length ? `${rows(courses.slice(0, 40), context)}${courses.length > 40 ? `<p class="pl-none">还有 ${courses.length - 40} 门，打几个字就能找到。</p>` : ''}` : '<p class="pl-none">没有对得上的课。</p>');

// ---- 知己里的入口 ------------------------------------------------------------------------------------------
export function entryMarkup(model, error = '') {
  const tree = treeMarkup(model, { compact: true });
  const line = error ? '方案读不出来，点进去处理。' : model ? `必修过了 ${model.passed} / ${model.required.length} 门${model.doing ? `，在修 ${model.doing} 门` : ''}` : '放进来，就能看清每学期修什么、还缺什么。';
  return `<a class="pl-entry" href="#/courses">${tree}<span><b>${esc(line)}</b><small>${model ? '打开培养方案' : '放进培养方案'}</small></span></a>`;
}
export { courseRecords };
