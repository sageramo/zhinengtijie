/**
 * 培养方案页（v4.5）：接住点花、点红、翻学期、挑课组与查课，数据都交给 academic-panel.js 存取。
 * 梅图的骨架没变时只换花的颜色，花才有得开；记录一多半是成批点的，就让它们从树根到梢头挨个开。
 */
import { GROUP_STATES } from './academic-progress.js';
import { openingTerm, planModel, termName } from './plan-core.js';
import { SAID, answerMarkup, askMarkup, flowerCard, groupMarkup, headMarkup, hitsMarkup, legend, tabsMarkup, termMarkup, treeMarkup, treeShape } from './plan-view.js';

export function createPlanPage({ root, panel, tell, paint, doubts = () => [], settled = () => {}, classes = () => [], now = () => Date.now() }) {
  const ui = { view: 'term', term: null, openGroup: '', filter: '', query: '', openElective: {}, hushed: new Set(), card: '', fresh: null, sure: false };
  let model = null; let data = null; let stand = new Map(); let held = {}; let opening = 0; let plan = null; let owner = null;
  const part = name => root()?.querySelector(`.pl-${name}`);
  const calm = () => Boolean(root()?.ownerDocument.defaultView.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const read = () => { data = panel.overview(); model = data.plan && !data.error ? planModel({ ...data, now: now(), classes: classes() }) : null; return model; };

  /** 只在内容真变了时才换，正在打的字、开到一半的花都不受打扰。 */
  function put(name, html) {
    if (held[name] === html && part(name)?.firstChild) return false;
    held[name] = html; const host = part(name); const doc = host.ownerDocument; const at = host.contains(doc.activeElement) ? { ...doc.activeElement.dataset } : null; const keys = at ? Object.keys(at).filter(key => key.startsWith('pl') || key === 'id') : [];
    paint(host, html);
    if (keys.length && !host.contains(doc.activeElement)) [...host.querySelectorAll('button, input')].find(el => keys.every(key => el.dataset[key] === at[key]))?.focus({ preventScroll: true });
    return true;
  }
  function drawTree() {
    const shape = treeShape(model); const host = part('tree');
    if (held.shape !== shape || !host.firstChild) { held.shape = shape; host.innerHTML = treeMarkup(model, { term: ui.term }) + (model ? legend : '') + '<div class="pl-card" role="group" aria-label="这门课" hidden></div>'; return; }
    if (!model) return;
    const byId = new Map(model.list.map(course => [course.id, course]));
    for (const el of host.querySelectorAll('[data-pl-flower]')) {
      const course = byId.get(el.dataset.plFlower); if (!course) continue;
      el.className = `mei-f is-${course.status}${course.required ? '' : ' is-extra'}`; el.dataset.name = `${course.title} · ${SAID[course.status]}`;
    }
    const holder = host.ownerDocument.createElement('template'); holder.innerHTML = treeMarkup(model, { term: ui.term });
    const next = holder.content.querySelectorAll('.mei-term'); [...host.querySelectorAll('.mei-term')].forEach((el, index) => { el.setAttribute('aria-pressed', next[index].getAttribute('aria-pressed')); if (el.innerHTML !== next[index].innerHTML) el.innerHTML = next[index].innerHTML; });
  }
  function drawHead() {
    const shape = model ? [model.plan.label, model.plan.version, model.required.length, model.extra > 0].join('|') : 'bare';
    if (held.head !== shape || !part('head').firstChild) { held.head = shape; part('head').innerHTML = headMarkup(model, { query: ui.query }) + '<div class="pl-answer" data-pl-answer aria-live="polite" hidden></div>'; }
    else if (model) for (const el of part('head').querySelectorAll('[data-pl-count]')) el.textContent = model[el.dataset.plCount];
    drawAnswer();
  }
  function drawAnswer() {
    const box = root().querySelector('[data-pl-answer]'); if (!box) return;
    const html = model ? answerMarkup(model.plan, data.attempts, data.substitutions, ui.query, model.entry) : '';
    box.hidden = !html; if (box.dataset.said !== `${ui.query}|${html.length}` || box.innerHTML === '') box.innerHTML = html;
    box.dataset.said = '';
  }
  function drawBody() {
    if (!model) return put('body', `<div id="academicPlan" tabindex="-1">${panel.planMarkup()}</div>`);
    const context = { ...ui, result: data.result, states: GROUP_STATES };
    if (ui.view === 'manage') return put('body', `<div id="academicPlan" tabindex="-1">${panel.planMarkup()}</div>`);
    if (ui.view === 'audit') return put('body', panel.boardMarkup());
    return put('body', ui.view === 'group' ? groupMarkup(model, context) : termMarkup(model, context));
  }
  function render() {
    const host = root(); if (!host) return;
    if (!part('body')) { held = {}; host.innerHTML = '<div class="pl-hero"><div class="pl-head"></div><div class="pl-tree"></div></div><div class="pl-ask-host"></div><div class="pl-tab-host"></div><div class="pl-body"></div>'; }
    read();
    const mine = model ? `${data.owner || ''}|${model.plan.id}|${model.plan.version}` : '';
    if (mine !== plan) { if (!mine) ui.view = 'manage'; else if (owner !== null && owner !== data.owner) ui.view = 'term'; plan = mine; owner = data.owner; stand = new Map(); Object.assign(ui, { term: null, openGroup: '', filter: '', query: '', card: '' }); held.head = ''; }
    if (model && !model.terms.some(term => term.key === ui.term)) ui.term = openingTerm(model);
    const turned = model && stand.size ? model.list.filter(course => (stand.get(course.id) || 'none') !== course.status).map(course => course.id) : [];
    ui.fresh = turned.length && turned.length < 60 ? new Set(turned) : null;
    host.classList.toggle('is-bare', !model); host.classList.toggle('is-bulk', turned.length > 2);
    drawHead(); drawTree(); put('ask-host', model ? askMarkup(model, ui.hushed, doubts()) : ''); put('tab-host', model ? tabsMarkup(ui.view, { marked: model.list.filter(course => course.status !== 'none' && course.inPlan !== false).length, sure: ui.sure }) : ''); drawBody();
    if (turned.length) shed(turned.filter(id => model.list.find(course => course.id === id)?.status === 'passed'));
    stand = new Map((model?.list || []).map(course => [course.id, course.status])); ui.fresh = null; hideCard();
  }
  /** 点红的那几朵，落几片花瓣。 */
  function shed(ids) {
    if (!ids.length || calm()) return;
    const tree = part('tree').querySelector('.mei'); const view = tree.ownerDocument.defaultView;
    ids.slice(0, 14).forEach((id, order) => {
      const from = [...tree.querySelectorAll('[data-pl-flower]')].find(el => el.dataset.plFlower === id); if (!from) return;
      for (let index = 0; index < (ids.length > 3 ? 1 : 4); index += 1) {
        const petal = tree.ownerDocument.createElement('i'); petal.className = 'mei-petal'; const swing = (index % 2 ? 1 : -1) * (18 + Math.random() * 46);
        petal.style.cssText = `left:${from.style.left};top:${from.style.top};--x:${swing.toFixed(0)}px;--y:${(90 + Math.random() * 120).toFixed(0)}px;--turn:${(swing * 6).toFixed(0)}deg;animation-delay:${(order * (ids.length > 3 ? 60 : 0) + 260 + index * 130).toFixed(0)}ms`;
        tree.append(petal); view.setTimeout(() => petal.remove(), 4200);
      }
    });
  }
  // ---- 树上那张小签 ----
  function hideCard() { const card = part('card'); if (card) card.hidden = true; ui.card = ''; for (const el of part('tree')?.querySelectorAll('.is-held') || []) el.classList.remove('is-held'); }
  function showCard(el) {
    const course = model.list.find(item => item.id === el.dataset.plFlower); const same = ui.card === course?.id; hideCard(); if (!course || same) return;
    const card = part('card'); card.innerHTML = flowerCard(course, model.entry); card.hidden = false; ui.card = course.id; el.classList.add('is-held');
    const box = part('tree').getBoundingClientRect(); const at = el.getBoundingClientRect(); const wide = card.offsetWidth || 240; const tall = card.offsetHeight || 110; const scroll = part('tree').scrollLeft;
    const left = Math.max(8, Math.min(at.left - box.left + scroll + at.width / 2 - wide / 2, part('tree').scrollWidth - wide - 8)); const above = at.top - box.top - tall - 10;
    card.style.left = `${left}px`; card.style.top = `${above > 4 ? above : at.bottom - box.top + 10}px`;
    card.querySelector('button')?.focus({ preventScroll: true });
  }
  // ---- 点红 ----
  function mark(id, name) { const course = model.list.find(item => item.id === id); if (course) panel.mark([id], course.status === name ? '' : name); }
  function bulk(courses, status, text) {
    if (!courses.length) return;
    const undo = panel.mark(courses.map(course => course.id), status); if (undo) tell(text, '', { label: '撤销', run: undo });
  }
  /** 重置＝回到没记录。清掉几门都能撤销；全部重置还要再点一次才算数。 */
  function wipe(courses, text) {
    const marked = courses.filter(course => course.status !== 'none' && course.inPlan !== false); if (!marked.length) return;
    const undo = panel.reset(marked.map(course => course.id)); if (undo) tell(text(marked.length), '', { label: '撤销', run: undo });
  }
  const chores = {
    'doubts-seen': () => settled(),
    reset: ({ id }) => wipe(model.list.filter(course => course.id === id), () => '重置了，回到没记录。'),
    'term-reset': ({ id }) => wipe(model.terms.find(item => item.key === id)?.courses || [], count => `${termName(id, model.entry)}的 ${count} 门都回到没记录。`),
    'reset-all': () => { if (!ui.sure) { ui.sure = true; render(); return; } ui.sure = false; wipe(model.list, count => `${count} 门都回到没记录。`); },
    'all-passed': () => bulk(model.overdue, 'passed', `${model.overdue.length} 门都点红了。`),
    'all-doing': () => bulk(model.matched, 'in_progress', `${model.matched.length} 门标成了在修。`),
    'term-passed': ({ id }) => { const term = model.terms.find(item => item.key === id); bulk(term.courses.filter(course => !['passed', 'failed'].includes(course.status)), 'passed', `${termName(id, model.entry)}都点红了。`); },
  };
  function toBody() {
    const body = part('tab-host'); const view = body.ownerDocument.defaultView; if (body.getBoundingClientRect().top > view.innerHeight * .62) body.scrollIntoView?.({ behavior: calm() ? 'auto' : 'smooth', block: 'start' });
  }
  function onClick(event) {
    const host = root(); const el = event.target.closest?.('button, a'); if (!host) return;
    if (ui.card && !event.target.closest?.('.pl-card, [data-pl-flower]')) hideCard();
    if (ui.sure && el?.dataset.pl !== 'reset-all') { ui.sure = false; render(); if (!el?.isConnected) return; }
    if (!el || !host.contains(el) || !model) return;
    const { plFlower, plTerm, plMark, plPick, plView, plGroup, plElective, plHush, pl, id } = el.dataset;
    if (plFlower) { if (plFlower.startsWith('set:')) { part('ask-host').querySelector('[data-pl-pick]')?.focus(); part('ask-host').scrollIntoView?.({ block: 'center', behavior: calm() ? 'auto' : 'smooth' }); } else showCard(el); }
    else if (plMark) mark(id, plMark);
    else if (plPick) panel.pick(plPick);
    else if (plTerm !== undefined) { ui.term = plTerm; ui.view = 'term'; const far = el.classList.contains('mei-term'); render(); if (far) toBody(); }
    else if (plView) show(plView);
    else if (plGroup) { ui.openGroup = ui.openGroup === plGroup ? '' : plGroup; ui.filter = ''; render(); }
    else if (plElective) { const term = model.terms.find(item => item.key === plElective); ui.openElective[plElective] = !(ui.openElective[plElective] ?? term?.now); render(); }
    else if (plHush) { ui.hushed.add(plHush); render(); }
    else if (pl) chores[pl]?.({ id });
  }
  function onInput(event) {
    const { target } = event; if (!root()?.contains(target) || !model) return;
    if (target.matches('[data-pl-ask]')) { ui.query = target.value; drawAnswer(); }
    else if (target.matches('[data-pl-filter]')) {
      ui.filter = target.value; const word = ui.filter.trim().toLowerCase(); const group = model.groups.find(item => item.id === ui.openGroup); if (!group) return;
      root().querySelector('[data-pl-hits]').innerHTML = hitsMarkup(group.courses.filter(course => `${course.title}${course.id}`.toLowerCase().includes(word)), { entry: model.entry }); held.body = '';
    }
  }
  function onKeydown(event) {
    if (event.key !== 'Escape' || !root()) return;
    if (ui.card) { hideCard(); event.stopPropagation(); }
    else if (event.target.matches?.('[data-pl-ask]') && ui.query) { ui.query = ''; event.target.value = ''; drawAnswer(); event.stopPropagation(); }
  }
  function show(view) { ui.view = view; render(); }
  /** 翻到这一页：枝先画出来，花再挨个上；窄屏把这学期的枝挪到眼前。 */
  function open() {
    held.shape = ''; render();
    const tree = part('tree'); const drawn = tree?.querySelector('.mei'); if (!drawn) return;
    const label = tree.querySelector('.mei-term.is-now') || tree.querySelector('.mei-term[aria-pressed="true"]');
    if (label && tree.scrollWidth > tree.clientWidth) tree.scrollLeft = tree.scrollWidth * parseFloat(label.style.left) / 100 - tree.clientWidth / 2;
    if (calm()) return;
    const view = tree.ownerDocument.defaultView; const ticket = ++opening; drawn.classList.add('is-opening'); view.setTimeout(() => { if (ticket === opening) drawn.classList.remove('is-opening'); }, 3600);
  }
  return { render, open, show, model: () => read(), error: () => data?.error || '', onClick, onInput, onKeydown };
}
