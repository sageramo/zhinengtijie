/**
 * 学业核算的网页一侧（第二阶段）：挑出要发的最少字段、说明发什么、调用后端、核对回来的结果。
 * 学分规则全部在后端；这里不加减学分，也不判断能否毕业。没有 DOM 与存储。
 */
import { compareTerms, designated, groupConflicts, groupsForAttempt, groupsForSubstitution } from './academic-import.js';

export const ACADEMIC_CAPABILITY = 'academic_progress_v1';
export const GROUP_STATES = { met: '已满足', in_progress: '在修可覆盖', gap: '仍缺', pending: '待核' };

const live = item => item.status === 'passed' || item.status === 'in_progress';
/** 这份方案用得上的替代声明：被替代的课在方案里。 */
const declaredFor = (ids, substitutions) => substitutions.filter(item => ids.has(item.to_course_id));
/** 方案外的课平时不发；一旦用来替代方案里的课，就必须让后端看见，否则那一组会被误报。 */
const relevant = (ids, substitutions) => {
  const stand = new Set(declaredFor(ids, substitutions).filter(item => item.status !== 'rejected').map(item => item.from_course_id));
  return item => !item.course_id || ids.has(item.course_id) || ids.has(item.substitute_for) || stand.has(item.course_id);
};

/**
 * 约定 v1 的 request。方案名、建议学期、替代理由、与方案无关的记录都留在本机。
 * 缺课程号的记录照实发 null：后端把可能受影响的组标成待核；不发的话，那一组会被误报成仍缺。
 */
export function buildRequest(plan, attempts, substitutions = []) {
  const ids = new Set(plan.courses.map(course => course.id));
  // 对不上的归组由 groupConflicts 拦下，不会走到发送；这里只可能省略不计入任何组的记录（未通过、退课、被驳回的替代）的归组。
  const groupOf = (item, options) => { const id = designated(item, plan); return id && options.includes(id) ? { group_id: id } : {}; };
  const declared = declaredFor(ids, substitutions);
  return {
    schema_version: 1,
    plan: {
      id: plan.id, version: plan.version, source: plan.source,
      groups: plan.groups.map(group => ({ id: group.id, label: group.label, kind: group.kind,
        ...(group.kind === 'choose' ? { min_courses: group.min_courses } : {}), ...(group.kind === 'credits' ? { min_credits: group.min_credits } : {}), course_ids: group.course_ids,
        ...(group.exclusive_group_ids?.length ? { exclusive_group_ids: group.exclusive_group_ids } : {}), ...(group.rule_text ? { manual_rules: [group.rule_text] } : {}) })),
      courses: plan.courses.map(({ id, title, credits }) => ({ id, title, credits })),
      ...(plan.unrecognized_rules?.length ? { unrecognized_rules: plan.unrecognized_rules } : {}),
    },
    attempts: attempts.filter(relevant(ids, substitutions)).map(item => ({ id: item.id, course_id: item.course_id || null, term: item.term, status: item.status,
      ...(!item.course_id && item.title ? { title: item.title } : {}), ...(item.credits ? { credits: item.credits } : {}), ...groupOf(item, groupsForAttempt(plan, item)),
      ...(ids.has(item.substitute_for) ? { substitute_for: item.substitute_for } : {}) })),
    ...(declared.length ? { substitutions: declared.map(item => ({ id: item.id, from_course_id: item.from_course_id, to_course_id: item.to_course_id, status: item.status, ...groupOf(item, groupsForSubstitution(plan, item)) })) } : {}),
  };
}
/**
 * 没法安全交给后端的情形：替代一门方案里没有的课，或指定的归组和方案对不上。
 * 去掉这些内容照算会得出错误的结论，所以整份先不核算，说清原因。
 */
export function blockedBy(plan, attempts, substitutions = []) {
  const ids = new Set(plan.courses.map(course => course.id));
  const nameOf = item => plan.courses.find(course => course.id === item.course_id)?.title || item.title || item.course_id;
  const targets = item => [item.substitute_for, ...substitutions.filter(entry => item.course_id && entry.from_course_id === item.course_id && entry.status !== 'rejected').map(entry => entry.to_course_id)].filter(Boolean);
  return [...new Set([...attempts.filter(item => live(item) && (!item.course_id || ids.has(item.course_id))).flatMap(item => targets(item).filter(id => !ids.has(id)).map(id => `《${nameOf(item)}》声明替代课程 ${id}，但这份方案里没有 ${id}。`)), ...groupConflicts(plan, attempts, substitutions).map(item => item.text)])];
}
/** 缺课程号（发去但只能待核）与不在方案里（不发）的修读记录，界面上要照实说。 */
export function leftOut(plan, attempts, substitutions = []) {
  const used = relevant(new Set(plan.courses.map(course => course.id)), substitutions);
  return { missing: attempts.filter(item => !item.course_id), outside: attempts.filter(item => !used(item)) };
}
/** 内容指纹：记录改过以后，旧结果不能再冒充当前结果。 */
export function fingerprint(payload) {
  const text = JSON.stringify(payload);
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  return `${text.length}-${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

const strings = value => (Array.isArray(value) ? value.filter(item => typeof item === 'string') : []);
/** 回来的结果必须对得上发出去的这一份，否则不采用。 */
export function readResponse(payload, response) {
  const bad = () => { throw Object.assign(new Error('服务返回的结果和这份方案对不上，没有采用。请重试，或等服务更新。'), { code: 'academic_mismatch' }); };
  if (response?.schema_version !== 1 || response.plan_id !== payload.plan.id || response.plan_version !== payload.plan.version || !Array.isArray(response.groups)) bad();
  const attempts = new Set(payload.attempts.map(item => item.id));
  const courses = new Set(payload.plan.courses.map(item => item.id));
  const groupIds = new Set(payload.plan.groups.map(item => item.id));
  const known = (ids, set) => { const all = strings(ids); if (!all.every(id => set.has(id))) bad(); return all; };
  const groups = payload.plan.groups.map(({ id }) => {
    const found = response.groups.filter(group => group?.id === id);
    if (found.length !== 1 || !Object.hasOwn(GROUP_STATES, found[0].state)) bad();
    const [group] = found;
    return { id, state: group.state, counted: known(group.counted, attempts), in_progress: known(group.in_progress, attempts),
      missing_courses: Number.isInteger(group.missing_courses) ? group.missing_courses : null, missing_credits: typeof group.missing_credits === 'string' ? group.missing_credits : null };
  });
  if (response.groups.length !== groups.length) bad();
  return {
    groups,
    pending: (Array.isArray(response.pending) ? response.pending : []).map(item => ({ code: String(item?.code || ''), group_ids: strings(item?.group_ids).filter(id => groupIds.has(id)), attempt_ids: strings(item?.attempt_ids).filter(id => attempts.has(id)), message: String(item?.message || '证据不足，需要人工核对。').slice(0, 300) })),
    suggestions: (Array.isArray(response.suggestions) ? response.suggestions : []).filter(item => groupIds.has(item?.group_id) && typeof item.title === 'string' && item.title.trim())
      .map(item => ({ group_id: item.group_id, kind: String(item.kind || 'check'), course_id: courses.has(item.course_id) ? item.course_id : null, title: item.title.trim().slice(0, 120) })),
  };
}

/** 每门课此刻处于什么状态：只把后端认定的记录连回课程，用来按学期排开。 */
export function courseStates(plan, attempts, result) {
  const courseOf = new Map(attempts.map(item => [item.id, item.course_id]));
  const states = new Map();
  const set = (id, state) => { if (id && !states.has(id)) states.set(id, state); };
  const byGroup = new Map(result.groups.map(group => [group.id, group]));
  for (const item of result.pending) for (const id of item.attempt_ids) set(courseOf.get(id), 'pending');
  for (const group of result.groups) for (const id of group.counted) set(courseOf.get(id), 'passed');
  for (const group of result.groups) for (const id of group.in_progress) set(courseOf.get(id), 'in_progress');
  for (const group of plan.groups) for (const id of group.course_ids) if (byGroup.get(group.id).state === 'pending') set(id, 'pending');
  for (const group of plan.groups) if (group.kind === 'all') for (const id of group.course_ids) set(id, 'missing');
  for (const course of plan.courses) set(course.id, 'optional'); // 选修候选：没修也不等于缺
  return states;
}
export function termColumns(plan, states) {
  const terms = [...new Set(plan.courses.map(course => course.term).filter(Boolean))].sort(compareTerms);
  return { columns: terms.map(term => ({ term, courses: plan.courses.filter(course => course.term === term).map(course => ({ ...course, state: states.get(course.id) })) })), untimed: plan.courses.filter(course => !course.term) };
}

/** 一次只认最后一次点击：账号、服务、方案版本、内容或序号变了，迟到的回答与报错都丢掉。 */
export function createAcademicProgress({ context, ensureHealth, request, loading, success, failure }) {
  let sequence = 0;
  function cancel() { sequence += 1; loading(false); }
  async function run() {
    const ticket = ++sequence;
    const sent = context();
    if (!sent.payload) return;
    const current = () => {
      const now = context();
      return ticket === sequence && now.scope === sent.scope && now.token === sent.token && now.base === sent.base && now.fingerprint === sent.fingerprint;
    };
    loading(true);
    try {
      if (!sent.token) throw Object.assign(new Error('登录后才能在线核算。整理、导入导出和删除不受影响。'), { code: 'academic_login' });
      const health = await ensureHealth(sent.base);
      if (!current()) return;
      if (!health.capabilities.includes(ACADEMIC_CAPABILITY)) throw Object.assign(new Error('当前服务还不支持学业核算，等服务更新后再试。本机整理、导入导出和删除照常可用。'), { code: 'academic_unsupported' });
      const response = await request('/api/v3/academic/progress', sent.payload, sent.base, 20000);
      if (!current()) return;
      success(readResponse(sent.payload, response), sent);
    } catch (error) {
      if (current()) failure(error, sent);
    } finally {
      if (ticket === sequence) loading(false);
    }
  }
  return { run, cancel };
}
