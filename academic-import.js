/**
 * 学业数据的结构化导入与导出（第二阶段）。纯函数，不碰 DOM、存储与网络，也不核算学分。
 *
 * 三类来源分得清清楚楚，互不顶替：
 *   要求树 requirements  课程组与规则（必修清单 / 选几门 / 选几学分）
 *   指导计划 guidance    学校建议哪学期修哪门，只给课程补“建议学期”，绝不当作修读证据
 *   修读记录 attempts    哪门课、哪学期、通过 / 在修 / 未通过
 * 导入先变成可改的草稿：每一行都能改、能不导入、能整份取消；确认之前不写任何东西。
 * 只认得约定里的字段，其余（姓名、学号、分数……）只报字段名，不保存内容。
 */
export const ACADEMIC_FORMAT = 'sixu-academic';
export const STATUS_LABEL = { passed: '已通过', in_progress: '在修', failed: '未通过', withdrawn: '退课' };
export const KIND_LABEL = { all: '全部必修', choose: '选几门', credits: '选几学分', exclusive_branch: '方向互斥，待核', manual_rule: '规则待核' };
export const DRAFT_KIND_LABEL = { full: '方案与修读记录', requirements: '培养方案要求', guidance: '指导计划', attempts: '修读记录' };
/** 替代只有声明，没有认定：司序不替学校判断，后端把相关课程组标成待核。 */
export const SUBSTITUTION_LABEL = { unverified: '还没认定', pending: '审核中', disputed: '有争议', rejected: '学校没有同意' };
const STATUS_ALIAS = { passed: 'passed', 已通过: 'passed', 通过: 'passed', 合格: 'passed', 及格: 'passed', in_progress: 'in_progress', 在修: 'in_progress', 修读中: 'in_progress', 正在修读: 'in_progress',
  failed: 'failed', 未通过: 'failed', 不通过: 'failed', 不合格: 'failed', 不及格: 'failed', withdrawn: 'withdrawn', 退课: 'withdrawn', 退选: 'withdrawn' };
const LIMIT = { text: 1000000, groups: 80, courses: 600, attempts: 1500, substitutions: 500 };
const CREDITS_RE = /^\d{1,3}(?:\.\d{1,2})?$/;
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g;

export const planKey = plan => (plan ? JSON.stringify([plan.id, plan.version]) : '');
export const newId = prefix => `${prefix}-${(globalThis.crypto?.randomUUID?.() || `${Date.now()}${Math.random()}`).replace(/[^0-9a-z]/gi, '').slice(0, 16)}`;
export const compareTerms = (a, b) => String(a).localeCompare(String(b), 'zh-CN', { numeric: true });
export const validCredits = value => CREDITS_RE.test(value || '') && Number(value) <= 50;
export const validMinimum = (kind, value) => (kind === 'choose' ? /^[1-9]\d?$/.test(value || '') : kind === 'credits' ? CREDITS_RE.test(value || '') && Number(value) > 0 : true);
const clean = (value, max = 120) => (typeof value === 'string' || typeof value === 'number' ? String(value).normalize('NFC').replace(/\s+/g, ' ').replace(CONTROL, '').trim().slice(0, max) : '');
const list = value => (Array.isArray(value) ? value : []);
/** 会影响认定的字段读不懂时整份不收，不能当作没写。 */
const strict = (value, max, name) => { const text = clean(value, max); if (!text && value !== undefined && value !== null && value !== '') throw new Error(`有一处「${name}」的写法读不懂，忽略它可能算错，所以没有导入任何东西。请核对文件。`); return text; };
const object = value => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});

const LOST_RULE = '有一条没有认出的规则';
/** 存储里读出来的、或编辑后要写回去的方案：只留约定字段，课程号保持字符串与前导零。 */
export function normalizePlan(raw) {
  const known = new Set(list(raw?.courses).map(course => clean(course.id, 60)));
  const groupIds = new Set(list(raw?.groups).map(group => clean(group.id, 60)));
  const groups = list(raw?.groups).map(group => {
    const kind = Object.hasOwn(KIND_LABEL, group.kind) ? group.kind : 'manual_rule';
    const out = { id: clean(group.id, 60), label: clean(group.label), kind, course_ids: [...new Set(list(group.course_ids).map(id => clean(id, 60)).filter(id => known.has(id)))] };
    if (kind === 'choose') out.min_courses = Number(group.min_courses);
    if (kind === 'credits') out.min_credits = clean(group.min_credits, 10);
    if (clean(group.rule_text, 200)) out.rule_text = clean(group.rule_text, 200);
    const rivals = [...new Set(list(group.exclusive_group_ids).map(id => clean(id, 60)).filter(id => id !== out.id && groupIds.has(id)))];
    if (rivals.length) out.exclusive_group_ids = rivals;
    return out;
  });
  const courses = list(raw?.courses).map(course => {
    const out = { id: clean(course.id, 60), title: clean(course.title), credits: clean(course.credits, 10) };
    if (clean(course.term, 30)) out.term = clean(course.term, 30);
    return out;
  });
  const loose = list(raw?.unrecognized_rules).map((rule, index) => ({ id: `rule-${index + 1}`, group_ids: [], description: clean(object(rule).description, 200) || LOST_RULE }));
  return { id: clean(raw?.id, 60), version: clean(raw?.version, 60), label: clean(raw?.label) || '培养方案', source: /^[a-z0-9_-]{1,30}$/.test(raw?.source || '') ? raw.source : 'manual', groups, courses, ...(loose.length ? { unrecognized_rules: loose } : {}) };
}
/** 某份方案里对归组的决定：[{plan_id, plan_version, group_id}]，group_id 为空表示“在这份方案里不指定”。 */
function normalizeChoices(raw) {
  const seen = new Map();
  for (const entry of list(raw).slice(0, 50)) {
    const choice = { plan_id: clean(object(entry).plan_id, 60), plan_version: clean(object(entry).plan_version, 60), group_id: clean(object(entry).group_id, 60) };
    if (choice.plan_id && choice.plan_version) seen.set(planRef(choice), choice);
  }
  return [...seen.values()].sort((a, b) => (planRef(a) < planRef(b) ? -1 : 1));
}
const planRef = entry => JSON.stringify([entry.plan_id, entry.plan_version]);
const choiceFor = (item, plan) => (plan ? list(item.plan_groups).find(entry => planRef(entry) === planKey(plan)) : undefined);
/** 这条记录在这份方案里指定归入哪一组：先看为这份方案做的决定，没有才看记录自带的原始归组。 */
export const designated = (item, plan) => choiceFor(item, plan)?.group_id ?? (item.group_id || '');
/** 记下用户为这份方案做的决定。原始归组与其他方案的决定都不动。 */
export function designate(item, plan, groupId) {
  const { plan_groups: before, ...rest } = item;
  const others = list(before).filter(entry => planRef(entry) !== planKey(plan));
  const choices = normalizeChoices(groupId === (item.group_id || '') ? others : [...others, { plan_id: plan.id, plan_version: plan.version, group_id: groupId }]);
  return { ...rest, ...(choices.length ? { plan_groups: choices } : {}) };
}

const groupsWith = (plan, courseId) => plan.groups.filter(group => group.course_ids.includes(courseId)).map(group => group.id);
/** 修读记录能归入的组：必须列有它自己的课程号（替代目标不算，方案外的课一个都没有）；缺课程号时只要求组存在。 */
export const groupsForAttempt = (plan, attempt) => (attempt.course_id ? groupsWith(plan, attempt.course_id) : plan.groups.map(group => group.id));
/** 替代声明的归组指被替代的那门课所在的组。 */
export const groupsForSubstitution = (plan, item) => groupsWith(plan, item.to_course_id);

/**
 * 指定的归组和这份方案对不上的记录与替代声明。不能当作没指定、退回自动归属，只能由用户改选或取消。
 * 未通过、退课的记录与学校没同意的替代不计入任何组，不必停下。
 */
export function groupConflicts(plan, attempts, substitutions = []) {
  const titleOf = id => plan.courses.find(course => course.id === id)?.title || id;
  const check = (kind, item, options, name) => {
    const groupId = designated(item, plan);
    if (!groupId || options.includes(groupId)) return [];
    const label = plan.groups.find(group => group.id === groupId)?.label;
    return [{ kind, id: item.id, group_id: groupId, options, text: `${name}指定归入「${label || groupId}」，但${label ? '这个课程组里没有对应的课' : '这份方案里没有这个课程组'}。` }];
  };
  return [
    ...attempts.filter(item => item.status === 'passed' || item.status === 'in_progress').flatMap(item => {
      const inPlan = id => plan.courses.some(course => course.id === id);
      const stands = item.substitute_for && inPlan(item.substitute_for) || substitutions.some(entry => entry.from_course_id === item.course_id && entry.status !== 'rejected' && inPlan(entry.to_course_id));
      if (item.course_id && !inPlan(item.course_id) && !stands) return []; // 与这份方案无关，不发送
      return check('attempt', item, groupsForAttempt(plan, item), `《${item.course_id ? item.title || titleOf(item.course_id) : item.title || '缺课程号的记录'}》（${item.term}）`);
    }),
    ...substitutions.filter(item => item.status !== 'rejected' && plan.courses.some(course => course.id === item.to_course_id)).flatMap(item => check('substitution', item, groupsForSubstitution(plan, item), `替代声明《${titleOf(item.from_course_id)}》替代《${titleOf(item.to_course_id)}》`)),
  ];
}

export function normalizeAttempt(raw) {
  const out = { id: clean(raw?.id, 60) || newId('a'), course_id: clean(raw?.course_id, 60), term: clean(raw?.term, 30), status: Object.hasOwn(STATUS_LABEL, raw?.status) ? raw.status : '' };
  if (clean(raw?.title)) out.title = clean(raw.title);
  if (validCredits(clean(raw?.credits, 10))) out.credits = clean(raw.credits, 10);
  if (clean(raw?.group_id, 60)) out.group_id = clean(raw.group_id, 60);
  if (clean(raw?.substitute_for, 60)) out.substitute_for = clean(raw.substitute_for, 60);
  const choices = normalizeChoices(raw?.plan_groups);
  if (choices.length) out.plan_groups = choices;
  return out;
}
/** 替代声明：只留哪门替哪门、状态与课程组。理由是自由文字，不保存也不发送。 */
export function normalizeSubstitution(raw) {
  const out = { id: clean(raw?.id, 60) || newId('s'), from_course_id: clean(raw?.from_course_id, 60), to_course_id: clean(raw?.to_course_id, 60), status: Object.hasOwn(SUBSTITUTION_LABEL, raw?.status) ? raw.status : 'unverified' };
  if (clean(raw?.group_id, 60)) out.group_id = clean(raw.group_id, 60);
  const choices = normalizeChoices(raw?.plan_groups);
  if (choices.length) out.plan_groups = choices;
  return out;
}

const KNOWN = {
  root: ['format', 'schema_version', 'kind', 'origin', 'exported_at', 'truncated', 'counts', 'plan', 'attempts', 'schedule', 'teaching_plan', 'substitutions'],
  plan: ['id', 'version', 'label', 'title', 'source', 'groups', 'courses', 'unrecognized_rules'],
  group: ['id', 'label', 'kind', 'min_courses', 'min_credits', 'course_ids', 'rule_text', 'manual_rules', 'exclusive_group_ids'],
  course: ['id', 'title', 'credits', 'term', 'recommended_term'],
  attempt: ['id', 'course_id', 'title', 'term', 'status', 'credits', 'group_id', 'substitute_for', 'plan_groups'],
  substitution: ['id', 'from_course_id', 'to_course_id', 'status', 'group_id', 'plan_groups'],
  schedule: ['course_id', 'title', 'term', 'recommended_term'],
};

/** 读一份 JSON，变成草稿。读不出就抛出人能看懂的原因；任何情况下都不写入。 */
export function parseAcademicText(text) {
  const raw = String(text ?? '').replace(/^﻿/, '').trim();
  if (!raw) throw new Error('还没有内容。请选一个 JSON 文件，或把内容粘贴进来。');
  if (raw.length > LIMIT.text) throw new Error('内容超过 1 MB，不像是一份培养方案，请检查是不是选错了文件。');
  let data;
  try { data = JSON.parse(raw); } catch {
    throw new Error(/^[{[]/.test(raw) ? '内容不完整，可能在复制或下载时被截断了。没有导入任何东西，请重新取一份完整的。'
      : '这里只读结构化的 JSON。截图、PDF、网页文字请改用手动录入，或在教务页面用浏览器扩展读取后带过来。');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('没有认出培养方案、指导计划或修读记录，请核对文件内容。');
  if (data.request?.plan && !data.plan) throw new Error('这是接口样例的整份文件。请只取其中 request 里面的内容再导入。');
  if (data.schema_version !== 1) throw new Error('这份文件的格式版本司序还不认识（目前只支持版本 1），没有导入。');
  if (data.format !== undefined && data.format !== ACADEMIC_FORMAT) throw new Error('这不是学业数据文件，没有导入。');

  const ignored = new Set();
  const look = (value, kind) => { for (const key of Object.keys(object(value))) if (!KNOWN[kind].includes(key)) ignored.add(clean(key, 40)); return object(value); };
  look(data, 'root');
  const hasPlan = data.plan && typeof data.plan === 'object';
  const hasAttempts = Array.isArray(data.attempts);
  const guidance = [...list(data.schedule), ...list(data.teaching_plan)];
  if (data.substitutions !== undefined && data.substitutions !== null && !Array.isArray(data.substitutions)) throw new Error('课程替代声明的格式读不懂，忽略它可能算错，所以没有导入任何东西。请核对文件。');
  const hasSchedule = guidance.length > 0 && !hasPlan && !hasAttempts;
  if (!hasPlan && !hasAttempts && !hasSchedule) throw new Error('没有认出培养方案、指导计划或修读记录，请核对文件内容。');
  const plan = look(data.plan, 'plan');
  if (hasPlan && (!Array.isArray(plan.groups) || !Array.isArray(plan.courses))) throw new Error('培养方案缺少课程组或课程清单，可能被截断了。没有导入任何东西。');
  if (list(plan.groups).length > LIMIT.groups || list(plan.courses).length > LIMIT.courses || list(data.attempts).length > LIMIT.attempts || guidance.length > LIMIT.courses || list(data.substitutions).length > LIMIT.substitutions) throw new Error('条目多得不像一个人的培养方案，请检查是不是选错了文件。');

  const draft = {
    kind: hasSchedule ? 'guidance' : hasPlan ? (hasAttempts && data.attempts.length ? 'full' : 'requirements') : 'attempts',
    origin: data.origin === 'extension' ? 'extension' : 'file',
    truncated: data.truncated === true, acknowledged: false, ignored: [],
    plan: hasPlan ? { id: clean(plan.id, 60), version: clean(plan.version, 60), label: clean(plan.label || plan.title), source: clean(plan.source, 30) || 'file' } : null,
    groups: [], courses: [], attempts: [], substitutions: [],
  };
  const listed = new Set(list(plan.groups).map(group => object(group).id));
  const rulesOf = id => list(plan.unrecognized_rules).filter(rule => list(object(rule).group_ids).includes(id)).map(rule => clean(rule.description, 200) || LOST_RULE);
  if (hasPlan) draft.plan.unrecognized_rules = list(plan.unrecognized_rules).filter(rule => !list(object(rule).group_ids).some(id => listed.has(id))).map(rule => ({ description: object(rule).description }));
  for (const item of list(plan.groups)) {
    const group = object(item);
    const kind = Object.hasOwn(KIND_LABEL, group.kind) ? group.kind : 'manual_rule';
    // 课程组上多出来的要求（上限、分类学分……）不能丢掉后照算：留下名目，整组转待核。
    const extra = [...Object.keys(group).filter(key => !KNOWN.group.includes(key)), ...['min_courses', 'min_credits'].filter(key => group[key] !== undefined && group[key] !== null && group[key] !== '' && key !== { choose: 'min_courses', credits: 'min_credits' }[kind])];
    const rules = [extra.length ? `文件里还有没读懂的要求：${extra.map(key => clean(key, 40)).join('、')}` : '', group.rule_text, ...list(group.manual_rules), ...rulesOf(group.id)];
    draft.groups.push({ id: clean(group.id, 60), label: clean(group.label), kind, min: clean(kind === 'choose' ? group.min_courses : group.min_credits, 10), rule_text: clean(rules.map(rule => clean(rule, 200)).filter(Boolean).join('；') || (Object.hasOwn(KIND_LABEL, group.kind) ? '' : group.kind), 200), exclusive_group_ids: list(group.exclusive_group_ids),
      course_ids: list(group.course_ids).map(id => clean(id, 60)).filter(Boolean), drop: false });
  }
  const numeric = item => typeof item === 'number';
  for (const item of list(plan.courses)) {
    const course = look(item, 'course');
    const id = clean(course.id, 60);
    draft.courses.push({ id, title: clean(course.title), credits: clean(course.credits, 10), term: clean(course.term || course.recommended_term, 30), group_ids: draft.groups.filter(group => id && group.course_ids.includes(id)).map(group => group.id), numeric: numeric(course.id), drop: false });
  }
  for (const item of guidance) {
    const row = look(item, 'schedule');
    row.term ??= row.recommended_term;
    if (!hasSchedule) { // 与方案放在同一份里的指导计划：只补建议学期
      const course = draft.courses.find(entry => entry.id === clean(row.course_id, 60));
      if (course && !course.term) course.term = clean(row.term, 30);
      continue;
    }
    draft.courses.push({ id: clean(row.course_id, 60), title: clean(row.title), credits: '', term: clean(row.term, 30), group_ids: [], numeric: numeric(row.course_id), drop: false });
  }
  for (const item of list(data.attempts)) {
    const attempt = look(item, 'attempt');
    const status = clean(attempt.status, 30);
    draft.attempts.push({ id: clean(attempt.id, 60), course_id: clean(attempt.course_id, 60), title: clean(attempt.title), term: clean(attempt.term, 30), credits: strict(attempt.credits, 10, '修读学分'), group_id: strict(attempt.group_id, 60, '归入课程组'), substitute_for: strict(attempt.substitute_for, 60, '替代课程'), plan_groups: normalizeChoices(attempt.plan_groups), asked: strict(attempt.group_id, 60, '归入课程组'), status: STATUS_ALIAS[status] || '', status_text: STATUS_ALIAS[status] ? '' : status, numeric: numeric(attempt.course_id), drop: false });
  }
  for (const item of list(data.substitutions)) {
    const row = look(item, 'substitution');
    const status = clean(row.status, 30);
    draft.substitutions.push({ ...normalizeSubstitution(row), group_id: strict(row.group_id, 60, '替代的课程组'), asked: strict(row.group_id, 60, '替代的课程组'), status_text: Object.hasOwn(SUBSTITUTION_LABEL, status) ? '' : status || '没有写', drop: false });
  }
  // 课程组点名却不在课程清单里的课程：多半是被截断，摆出来让人补，不悄悄丢掉。
  const known = new Set(draft.courses.map(course => course.id));
  for (const group of draft.groups) for (const id of group.course_ids) {
    if (known.has(id)) continue;
    known.add(id);
    draft.courses.push({ id, title: '', credits: '', term: '', group_ids: draft.groups.filter(other => other.course_ids.includes(id)).map(other => other.id), drop: false });
  }
  const counts = object(data.counts);
  if ((Number.isInteger(counts.groups) && counts.groups !== list(plan.groups).length) || (Number.isInteger(counts.courses) && counts.courses !== list(plan.courses).length) || (Number.isInteger(counts.attempts) && counts.attempts !== list(data.attempts).length) || (Number.isInteger(counts.substitutions) && counts.substitutions !== list(data.substitutions).length)) draft.truncated = true;
  draft.ignored = [...ignored].filter(Boolean).slice(0, 20);
  return draft;
}

/** 逐行核对草稿。error 必须改好或勾掉这一行；warn 说明后果，可以照样导入。 */
export function checkDraft(draft, state) {
  const issues = [];
  const add = (section, row, field, level, text) => issues.push({ section, row, field, level, text });
  const active = state?.plans?.find(entry => planKey(entry.plan) === state.active)?.plan || null;
  if (draft.truncated && !draft.acknowledged) add('file', 0, 'acknowledged', 'error', '来源显示内容不全（有分页、折叠或被截断）。请回去取全，或确认只按眼前这些导入。');
  const rows = (section, each) => draft[section].forEach((item, row) => { if (!item.drop) each(item, row); });

  if (draft.plan && !draft.plan.version) add('plan', 0, 'version', 'error', '请填方案版本，例如 2024 级。没有版本就无法追溯依据。');
  if (draft.plan?.unrecognized_rules?.length) add('plan', 0, 'rules', 'warn', `有 ${draft.plan.unrecognized_rules.length} 条规则没写属于哪个课程组，会单独列为待核。`);
  const groupIds = new Map();
  rows('groups', (group, row) => {
    if (!group.id) add('groups', row, 'label', 'error', '这个课程组没有编号，请勾掉后手动添加。');
    else if (groupIds.has(group.id)) add('groups', row, 'label', 'error', '课程组编号重复，请勾掉其中一行。');
    groupIds.set(group.id, row);
    if (!group.label) add('groups', row, 'label', 'error', '请填课程组名称。');
    if (group.kind === 'choose' && !validMinimum('choose', group.min)) add('groups', row, 'min', 'error', '请填至少选几门（整数）。');
    if (group.kind === 'credits' && !validMinimum('credits', group.min)) add('groups', row, 'min', 'error', '请填至少几学分，例如 3.0。');
    if (['manual_rule', 'exclusive_branch'].includes(group.kind) || group.rule_text || group.exclusive_group_ids.length) add('groups', row, 'kind', 'warn', `有规则需要人工核对${group.rule_text ? `（原文：${group.rule_text}）` : ''}，这个组会标成待核，不会猜。`);
    if (!draft.courses.some(course => !course.drop && course.group_ids.includes(group.id))) add('groups', row, 'label', 'warn', '这个组下面还没有课程。');
  });
  const seen = new Map();
  const titles = new Map();
  rows('courses', (course, row) => {
    if (!course.id) add('courses', row, 'id', 'error', '缺课程号。请补上，或不导入这一行；不会按课名去猜。');
    else if (seen.has(course.id)) {
      const first = seen.get(course.id);
      if (draft.kind === 'guidance') add('courses', row, 'term', 'error', '同一门课排了两个学期，请勾掉一行。');
      else add('courses', row, 'id', 'error', first.title === course.title ? '课程号重复，请勾掉一行。' : `课程号与《${first.title || '未命名'}》相同、课名却不同，请核对。`);
    } else seen.set(course.id, course);
    if (course.numeric) add('courses', row, 'id', 'warn', '课程号在文件里是数字，开头的 0 可能已经丢了，请核对。');
    if (draft.kind === 'guidance') {
      if (!course.term) add('courses', row, 'term', 'error', '缺建议学期，请补上或不导入这一行。');
      if (course.id && active && !active.courses.some(item => item.id === course.id)) add('courses', row, 'id', 'warn', '当前方案里没有这门课，不会加入。');
      return;
    }
    if (!course.title) add('courses', row, 'title', 'error', '缺课程名。来源可能被截断，请补上或不导入。');
    if (!validCredits(course.credits)) add('courses', row, 'credits', 'error', '学分要写成 2 或 2.5 这样的数。');
    if (!course.group_ids.some(id => groupIds.has(id))) add('courses', row, 'group', 'warn', '不属于任何课程组，不参与核算。');
    if (course.title && course.id) {
      if (titles.has(course.title) && titles.get(course.title) !== course.id) add('courses', row, 'title', 'warn', '有同名、不同课程号的课，按两门课处理。');
      else titles.set(course.title, course.id);
    }
  });
  if (draft.kind === 'guidance' && !active) add('file', 0, 'plan', 'error', '指导计划只能补到已有方案上。请先导入或新建培养方案。');
  const courses = new Set(draft.plan ? [...seen.keys()] : (active?.courses || []).map(course => course.id));
  const planView = draft.plan || active ? { ...(draft.plan || active), courses: [...courses].map(id => ({ id, title: seen.get(id)?.title || active?.courses.find(course => course.id === id)?.title || id })) } : null;
  const planGroups = draft.plan ? draft.groups.filter(group => !group.drop).map(group => ({ id: group.id, label: group.label, course_ids: draft.courses.filter(course => !course.drop && course.group_ids.includes(group.id)).map(course => course.id) })) : active?.groups || [];
  if (planView) planView.groups = planGroups;
  const declared = draft.substitutions.filter(item => !item.drop);
  const UNFIT = '可以现在改选或取消；不改也能先导入，但核算会停下，等你定下来。';
  const kept = [];
  rows('attempts', (attempt, row) => {
    if (!attempt.course_id) add('attempts', row, 'course_id', 'warn', '缺课程号，会留作待核，不会按课名去猜。');
    else if (courses.size && !courses.has(attempt.course_id)) add('attempts', row, 'course_id', 'warn', '方案里没有这个课程号，会保存，但不参与这份方案的核算。');
    if (attempt.numeric) add('attempts', row, 'course_id', 'warn', '课程号在文件里是数字，开头的 0 可能已经丢了，请核对。');
    if (!attempt.status) add('attempts', row, 'status', 'error', attempt.status_text ? `“${attempt.status_text}”没法直接判断是否通过，请选一个状态。` : '请选修读状态。');
    if (!attempt.term) add('attempts', row, 'term', 'error', '请填修读学期，例如 2026-1。');
    if (attempt.credits && !validCredits(attempt.credits)) add('attempts', row, 'credits', 'error', '学分要写成 2 或 2.5 这样的数；不清楚可以清空。');
    for (const conflict of planView ? groupConflicts(planView, [attempt], declared).filter(item => item.kind === 'attempt') : []) add('attempts', row, 'group_id', 'warn', `${conflict.text}${UNFIT}`);
    if (attempt.substitute_for) add('attempts', row, 'substitute_for', 'warn', courses.has(attempt.substitute_for) ? '声明了替代，学校认定之前相关课程组会标成待核。' : '要替代的课不在方案里，没法判断；方案里有这门修读课时，核算会先停下。');
    if (!attempt.term || !attempt.status) return;
    if (kept.some(other => sameAttempt(other, attempt))) add('attempts', row, 'term', 'warn', '与上面一行完全相同，只会保存一条。');
    else if (kept.some(other => sameSlot(other, attempt))) add('attempts', row, 'term', 'warn', '同一门课同一学期有两条不同的记录（补考？学分或归组不同？），都会保留并待核，请核对。');
    kept.push(attempt);
    const old = list(state?.attempts).find(item => item.id === attempt.id && sameSlot(item, attempt));
    if (old && old.status !== attempt.status && old.status !== 'in_progress') add('attempts', row, 'status', 'warn', `已有的这条是“${STATUS_LABEL[old.status]}”，导入后会改成“${STATUS_LABEL[attempt.status]}”。`);
  });
  rows('substitutions', (item, row) => {
    if (!item.from_course_id) add('substitutions', row, 'from_course_id', 'error', '缺修过的课程号，请补上或不导入这一行。');
    if (!item.to_course_id) add('substitutions', row, 'to_course_id', 'error', '缺被替代的课程号，请补上或不导入这一行。');
    if (item.status_text) add('substitutions', row, 'status', 'warn', `文件里的状态“${item.status_text}”司序不能当作学校认定，先按“还没认定”处理。`);
    if (item.to_course_id && courses.size && !courses.has(item.to_course_id)) add('substitutions', row, 'to_course_id', 'warn', '要替代的课不在方案里，没法判断；方案里有这门修读课时，核算会先停下。');
    else if (item.status !== 'rejected') add('substitutions', row, 'status', 'warn', '学校认定之前，相关课程组会标成待核。');
    for (const conflict of planView ? groupConflicts(planView, [], [item]) : []) add('substitutions', row, 'group_id', 'warn', `${conflict.text}${UNFIT}`);
  });
  return issues;
}

/** 会左右核算的证据。学分按数值比，2 与 2.0 是一回事；写了与没写不是一回事。 */
const EVIDENCE = ['credits', 'group_id', 'substitute_for'];
const choicesText = item => JSON.stringify(list(item.plan_groups));
const evidence = (item, field) => (field === 'credits' && item.credits ? String(Number(item.credits)) : item[field] || '');
const sameSlot = (a, b) => a.course_id === b.course_id && a.term === b.term && Boolean(a.course_id || a.title === b.title);
const sameEvidence = (a, b) => sameSlot(a, b) && a.status === b.status && EVIDENCE.every(field => evidence(a, field) === evidence(b, field));
export const sameAttempt = (a, b) => sameEvidence(a, b) && choicesText(a) === choicesText(b);
/** 已存的这条已经包含了新来的全部内容；用户为各方案做的决定不因重导原文件而丢。 */
const covers = same => (old, item) => same(old, item) && (!list(item.plan_groups).length || choicesText(old) === choicesText(item));
const unionChoices = (old, item) => normalizeChoices([...list(old.plan_groups), ...list(item.plan_groups)]);
/**
 * 与已存的记录对得上就并成一条，双方写明的证据都留下；说法冲突就不并，各留一条交给后端待核。
 * ref 是这批记录所属的方案：它的归组只记在这份方案名下，不改原始归组，也不动其他方案。
 */
function joinAttempt(old, item, alone, ref, fresh) {
  const revision = old.id === item.id;
  const clash = (a, b) => Boolean(a && b && a !== b);
  const before = ref ? designated(old, ref) : old.group_id;
  const agree = !clash(evidence(old, 'credits'), evidence(item, 'credits')) && !clash(old.substitute_for, item.substitute_for) && (fresh || choiceFor(item, ref) || !clash(before, ref ? designated(item, ref) : item.group_id));
  if (!revision && !(alone && agree && item.course_id && (old.status === item.status || old.status === 'in_progress'))) return null;
  const kept = Object.fromEntries(['title', 'credits', 'substitute_for'].filter(field => old[field] && !item[field]).map(field => [field, old[field]]));
  const { group_id: groupId = '', plan_groups: _, ...rest } = { ...item, ...kept, id: old.id };
  const choices = unionChoices(old, item);
  const merged = { ...rest, ...(ref ? old.group_id && { group_id: old.group_id } : (groupId || old.group_id) && { group_id: groupId || old.group_id }), ...(choices.length ? { plan_groups: choices } : {}) };
  if (!ref || choiceFor(item, ref)) return merged;
  // 新方案的文件没写归组，就是没指定，不能沿用别的方案的；同一份方案再导入时，没写不算撤销。
  return groupId || (fresh && designated(merged, ref)) ? designate(merged, ref, groupId) : merged;
}
const sameTarget = (a, b) => ['from_course_id', 'to_course_id', 'group_id'].every(field => (a[field] || '') === (b[field] || ''));
const sameDeclaration = (a, b) => sameTarget(a, b) && a.status === b.status;
const sameSubstitution = (a, b) => sameDeclaration(a, b) && choicesText(a) === choicesText(b);
const joinSubstitution = (old, item, alone) => { if (!alone) return null; const choices = unionChoices(old, item); return { ...item, ...(choices.length ? { plan_groups: choices } : {}), id: old.id }; };

/**
 * 把一批新行并进已存的行。只有证据等价才算重复；同一批里互相矛盾的行全部保留，所以行的先后不影响结果。
 * alone 表示这一批里同一位置只有这一条，才允许它更新已存的那条。
 */
function fold(stored, rows, { same, covered, slot, join, prefix }) {
  const count = { added: 0, updated: 0, skipped: 0 };
  const batch = [];
  for (const item of rows) { if (batch.some(other => same(other, item))) count.skipped += 1; else batch.push(item); }
  const settled = new Set(stored.filter(old => batch.some(item => covered(old, item))));
  const result = [...stored];
  for (const item of batch) {
    if (stored.some(old => covered(old, item))) { count.skipped += 1; continue; }
    const alone = batch.filter(other => slot(other, item)).length === 1;
    const options = stored.filter(old => !settled.has(old) && slot(old, item)).sort((a, b) => (b.id === item.id) - (a.id === item.id) || (b.status === item.status) - (a.status === item.status));
    const own = options.find(old => join(old, item, alone));
    if (own) {
      const joined = join(own, item, alone);
      settled.add(own);
      if (same(joined, own)) { count.skipped += 1; continue; }
      result[stored.indexOf(own)] = joined;
      count.updated += 1;
      continue;
    }
    result.push(result.some(old => old.id === item.id) ? { ...item, id: newId(prefix) } : item);
    count.added += 1;
  }
  return { result, count };
}

/** 预览里改过归组：文件里的原始归组照留，改动记成用户对这份方案的决定，这样已存的旧归组也会听它的。 */
const reassigned = row => Boolean(row.asked) && row.asked !== (row.group_id || '');
const decided = (row, item, plan) => (plan && reassigned(row) ? { ...item, group_id: row.asked, plan_groups: normalizeChoices([...list(item.plan_groups), { plan_id: plan.id, plan_version: plan.version, group_id: row.group_id || '' }]) } : item);

/** 把核对过的草稿并进学业数据。重复导入同一份不会多出任何东西。返回新数据与一句能念出来的变化。 */
export function applyDraft(state, draft) {
  const summary = { plan: '', added: 0, updated: 0, skipped: 0, terms: 0, substitutions: 0 };
  let next = { ...state, plans: [...state.plans], attempts: [...state.attempts] };
  const declare = plan => {
    const rows = draft.substitutions.filter(item => !item.drop).map(row => decided(row, normalizeSubstitution(row), plan));
    const declared = fold(list(state.substitutions), rows, { same: sameSubstitution, covered: covers(sameDeclaration), slot: sameTarget, join: joinSubstitution, prefix: 's' });
    next.substitutions = declared.result;
    summary.substitutions = declared.count.added + declared.count.updated;
  };
  let ref = state.plans.find(entry => planKey(entry.plan) === state.active)?.plan || null;
  if (draft.kind === 'guidance') {
    declare(ref);
    const terms = new Map(draft.courses.filter(course => !course.drop && course.id && course.term).map(course => [course.id, course.term]));
    next.plans = next.plans.map(entry => {
      if (planKey(entry.plan) !== state.active) return entry;
      const courses = entry.plan.courses.map(course => { if (!terms.has(course.id) || terms.get(course.id) === course.term) return course; summary.terms += 1; return { ...course, term: terms.get(course.id) }; });
      return { ...entry, plan: { ...entry.plan, courses } };
    });
    return { state: next, summary };
  }
  let fresh = false;
  if (draft.plan) {
    const label = draft.plan.label || '培养方案';
    // 扩展读来的要求没有方案编号：同名同版本就认作同一份，重复导入只更新。
    const twin = next.plans.find(entry => (draft.plan.id ? entry.plan.id === draft.plan.id : entry.plan.label === label) && entry.plan.version === draft.plan.version);
    const groups = draft.groups.filter(group => !group.drop);
    const courses = draft.courses.filter(course => !course.drop);
    const lostRival = group => group.exclusive_group_ids.some(id => !groups.some(other => other.id === id));
    const plan = normalizePlan({ ...draft.plan, label, id: draft.plan.id || twin?.plan.id || newId('plan'),
      groups: groups.map(group => ({ id: group.id, label: group.label, kind: group.kind, min_courses: group.min, min_credits: group.min, rule_text: lostRival(group) ? clean(`有一个互斥的课程组没有导入${group.rule_text ? `；${group.rule_text}` : ''}`, 200) : group.rule_text, exclusive_group_ids: group.exclusive_group_ids, course_ids: courses.filter(course => course.group_ids.includes(group.id)).map(course => course.id) })),
      courses: courses.map(course => ({ ...course, term: course.term || twin?.plan.courses.find(item => item.id === course.id)?.term || '' })) });
    summary.plan = !twin ? 'new' : JSON.stringify(twin.plan) === JSON.stringify(plan) ? 'same' : 'update';
    if (twin) next.plans = next.plans.map(entry => (entry === twin ? { ...entry, plan } : entry));
    else next.plans.push({ plan, result: null });
    next.active = planKey(plan);
    ref = plan;
    fresh = !twin;
  }
  declare(ref);
  // 还有别的方案共用这些记录时，新记录的归组只算在这份方案名下。
  const shared = Boolean(ref) && state.plans.some(entry => planKey(entry.plan) !== planKey(ref));
  const edited = new Set();
  const incoming = draft.attempts.filter(row => !row.drop).map(row => { const item = decided(row, normalizeAttempt(row), ref); if (reassigned(row)) edited.add(item); return item; });
  const { result, count } = fold(next.attempts, incoming, { same: sameAttempt, covered: covers(sameEvidence), slot: sameSlot, join: (old, item, alone) => joinAttempt(old, item, alone, ref, fresh), prefix: 'a' });
  if (shared) for (const [index, item] of result.entries()) {
    if (next.attempts.includes(item) || next.attempts.some(old => old.id === item.id) || !item.group_id) continue;
    const { group_id: groupId, ...rest } = item;
    if (!list(item.plan_groups).length) result[index] = designate(rest, ref, groupId);
    else if (edited.has(item)) result[index] = rest;
  }
  next.attempts = result;
  Object.assign(summary, count);
  return { state: next, summary };
}

export function summaryText(summary) {
  return [summary.plan && { new: '新增一份方案', update: '更新已有的这份方案', same: '方案与现有的一样，不会重复添加' }[summary.plan],
    summary.terms && `补上 ${summary.terms} 门课的建议学期`, summary.added && `新增 ${summary.added} 条修读记录`, summary.updated && `更新 ${summary.updated} 条修读记录`, summary.substitutions && `记下 ${summary.substitutions} 条替代声明`, summary.skipped && `跳过 ${summary.skipped} 条已有的记录`].filter(Boolean).join('，') || '没有需要改动的内容';
}

/** 版本化导出：当前方案与全部修读记录，带条数，再导入时能发现被截断。不含账号、任务与核算结果。 */
export function exportAcademic(state, now = Date.now()) {
  const plan = state.plans.find(entry => planKey(entry.plan) === state.active)?.plan;
  return JSON.stringify({ format: ACADEMIC_FORMAT, schema_version: 1, exported_at: new Date(now).toISOString(),
    counts: { groups: plan?.groups.length || 0, courses: plan?.courses.length || 0, attempts: state.attempts.length, ...(list(state.substitutions).length ? { substitutions: state.substitutions.length } : {}) }, ...(plan ? { plan } : {}), attempts: state.attempts, ...(list(state.substitutions).length ? { substitutions: state.substitutions } : {}) }, null, 2);
}

/** 空白样板：结构齐全、内容是明摆着的占位，供照着填。 */
export function academicTemplate() {
  return JSON.stringify({ format: ACADEMIC_FORMAT, schema_version: 1,
    plan: { id: 'my-plan', version: '请填版本，如 2024 级', label: '请填方案名', source: 'manual',
      groups: [{ id: 'g1', label: '必修课组名', kind: 'all', course_ids: ['课程号1'] }, { id: 'g2', label: '选几门的组名', kind: 'choose', min_courses: 1, course_ids: ['课程号2'] }, { id: 'g3', label: '选几学分的组名', kind: 'credits', min_credits: '2.0', course_ids: ['课程号2'] }],
      courses: [{ id: '课程号1', title: '课程名1', credits: '2.0', term: '2026-1' }, { id: '课程号2', title: '课程名2', credits: '2.0' }] },
    attempts: [{ id: 'a1', course_id: '课程号1', term: '2026-1', status: 'in_progress' }] }, null, 2);
}
