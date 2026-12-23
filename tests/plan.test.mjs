// 培养方案页（v4.5）：几选一、学期与花、点红与撤销、课表匹配。方案与课名全部虚构。
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { normalizePlan } from '../academic-import.js';
import { activePicks, createAcademicStore, markCourse, pickGroup } from '../academic-store.js';
import { createAcademicPanel } from '../academic-panel.js';
import { choiceSets, openingTerm, planModel, settlePlan, termName, termNow } from '../plan-core.js';
import { createPlanPage } from '../plan-page.js';
import { branchesOf, entryMarkup, limbsFor, seatFlowers, treeMarkup } from '../plan-view.js';

const TERMS = ['2025-2026-1', '2025-2026-2', '2026-2027-1', '2026-2027-2'];
const NOW = Date.parse('2026-12-23T12:00:00+08:00');
function fiction() {
  const courses = []; const add = (id, title, credits, term) => { courses.push({ id, title, credits: String(credits), ...(term ? { term } : {}) }); return id; };
  const core = TERMS.flatMap((term, index) => [add(`K${index}1`, `虚构课${index}甲`, 3, term), add(`K${index}2`, `虚构课${index}乙`, 2, term)]);
  const levels = ['A+', 'A', 'B', 'C'].map((name, index) => ({ id: `L${index}`, label: `虚构外语${name}级`, kind: 'all', course_ids: [add(`L${index}1`, `虚构外语${name}（上）`, 3, TERMS[0]), add(`L${index}2`, `虚构外语${name}（下）`, 3, TERMS[1])], rule_text: '与同级的3个课组互斥，完成其中1组即可' }));
  for (const level of levels) level.exclusive_group_ids = levels.filter(other => other !== level).map(other => other.id);
  const pick = [add('X1', '虚构选修一', 2, TERMS[2]), add('X2', '虚构选修二', 2)];
  return normalizePlan({ id: 'fx', version: '2025', label: '虚构方案', groups: [{ id: 'core', label: '虚构必修', kind: 'all', course_ids: core }, ...levels, { id: 'pick', label: '虚构选修', kind: 'credits', min_credits: '3', course_ids: pick }], courses });
}
const model = (picks = [], attempts = [], classes = []) => planModel({ ...settlePlan(fiction(), picks, attempts), attempts, substitutions: [], now: NOW, classes });
const passed = id => ({ id: `r-${id}`, course_id: id, title: '', credits: '', term: TERMS[0], status: 'passed' });

test('四选一：没选时一门都不算进必修，选了只算那一组', () => {
  assert.deepEqual(choiceSets(fiction()).map(set => set.map(group => group.id)), [['L0', 'L1', 'L2', 'L3']]);
  const open = model();
  assert.equal(open.required.length, 8, '外语八门一门也不列进要修的');
  assert.deepEqual(open.waiting.map(set => set.options.map(option => option.short)), [['A+', 'A', 'B', 'C']]);
  const chosen = model(['L2']);
  assert.equal(chosen.required.length, 10); assert.equal(chosen.waiting.length, 0);
  assert.deepEqual(chosen.required.filter(course => /外语/.test(course.title)).map(course => course.id), ['L21', 'L22']);
  assert.ok(!chosen.overdue.some(course => /^L[013]/.test(course.id)), '别的级别不算缺');
});
test('四选一：选定后送去核算的方案里没有别的组，也没有互斥规则', () => {
  const { plan } = settlePlan(fiction(), ['L1'], []);
  assert.deepEqual(plan.groups.map(group => group.id), ['core', 'L1', 'pick']);
  assert.ok(plan.groups.every(group => !group.exclusive_group_ids)); assert.ok(!plan.courses.some(course => /^L[023]/.test(course.id)));
});
test('只有一组有修读记录，就先认那一组；两组都有就还是问', () => {
  const { sets } = settlePlan(fiction(), [], [passed('L31')]);
  assert.equal(sets[0].picked, 'L3'); assert.equal(sets[0].guessed, true);
  assert.equal(settlePlan(fiction(), [], [passed('L31'), passed('L01')]).sets[0].picked, '');
});
test('学期写成大一上这样，眼下这学期按日子认', () => {
  assert.equal(termNow(NOW), '2026-2027-1');
  assert.deepEqual([...TERMS, '2026-2027-3'].map(term => termName(term, 2025)), ['大一上', '大一下', '大二上', '大二下', '大二小学期']);
  assert.equal(openingTerm(model()), '2026-2027-1');
  assert.equal(model().overdue.length, 4, '以前两学期的四门没记录');
});
test('选修有了记录才长到树上；课表里名字对得上的认作在修', () => {
  assert.ok(!model().terms.some(term => term.courses.some(course => course.id === 'X1')));
  assert.ok(model([], [passed('X1')]).terms.some(term => term.courses.some(course => course.id === 'X1')));
  assert.deepEqual(model([], [], ['虚构课2甲', '虚构课2', '别的课']).matched.map(course => course.id), ['K21']);
});
test('一根枝一个学期：每朵花都落在画里，几门课就几朵', () => {
  assert.deepEqual(limbsFor(9), [0, 1, 2, 3, 4, 5, 6, 7, 8]); assert.equal(limbsFor(3).length, 3);
  for (let limb = 0; limb < 9; limb += 1) for (const count of [0, 1, 3, 4, 9, 16, 30]) {
    const { seats } = seatFlowers(limb, count); assert.equal(seats.length, count);
    assert.ok(seats.every(seat => seat.x > 0 && seat.x < 100 && seat.y > 0 && seat.y < 100), `第 ${limb + 1} 根枝 ${count} 朵`);
  }
  const html = treeMarkup(model(['L0'])); assert.equal((html.match(/data-pl-flower/g) || []).length, 10); assert.equal((html.match(/data-pl-term/g) || []).length, 4);
  const many = Array.from({ length: 12 }, (_, index) => ({ key: `${2025 + Math.floor(index / 3)}-${2026 + Math.floor(index / 3)}-${index % 3 + 1}`, name: `虚构${index}`, courses: [{ id: `c${index}`, status: 'none' }], waiting: [] }));
  const branches = branchesOf(many); assert.equal(branches.length, 9); assert.equal(branches.flatMap(branch => branch.courses).length, 12, '枝不够时并枝，不丢课');
});
test('点红只动最能说明现状的那条，旧记录留着；挂了再修另记一条', () => {
  const base = { schema: 1, active: '', plans: [], attempts: [], substitutions: [], actions: [] };
  const doing = markCourse(base, 'K01', 'in_progress', TERMS[0]); assert.equal(doing.attempts.length, 1);
  const done = markCourse(doing, 'K01', 'passed', TERMS[1]); assert.equal(done.attempts.length, 1); assert.equal(done.attempts[0].status, 'passed');
  const failed = markCourse(base, 'K01', 'failed', TERMS[0]); const again = markCourse(failed, 'K01', 'in_progress', TERMS[2]);
  assert.deepEqual(again.attempts.map(item => item.status), ['failed', 'in_progress']);
  assert.deepEqual(markCourse(again, 'K01', '', TERMS[2]).attempts.map(item => item.status), ['failed']);
});
test('选哪一组跟着方案存在本机；再点一次取消', () => {
  const data = new Map(); const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key) };
  const store = createAcademicStore({ storage, scope: () => 'guest' });
  store.update(state => ({ ...state, active: JSON.stringify(['fx', '2025']), plans: [{ plan: fiction(), result: null }] }));
  store.update(state => pickGroup(state, 'L1')); assert.deepEqual(activePicks(store.read().state), ['L1']);
  store.update(state => pickGroup(state, 'L3')); assert.deepEqual(activePicks(store.read().state), ['L3'], '同一处只留一个');
  store.update(state => pickGroup(state, 'L3')); assert.deepEqual(activePicks(store.read().state), []);
  assert.throws(() => pickGroup(store.read().state, 'core'), /不在方案里/);
});
test('知己里只有一个入口，点进去是培养方案', () => {
  const html = entryMarkup(model(['L0'], [passed('K01')])); assert.match(html, /href="#\/courses"/); assert.match(html, /必修过了 1 \/ 10 门/); assert.doesNotMatch(html, /<button/);
  assert.match(entryMarkup(null), /放进培养方案/);
});

function page(t) {
  const { window } = new JSDOM('<div id="planView"></div>'); t.after(() => window.close());
  const data = new Map([['sixu.academic.v1:guest', JSON.stringify({ schema: 1, owner: 'guest', active: JSON.stringify(['fx', '2025']), plans: [{ plan: fiction(), result: null }], attempts: [], substitutions: [], actions: [] })]]);
  const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key) };
  const root = window.document.querySelector('#planView'); const told = []; let view;
  const panel = createAcademicPanel({ storage, session: () => null, client: () => ({}), capabilities: () => [], tell: (...args) => told.push(args), go: () => {}, focus: () => {}, tasks: { find: () => null }, slots: () => [], render: () => view.render(), now: () => NOW });
  view = createPlanPage({ root: () => root, panel, tell: (...args) => told.push(args), paint: (host, html) => { host.innerHTML = html; }, classes: () => ['虚构课2甲'], now: () => NOW });
  for (const [type, run] of [['click', view.onClick], ['input', view.onInput], ['keydown', view.onKeydown]]) window.document.addEventListener(type, run);
  view.open();
  const find = selector => root.querySelector(selector); const click = selector => { assert.ok(find(selector), selector); find(selector).click(); };
  return { window, root, told, find, click, text: selector => find(selector)?.textContent || '', count: selector => root.querySelectorAll(selector).length, records: () => JSON.parse(data.get('sixu.academic.v1:guest')).attempts };
}
test('页面：选级别、一次点红、撤销，树和数字一起变，骨架不重画', t => {
  const app = page(t);
  assert.match(app.text('.pl-asks'), /虚构外语是四选一/); assert.equal(app.count('.mei-f.is-choice'), 1);
  app.click('[data-pl-pick="L1"]');
  assert.doesNotMatch(app.text('.pl-asks'), /四选一/); assert.equal(app.count('.mei-f.is-choice'), 0); assert.match(app.text('.pl-sum'), /0\/ 10门必修过了/);
  const bloom = app.find('[data-pl-flower="K01"]');
  app.click('[data-pl="all-passed"]');
  assert.equal(app.find('[data-pl-flower="K01"]'), bloom, '同一朵花，才有得开'); assert.ok(bloom.classList.contains('is-passed'));
  assert.equal(app.text('[data-pl-count="passed"]'), '6'); assert.equal(app.records().length, 6);
  assert.deepEqual([...new Set(app.records().map(item => item.term))], TERMS.slice(0, 2), '记在方案排的学期');
  app.told.at(-1)[2].run(); assert.equal(app.records().length, 0); assert.ok(app.find('[data-pl-flower="K01"]').classList.contains('is-none'));
});
test('页面：课表对得上的标成在修；行里点过了，再点一次取消', t => {
  const app = page(t);
  app.click('[data-pl="all-doing"]'); assert.deepEqual(app.records().map(item => [item.course_id, item.status, item.term]), [['K21', 'in_progress', '2026-2027-1']]);
  app.click('.pl-dot[data-id="K21"]'); assert.equal(app.records()[0].status, 'passed'); assert.equal(app.records().length, 1);
  app.click('.pl-dot[data-id="K21"]'); assert.equal(app.records().length, 0);
});
test('页面：翻学期、按课组、查一门课', t => {
  const app = page(t);
  assert.match(app.text('.pl-term h3'), /大二上/); app.click('.mei-term[data-pl-term="2025-2026-1"]'); assert.match(app.text('.pl-term h3'), /大一上/); assert.match(app.text('.pl-term .pl-set'), /只修一组/);
  app.click('[data-pl-view="group"]'); assert.equal(app.count('.pl-group'), 2, '没选的几组不各占一行'); app.click('[data-pl-group="pick"]'); assert.match(app.text('.pl-inside'), /虚构选修一/);
  const box = app.find('[data-pl-ask]'); box.value = '虚构课3甲'; box.dispatchEvent(new app.window.Event('input', { bubbles: true }));
  assert.match(app.text('[data-pl-answer]'), /虚构课3甲.*学校排在大二下/s);
  box.value = '还缺什么'; box.dispatchEvent(new app.window.Event('input', { bubbles: true })); assert.doesNotMatch(app.text('[data-pl-answer]'), /虚构外语/, '没选的级别不算缺');
  app.click('[data-pl-flower="K21"]'); assert.equal(app.find('.pl-card').hidden, false); app.click('.pl-card [data-pl-mark="passed"]'); assert.equal(app.records()[0].course_id, 'K21'); assert.equal(app.find('.pl-card').hidden, true);
});
