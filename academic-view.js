/** 学业的两处界面：知己「关于你」下面的方案（整理数据），青云里的「学业进度」（看缺口、加行动）。只产出 HTML。 */
import { DRAFT_KIND_LABEL, KIND_LABEL, STATUS_LABEL, SUBSTITUTION_LABEL, compareTerms, designated, groupsForAttempt, planKey } from './academic-import.js';
import { GROUP_STATES, termColumns } from './academic-progress.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const options = (map, value) => Object.entries(map).map(([key, label]) => `<option value="${esc(key)}"${key === value ? ' selected' : ''}>${esc(label)}</option>`).join('');
const COURSE_STATE = { passed: '已通过', in_progress: '在修', missing: '仍缺', pending: '待核', optional: '候选' };
export const ruleText = group => ({ all: '列出的课全部要过', choose: `至少选 ${group.min_courses} 门`, credits: `至少修满 ${group.min_credits} 学分`, exclusive_branch: '几个方向只能选一个，待人工核对', manual_rule: '规则没有认出来，待人工核对' })[group.kind] + (group.rule_text ? `；另有待核规则：${group.rule_text}` : '');
const planName = plan => `${plan.label} · ${plan.version}`;

// ---- 知己 · 方案 ---------------------------------------------------------------------------------
const planForm = (plan, isNew) => `<form class="ac-form" data-ac-form="plan" data-new="${isNew}">
  <label>方案名称<input name="label" maxlength="80" required value="${esc(isNew ? '' : plan.label)}" placeholder="例如：传播学专业培养方案"></label>
  <label>版本<input name="version" maxlength="40" required value="${esc(isNew ? '' : plan.version)}" placeholder="例如：2024 级"></label>
  <div class="ac-form-foot"><button type="submit" class="primary-button">保存</button><button type="button" class="text-button" data-ac="close-form">取消</button></div></form>`;
const groupForm = group => `<form class="ac-form" data-ac-form="group" data-id="${esc(group?.id || '')}">
  <label>课程组名称<input name="label" maxlength="80" required value="${esc(group?.label || '')}" placeholder="例如：专业必修"></label>
  <label>规则<select name="kind" data-ac-kind>${options(KIND_LABEL, group?.kind || 'all')}</select></label>
  <label>至少几门 / 几学分<input name="min" inputmode="decimal" maxlength="6" value="${esc(group?.kind === 'choose' ? group.min_courses : group?.min_credits || '')}" placeholder="全部必修不用填"></label>
  <label>还有看不懂的规则 <span class="optional">可选</span><input name="rule_text" maxlength="200" value="${esc(group?.rule_text || '')}" placeholder="照抄原文，这个组会标成待核"></label>
  <div class="ac-form-foot"><button type="submit" class="primary-button">保存课程组</button><button type="button" class="text-button" data-ac="close-form">取消</button></div></form>`;
const courseForm = (groupId, course) => `<form class="ac-form" data-ac-form="course" data-group="${esc(groupId)}" data-id="${esc(course?.id || '')}">
  <label>课程号<input name="id" maxlength="60" required value="${esc(course?.id || '')}" placeholder="照教务系统原样写"></label>
  <label>课程名<input name="title" maxlength="100" required value="${esc(course?.title || '')}"></label>
  <label>学分<input name="credits" inputmode="decimal" maxlength="6" required value="${esc(course?.credits || '')}"></label>
  <label>建议学期 <span class="optional">可选</span><input name="term" maxlength="20" value="${esc(course?.term || '')}" placeholder="2026-1"></label>
  <div class="ac-form-foot"><button type="submit" class="primary-button">保存课程</button><button type="button" class="text-button" data-ac="close-form">取消</button></div></form>`;
function attemptForm(plan, attempt) {
  const courses = plan?.courses || [];
  const groupId = attempt ? designated(attempt, plan) : '';
  const unfit = groupId && !(plan && groupsForAttempt(plan, attempt).includes(groupId));
  return `<form class="ac-form" data-ac-form="attempt" data-id="${esc(attempt?.id || '')}" data-title="${esc(attempt?.title || '')}">
  <label>课程号<input name="course_id" list="acCourseList" maxlength="60" value="${esc(attempt?.course_id || '')}" placeholder="从方案里选，或照原样填"${attempt?.title ? '' : ' required'}></label>
  <datalist id="acCourseList">${courses.map(course => `<option value="${esc(course.id)}">${esc(course.title)}</option>`).join('')}</datalist>
  <label>修读学期<input name="term" maxlength="20" required value="${esc(attempt?.term || '')}" placeholder="2026-1"></label>
  <label>状态<select name="status">${options(STATUS_LABEL, attempt?.status || 'in_progress')}</select></label>
  <label>归入课程组 <span class="optional">一门课属于几个组时才需要</span><select name="group_id">${unfit ? `<option value="${esc(groupId)}" selected>${esc(plan?.groups.find(group => group.id === groupId)?.label || groupId)}（对不上，请改选）</option>` : ''}<option value="">不指定</option>${options(Object.fromEntries((plan?.groups || []).filter(group => !unfit || group.id !== groupId).map(group => [group.id, group.label])), groupId)}</select></label>
  <label>成绩单上的学分 <span class="optional">与方案不同时才填</span><input name="credits" inputmode="decimal" maxlength="6" value="${esc(attempt?.credits || '')}"></label>
  <label>用来替代 <span class="optional">学校认定前会标成待核</span><select name="substitute_for"><option value="">不替代别的课</option>${options(Object.fromEntries([...courses.map(course => [course.id, `${course.title}（${course.id}）`]), ...(attempt?.substitute_for && !courses.some(course => course.id === attempt.substitute_for) ? [[attempt.substitute_for, `${attempt.substitute_for}（不在当前方案里）`]] : [])]), attempt?.substitute_for)}</select></label>
  <div class="ac-form-foot"><button type="submit" class="primary-button">保存记录</button><button type="button" class="text-button" data-ac="close-form">取消</button></div></form>`;
}
const rowOps = (action, id, label, extra = '') => `<span class="ac-ops"><button type="button" class="text-button" data-ac="edit-${action}" data-id="${esc(id)}"${extra} aria-label="更正${esc(label)}">更正</button><button type="button" class="text-button is-danger" data-ac="delete-${action}" data-id="${esc(id)}"${extra} aria-label="删除${esc(label)}">删除</button></span>`;

function groupCard(plan, group, form) {
  if (form?.type === 'group' && form.id === group.id) return `<li class="ac-group">${groupForm(group)}</li>`;
  const courses = group.course_ids.map(id => plan.courses.find(course => course.id === id)).filter(Boolean);
  const extra = ` data-group="${esc(group.id)}"`;
  return `<li class="ac-group"><header><div><h4>${esc(group.label)}</h4><p>${esc(ruleText(group))}</p></div>${rowOps('group', group.id, `课程组${group.label}`)}</header>
    ${courses.length ? `<ul class="ac-rows">${courses.map(course => (form?.type === 'course' && form.id === course.id && form.group === group.id ? `<li>${courseForm(group.id, course)}</li>`
    : `<li><span class="ac-row-main"><b>${esc(course.title)}</b><small>${esc(course.id)} · ${esc(course.credits)} 学分${course.term ? ` · 建议 ${esc(course.term)}` : ''}</small></span>${rowOps('course', course.id, course.title, extra)}</li>`)).join('')}</ul>` : '<p class="ac-muted">还没有课程。</p>'}
    ${form?.type === 'course' && !form.id && form.group === group.id ? courseForm(group.id) : `<button type="button" class="ac-add" data-ac="add-course"${extra}>＋ 加一门课</button>`}</li>`;
}

const SECTION_HEAD = { groups: '课程组', courses: '课程', attempts: '修读记录', substitutions: '替代声明' };
/** 导入预览：每行能改、能不导入；问题写在那一行下面。 */
export function draftMarkup({ draft, plan, issues, summary }) {
  const errors = issues.filter(item => item.level === 'error').length;
  const of = (section, row) => issues.filter(item => item.section === section && item.row === row);
  const notes = rows => rows.map(item => `<p class="ac-issue is-${item.level}">${item.level === 'error' ? '要改：' : '留意：'}${esc(item.text)}</p>`).join('');
  const input = (section, row, field, label, value, rows, attrs = '') => `<label>${label}<input data-ac-cell="${section}" data-row="${row}" data-field="${field}" value="${esc(value)}"${rows.some(item => item.field === field && item.level === 'error') ? ' aria-invalid="true"' : ''}${attrs}></label>`;
  const line = (section, item, row, cells) => { const rows = item.drop ? [] : of(section, row); return `<li class="ac-draft-row${item.drop ? ' is-dropped' : ''}${rows.some(issue => issue.level === 'error') ? ' has-error' : ''}"><div class="ac-cells">${cells(rows)}</div><label class="ac-drop"><input type="checkbox" data-ac-cell="${section}" data-row="${row}" data-field="drop"${item.drop ? ' checked' : ''}>不导入</label>${notes(rows)}</li>`; };
  const block = (section, cells) => (draft[section].length ? `<h4>${section === 'courses' && draft.kind === 'guidance' ? '建议学期' : SECTION_HEAD[section]} <small>${draft[section].filter(item => !item.drop).length} / ${draft[section].length}</small></h4><ul class="ac-draft">${draft[section].map((item, row) => line(section, item, row, rows => cells(item, row, rows))).join('')}</ul>` : '');
  const groupOptions = Object.fromEntries(draft.groups.filter(group => !group.drop).map(group => [group.id, group.label || '未命名']));
  const choices = draft.plan ? groupOptions : Object.fromEntries((plan?.groups || []).map(group => [group.id, group.label]));
  const groupCell = (section, item, row) => (item.asked ? `<label>归入课程组<select data-ac-cell="${section}" data-row="${row}" data-field="group_id">${item.group_id && !Object.hasOwn(choices, item.group_id) ? `<option value="${esc(item.group_id)}" selected>${esc(item.group_id)}（方案里没有）</option>` : ''}<option value="">取消指定</option>${options(choices, item.group_id)}</select></label>` : '');
  return `<section class="ac-panel is-draft" id="acDraft" aria-label="导入预览" tabindex="-1">
    <header class="ac-head"><div><h3>先核对，再导入</h3><p class="ac-muted">认作「${DRAFT_KIND_LABEL[draft.kind]}」${draft.origin === 'extension' ? '，由浏览器扩展按网页表头读出，没有经过学校核验' : ''}。确认之前什么都没有保存。</p></div></header>
    ${draft.kind === 'guidance' ? '<p class="ac-note">指导计划只说明学校建议哪学期修，不能证明修过。</p>' : ''}
    ${draft.ignored.length ? `<p class="ac-note">文件里另有司序没有读取的字段，不会保存，也不参与核算：${draft.ignored.map(esc).join('、')}。如果其中有影响认定的内容，请先取消，补进课程组规则或修读记录。</p>` : ''}
    ${draft.truncated ? `<label class="ac-ack"><input type="checkbox" data-ac-cell="file" data-field="acknowledged"${draft.acknowledged ? ' checked' : ''}>来源显示内容不全（分页、折叠或被截断）。我已核对，仍按眼前这些导入</label>` : ''}
    ${notes(of('file', 0).filter(item => item.field !== 'acknowledged'))}
    ${draft.plan ? `<div class="ac-cells is-plan">${input('plan', 0, 'label', '方案名称', draft.plan.label, [], ' placeholder="培养方案" maxlength="80"')}${input('plan', 0, 'version', '版本', draft.plan.version, of('plan', 0), ' placeholder="例如：2024 级" maxlength="40"')}</div>${notes(of('plan', 0))}` : ''}
    ${block('groups', (item, row, rows) => `${input('groups', row, 'label', '名称', item.label, rows)}<label>规则<select data-ac-cell="groups" data-row="${row}" data-field="kind">${options(KIND_LABEL, item.kind)}</select></label>${['choose', 'credits'].includes(item.kind) ? input('groups', row, 'min', item.kind === 'choose' ? '至少几门' : '至少几学分', item.min, rows) : ''}`)}
    ${block('courses', (item, row, rows) => (draft.kind === 'guidance'
    ? `${input('courses', row, 'id', '课程号', item.id, rows)}<label>课程名<input value="${esc(item.title)}" readonly></label>${input('courses', row, 'term', '建议学期', item.term, rows)}`
    : `${input('courses', row, 'id', '课程号', item.id, rows)}${input('courses', row, 'title', '课程名', item.title, rows)}${input('courses', row, 'credits', '学分', item.credits, rows)}${item.group_ids.length > 1 ? `<label>课程组<input value="${esc(item.group_ids.map(id => groupOptions[id]).filter(Boolean).join('、'))}" readonly></label>` : `<label>课程组<select data-ac-cell="courses" data-row="${row}" data-field="group"><option value="">未归组</option>${options(groupOptions, item.group_ids[0])}</select></label>`}`))}
    ${block('attempts', (item, row, rows) => `${input('attempts', row, 'course_id', '课程号', item.course_id, rows)}<label>课程名<input value="${esc(item.title)}" readonly placeholder="—"></label>${input('attempts', row, 'term', '学期', item.term, rows)}<label>状态<select data-ac-cell="attempts" data-row="${row}" data-field="status"><option value="">请选择</option>${options(STATUS_LABEL, item.status)}</select></label>${item.credits ? input('attempts', row, 'credits', '成绩单学分', item.credits, rows) : ''}${item.substitute_for ? input('attempts', row, 'substitute_for', '用来替代的课程号', item.substitute_for, rows) : ''}${groupCell('attempts', item, row)}`)}
    ${block('substitutions', (item, row, rows) => `${input('substitutions', row, 'from_course_id', '修过的课程号', item.from_course_id, rows)}${input('substitutions', row, 'to_course_id', '替代的课程号', item.to_course_id, rows)}<label>状态<select data-ac-cell="substitutions" data-row="${row}" data-field="status">${options(SUBSTITUTION_LABEL, item.status)}</select></label>${groupCell('substitutions', item, row)}`)}
    <footer class="ac-draft-foot"><p role="status">${errors ? `还有 ${errors} 处要改，或勾选“不导入”。` : `导入后：${esc(summary)}。`}</p><div><button type="button" data-ac="cancel-draft">取消，什么都不导入</button><button type="button" class="primary-button" data-ac="confirm-draft"${errors ? ' disabled' : ''}>确认导入</button></div></footer>
  </section>`;
}

/** 归组和方案对不上：逐条请用户改选或取消，定下来之前不核算。 */
function conflictMarkup(plan, conflicts) {
  const label = id => plan.groups.find(group => group.id === id)?.label || id;
  return `<section class="ac-panel" id="acConflicts"><header class="ac-head"><div><h3>归组要你定一下 <small>${conflicts.length} 条</small></h3><p class="ac-muted">定下来之前不核算，也不会替你改到别的组。这里的决定只对「${esc(planName(plan))}」生效，其他方案和原始记录不变。</p></div></header>
    <ul class="ac-rows">${conflicts.map(item => `<li><form class="ac-form" data-ac-form="assign" data-kind="${item.kind}" data-id="${esc(item.id)}"><p class="ac-issue is-error">${esc(item.text)}</p>
      <label>改成<select name="group_id"><option value="">请选择</option>${item.options.map(id => `<option value="id:${esc(id)}">归入「${esc(label(id))}」</option>`).join('')}<option value="none">取消指定${item.options.length === 1 ? `，按「${esc(label(item.options[0]))}」核算` : item.options.length ? '，由服务标成待核' : ''}</option></select></label>
      <div class="ac-form-foot"><button type="submit" class="primary-button">就这样定</button></div></form></li>`).join('')}</ul></section>`;
}

/** 学校同步助手取方案的那一行命令；取完在「下载」里多一个文件，回来选它就行。 */
export const PLAN_COMMAND = 'node ~/.sixu/app/school-sync/sync.js plan';
const planGuide = `<div class="ac-guide"><h3>怎么把培养方案放进来</h3>
    <ol><li><p>在电脑上打开「终端」，粘贴这一行，按回车。学校同步助手会去教务系统取你的主修方案。</p><div class="ac-cmd"><code>${PLAN_COMMAND}</code><button type="button" data-ac="copy-command">复制</button></div></li>
      <li><p>等它说「已存到…」，「下载」文件夹里就多了一个 <b>司序-主修培养方案.json</b>。</p></li>
      <li><p>回到这里选中它，核对一遍，确认导入。</p><button type="button" class="primary-button" data-ac="pick-file">选文件</button></li></ol>
    <p class="ac-muted">没装过学校同步助手，或者不在这台电脑上：可以<button type="button" class="text-button" data-ac="new-plan">自己一组一组填</button>，也可以<button type="button" class="text-button" data-ac="template">下载空白样板</button>填好再选进来。</p></div>`;

export function academicPlanMarkup({ state, plan, conflicts = [], error, owner, guestWaiting, ui, draftHtml, left }) {
  const head = `<section class="ac-panel"><header class="ac-head"><div><h2>方案 <span class="layer-gloss">培养方案与修读记录</span></h2><p class="ac-muted">这里放学校的要求和你的修读情况；缺什么，去青云看。</p></div><button type="button" class="text-button" data-about-plan>收起</button></header>
    <p class="ac-local"><b>只存在这台设备 · 暂不同步</b><span>${esc(owner)}。换账号看到的是各自的一份；不随清单备份和恢复码带走，请单独导出。</span></p>`;
  if (error) return `${head}<p class="ac-issue is-error">${esc(error)}</p><div class="ac-bar"><button type="button" data-ac="export-raw">导出原始内容</button><button type="button" class="danger-text" data-ac="delete-all">删除重来</button></div></section>`;
  if (draftHtml) return `${head}</section>${draftHtml}`;
  const form = ui.form;
  const loose = plan ? plan.courses.filter(course => !plan.groups.some(group => group.course_ids.includes(course.id))) : [];
  const attempts = [...state.attempts].sort((a, b) => compareTerms(b.term, a.term));
  const titleOf = item => plan?.courses.find(course => course.id === item.course_id)?.title || item.title || '未知课程';
  const courseName = id => plan?.courses.find(course => course.id === id)?.title || state.attempts.find(item => item.course_id === id && item.title)?.title || id;
  return `${head}
    ${guestWaiting ? '<p class="ac-note">这台设备上有未登录时整理的学业内容。<button type="button" class="text-button" data-ac="adopt-guest">搬到当前账号</button></p>' : ''}
    ${state.plans.length > 1 ? `<div class="ac-plans" role="group" aria-label="切换方案">${state.plans.map(entry => `<button type="button" data-ac="switch-plan" data-id="${esc(planKey(entry.plan))}" aria-pressed="${planKey(entry.plan) === state.active}">${esc(planName(entry.plan))}</button>`).join('')}</div>` : ''}
    ${form?.type === 'plan' ? planForm(plan, form.isNew) : plan ? `<div class="ac-current"><div><strong>${esc(plan.label)}</strong><small>版本 ${esc(plan.version)} · ${plan.groups.length} 个课程组 · ${plan.courses.length} 门课</small></div><span class="ac-ops"><button type="button" class="text-button" data-ac="edit-plan">改名或版本</button><button type="button" class="text-button is-danger" data-ac="delete-plan">删除方案</button></span></div>` : planGuide}
    <div class="ac-bar">${plan ? '<button type="button" data-ac="pick-file">再选一个文件</button><button type="button" data-ac="new-plan">手动新建方案</button>' : ''}<button type="button" data-ac="toggle-import" aria-expanded="${Boolean(ui.importOpen)}">粘贴内容</button><input type="file" data-ac-file accept=".json,application/json" hidden>${plan || state.attempts.length ? '<button type="button" data-ac="export">导出一份</button>' : ''}${plan ? '<a class="primary-button button-link" href="#/calendar" data-ac-goto="xingyun">去青云看进度</a>' : ''}</div>
    ${ui.importError ? `<p class="ac-issue is-error" role="alert">${esc(ui.importError)}</p>` : ''}
    ${ui.importOpen ? `<div class="ac-import"><label for="acImportText">把文件里的内容整段粘贴进来</label><textarea id="acImportText" rows="5" data-ac-import spellcheck="false" placeholder='{"schema_version": 1, "plan": …}'>${esc(ui.importText)}</textarea>
      <p class="ac-muted">认得三种：同步助手取的、司序导出的、照样板填好的。只在这台设备上读，不上传。成绩单 PDF 和截图目前读不了。</p>
      <div class="ac-bar"><button type="button" class="primary-button" data-ac="preview-text">预览</button>${plan ? '<button type="button" class="text-button" data-ac="template">下载空白样板</button>' : ''}</div></div>` : ''}
  </section>
  ${conflicts.length ? conflictMarkup(plan, conflicts) : ''}
  ${plan ? `<section class="ac-panel"><header class="ac-head"><div><h3>课程组与课程</h3><p class="ac-muted">这是学校的要求，不代表修过。</p></div></header>
    <ul class="ac-groups">${plan.groups.map(group => groupCard(plan, group, form)).join('')}</ul>
    ${loose.length ? `<div class="ac-group"><h4>未归组</h4><ul class="ac-rows">${loose.map(course => `<li><span class="ac-row-main"><b>${esc(course.title)}</b><small>${esc(course.id)} · 不参与核算</small></span><span class="ac-ops"><button type="button" class="text-button is-danger" data-ac="delete-course" data-group="" data-id="${esc(course.id)}" aria-label="删除${esc(course.title)}">删除</button></span></li>`).join('')}</ul></div>` : ''}
    ${form?.type === 'group' && !form.id ? groupForm(null) : '<button type="button" class="ac-add" data-ac="add-group">＋ 加一个课程组</button>'}</section>` : ''}
  <section class="ac-panel"><header class="ac-head"><div><h3>修读记录 <small>${attempts.length} 条</small></h3><p class="ac-muted">只记课程号、学期和是否通过，不用填分数。重修各记各的一条。</p></div></header>
    ${left.missing.length || left.outside.length ? `<p class="ac-note">${[left.missing.length && `${left.missing.length} 条缺课程号，只能待核`, left.outside.length && `${left.outside.length} 条不在当前方案里，不参与核算`].filter(Boolean).join('；')}。</p>` : ''}
    ${attempts.length ? `<ul class="ac-rows">${attempts.map(item => (form?.type === 'attempt' && form.id === item.id ? `<li>${attemptForm(plan, item)}</li>`
    : `<li><span class="ac-row-main"><b>${esc(titleOf(item))}</b><small>${item.course_id ? esc(item.course_id) : '<em>缺课程号 · 待核</em>'} · ${esc(item.term)}${item.credits ? ` · ${esc(item.credits)} 学分` : ''}${item.substitute_for ? ` · 声明替代《${esc(courseName(item.substitute_for))}》，待认定` : ''}</small></span><span class="ac-tag is-${item.status}">${STATUS_LABEL[item.status]}</span>${rowOps('attempt', item.id, titleOf(item))}</li>`)).join('')}</ul>` : '<p class="ac-empty">还没有修读记录。</p>'}
    ${form?.type === 'attempt' && !form.id ? attemptForm(plan, null) : '<button type="button" class="ac-add" data-ac="add-attempt">＋ 加一条修读记录</button>'}</section>
  ${state.substitutions.length ? `<section class="ac-panel"><header class="ac-head"><div><h3>替代声明 <small>${state.substitutions.length} 条</small></h3><p class="ac-muted">只是声明，不代表学校已经同意。认定之前，相关课程组会标成待核。</p></div></header>
    <ul class="ac-rows">${state.substitutions.map(item => `<li><span class="ac-row-main"><b>${esc(courseName(item.from_course_id))} 替代 ${esc(courseName(item.to_course_id))}</b><small>${esc(item.from_course_id)} → ${esc(item.to_course_id)}</small></span><span class="ac-tag is-pending">${SUBSTITUTION_LABEL[item.status]}</span><span class="ac-ops"><button type="button" class="text-button is-danger" data-ac="delete-substitution" data-id="${esc(item.id)}" aria-label="删除替代声明">删除</button></span></li>`).join('')}</ul></section>` : ''}
  ${state.plans.length || state.attempts.length ? '<div class="ac-bar is-end"><button type="button" class="danger-text" data-ac="delete-all">删除这台设备上的全部学业数据</button></div>' : ''}`;
}

/** 后端的原因里用编号指代课程与记录，换成人认得的课名与学期。 */
function readableMessage(message, plan, attempts) {
  const titleOf = id => plan.courses.find(course => course.id === id)?.title;
  return message.replace(/（(\S+) 替代 (\S+)）/, (_, from, to) => `（${titleOf(from) || from} 替代 ${titleOf(to) || to}）`).replace(/「([^「」]+)」/g, (all, id) => {
    const attempt = attempts.find(item => item.id === id);
    const name = attempt ? `${titleOf(attempt.course_id) || attempt.title || '缺课程号的一条'}，${attempt.term}` : titleOf(id);
    return name ? `「${name}」` : all;
  });
}

// ---- 青云 · 学业进度 -------------------------------------------------------------------------
const PEAKS = ['M0 84 C10 76 16 54 27 43 C33 37 37 22 44 19 C51 17 55 34 62 41 C70 49 82 74 100 84 Z', 'M0 84 C12 72 20 64 30 47 C36 36 45 31 52 22 C59 14 64 33 72 45 C80 57 88 76 100 84 Z', 'M0 84 C9 78 19 61 29 53 C38 46 43 26 53 24 C62 23 67 43 76 53 C84 62 92 78 100 84 Z'];
/** 浅蓝山脊：一峰一项，墨色只表示状态、不表示比例；每座峰下面都有文字与数字。 */
function ridgeMarkup(peaks) {
  const width = Math.max(peaks.length, 3) * 100;
  const body = peaks.map((peak, index) => { const d = PEAKS[index % PEAKS.length]; const x = (index + (width / 100 - peaks.length) / 2) * 100;
    return `<g class="ac-peak is-${peak.state}" transform="translate(${x - 14} 0) scale(1.28 1)"><path class="ac-peak-wash" d="${d}"/><path class="ac-peak-line" d="${d.replace(' Z', '')}"/></g>`; }).join('');
  return `<svg class="ac-ridge" viewBox="0 0 ${width} 100" preserveAspectRatio="none" aria-hidden="true" focusable="false"><defs><linearGradient id="acWash" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#4f7f9c" stop-opacity=".78"/><stop offset="1" stop-color="#a9c8d8" stop-opacity=".12"/></linearGradient><linearGradient id="acMist" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#8fb6ca" stop-opacity=".55"/><stop offset="1" stop-color="#c8dde6" stop-opacity=".08"/></linearGradient></defs>
    <path class="ac-far" d="M0 70 C${width * .08} 60 ${width * .14} 34 ${width * .24} 42 S${width * .4} 24 ${width * .52} 36 S${width * .7} 20 ${width * .8} 38 S${width * .94} 60 ${width} 54 V100 H0Z"/>${body}<path class="ac-mist" d="M0 88 C${width * .2} 82 ${width * .32} 93 ${width * .5} 87 S${width * .82} 92 ${width} 85 V100 H0Z"/></svg>`;
}
const shortText = group => (group.missing_courses !== null ? `${group.missing_courses} 门` : group.missing_credits !== null ? `${group.missing_credits} 学分` : '');
function groupNumbers(group, pendingCount) {
  const gap = shortText(group);
  return `<dl class="ac-nums"><div><dt>已通过</dt><dd>${group.counted.length} 门</dd></div><div><dt>在修</dt><dd>${group.in_progress.length} 门</dd></div><div><dt>仍缺</dt><dd>${gap || '算不出'}</dd></div><div><dt>待核</dt><dd>${pendingCount} 项</dd></div></dl>`;
}

function detailMarkup({ plan, group, result, attempts, states, entryAt, actionOf, ui, weekDays, slots }) {
  const courseOf = id => plan.courses.find(course => course.id === id);
  const evidence = ids => ids.map(id => attempts.find(item => item.id === id)).filter(Boolean);
  const row = item => `<li><b>${esc(courseOf(item.course_id)?.title || item.course_id)}</b><small>${esc(item.course_id)} · ${esc(item.term)} · ${STATUS_LABEL[item.status]}${item.credits ? ` · 记录写 ${esc(item.credits)} 学分` : ''}</small></li>`;
  const own = new Set(group.course_ids);
  const used = new Set([...result.counted, ...result.in_progress]);
  const others = attempts.filter(item => own.has(item.course_id) && !used.has(item.id));
  const pending = result.pending;
  const candidates = group.course_ids.map(courseOf).filter(course => course && ['missing', 'optional'].includes(states.get(course.id)));
  const suggestions = result.suggestions;
  return `<div class="ac-detail" id="acDetail" tabindex="-1" role="region" aria-label="${esc(group.label)}明细">
    <p class="ac-source">规则：${esc(ruleText(group))}<br>方案：${esc(planName(plan))}　核算于 ${esc(entryAt)}</p>
    <h5>认定依据</h5>${result.counted.length ? `<ul>${evidence(result.counted).map(row).join('')}</ul>` : '<p class="ac-muted">还没有被认定的修读记录。</p>'}
    ${result.in_progress.length ? `<h5>在修，通过后才算</h5><ul>${evidence(result.in_progress).map(row).join('')}</ul>` : ''}
    ${others.length ? `<h5>没有计入的记录</h5><ul>${others.map(row).join('')}</ul>` : ''}
    ${pending.length || result.state === 'pending' ? `<h5>待核原因</h5>${pending.length ? `<ul>${pending.map(item => `<li>${esc(readableMessage(item.message, plan, attempts))}</li>`).join('')}</ul><a class="text-button" href="#/agent" data-ac-goto="plan">去知己核对或更正</a>` : '<p class="ac-muted">服务没有给出具体原因，请对照方案原文核对。</p>'}` : ''}
    ${candidates.length ? `<h5>${group.kind === 'all' ? '还没修的课' : '候选课'}</h5><ul>${candidates.map(course => `<li><b>${esc(course.title)}</b><small>${esc(course.id)} · ${esc(course.credits)} 学分${course.term ? ` · 建议 ${esc(course.term)}` : ''}</small></li>`).join('')}</ul><p class="ac-muted">是否开课、什么时候上，司序都不知道，所以不会把它们排进课表。</p>` : ''}
    ${suggestions.length ? `<h5>可以先做的一步</h5>${suggestions.map(item => suggestionMarkup({ item, action: actionOf(item), ui, weekDays, slots, group, plan })).join('')}` : ''}
    <button type="button" class="ac-back" data-ac="close-group">↑ 收起，回到课程组</button></div>`;
}
function suggestionMarkup({ item, action, ui, weekDays, slots, group, plan }) {
  if (ui.todo?.key === action.key) {
    return `<form class="ac-todo" data-ac-form="todo"><p><strong>${esc(item.title)}</strong></p>
      <div class="ac-cells"><label>哪一天<select name="day">${weekDays.map(day => `<option value="${day.value}"${day.value === ui.todo.day ? ' selected' : ''}>${esc(day.label)}</option>`).join('')}</select></label><label>时段<select name="slot">${slots.map(([key, label]) => `<option value="${key}"${key === ui.todo.slot ? ' selected' : ''}>${esc(label)}</option>`).join('')}</select></label></div>
      <p class="ac-note">确认后成为一条普通待办，放进当日事。登录时它会随日程同步到云端，内容只有：标题、日期时段、来源“${esc(group.label)} · ${esc(plan.version)}”。修读记录、成绩和完整方案不会写进去。</p>
      <div class="ac-form-foot"><button type="submit" class="primary-button">确认加入本周</button><button type="button" data-ac="cancel-todo">取消</button></div></form>`;
  }
  if (action.task?.status === 'active') return `<div class="ac-todo is-added"><p><strong>${esc(item.title)}</strong><small>已加入 ${esc(action.when)}</small></p><div class="ac-form-foot"><a class="button-link" href="#/calendar" data-ac-goto="xieyi">去日历看</a><button type="button" class="text-button" data-ac="remove-todo" data-id="${esc(action.task.id)}">不做了，撤下</button></div></div>`;
  return `<div class="ac-todo"><p><strong>${esc(item.title)}</strong><small>${action.task?.status === 'completed' ? '上次已经查过' : '建议，还没有加入日程'}</small></p><button type="button" class="primary-button" data-ac="preview-todo" data-key="${esc(action.key)}">${action.task?.status === 'completed' ? '再查一次…' : '加入本周…'}</button></div>`;
}

function scopeMarkup({ plan, payload, left, server, ui }) {
  const ruleTexts = payload.plan.groups.filter(group => group.manual_rules).length + (payload.plan.unrecognized_rules?.length || 0);
  return `<div class="ac-scope"><p><b>点“核算”会发送：</b>方案编号与版本、${payload.plan.groups.length} 个课程组的规则、${payload.plan.courses.length} 门课的课程号、课名和学分、${payload.attempts.length} 条修读记录的课程号、学期、是否通过${payload.attempts.some(item => item.group_id) ? '、你指定的归组' : ''}${payload.attempts.some(item => item.credits) ? '、课程学分' : ''}${payload.substitutions || payload.attempts.some(item => item.substitute_for) ? '、哪门课声明替代哪门课' : ''}${ruleTexts ? `、${ruleTexts} 处待核规则的原文` : ''}${left.missing.length ? '（缺课程号的另发课程名）' : ''}，发往司序服务 ${esc(server)}，用你的登录身份。</p>
    <p><b>不发送：</b>成绩分数、姓名、学号、原文件、方案名称、建议学期、替代理由${left.outside.length ? `，以及 ${left.outside.length} 条与这份方案无关的记录` : ''}。</p>
    <button type="button" class="text-button" data-ac="toggle-payload" aria-expanded="${Boolean(ui.payloadOpen)}">${ui.payloadOpen ? '收起' : '逐字看看要发什么'}</button>${ui.payloadOpen ? `<pre>${esc(JSON.stringify(payload, null, 1))}</pre>` : ''}</div>`;
}

export function academicBoardMarkup(view) {
  const { plan, state, payload, blocks, result, entryAt, stale, signedIn, loading, error, ui, left, states, trace } = view;
  const head = (text = '') => `<section class="ac-board" id="academicBoard" aria-label="学业进度"><header class="ac-head"><div><p class="ac-eyebrow">学 业 进 度</p><h3>${plan ? esc(planName(plan)) : '从培养方案到本周的一步'}</h3>${text}</div><a class="text-button" href="#/agent" data-ac-goto="plan">${plan ? '去知己改方案' : '去知己放进方案'}</a></header>`;
  const traceCard = trace ? `<div class="ac-trace" id="acTrace" tabindex="-1" role="status"><p><b>${esc(trace.title)}</b></p><p>来源：${esc(trace.source)}${trace.at ? `，${esc(trace.at)} 加入` : ''}</p>${trace.note ? `<p class="ac-muted">${esc(trace.note)}</p>` : ''}<div class="ac-bar">${trace.switchKey ? `<button type="button" data-ac="switch-trace" data-id="${esc(trace.switchKey)}">切到这份方案</button>` : ''}<a class="button-link" href="#/calendar" data-ac-goto="xieyi">返回日历</a><button type="button" class="text-button" data-ac="close-trace">关闭</button></div></div>` : '';
  if (!plan) return `${head('<p class="ac-muted">把学校的要求和修读情况放进来，看清还缺什么，再挑一件这周能做的事。</p>')}${traceCard}</section>`;
  const shown = result && !stale;
  const terms = shown ? termColumns(plan, states) : { columns: [], untimed: [] };
  const byTerm = shown && ui.view === 'term' && terms.columns.length > 0;
  const status = loading ? '<p class="ac-status" role="status">正在核算…</p>'
    : blocks?.length ? `<div class="ac-status is-error" role="alert"><p>现在不能核算，也不给结论：</p><ul>${blocks.map(text => `<li>${esc(text)}</li>`).join('')}</ul><p><a class="text-button" href="#/agent" data-ac-goto="plan">去知己更正</a>，或切换到对应的方案。</p></div>`
    : error ? `<p class="ac-status is-error" role="alert">${esc(error)}</p>`
      : stale ? '<p class="ac-status" role="status">方案或修读记录改过了，上次的结果不再适用，请重新核算。</p>'
        : shown ? `<p class="ac-status" role="status">核算于 ${esc(entryAt)}，只依据你录入的记录，以学校最终认定为准。</p>` : '<p class="ac-status" role="status">还没有核算。下面先列出方案要求。</p>';
  const groupOf = id => result.groups.find(item => item.id === id);
  let list;
  let peaks;
  if (byTerm) {
    const count = (courses, name) => courses.filter(course => course.state === name).length;
    peaks = terms.columns.map(column => ({ state: count(column.courses, 'pending') ? 'pending' : count(column.courses, 'missing') ? 'gap' : count(column.courses, 'in_progress') ? 'in_progress' : count(column.courses, 'passed') ? 'met' : 'none' }));
    const column = (title, courses) => `<li class="ac-item"><h4>${esc(title)}</h4><dl class="ac-nums">${['passed', 'in_progress', 'missing', 'pending'].map(name => `<div><dt>${COURSE_STATE[name]}</dt><dd>${count(courses, name)} 门</dd></div>`).join('')}</dl><ul class="ac-courses">${courses.map(course => `<li><span>${esc(course.title)}</span><em class="ac-tag is-${course.state}">${COURSE_STATE[course.state]}</em></li>`).join('')}</ul></li>`;
    list = `<ul class="ac-list is-term" style="--n:${terms.columns.length}">${terms.columns.map(item => column(item.term, item.courses)).join('')}</ul>${terms.untimed.length ? `<ul class="ac-list is-untimed">${column('没有标建议学期', terms.untimed.map(course => ({ ...course, state: states.get(course.id) })))}</ul>` : ''}<p class="ac-muted">学期取自你填的指导计划，是建议，不是已修证明。选修组里没修的标为候选，不算仍缺。</p>`;
  } else {
    peaks = plan.groups.map(group => ({ state: shown ? groupOf(group.id).state : 'none' }));
    list = plan.groups.length ? `<ul class="ac-list" style="--n:${plan.groups.length}">${plan.groups.map(group => {
      const found = shown ? { ...groupOf(group.id), pending: result.pending.filter(item => item.group_ids.includes(group.id)), suggestions: result.suggestions.filter(item => item.group_id === group.id) } : null;
      const open = found && ui.openGroup === group.id;
      return `<li class="ac-item is-${found?.state || 'none'}${open ? ' is-open' : ''}"><div class="ac-item-head"><h4>${esc(group.label)}</h4><span class="ac-state">${found ? GROUP_STATES[found.state] : '未核算'}</span></div><p class="ac-muted">${esc(ruleText(group))}</p>
        ${found ? `${groupNumbers(found, found.pending.length)}<button type="button" class="ac-open" data-ac="open-group" data-id="${esc(group.id)}" aria-expanded="${open}">${open ? '收起明细' : found.state === 'gap' ? '看缺口与下一步' : '看明细与依据'}</button>${open ? detailMarkup({ ...view, group, result: found }) : ''}` : `<p class="ac-muted">${group.course_ids.length} 门课</p>`}</li>`;
    }).join('')}</ul>` : '<p class="ac-empty">这份方案还没有课程组。</p>';
  }
  const loosePending = shown ? result.pending.filter(item => !item.group_ids.length) : [];
  return `${head(status)}${traceCard}
    ${peaks.length ? `<div class="ac-ridge-wrap">${ridgeMarkup(peaks)}</div>` : ''}
    ${shown && terms.columns.length ? `<div class="ac-plans" role="group" aria-label="查看方式"><button type="button" data-ac="view" data-id="group" aria-pressed="${!byTerm}">按课程组</button><button type="button" data-ac="view" data-id="term" aria-pressed="${byTerm}">按学期</button></div>` : ''}
    ${list}${loosePending.length ? `<div class="ac-note"><b>另有待核</b><ul>${loosePending.map(item => `<li>${esc(readableMessage(item.message, plan, state.attempts))}</li>`).join('')}</ul></div>` : ''}
    ${left.outside.length ? `<p class="ac-note">${left.outside.length} 条修读记录不在这份方案里，没有参与核算。</p>` : ''}
    ${plan.groups.length ? `${scopeMarkup(view)}<div class="ac-bar">${signedIn ? `<button type="button" class="primary-button" data-ac="run"${loading || blocks.length ? ' disabled' : ''}>${loading ? '正在核算…' : error ? '重试核算' : shown ? '重新核算' : '核算'}</button>` : '<button type="button" class="primary-button" data-ac="login">登录后核算</button><span class="ac-muted">不登录也能整理、导入导出和删除。</span>'}</div>` : ''}
  </section>`;
}
