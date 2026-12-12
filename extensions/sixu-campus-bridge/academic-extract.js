/** 把教务页读到的表格行整理成司序网页能导入的结构化 JSON（版本 1）。纯函数，不联网、不存储。 */
export const ACADEMIC_KINDS = { requirements: '培养方案要求（要求树）', guidance: '指导计划（建议学期）', attempts: '成绩单 / 修读记录' };

const NEED = '(?:须|需|应)?';
const LEAST = '(?:至少|最少|最低|不少于|不低于)';
const VERB = '(?:任选|选修|修满|修读|修够|完成|选|修)';
const ABOVE = '(?:(?:及)?以上)?';
/** 整句只能是“（至少）选修 N 学分 / N 门”，前后多一个字都不算。 */
const single = (number, unit) => new RegExp(`^${NEED}(?:${LEAST}${VERB}?|${VERB}${LEAST}?)(${number})${unit}${ABOVE}$`);
const CREDITS = single('\\d{1,3}(?:\\.\\d{1,2})?', '个?学分');
const COURSES = single('\\d{1,2}', '门(?:课程|课)?');
const ALL = /^(?:以下|本组|所列)?(?:课程)?全部(?:必修|修读|通过)(?:课程)?$/;
/** 组名里若也带着数量、上限、例外或条件，就不能当普通组名放过。 */
const CONDITION = /\d|[一二两三四五六七八九十]\s*(?:门|学分|选)|学分|每|其中|以及|且|或|不|限|超|最|至少|至多|少于|以内|除/;
const LABEL_LIMIT = 120; // 读取时单元格截到这么长，到顶就可能丢了后半句

/**
 * 只有整段文字恰好是一条能完整解释的规则，才转换；上限、子条件、多个数字、例外、没见过的说法，
 * 一律原文保留、转人工核对。“必修”两个字不等于知道怎么算。
 */
export function readRule(text) {
  const manual = { kind: 'manual_rule', rule_text: text };
  if (String(text).length >= LABEL_LIMIT) return manual;
  const plain = String(text).normalize('NFKC').replace(/\s+/g, '').replace(/[。;]$/, '');
  const [, name = '', bracketed, after] = plain.match(/^([^():]+)(?:\(([^()]+)\)|:([^():]+))$/) || [];
  if (CONDITION.test(name)) return manual;
  const rule = bracketed || after || plain;
  const credits = rule.match(CREDITS);
  if (credits && Number(credits[1]) > 0) return { kind: 'credits', min_credits: credits[1] };
  const courses = rule.match(COURSES);
  if (courses && Number(courses[1]) > 0) return { kind: 'choose', min_courses: Number(courses[1]) };
  return ALL.test(rule) ? { kind: 'all' } : manual;
}

/** 课程组编号由组名算出：同一组每次读取编号不变，不会因为行序变化而把归组指到别的组上。 */
const groupId = label => { let hash = 5381; let other = 52711; for (const char of label) { const code = char.codePointAt(0); hash = Math.imul(hash, 33) ^ code; other = Math.imul(other, 31) + code | 0; } return `g-${(hash >>> 0).toString(36)}${(other >>> 0).toString(36)}`; };

export function buildAcademicExport(table, kind, { incomplete = [], picked = null } = {}) {
  const rows = table.rows.filter((row, index) => !picked || picked.has(index));
  const base = { format: 'sixu-academic', schema_version: 1, origin: 'extension', truncated: incomplete.length > 0 };
  if (kind === 'attempts') return { ...base, attempts: rows.map(({ course_id, title, credits, term, status }) => ({ course_id, title, credits, term, status })) };
  if (kind === 'guidance') return { ...base, schedule: rows.map(({ course_id, title, term }) => ({ course_id, title, term })) };
  const labels = [...new Set(rows.map(row => row.group || '未标课程组'))];
  const courses = [];
  for (const row of rows) {
    const same = row.course_id && courses.find(course => course.id === row.course_id && course.title === row.title && course.credits === row.credits);
    if (!same) courses.push({ id: row.course_id, title: row.title, credits: row.credits, ...(row.term ? { term: row.term } : {}) });
  }
  return { ...base, plan: { id: '', version: '', label: '', source: 'extension', courses,
    groups: labels.map(label => ({ id: groupId(label), label, ...readRule(label), course_ids: [...new Set(rows.filter(row => (row.group || '未标课程组') === label).map(row => row.course_id).filter(Boolean))] })) } };
}
