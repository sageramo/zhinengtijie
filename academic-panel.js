/**
 * 学业功能的控制器（第二阶段）：接住两处界面的点击与表单，调导入 / 存储 / 核算模块，再让页面重画。
 * 写日程只走 deps.tasks（既有任务入口）；这里没有第二条云端写入通道。
 */
import { applyDraft, checkDraft, compareTerms, groupConflicts, exportAcademic, academicTemplate, parseAcademicText, planKey, summaryText } from './academic-import.js';
import { GUEST_SCOPE, academicScope, activePicks, activePlan, activeResult, assignGroup, createAcademicStore, emptyAcademic, isEmptyAcademic, markCourse, pickGroup, removeAttempt, removeCourse, removeGroup, removePlan, removeSubstitution, saveAttempt, saveCourse, saveGroup, savePlan } from './academic-store.js';
import { blockedBy, buildRequest, courseStates, createAcademicProgress, fingerprint, leftOut } from './academic-progress.js';
import { readTerm, settlePlan, termNow } from './plan-core.js';
import { academicBoardMarkup, academicPlanMarkup, draftMarkup, PLAN_COMMAND } from './academic-view.js';

export const ACADEMIC_TASK_PREFIX = 't-acad-';
/** 核算规则有实质变化时加一：本机存着的旧结论作废，要求重新核算。 */
const RULES = 'r2';
const SOURCE_NOTE = '学业来源：';
const DAY = 86400000;
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const beijing = ms => new Date(ms + 8 * 3600000).toISOString();
const readable = ms => { const iso = beijing(ms); return `${Number(iso.slice(5, 7))}月${Number(iso.slice(8, 10))}日 ${iso.slice(11, 16)}`; };

/** 今天到本周日，供选日子；不会给出已经过去的日子。 */
export function remainingWeek(now) {
  const today = Date.parse(`${beijing(now).slice(0, 10)}T00:00:00Z`);
  const weekday = new Date(today).getUTCDay();
  return Array.from({ length: weekday === 0 ? 1 : 8 - weekday }, (_, index) => {
    const at = new Date(today + index * DAY);
    const value = at.toISOString().slice(0, 10);
    return { value, label: `${index === 0 ? '今天 · ' : ''}${WEEKDAYS[at.getUTCDay()]} ${at.getUTCMonth() + 1}月${at.getUTCDate()}日` };
  });
}
/** 同一方案版本、同一课程组、同一件事，编号永远相同：重复点击、重启浏览器、两台设备都只有一条。 */
export const actionKey = (plan, item) => `${ACADEMIC_TASK_PREFIX}${fingerprint([plan.id, plan.version, item.group_id, item.kind, item.course_id, item.course_id ? '' : item.title]).replace('-', '')}`;

/** 重画会换掉整块 DOM；键盘焦点要回到原来那颗按钮上。 */
function keepFocus(paint) {
  const doc = globalThis.document;
  const { ac, id = '', group = '' } = doc?.activeElement?.dataset || {};
  paint();
  if (!ac || doc.activeElement?.isConnected && doc.activeElement !== doc.body) return;
  [...doc.querySelectorAll('[data-ac]')].find(el => el.dataset.ac === ac && (el.dataset.id || '') === id && (el.dataset.group || '') === group)?.focus({ preventScroll: true });
}

export function createAcademicPanel({ storage, session, base, request, ensureHealth, tell, confirm, login, go, render: paint, download, tasks, slots, imported = () => {}, saved = () => {}, cloudLine = () => '', refetch = () => {}, now = () => Date.now() }) {
  const render = () => keepFocus(paint);
  const scope = () => academicScope(session());
  const store = createAcademicStore({ storage, scope, saved });
  const freshUi = () => ({ form: null, importOpen: false, importText: '', importError: '', draft: null, openGroup: '', view: 'group', todo: null, payloadOpen: false, trace: '' });
  let ui = freshUi();
  let owner = scope();
  let loading = false;
  let error = '';
  let cached = { raw: undefined, value: null };

  function load() {
    const value = store.read();
    if (cached.value && cached.owner === scope() && cached.raw === value.raw) return cached.value;
    cached = { raw: value.raw, owner: scope(), value };
    return value;
  }
  const current = () => {
    const { state } = load();
    const { plan, sets } = settlePlan(activePlan(state), activePicks(state), state.attempts); // 几选一里没选的几组不参与，也不发送
    const payload = plan ? buildRequest(plan, state.attempts, state.substitutions) : null;
    const blocks = plan ? blockedBy(plan, state.attempts, state.substitutions) : [];
    return { state, plan, sets, payload, blocks, mark: payload && !blocks.length ? `${RULES}-${fingerprint(payload)}` : '' }; // 不能核算时，旧结果也不算数
  };
  const progress = createAcademicProgress({
    ensureHealth, request,
    context: () => { const { payload, blocks, mark } = current(); return { base: base(), token: session()?.token || '', scope: scope(), payload: blocks.length ? null : payload, fingerprint: mark }; },
    loading: value => { loading = value; },
    success(response, sent) {
      error = '';
      try {
        store.update(state => ({ ...state, plans: state.plans.map(entry => (entry.plan.id === sent.payload.plan.id && entry.plan.version === sent.payload.plan.version ? { ...entry, result: { fingerprint: sent.fingerprint, at: now(), response } } : entry)) }), sent.scope);
      } catch (failure) { error = failure.message; }
    },
    failure(reason) {
      error = reason.status === 401 ? '登录已过期，请重新登录后再核算。记录都还在。'
        : reason.status === 400 ? `服务没有接受这份数据，请核对课程组规则、学分和学期的写法。${/[一-鿿]/.test(reason.message) && !/[a-z]{3,}/i.test(reason.message) ? `（${reason.message}）` : ''}`
          : reason.status === 413 ? '这份方案和记录太大，服务一次收不下。可以先删掉用不到的课程再试。'
          : reason.status === 404 ? '当前服务还不支持学业核算，等服务更新后再试。' : reason.message;
    },
  });

  /** 账号、服务切换后，先清掉上一个人的草稿与在途请求，再读自己的那份。 */
  function sync() {
    if (owner === scope()) return;
    owner = scope();
    progress.cancel();
    ui = freshUi();
    error = '';
  }
  /** 撤销只退回这几门：点过之后，别的设备刚并进来的记录不能跟着没了。 */
  const putBack = (before, ids) => { const gone = new Set(ids); return held => ({ ...held, attempts: [...held.attempts.filter(item => !gone.has(item.course_id)), ...before.filter(item => gone.has(item.course_id))] }); };
  function change(edit, message) {
    try { store.update(edit); } catch (failure) { tell(failure.message, 'error'); return false; }
    ui.form = null;
    error = '';
    if (message) tell(message);
    render();
    return true;
  }

  // ---- 行动：预览 → 确认 → 既有任务入口 ----
  /** 这条建议现在对应哪条任务：查完了可以再查一次，编号顺延。 */
  function taskFor(key) {
    let id = key;
    for (let round = 2; ; round += 1) {
      const task = tasks.get(id);
      const next = `${key}-${round}`;
      if (task?.status !== 'completed' || !tasks.get(next)) return { id, task, next };
      id = next;
    }
  }
  function actionOf(plan, item) {
    const key = actionKey(plan, item);
    const { task } = taskFor(key);
    return { key, task, when: task ? tasks.when(task) : '' };
  }
  function suggestions() {
    const { state, plan, mark } = current();
    const result = activeResult(state);
    return plan && result?.fingerprint === mark ? { plan, items: result.response.suggestions } : { plan, items: [] };
  }
  function confirmTodo(day, slot) {
    const { plan, items } = suggestions();
    const item = items.find(entry => plan && actionKey(plan, entry) === ui.todo?.key);
    if (!item) { ui.todo = null; render(); return tell('方案或记录改过了，请重新核算后再加入。', 'warning'); }
    if (!remainingWeek(now()).some(option => option.value === day) || !slots.some(([name]) => name === slot)) return tell('这一天已经过去了，请重新选。', 'warning');
    const group = plan.groups.find(entry => entry.id === item.group_id);
    const { id, task, next } = taskFor(ui.todo.key);
    ui.todo = null;
    if (task?.status === 'active') { render(); return tell('这件事已经在日程里了，没有重复添加。'); }
    const taskId = task?.status === 'completed' ? next : id;
    const saved = tasks.save({ id: taskId, title: item.title, day, slot, note: `${SOURCE_NOTE}${group.label} · ${plan.version}` });
    if (!saved) return render();
    try {
      store.update(state => ({ ...state, actions: [...state.actions.filter(entry => entry.task_id !== taskId), { task_id: taskId, plan_id: plan.id, plan_version: plan.version, group_id: group.id, kind: item.kind, course_id: item.course_id, at: now() }] }));
    } catch { /* 来源另有一份写在任务备注里，仍能追溯 */ }
    render();
    tell('已加入当日事，可随时撤下。');
  }
  function traceView(state) {
    const task = ui.trace && tasks.get(ui.trace);
    if (!task) return null;
    const link = state.actions.find(entry => entry.task_id === task.id);
    const entry = link && state.plans.find(item => item.plan.id === link.plan_id && item.plan.version === link.plan_version);
    const group = entry?.plan.groups.find(item => item.id === link.group_id);
    const note = (task.notes || []).find(text => String(text).startsWith(SOURCE_NOTE))?.slice(SOURCE_NOTE.length) || '';
    return { title: task.title, source: group ? `课程组「${group.label}」 · 方案「${entry.plan.label}」 ${entry.plan.version}` : note || '学业进度', at: link ? readable(link.at) : '',
      switchKey: entry && planKey(entry.plan) !== state.active ? planKey(entry.plan) : '',
      note: !link ? '这台设备的当前账号里没有对应方案，只能显示任务上留下的来源。' : !group ? '对应的方案或课程组后来被删掉了。' : '' };
  }
  function trace(taskId) {
    sync();
    ui.trace = taskId;
    const { state } = load();
    const link = state.actions.find(entry => entry.task_id === taskId);
    if (link && state.active === planKey({ id: link.plan_id, version: link.plan_version })) { ui.openGroup = link.group_id; ui.view = 'group'; }
    go('audit');
    focus('#acTrace');
  }
  const focus = selector => setTimeout(() => { const el = globalThis.document?.querySelector(selector); el?.focus({ preventScroll: true }); el?.scrollIntoView({ block: 'nearest' }); }, 0);

  // ---- 导入 ----
  function preview(text) {
    try { ui.draft = parseAcademicText(text); ui.importError = ''; ui.form = null; } catch (failure) { ui.draft = null; ui.importError = failure.message; }
    render();
    focus(ui.draft ? '#acDraft' : '[data-ac-import]');
  }
  /** 打字时只更新提示与按钮，不换掉输入框，否则紧接着的那一次点击会落空。 */
  function patchDraft() {
    const doc = globalThis.document;
    const live = doc?.getElementById('acDraft');
    if (!live) return;
    const holder = doc.createElement('template');
    holder.innerHTML = draftHtml();
    const fresh = holder.content.querySelector('#acDraft');
    const pairs = (selector, each) => { const next = [...fresh.querySelectorAll(selector)]; [...live.querySelectorAll(selector)].forEach((el, index) => next[index] && each(el, next[index])); };
    pairs('.ac-draft-row', (row, next) => { row.className = next.className; for (const note of row.querySelectorAll('.ac-issue')) note.remove(); row.append(...next.querySelectorAll('.ac-issue')); });
    pairs('input[data-ac-cell]', (cell, next) => { if (next.getAttribute('aria-invalid')) cell.setAttribute('aria-invalid', 'true'); else cell.removeAttribute('aria-invalid'); });
    for (const note of live.querySelectorAll(':scope > .ac-issue')) note.remove();
    const plan = live.querySelector('.ac-cells.is-plan');
    if (plan) plan.after(...fresh.querySelectorAll(':scope > .ac-issue'));
    live.querySelector('.ac-draft-foot p').textContent = fresh.querySelector('.ac-draft-foot p').textContent;
    live.querySelector('[data-ac="confirm-draft"]').disabled = fresh.querySelector('[data-ac="confirm-draft"]').disabled;
  }
  function editDraft(target) {
    const { acCell: section, field } = target.dataset;
    const value = target.type === 'checkbox' ? target.checked : target.value.trim();
    if (section === 'file') ui.draft.acknowledged = value;
    else if (section === 'plan') ui.draft.plan[field] = value;
    else {
      const row = ui.draft[section][Number(target.dataset.row)];
      if (field === 'group') row.group_ids = value ? [value] : [];
      else row[field] = value;
      if (field === 'id' || field === 'course_id') row.numeric = false;
    }
    if (target.matches('input:not([type="checkbox"])')) return patchDraft();
    const at = `[data-ac-cell="${section}"][data-field="${field}"]${target.dataset.row === undefined ? '' : `[data-row="${target.dataset.row}"]`}`;
    render();
    globalThis.document?.querySelector(at)?.focus({ preventScroll: true });
  }

  function draftHtml() {
    const { state } = load();
    const issues = checkDraft(ui.draft, state);
    return draftMarkup({ draft: ui.draft, plan: ui.draft.plan ? null : activePlan(state), issues, summary: issues.some(item => item.level === 'error') ? '' : summaryText(applyDraft(state, ui.draft).summary) });
  }

  const actions = {
    'new-plan': () => { ui.form = { type: 'plan', isNew: true }; },
    'edit-plan': () => { ui.form = { type: 'plan', isNew: false }; },
    'add-group': () => { ui.form = { type: 'group', id: '' }; },
    'edit-group': ({ id }) => { ui.form = { type: 'group', id }; },
    'add-course': ({ group }) => { ui.form = { type: 'course', id: '', group }; },
    'edit-course': ({ id, group }) => { ui.form = { type: 'course', id, group }; },
    'add-attempt': () => { ui.form = { type: 'attempt', id: '' }; },
    'edit-attempt': ({ id }) => { ui.form = { type: 'attempt', id }; },
    'close-form': () => { ui.form = null; },
    'toggle-import': () => { ui.importOpen = !ui.importOpen; ui.importError = ''; },
    'cancel-draft': () => { ui.draft = null; tell('已取消，没有导入任何内容。'); },
    'open-group': ({ id }) => { ui.openGroup = ui.openGroup === id ? '' : id; ui.todo = null; if (ui.openGroup) focus('#acDetail'); },
    'close-group': () => { const id = ui.openGroup; ui.openGroup = ''; ui.todo = null; setTimeout(() => [...(globalThis.document?.querySelectorAll('[data-ac="open-group"]') || [])].find(el => el.dataset.id === id)?.focus(), 0); },
    'close-trace': () => { ui.trace = ''; },
    'toggle-payload': () => { ui.payloadOpen = !ui.payloadOpen; },
    'cancel-todo': () => { ui.todo = null; },
    view: ({ id }) => { ui.view = id; ui.openGroup = ''; },
    'preview-todo': ({ key }) => { const days = remainingWeek(now()); ui.todo = { key, day: (days[1] || days[0]).value, slot: 'bu' }; },
  };
  function removeAll() {
    const signed = scope() !== GUEST_SCOPE; const broken = Boolean(load().error);
    if (!confirm(broken && signed ? '删掉这台设备上读不出来的这一份？账号里要是还有，会重新取回来。'
      : `删除${signed ? '账号里' : '这台设备上'}的全部培养方案与修读记录？${signed ? '登录同一个账号的别的设备上也会跟着没有。' : ''}删除后找不回来，需要的话请先导出。已加入日程的待办不受影响。`)) return;
    progress.cancel();
    // 登录时留下一份空的：同步那边才知道是用户删的，不是浏览器弄丢的。
    if (broken || !signed) store.remove(); else { try { store.update(emptyAcademic); } catch (failure) { tell(failure.message, 'error'); return; } }
    ui = freshUi();
    error = '';
    tell(broken && signed ? '已删掉，正在看账号里还有没有。' : '培养方案与修读记录已删除。');
    render();
    if (broken && signed) refetch();
  }
  const commands = {
    'switch-plan': ({ id }) => { progress.cancel(); ui.openGroup = ''; ui.todo = null; change(state => ({ ...state, active: id })); },
    'switch-trace': ({ id }) => { progress.cancel(); const link = load().state.actions.find(entry => entry.task_id === ui.trace); ui.openGroup = link?.group_id || ''; ui.view = 'group'; change(state => ({ ...state, active: id })); },
    'delete-plan': () => { if (confirm('删除这份方案？修读记录会保留，已加入日程的待办不受影响。')) { progress.cancel(); ui.openGroup = ''; change(removePlan, '方案已删除，修读记录还在。'); } },
    'delete-group': ({ id }) => { if (confirm('删除这个课程组，以及只属于它的课程？')) change(state => removeGroup(state, id), '课程组已删除。'); },
    'delete-course': ({ id, group }) => { if (confirm('从方案里删除这门课？修读记录会保留。')) change(state => removeCourse(state, group, id), '课程已删除。'); },
    'delete-attempt': ({ id }) => { if (confirm('删除这条修读记录？')) change(state => removeAttempt(state, id), '修读记录已删除。'); },
    'delete-substitution': ({ id }) => { if (confirm('删除这条替代声明？删除后，相关课程组会按没有替代来核算。')) change(state => removeSubstitution(state, id), '替代声明已删除。'); },
    'delete-all': removeAll,
    'adopt-guest': () => { if (!confirm('把未登录时整理的学业内容搬到当前账号名下？搬走后，未登录状态下就看不到了。')) return; try { store.adoptGuest(); tell('已搬到当前账号，登录同一个账号的设备都能看到。'); } catch (failure) { tell(failure.message, 'error'); } render(); },
    export: () => download(`司序学业-${beijing(now()).slice(0, 10)}.json`, exportAcademic(load().state, now())),
    'export-raw': () => download('司序学业-原始内容.txt', load().raw || ''),
    template: () => download('司序学业-空白样板.json', academicTemplate()),
    'preview-text': () => preview(ui.importText),
    'pick-file': (_, target) => target.closest('.ac-panel').querySelector('[data-ac-file]').click(),
    'copy-command': (_, target) => { void globalThis.navigator?.clipboard?.writeText(PLAN_COMMAND).then(() => { target.textContent = '复制好了'; }, () => { globalThis.getSelection?.().selectAllChildren(target.previousElementSibling); }); return false; },
    'confirm-draft': () => {
      let summary;
      if (checkDraft(ui.draft, load().state).some(item => item.level === 'error')) return render();
      progress.cancel();
      const done = change(state => { const applied = applyDraft(state, ui.draft); summary = applied.summary; return applied.state; });
      if (!done) return; // 没存下：预览还在，可以再试
      ui = { ...ui, draft: null, importOpen: false, importText: '', openGroup: '' };
      if (summary.plan) imported();
      render();
      tell(`已导入：${summaryText(summary)}。`);
    },
    run: () => { error = ''; const job = progress.run(); render(); job.then(() => render()); },
    login,
    'remove-todo': ({ id }) => { if (!confirm('从日程里撤下这件事？')) return; tasks.cancel(id); render(); tell('已撤下。需要时可以再加入。'); },
  };

  return {
    sync,
    trace,
    /** 正填着表单、正核对导入：别处的改动先存下，等填完再重画。 */
    busy: () => Boolean(ui.form || ui.draft || (ui.importOpen && ui.importText)),
    stopped: () => progress.cancel(),
    onClick(event) {
      const go1 = event.target.closest('[data-ac-goto]');
      if (go1) { event.preventDefault(); go(go1.dataset.acGoto); return; }
      const source = event.target.closest('[data-ac-trace]');
      if (source) { event.preventDefault(); trace(source.dataset.acTrace); return; }
      const target = event.target.closest('[data-ac]');
      if (!target || target.disabled) return;
      sync();
      const name = target.dataset.ac;
      if (commands[name]) commands[name](target.dataset, target);
      else if (actions[name]) { tell(''); actions[name](target.dataset); render(); }
    },
    onSubmit(event) {
      const form = event.target.closest('[data-ac-form]');
      if (!form) return;
      event.preventDefault();
      sync();
      const data = Object.fromEntries(new (form.ownerDocument.defaultView?.FormData || FormData)(form));
      const type = form.dataset.acForm;
      if (type === 'todo') confirmTodo(data.day, data.slot);
      if (type === 'plan') change(state => savePlan(state, { ...data, isNew: form.dataset.new === 'true' }), '方案已保存。');
      if (type === 'group') change(state => saveGroup(state, { ...data, id: form.dataset.id }), '课程组已保存。');
      if (type === 'course') change(state => saveCourse(state, form.dataset.group, { ...data, oldId: form.dataset.id }), '课程已保存。');
      if (type === 'assign') { if (!data.group_id) tell('请先选一个课程组，或选取消指定。', 'warning'); else change(state => assignGroup(state, form.dataset.kind, form.dataset.id, data.group_id === 'none' ? '' : data.group_id.slice(3)), '归组已定下，可以重新核算。'); }
      if (type === 'attempt') change(state => saveAttempt(state, { ...data, id: form.dataset.id, title: form.dataset.title }), '修读记录已保存。');
    },
    onInput(event) {
      const { target } = event;
      if (target.matches?.('[data-ac-import]')) ui.importText = target.value;
      else if (target.matches?.('input[data-ac-cell]:not([type="checkbox"])') && ui.draft) editDraft(target);
    },
    async onChange(event) {
      const { target } = event;
      if (target.matches?.('select[data-ac-cell], input[type="checkbox"][data-ac-cell]') && ui.draft) editDraft(target);
      else if (target.matches?.('[data-ac-form="todo"] select') && ui.todo) ui.todo[target.name] = target.value;
      else if (target.matches?.('[data-ac-file]') && target.files?.[0]) {
        const from = scope();
        const file = target.files[0];
        if (file.size > 1048576) { ui.importError = '文件超过 1 MB，不像是一份培养方案，请检查是不是选错了。'; return render(); }
        const text = await file.text();
        if (from === scope()) preview(text);
      }
    },
    /** 另一个标签页改了学业数据：重画即可，读的总是最新一份。 */
    onStorage(event) { return event.key === store.key(); },
    planMarkup() {
      sync();
      const { state, error: broken } = load();
      const plan = activePlan(state);
      const signed = scope() !== GUEST_SCOPE;
      const guest = signed && isEmptyAcademic(state) && !broken ? store.read(GUEST_SCOPE) : null;
      return academicPlanMarkup({ state, plan, conflicts: plan ? groupConflicts(plan, state.attempts, state.substitutions) : [], error: broken, ui, left: plan ? leftOut(plan, state.attempts, state.substitutions) : { missing: state.attempts.filter(item => !item.course_id), outside: [] },
        place: signed ? { title: '跟着账号走', text: `${cloudLine()}登录 ${session().user?.display_name || session().user?.email || '同一个账号'} 的设备看到的是同一份。` } : { title: '只存在这台设备', text: '登录以后可以搬到账号名下，换一台设备也看得到。' }, signed,
        guestWaiting: Boolean(guest && !guest.error && !isEmptyAcademic(guest.state)),
        draftHtml: ui.draft ? draftHtml() : '' });
    },
    boardMarkup() {
      sync();
      const { state, plan, payload, blocks, mark } = current();
      const entry = activeResult(state);
      const stale = Boolean(entry && entry.fingerprint !== mark);
      const result = entry && !stale ? entry.response : null;
      return academicBoardMarkup({ plan, state, payload, blocks, result, stale, entryAt: entry ? readable(entry.at) : '', signedIn: Boolean(session()?.token), loading, error, ui, server: (() => { try { return new URL(base()).host; } catch { return ''; } })(),
        attempts: state.attempts, states: result ? courseStates(plan, state.attempts, result) : null, left: plan ? leftOut(plan, state.attempts, state.substitutions) : { missing: [], outside: [] },
        actionOf: item => actionOf(plan, item), weekDays: remainingWeek(now()), slots, trace: traceView(state) });
    },
    /** 当前方案里的课程，只读：给草堂笔记挑关联用。 */
    courses() {
      const plan = activePlan(load().state);
      return (plan?.courses || []).map(course => ({ planId: plan.id, version: plan.version, courseId: course.id, title: course.title }));
    },
    /** 点一门或一批课。方案排的学期还没到，就记在这个学期；返回撤销用的函数，没存下返回 null。 */
    mark(ids, status) {
      sync();
      const { state, plan } = current(); const today = termNow(now()); const before = state.attempts;
      const termOf = id => { const at = plan?.courses.find(course => course.id === id)?.term || ''; if (!readTerm(at)) return at || today; return status === 'in_progress' || compareTerms(at, today) > 0 ? today : at; };
      const done = change(held => ids.reduce((next, id) => markCourse(next, id, status, termOf(id)), held));
      return done ? () => change(putBack(before, ids), '已撤销。') : null;
    },
    /** 这几门的修读记录全清掉，回到没记录；返回撤销用的函数。 */
    reset(ids) {
      sync();
      const before = current().state.attempts; const gone = new Set(ids);
      return change(held => ({ ...held, attempts: held.attempts.filter(item => !gone.has(item.course_id)) })) ? () => change(putBack(before, ids), '已撤销。') : null;
    },
    pick(groupId) { sync(); return change(state => pickGroup(state, groupId)); },
    /** 培养方案页与知己用：选定后的方案、修读记录，和还算数的那次核算结论。 */
    overview() {
      sync();
      const { error: broken } = load();
      const { state, plan, sets, mark } = current();
      const entry = activeResult(state);
      const fresh = Boolean(entry && mark && entry.fingerprint === mark);
      return { owner: scope(), plan, sets, attempts: state.attempts, substitutions: state.substitutions, result: fresh ? entry.response : null, stale: Boolean(entry) && !fresh, error: broken || '' };
    },
  };
}
