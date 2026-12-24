/**
 * 学业数据的本机存储（第二阶段）。每个账号一个独立的键，未登录另有一个；不进清单快照、不进恢复码。
 * 登录后由 academic-sync.js 存进账号，走自己的通道，不和日程混在一起。
 * 每次改动都从存储里重读再写，两个标签页交替编辑不会互相覆盖整份。读不懂的内容原样留着，不当成空白覆盖掉。
 */
import { designate, designated, groupsForAttempt, groupsForSubstitution, newId, normalizeAttempt, normalizePlan, normalizeSubstitution, planKey, sameAttempt, validCredits, validMinimum } from './academic-import.js';
import { choiceSets } from './plan-core.js';

export const ACADEMIC_KEY_PREFIX = 'sixu.academic.v1:';
export const GUEST_SCOPE = 'guest';

/** 账号归属：用户编号由服务随机生成，不含服务地址，将来换服务域名也不会让人以为数据丢了。 */
export function academicScope(session) {
  const who = session?.token && (session.user?.id ?? session.user?.email);
  return who ? `user:${who}` : GUEST_SCOPE;
}
export const emptyAcademic = () => ({ schema: 1, active: '', plans: [], attempts: [], substitutions: [], actions: [] });
export const isEmptyAcademic = state => !state.plans.length && !state.attempts.length && !state.substitutions.length;

export function normalizeState(raw) {
  const plans = [];
  for (const entry of Array.isArray(raw.plans) ? raw.plans : []) {
    const plan = normalizePlan(entry?.plan);
    if (!plan.id || !plan.version || plans.some(item => planKey(item.plan) === planKey(plan))) continue;
    const result = entry.result && typeof entry.result.fingerprint === 'string' && entry.result.response ? entry.result : null;
    const picks = (Array.isArray(entry.picks) ? entry.picks : []).filter(id => plan.groups.some(group => group.id === id && group.exclusive_group_ids?.length));
    plans.push({ plan, result, ...(picks.length ? { picks } : {}) });
  }
  const active = plans.some(entry => planKey(entry.plan) === raw.active) ? raw.active : planKey(plans[0]?.plan);
  return { schema: 1, active, plans, attempts: (Array.isArray(raw.attempts) ? raw.attempts : []).map(normalizeAttempt).filter(item => item.status),
    substitutions: (Array.isArray(raw.substitutions) ? raw.substitutions : []).map(normalizeSubstitution).filter(item => item.from_course_id && item.to_course_id),
    actions: (Array.isArray(raw.actions) ? raw.actions : []).filter(item => item && typeof item.task_id === 'string') };
}

/** saved()：用户改动存好之后叫一声，同步那边据此去传。 */
export function createAcademicStore({ storage, scope, saved = () => {} }) {
  const key = (owner = scope()) => `${ACADEMIC_KEY_PREFIX}${owner}`;
  function read(owner = scope()) {
    let raw = null;
    try {
      raw = storage ? storage.getItem(key(owner)) : null;
      if (raw === null) return { state: emptyAcademic(), error: '', raw };
      const data = JSON.parse(raw);
      if (data?.schema !== 1 || data.owner !== owner) throw new Error('unreadable');
      return { state: normalizeState(data), error: '', raw };
    } catch {
      return { state: emptyAcademic(), error: raw === null ? '浏览器不允许保存数据，学业内容这次关掉页面就没了。' : '这台设备上的学业数据读不出来，已原样保留。请先导出原始内容，再决定是否删除重来。', raw };
    }
  }
  /** change(state) 返回新 state；owner 在异步流程里要传当时的归属，账号已切换时拒绝写入。 */
  function update(change, owner = scope()) {
    if (owner !== scope()) return null;
    const current = read(owner);
    if (current.error) throw new Error(current.error);
    const next = normalizeState(change(current.state) || current.state);
    try { storage.setItem(key(owner), JSON.stringify({ ...next, owner })); } catch { throw new Error('浏览器没有存下这次改动，可能空间已满。原来的内容没有变。'); }
    saved();
    return next;
  }
  function remove(owner = scope()) { storage?.removeItem(key(owner)); }
  /** 未登录时整理的内容搬到当前账号（搬走，不留副本）。只在用户点了并确认后调用。 */
  function adoptGuest() {
    if (scope() === GUEST_SCOPE) return null;
    const guest = read(GUEST_SCOPE);
    if (guest.error || isEmptyAcademic(guest.state)) return null;
    const next = update(state => (isEmptyAcademic(state) ? guest.state : state));
    if (next && planKey(next.plans[0]?.plan) === planKey(guest.state.plans[0]?.plan) && next.attempts.length === guest.state.attempts.length) remove(GUEST_SCOPE);
    return next;
  }
  return { key, read, update, remove, adoptGuest };
}

// ---- 手动编辑：都是 state => state，交给 update 执行 -----------------------------------------------
export const activePlan = state => state.plans.find(entry => planKey(entry.plan) === state.active)?.plan || null;
export const activeResult = state => state.plans.find(entry => planKey(entry.plan) === state.active)?.result || null;
/** 几选一里选定的课组编号，跟着这份方案走。 */
export const activePicks = state => state.plans.find(entry => planKey(entry.plan) === state.active)?.picks || [];
const editPlan = (state, change) => ({ ...state, plans: state.plans.map(entry => (planKey(entry.plan) === state.active ? { ...entry, plan: change(entry.plan) } : entry)) });

export function savePlan(state, { label, version, isNew }) {
  if (!version?.trim()) throw new Error('请填方案版本，例如 2024 级。');
  const current = isNew ? null : activePlan(state);
  const plan = normalizePlan({ ...(current || { id: newId('plan'), source: 'manual' }), label, version });
  if (state.plans.some(entry => entry.plan !== current && entry.plan.label === plan.label && entry.plan.version === plan.version)) throw new Error('已经有一份同名同版本的方案了。');
  const plans = current ? state.plans.map(entry => (entry.plan === current ? { ...entry, plan, result: null } : entry)) : [...state.plans, { plan, result: null }];
  // 改版本号不能让为这份方案做过的归组决定失效。
  const follow = item => (current && item.plan_groups ? { ...item, plan_groups: item.plan_groups.map(entry => (entry.plan_id === current.id && entry.plan_version === current.version ? { ...entry, plan_version: plan.version } : entry)) } : item);
  return { ...state, plans, active: planKey(plan), attempts: state.attempts.map(follow), substitutions: state.substitutions.map(follow) };
}
export function removePlan(state) {
  const plans = state.plans.filter(entry => planKey(entry.plan) !== state.active);
  return { ...state, plans, active: planKey(plans[0]?.plan) };
}
export function saveGroup(state, { id, label, kind, min, rule_text: ruleText }) {
  if (!label?.trim()) throw new Error('请填课程组名称。');
  if (kind === 'choose' && !validMinimum(kind, min)) throw new Error('请填至少选几门，写整数。');
  if (kind === 'credits' && !validMinimum(kind, min)) throw new Error('请填至少几学分，例如 3.0。');
  return editPlan(state, plan => {
    const old = plan.groups.find(group => group.id === id);
    const group = { id: old?.id || newId('g'), label, kind, min_courses: min, min_credits: min, rule_text: ruleText, exclusive_group_ids: old?.exclusive_group_ids, course_ids: old?.course_ids || [] };
    return normalizePlan({ ...plan, groups: old ? plan.groups.map(item => (item === old ? group : item)) : [...plan.groups, group] });
  });
}
export const removeGroup = (state, id) => editPlan(state, plan => {
  const groups = plan.groups.filter(group => group.id !== id);
  const gone = plan.groups.find(group => group.id === id)?.course_ids || [];
  return { ...plan, groups, courses: plan.courses.filter(course => !gone.includes(course.id) || groups.some(group => group.course_ids.includes(course.id))) };
});
export function saveCourse(state, groupId, { oldId, id, title, credits, term }) {
  const courseId = id?.trim();
  if (!courseId || !title?.trim()) throw new Error('课程号和课程名都要填。课程号照教务系统原样写，开头的 0 也留着。');
  if (!validCredits(credits?.trim())) throw new Error('学分要写成 2 或 2.5 这样的数，不超过 50。');
  return editPlan(state, plan => {
    const twin = plan.courses.find(course => course.id === courseId && course.id !== oldId);
    if (oldId && twin) throw new Error(`课程号 ${courseId} 已经是《${twin.title}》了。`);
    if (twin && (twin.title !== title.trim() || Number(twin.credits) !== Number(credits))) throw new Error(`课程号 ${courseId} 已经是《${twin.title}》（${twin.credits} 学分），两处写法不一致，请核对。`);
    const course = { id: courseId, title, credits, term };
    const courses = oldId ? plan.courses.map(item => (item.id === oldId ? course : item)) : twin ? plan.courses : [...plan.courses, course];
    const groups = plan.groups.map(group => ({ ...group, course_ids: oldId ? group.course_ids.map(item => (item === oldId ? courseId : item)) : group.id === groupId ? [...group.course_ids, courseId] : group.course_ids }));
    return normalizePlan({ ...plan, groups, courses });
  });
}
export const removeCourse = (state, groupId, id) => editPlan(state, plan => {
  const groups = plan.groups.map(group => (group.id === groupId ? { ...group, course_ids: group.course_ids.filter(item => item !== id) } : group));
  return { ...plan, groups, courses: plan.courses.filter(course => course.id !== id || groups.some(group => group.course_ids.includes(id))) };
});
export function saveAttempt(state, fields) {
  if (fields.credits?.trim() && !validCredits(fields.credits.trim())) throw new Error('学分要写成 2 或 2.5 这样的数，不清楚可以不填。');
  const plan = activePlan(state);
  const old = state.attempts.find(item => item.id === fields.id);
  const choice = fields.group_id ?? (old ? designated(old, plan) : '');
  // 表单里选的归组只对当前方案生效；原始归组与其他方案的决定照旧。
  let attempt = normalizeAttempt({ ...fields, course_id: fields.course_id?.trim(), group_id: plan ? old?.group_id : choice, plan_groups: old?.plan_groups });
  if (!attempt.course_id && !attempt.title) throw new Error('请选课程，或填课程号。');
  if (!attempt.term) throw new Error('请填修读学期，例如 2026-1。');
  if (!attempt.status) throw new Error('请选修读状态。');
  if (plan) {
    const related = plan.courses.some(course => course.id === attempt.course_id) || !old || choice !== designated(old, plan);
    if (choice && related && !groupsForAttempt(plan, attempt).includes(choice)) throw new Error('这门课不在你指定的课程组里，请改选或留空。');
    attempt = designate(attempt, plan, choice);
  }
  if (state.attempts.some(item => item.id !== attempt.id && sameAttempt(item, attempt))) throw new Error('已经有一条一样的修读记录了。');
  const exists = state.attempts.some(item => item.id === attempt.id);
  return { ...state, attempts: exists ? state.attempts.map(item => (item.id === attempt.id ? attempt : item)) : [...state.attempts, attempt] };
}
/** 几选一：选定一组，同一处选择里的别组就不选；再点一次同一组是取消。 */
export function pickGroup(state, groupId) {
  const set = choiceSets(activePlan(state)).find(groups => groups.some(group => group.id === groupId));
  if (!set) throw new Error('这一组已经不在方案里了，请刷新再试。');
  const held = activePicks(state); const picks = [...held.filter(id => !set.some(group => group.id === id)), ...(held.includes(groupId) ? [] : [groupId])];
  return { ...state, plans: state.plans.map(entry => (planKey(entry.plan) === state.active ? { ...entry, picks } : entry)) };
}
const RANK = { passed: 0, in_progress: 1, failed: 2, withdrawn: 3 };
/**
 * 点一门课：记成过了、在修、没过；status 为空是取消。只动最能说明现状的那一条，重修以前的旧记录留着。
 * 没过之后又修，是另一个学期的事，另记一条；同一学期里改口，就改原来那条。
 */
export function markCourse(state, courseId, status, term) {
  const top = state.attempts.filter(item => item.course_id === courseId).sort((a, b) => RANK[a.status] - RANK[b.status])[0];
  if (!status) return top ? removeAttempt(state, top.id) : state;
  if (top?.status === status) return state;
  if (top && (RANK[top.status] < 2 || top.term === term)) return { ...state, attempts: state.attempts.map(item => (item === top ? { ...item, status } : item)) };
  return { ...state, attempts: [...state.attempts, normalizeAttempt({ course_id: courseId, term, status })] };
}
export const removeAttempt = (state, id) => ({ ...state, attempts: state.attempts.filter(item => item.id !== id) });
/** 归组和方案对不上时，用户改选或取消（groupId 为空）。只记在当前方案名下。 */
export function assignGroup(state, kind, id, groupId) {
  const plan = activePlan(state);
  const field = kind === 'substitution' ? 'substitutions' : 'attempts';
  const item = state[field].find(entry => entry.id === id);
  if (!plan || !item) throw new Error('这条记录已经变了，请重新核对。');
  const options = kind === 'substitution' ? groupsForSubstitution(plan, item) : groupsForAttempt(plan, item);
  if (groupId && !options.includes(groupId)) throw new Error('这个课程组里没有对应的课，请改选。');
  return { ...state, [field]: state[field].map(entry => (entry === item ? designate(item, plan, groupId) : entry)) };
}
export const removeSubstitution = (state, id) => ({ ...state, substitutions: state.substitutions.filter(item => item.id !== id) });
