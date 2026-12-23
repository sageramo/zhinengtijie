/**
 * 培养方案页的数据（v4.5）：每门课现在怎样、几选一选了哪组、哪门课落在哪个学期、每组修到哪。
 * 只数用户点过的记录，不替学校下结论；够不够毕业仍以服务核算为准。没有 DOM 与存储。
 */
import { compareTerms } from './academic-import.js';

// ---- 几选一：互斥的几组只修一组 ----------------------------------------------------------------------------
const LIVE = new Set(['passed', 'in_progress']);
const shared = (words, end = false) => {
  const cut = (word, size) => (end ? word.slice(word.length - size) : word.slice(0, size));
  let size = Math.min(...words.map(word => word.length));
  while (size && words.some(word => cut(word, size) !== cut(words[0], size))) size -= 1;
  return cut(words[0], size);
};
/** 互斥关系连成一片的课组算一处选择。 */
export function choiceSets(plan) {
  const byId = new Map((plan?.groups || []).map(group => [group.id, group])); const seen = new Set(); const sets = [];
  for (const group of byId.values()) {
    if (seen.has(group.id) || !group.exclusive_group_ids?.length) continue;
    const queue = [group.id];
    const ids = new Set();
    while (queue.length) { const id = queue.pop(); if (ids.has(id) || !byId.has(id)) continue; ids.add(id); queue.push(...(byId.get(id).exclusive_group_ids || [])); }
    ids.forEach(id => seen.add(id));
    if (ids.size > 1) sets.push(plan.groups.filter(item => ids.has(item.id)));
  }
  return sets;
}
function describe(plan, groups) {
  const titles = groups.map(group => group.course_ids.map(id => plan.courses.find(course => course.id === id)?.title || '').filter(Boolean));
  const stems = titles.every(list => list.length) ? titles[0].map(title => { let size = title.length; while (size && !titles.every(list => list.some(other => other.startsWith(title.slice(0, size))))) size -= 1; return title.slice(0, size); }) : [];
  const stem = stems.sort((a, b) => b.length - a.length)[0]?.replace(/[\s（(·:：—-]+$/, '') || '';
  const labels = groups.map(group => group.label); const head = shared(labels); const tail = shared(labels.map(label => label.slice(head.length)), true);
  const short = label => label.slice(head.length, label.length - tail.length || undefined).trim() || label;
  return { name: stem.length > 1 ? stem : head.replace(/[\s（(·:：—-]+$/, '') || groups[0].label, options: groups.map(group => ({ id: group.id, label: group.label, short: short(group.label) })) };
}
/**
 * 用户选定的那一份方案：没选的几组连同它们的课都拿掉，选中的那组不再带互斥规则。
 * 没点过选择、但只在其中一组里有记录的，就按那一组算。picks 是选中的课组编号。
 */
export function settlePlan(plan, picks = [], attempts = []) {
  if (!plan) return { plan: null, sets: [] };
  const taken = new Set(attempts.filter(item => LIVE.has(item.status)).map(item => item.course_id));
  const gone = new Set(); const settled = new Set();
  const sets = choiceSets(plan).map(groups => {
    const chosen = groups.find(group => picks.includes(group.id)); const used = groups.filter(group => group.course_ids.some(id => taken.has(id)));
    const picked = (chosen || (used.length === 1 ? used[0] : null))?.id || '';
    if (picked) { settled.add(picked); for (const group of groups) if (group.id !== picked) gone.add(group.id); }
    return { key: groups[0].id, ...describe(plan, groups), picked, guessed: Boolean(picked && !chosen) };
  });
  if (!gone.size) return { plan, sets };
  const groups = plan.groups.filter(group => !gone.has(group.id)).map(group => {
    if (!settled.has(group.id)) return group;
    const { exclusive_group_ids: rivals, rule_text: rule, ...rest } = group;
    const left = String(rule || '').split('；').filter(text => text && !/互斥/.test(text)).join('；');
    return { ...rest, ...(left ? { rule_text: left } : {}) };
  });
  const kept = new Set(groups.flatMap(group => group.course_ids)); const dropped = new Set(plan.groups.filter(group => gone.has(group.id)).flatMap(group => group.course_ids));
  return { plan: { ...plan, groups, courses: plan.courses.filter(course => kept.has(course.id) || !dropped.has(course.id)) }, sets };
}

// ---- 每门课现在怎样 ----------------------------------------------------------------------------------------
const RANK = { passed: 0, in_progress: 1, failed: 2, withdrawn: 3 };
const byRank = (a, b) => RANK[a.status] - RANK[b.status];
/** 方案里的每门课连上它的修读记录；方案外修过的也列出来，标明不在方案里。 */
export function courseRecords(plan, attempts = [], substitutions = []) {
  const courses = plan?.courses || []; const known = new Set(courses.map(course => course.id));
  const own = new Map(); const add = (id, item) => { if (!id) return; if (!own.has(id)) own.set(id, new Set()); own.get(id).add(item); };
  for (const item of attempts) { add(item.course_id, item); add(item.substitute_for, item); }
  const homes = new Map(); for (const group of plan?.groups || []) for (const id of group.course_ids) { if (!homes.has(id)) homes.set(id, []); homes.get(id).push({ id: group.id, label: group.label, required: group.kind === 'all', open: Boolean(group.exclusive_group_ids?.length) }); }
  const stands = new Set(substitutions.filter(item => item.status !== 'rejected').map(item => item.to_course_id));
  const inPlan = courses.map(course => {
    const records = [...(own.get(course.id) || [])].sort(byRank);
    return { id: course.id, title: course.title, credits: course.credits, term: course.term || '', groups: homes.get(course.id) || [], records, status: records[0]?.status || 'none', substituted: stands.has(course.id), inPlan: true };
  });
  const seen = new Map();
  for (const item of attempts) {
    if (item.course_id && known.has(item.course_id)) continue;
    const key = item.course_id || item.title; if (!key) continue;
    const held = seen.get(key) || { id: item.course_id || '', title: item.title || item.course_id, credits: item.credits || '', term: '', groups: [], records: [], status: 'none', substituted: false, inPlan: false };
    held.records.push(item); held.records.sort(byRank); held.status = held.records[0].status; seen.set(key, held);
  }
  return [...inPlan, ...seen.values()];
}

// ---- 查一句 ------------------------------------------------------------------------------------------------
const KINDS = [
  { test: /还缺|没修|未修|还差|剩下|还没上/, title: '还没有记录的必修课', pick: course => course.inPlan && course.status === 'none' && !course.substituted && course.groups.some(group => group.required && !group.open) }, // 几选一还没选定的，不能说缺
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
  if (kind) return cut(kind.title, all.filter(kind.pick).sort((a, b) => compareTerms(a.term || '9', b.term || '9')));
  return { title: '', total: 0, courses: [] };
}

// ---- 学期 --------------------------------------------------------------------------------------------------
const TERM = /^(\d{4})\s*[-–~/]\s*(\d{4})\s*[-–~/]\s*([1-4])$/;
/** 学校的写法「2025-2026-1」认得出学年与第几学期；别的写法照原样显示，也不猜它过没过。 */
export function readTerm(text) {
  const found = TERM.exec(String(text || '').trim());
  return found && Number(found[2]) === Number(found[1]) + 1 ? { year: Number(found[1]), n: Number(found[3]), key: `${found[1]}-${found[2]}-${found[3]}` } : null;
}
/** 此刻是哪个学期（北京时间）：八月起算新学年，二月起算春季学期。 */
export function termNow(ms) {
  const [year, month] = new Date(ms + 8 * 3600000).toISOString().split('-').map(Number);
  const start = month >= 8 ? year : year - 1;
  return `${start}-${start + 1}-${month >= 8 || month === 1 ? 1 : 2}`;
}
export const entryYear = plan => {
  const written = /(20\d{2})\s*级/.exec(`${plan?.version || ''} ${plan?.label || ''}`);
  const years = (plan?.courses || []).map(course => readTerm(course.term)?.year).filter(Boolean);
  return written ? Number(written[1]) : years.length ? Math.min(...years) : 0;
};
const HALF = { 1: '上', 2: '下', 3: '小学期', 4: '小学期' };
export function termName(text, entry = 0) {
  if (!text) return '没标学期';
  const term = readTerm(text); if (!term) return text;
  const grade = entry ? term.year - entry : -1;
  return grade >= 0 && grade < 6 ? `大${'一二三四五六'[grade]}${HALF[term.n]}` : `${term.year} 学年${HALF[term.n]}`;
}

// ---- 一整页要用的 --------------------------------------------------------------------------------------------
const plain = text => String(text || '').normalize('NFKC').replace(/[\s（）()《》「」·]/g, '').toLowerCase();
export const amount = value => String(Math.round(value * 100) / 100);
const weigh = list => list.reduce((sum, course) => sum + (Number(course.credits) || 0), 0);
/** 必修课落在学校排的学期上；选修课等有了记录才算数。还没选定的“几选一”先记一处空位。 */
export function planModel({ plan, sets = [], attempts = [], substitutions = [], now = Date.now(), classes = [] }) {
  const entry = entryYear(plan); const current = termNow(now);
  const open = new Set(sets.filter(set => !set.picked).flatMap(set => set.options.map(option => option.id)));
  const list = courseRecords(plan, attempts, substitutions).filter(course => course.inPlan).map(course => {
    const undecided = course.groups.length > 0 && course.groups.every(group => open.has(group.id));
    const required = !undecided && course.groups.some(group => group.required);
    const state = course.status === 'withdrawn' ? 'none' : course.status; const at = course.records[0]?.term || '';
    return { ...course, status: state, required, undecided, at: state !== 'none' && (readTerm(at) || !course.term) ? at : course.term };
  });
  const byId = new Map(list.map(course => [course.id, course]));
  const required = list.filter(course => course.required); const onTree = list.filter(course => course.required || (!course.undecided && course.status !== 'none'));
  const waiting = sets.filter(set => !set.picked).map(set => {
    const terms = plan.groups.filter(group => set.options.some(option => option.id === group.id)).flatMap(group => group.course_ids.map(id => byId.get(id)?.term)).filter(Boolean).sort(compareTerms);
    return { ...set, term: terms[0] || '' };
  });
  const keys = [...new Set([...onTree.map(course => course.at), ...waiting.map(set => set.term), ...list.filter(course => course.term).map(course => course.term)])].filter(Boolean).sort(compareTerms);
  if (onTree.some(course => !course.at)) keys.push('');
  const terms = keys.map(key => {
    const own = onTree.filter(course => course.at === key); const known = readTerm(key);
    return { key, name: termName(key, entry), courses: own, waiting: waiting.filter(set => set.term === key), now: key === current, past: Boolean(known) && compareTerms(key, current) < 0,
      done: own.filter(course => course.status === 'passed').length, elective: list.filter(course => course.term === key && !course.required && !course.undecided && course.status === 'none') };
  });
  const groups = plan.groups.filter(group => !open.has(group.id)).map(group => {
    const courses = group.course_ids.map(id => byId.get(id)).filter(Boolean); const passed = courses.filter(course => course.status === 'passed'); const doing = courses.filter(course => course.status === 'in_progress');
    const unit = group.kind === 'credits' ? 'credits' : 'courses'; const aim = group.kind === 'credits' ? Number(group.min_credits) || 0 : group.kind === 'choose' ? Number(group.min_courses) || 0 : group.kind === 'all' ? courses.length : 0;
    return { id: group.id, label: group.label, kind: group.kind, rule: group.rule_text || '', unit, aim, courses, passed: unit === 'credits' ? weigh(passed) : passed.length, doing: unit === 'credits' ? weigh(doing) : doing.length, credits: weigh(courses), picked: sets.some(set => set.picked === group.id) };
  });
  // 课表里正在上的课，名字和方案里的一门课完全对得上、又还没有记录的
  const names = new Set(classes.map(plain).filter(Boolean)); const same = new Map();
  for (const course of list) if (!course.undecided && names.has(plain(course.title))) same.set(plain(course.title), [...(same.get(plain(course.title)) || []), course]);
  const matched = [...same.values()].map(twins => (twins.length === 1 ? twins[0] : twins.find(course => course.term === current))).filter(course => course && course.status === 'none');
  return { plan, sets, waiting, terms, groups, list, required, entry, current, matched,
    passed: required.filter(course => course.status === 'passed').length, doing: list.filter(course => course.status === 'in_progress').length, extra: onTree.filter(course => !course.required && course.status === 'passed').length,
    overdue: required.filter(course => course.status === 'none' && !course.substituted && readTerm(course.term) && compareTerms(course.term, current) < 0) };
}
/** 默认翻到的学期：这学期；方案里没有这学期，就是最后一个已经开始的，再不行是第一个。 */
export const openingTerm = model => (model.terms.find(term => term.now) || [...model.terms].reverse().find(term => term.past) || model.terms[0])?.key ?? '';
