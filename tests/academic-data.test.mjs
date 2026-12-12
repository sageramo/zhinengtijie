// 第二阶段 · 学业数据的纯函数测试：导入预览、合并、存储、请求裁剪与竞态。不涉及真实后端。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyDraft, checkDraft, designated, exportAcademic, groupConflicts, parseAcademicText, summaryText } from '../academic-import.js';
import { GUEST_SCOPE, activePlan, assignGroup, createAcademicStore, emptyAcademic, removeAttempt, saveAttempt, saveCourse, saveGroup, savePlan } from '../academic-store.js';
import { blockedBy, buildRequest, courseStates, createAcademicProgress, fingerprint, readResponse, termColumns } from '../academic-progress.js';

const SAMPLE = JSON.parse(readFileSync(new URL('./fixtures/academic-v1.json', import.meta.url), 'utf8'));
const sampleText = (change = () => {}) => { const data = structuredClone(SAMPLE.request); change(data); return JSON.stringify(data); };
const load = text => applyDraft(emptyAcademic(), parseAcademicText(text)).state;
const errors = (text, state = emptyAcademic()) => { const draft = parseAcademicText(text); return checkDraft(draft, state).filter(item => item.level === 'error').map(item => item.text); };
const memory = () => { const data = new Map(); return { data, getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key) }; };

test('共享样例导入后，发出去的请求与约定样例逐字一致', () => {
  const state = load(sampleText());
  assert.deepEqual(buildRequest(activePlan(state), state.attempts), SAMPLE.request);
  assert.deepEqual(readResponse(SAMPLE.request, SAMPLE.response).groups, SAMPLE.response.groups);
});

test('重复导入同一份不增加任何东西；在修变通过是更新，不是新增', () => {
  const state = load(sampleText());
  const again = applyDraft(state, parseAcademicText(sampleText()));
  assert.deepEqual(again.state, state);
  assert.match(summaryText(again.summary), /方案与现有的一样.*跳过 5 条/);
  const passed = applyDraft(state, parseAcademicText(JSON.stringify({ schema_version: 1, attempts: [{ id: 'other', course_id: 'C2', term: '2026-1', status: '通过' }] })));
  assert.equal(passed.state.attempts.length, 5);
  assert.equal(passed.state.attempts.find(item => item.course_id === 'C2').status, 'passed');
  const retake = applyDraft(state, parseAcademicText(JSON.stringify({ schema_version: 1, attempts: [{ id: 'a1', course_id: 'C1', term: '2026-2', status: 'in_progress' }] })));
  assert.equal(retake.state.attempts.filter(item => item.course_id === 'C1').length >= 2, true, '重修另记，不覆盖旧记录');
});

test('读不懂、截断、整份样例、陌生版本都不会导入，并说明原因', () => {
  assert.throws(() => parseAcademicText(sampleText().slice(0, 300)), /截断/);
  assert.throws(() => parseAcademicText('课程号 课程名 学分'), /手动录入/);
  assert.throws(() => parseAcademicText(JSON.stringify(SAMPLE)), /request/);
  assert.throws(() => parseAcademicText(sampleText(data => { data.schema_version = 2; })), /版本/);
  assert.throws(() => parseAcademicText('{"schema_version":1,"hello":1}'), /没有认出/);
  assert.throws(() => parseAcademicText(sampleText(data => { delete data.plan.courses; })), /截断/);
});

test('缺课程号、缺字段、条数对不上、重复学期都进预览，不猜', () => {
  assert.match(errors(sampleText(data => { data.plan.courses[0].id = ''; })).join(), /缺课程号/);
  assert.match(errors(sampleText(data => { data.plan.courses.pop(); })).join(), /缺课程名/, '课程组点名、清单里没有的课要摆出来');
  assert.match(errors(sampleText(data => { data.counts = { courses: 30 }; })).join(), /内容不全/);
  assert.match(errors(sampleText(data => { data.attempts[0].status = '85'; })).join(), /没法直接判断/);
  const draft = parseAcademicText(sampleText(data => { data.attempts = [{ id: 'x', course_id: 'C1', term: '2025-1', status: 'failed' }, { id: 'y', course_id: 'C1', term: '2025-1', status: 'passed' }, { id: 'z', course_id: '', title: '视觉文化', term: '2025-1', status: 'passed' }]; data.plan.courses[1].id = 12; }));
  const texts = checkDraft(draft, emptyAcademic()).map(item => item.text).join('|');
  assert.match(texts, /同一学期有两条不同/);
  assert.match(texts, /不会按课名去猜/);
  assert.match(texts, /开头的 0 可能已经丢了/);
});

test('敏感或多余字段只报名称，不保存内容', () => {
  const draft = parseAcademicText(sampleText(data => { data.attempts[0].score = '41'; data.student_name = '某同学'; }));
  assert.deepEqual(draft.ignored.sort(), ['score', 'student_name']);
  const kept = JSON.stringify(applyDraft(emptyAcademic(), draft).state);
  assert.doesNotMatch(kept, /41|某同学/);
});

test('指导计划只补建议学期，不产生修读记录；同一门课排两个学期要先选', () => {
  const state = load(sampleText(data => { data.attempts = []; }));
  const text = JSON.stringify({ schema_version: 1, schedule: [{ course_id: 'B2', title: '视觉文化', term: '2026-2' }, { course_id: 'Z9', title: '外院课', term: '2026-2' }] });
  const { state: next, summary } = applyDraft(state, parseAcademicText(text));
  assert.equal(summary.terms, 1);
  assert.equal(next.attempts.length, 0);
  assert.equal(activePlan(next).courses.find(course => course.id === 'B2').term, '2026-2');
  assert.equal(activePlan(next).courses.length, 8, '方案外的课不加入');
  assert.doesNotMatch(JSON.stringify(buildRequest(activePlan(next), [])), /2026-2/, '建议学期留在本机');
  assert.match(errors(JSON.stringify({ schema_version: 1, schedule: [{ course_id: 'B2', term: '2026-1' }, { course_id: 'B2', term: '2026-2' }] }), state).join(), /两个学期/);
  assert.match(errors(text).join(), /先导入或新建培养方案/);
});

test('看不懂的规则与互斥方向原样交给后端待核，不降级成普通规则', () => {
  const state = load(sampleText(data => { data.plan.groups[2].manual_rules = ['须含一门美育课']; data.plan.groups[1].kind = '奇怪规则'; delete data.plan.groups[1].min_courses; data.plan.groups[0].exclusive_group_ids = ['elective']; }));
  const { groups } = buildRequest(activePlan(state), []).plan;
  assert.deepEqual(groups[2].manual_rules, ['须含一门美育课']);
  assert.equal(groups[1].kind, 'manual_rule');
  assert.deepEqual(groups[0].exclusive_group_ids, ['elective']);
});

test('导出再导入完整还原（含前导零、归组与建议学期）', () => {
  let state = load(sampleText(data => { data.plan.courses.push({ id: '001023', title: '大学英语', credits: '2.0', recommended_term: '2025-1' }); data.plan.groups[0].course_ids.push('001023'); data.attempts[3].group_id = 'elective'; }));
  state = applyDraft(emptyAcademic(), parseAcademicText(exportAcademic(state, 0))).state;
  assert.equal(activePlan(state).courses.at(-1).id, '001023');
  assert.equal(activePlan(state).courses.at(-1).term, '2025-1');
  assert.equal(state.attempts[3].group_id, 'elective');
});

test('手动录入、更正与删除', () => {
  let state = savePlan(emptyAcademic(), { label: '测试方案', version: '2024 级', isNew: true });
  assert.throws(() => saveGroup(state, { label: '选修', kind: 'credits', min: '0' }), /学分/);
  state = saveGroup(state, { label: '必修', kind: 'all' });
  const group = activePlan(state).groups[0];
  state = saveCourse(state, group.id, { id: '0012', title: '高等数学', credits: '5' });
  assert.throws(() => saveCourse(state, group.id, { id: '0012', title: '线性代数', credits: '5' }), /已经是《高等数学》/);
  state = saveAttempt(state, { course_id: '0012', term: '2025-1', status: 'failed' });
  assert.throws(() => saveAttempt(state, { course_id: '0012', term: '2025-1', status: 'failed' }), /一样的/);
  const [attempt] = state.attempts;
  state = saveAttempt(state, { ...attempt, status: 'passed' });
  assert.deepEqual(state.attempts.map(item => item.status), ['passed']);
  assert.equal(removeAttempt(state, attempt.id).attempts.length, 0);
});

test('每个账号一份，不可串读；未登录的内容经同意才搬走；坏数据原样保留', () => {
  const storage = memory();
  let owner = GUEST_SCOPE;
  const store = createAcademicStore({ storage, scope: () => owner });
  store.update(() => load(sampleText()));
  owner = 'user:A';
  assert.equal(store.read().state.plans.length, 0);
  store.adoptGuest();
  assert.equal(store.read().state.plans.length, 1);
  assert.equal(store.read(GUEST_SCOPE).state.plans.length, 0);
  owner = 'user:B';
  assert.equal(store.read().state.attempts.length, 0);
  assert.equal(store.update(state => state, 'user:A'), null, '已切走的账号不能再写');
  storage.data.set(store.key(), '{坏的');
  assert.match(store.read().error, /原样保留/);
  assert.throws(() => store.update(state => state));
  assert.equal(storage.data.get(store.key()), '{坏的');
  storage.data.set(store.key(), storage.data.get(store.key('user:A')));
  assert.ok(store.read().error, '内容里写着别的账号也不采用');
});

function raceRig() {
  const state = load(sampleText());
  const now = { base: 'x', token: 't', scope: 'A', payload: buildRequest(activePlan(state), state.attempts) };
  const waiting = []; const done = []; const failed = []; const sent = [];
  const progress = createAcademicProgress({ context: () => ({ ...now, fingerprint: fingerprint(now.payload) }), ensureHealth: async () => ({ capabilities: now.caps || ['academic_progress_v1'] }), request: (path, body) => { sent.push(body); return new Promise((resolve, reject) => waiting.push({ resolve, reject })); }, loading() {}, success: value => done.push(value), failure: error => failed.push(error) });
  return { now, waiting, done, failed, sent, progress };
}
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

test('两次核算乱序返回，只认最后一次', async () => {
  const rig = raceRig();
  const first = rig.progress.run(); await tick();
  const second = rig.progress.run(); await tick();
  rig.waiting[1].resolve(SAMPLE.response); await second;
  rig.waiting[0].reject(new Error('迟到的失败')); await first;
  assert.equal(rig.done.length, 1);
  assert.equal(rig.failed.length, 0);
});

test('核算途中换账号、换方案版本或改记录，迟到的结果与报错都丢掉', async () => {
  for (const change of [now => { now.scope = 'B'; now.token = 'b'; }, now => { now.payload = { ...now.payload, plan: { ...now.payload.plan, version: '2026-B' } }; }, now => { now.payload = { ...now.payload, attempts: [] }; }]) {
    const rig = raceRig();
    const job = rig.progress.run(); await tick();
    change(rig.now);
    rig.waiting[0].resolve(SAMPLE.response); await job;
    assert.equal(rig.done.length + rig.failed.length, 0);
  }
});

test('未登录与旧后端不发请求；对不上的回答不采用', async () => {
  const guest = raceRig(); guest.now.token = '';
  await guest.progress.run();
  const old = raceRig(); old.now.caps = ['time_layers_v3'];
  await old.progress.run();
  assert.equal(guest.sent.length + old.sent.length, 0);
  assert.equal(guest.failed[0].code, 'academic_login');
  assert.equal(old.failed[0].code, 'academic_unsupported');
  const wrong = { ...SAMPLE.response, plan_version: '2025-A' };
  assert.throws(() => readResponse(SAMPLE.request, wrong), /对不上/);
  assert.throws(() => readResponse(SAMPLE.request, { ...SAMPLE.response, groups: SAMPLE.response.groups.slice(1) }), /对不上/);
  const ghost = structuredClone(SAMPLE.response); ghost.groups[0].counted = ['别人的记录'];
  assert.throws(() => readResponse(SAMPLE.request, ghost), /对不上/);
});

test('学期视图只用方案里写明的学期；选修没修的叫候选，不叫仍缺', () => {
  const state = load(sampleText(data => { data.plan.courses[0].term = '2025-1'; data.plan.courses[1].term = '2026-1'; }));
  const plan = activePlan(state);
  const states = courseStates(plan, state.attempts, readResponse(SAMPLE.request, SAMPLE.response));
  const { columns, untimed } = termColumns(plan, states);
  assert.deepEqual(columns.map(column => [column.term, column.courses[0].state]), [['2025-1', 'passed'], ['2026-1', 'in_progress']]);
  assert.equal(untimed.length, 6);
  assert.equal(states.get('B2'), 'optional');
});

// ---- Codex 第二阶段验收的复测样例 ----
const CASES = Object.fromEntries(['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'].map(name => [name, JSON.parse(readFileSync(new URL(`./fixtures/academic-acceptance/${name}.json`, import.meta.url), 'utf8'))]));
const requestOf = state => buildRequest(activePlan(state), state.attempts, state.substitutions);
const importInto = (state, data) => applyDraft(state, parseAcademicText(JSON.stringify(data)));
const attemptsOnly = attempts => ({ schema_version: 1, attempts });
const shape = state => state.attempts.map(({ id, ...item }) => JSON.stringify(item, Object.keys(item).sort())).sort();

/** 组内课程的先后没有含义，后端按课程号排序。 */
const sorted = request => { const copy = structuredClone(request); for (const group of copy.plan.groups) group.course_ids.sort(); return copy; };

test('复测 01–07、10、11：经网页导入、保存、导出重导后，发出的请求与样例本身一致，重复导入不变', () => {
  for (const [name, data] of Object.entries(CASES)) {
    if (['08', '09', '12'].includes(name)) continue; // 归组对不上，见下一组测试
    const state = load(JSON.stringify(data));
    assert.deepEqual(sorted(requestOf(state)), sorted(data), name);
    assert.deepEqual(importInto(state, data).state, state, `${name} 重复导入`);
    const storage = memory();
    const store = createAcademicStore({ storage, scope: () => 'user:A' });
    store.update(() => state);
    assert.deepEqual(sorted(requestOf(store.read().state)), sorted(data), `${name} 存过再读`);
    assert.deepEqual(sorted(requestOf(load(exportAcademic(store.read().state, 0)))), sorted(data), `${name} 导出重导`);
  }
});

test('复测 03：学分不同就不是重复；交换两条顺序、分次导入，证据都还在', () => {
  const p2 = [{ id: 'x', course_id: 'P2', term: '2026-1', status: 'passed' }, { id: 'y', course_id: 'P2', term: '2026-1', status: 'passed', credits: '3.0' }];
  const plan = load(sampleText(data => { data.attempts = []; }));
  const forward = importInto(plan, attemptsOnly(p2)).state;
  const backward = importInto(plan, attemptsOnly([...p2].reverse())).state;
  assert.equal(forward.attempts.length, 2);
  assert.deepEqual(shape(forward), shape(backward));
  for (const order of [p2, [...p2].reverse()]) {
    const split = order.reduce((state, item) => importInto(state, attemptsOnly([item])).state, plan);
    assert.ok(split.attempts.some(item => item.credits === '3.0'), '分两次导入也不丢 3.0 学分');
  }
  const swapped = structuredClone(CASES['03']); swapped.attempts.reverse();
  assert.deepEqual(shape(load(JSON.stringify(swapped))), shape(load(JSON.stringify(CASES['03']))));
  const same = importInto(plan, attemptsOnly([{ ...p2[1], credits: '2' }, { ...p2[1], id: 'z', credits: '2.0' }]));
  assert.deepEqual([same.summary.added, same.summary.skipped], [1, 1], '2 与 2.0 是同一个学分');
});

test('同一份文件里互相矛盾的记录全部保留，先后不影响；单条的新结果才更新“在修”', () => {
  const plan = load(sampleText(data => { data.attempts = []; }));
  const pair = [{ id: 'x', course_id: 'C2', term: '2026-1', status: 'in_progress' }, { id: 'y', course_id: 'C2', term: '2026-1', status: 'passed' }];
  const groups = [{ id: 'x', course_id: 'P2', term: '2026-1', status: 'passed', group_id: 'elective' }, { id: 'y', course_id: 'P2', term: '2026-1', status: 'passed', group_id: 'breadth' }];
  for (const rows of [pair, groups]) for (const start of [plan, importInto(plan, attemptsOnly([pair[0]])).state]) {
    const one = importInto(start, attemptsOnly(rows)).state;
    const two = importInto(start, attemptsOnly([...rows].reverse())).state;
    assert.deepEqual(shape(one), shape(two));
    for (const row of rows) assert.ok(one.attempts.some(item => item.status === row.status && item.group_id === row.group_id));
  }
  const open = importInto(plan, attemptsOnly([{ ...pair[0], credits: '9' }])).state;
  const done = importInto(open, attemptsOnly([{ ...pair[1], id: 'other' }])).state;
  assert.deepEqual(done.attempts.map(item => [item.status, item.credits]), [['passed', '9']], '更新状态时不丢原来写明的学分');
  const retake = importInto(done, attemptsOnly([{ id: 'x', course_id: 'C2', term: '2026-2', status: 'in_progress' }])).state;
  assert.equal(retake.attempts.length, 2, '编号相同、学期不同是重修，不覆盖');
  const assigned = { ...plan, attempts: [{ id: 'x', course_id: 'P2', term: '2026-1', status: 'passed', group_id: 'elective' }] };
  assert.deepEqual(importInto(assigned, attemptsOnly([{ id: 'new', course_id: 'P2', term: '2026-1', status: 'passed' }])).state.attempts, assigned.attempts, '重导成绩单不冲掉自己指定的归组');
});

test('替代声明：理由不保存不发送；方案外的课用来替代时照发；判断不了就停下说明', () => {
  const outside = { id: 'o', course_id: 'Z9', title: '外院课', term: '2026-1', status: 'passed' };
  const data = structuredClone(CASES['02']);
  data.attempts.push(outside, { id: 'q', course_id: 'Z8', term: '2026-1', status: 'passed' });
  data.substitutions = [{ id: 's', from_course_id: 'Z9', to_course_id: 'B2', status: 'approved', reason: '院办某老师口头同意' }];
  const draft = parseAcademicText(JSON.stringify(data));
  assert.deepEqual(draft.ignored, ['reason']);
  assert.match(checkDraft(draft, emptyAcademic()).map(item => item.text).join(), /approved.*还没认定/);
  const state = applyDraft(emptyAcademic(), draft).state;
  assert.doesNotMatch(JSON.stringify(state), /口头同意/);
  const request = requestOf(state);
  assert.deepEqual(request.substitutions, [{ id: 's', from_course_id: 'Z9', to_course_id: 'B2', status: 'unverified' }]);
  assert.ok(request.attempts.some(item => item.id === 'o') && !request.attempts.some(item => item.id === 'q'));
  assert.doesNotMatch(JSON.stringify(request), /外院课/);
  for (const change of [item => { item.attempts[3].substitute_for = 'X404'; }, item => { item.substitutions = [{ id: 's', from_course_id: 'P2', to_course_id: 'X404', status: 'pending' }]; }]) {
    const lost = load(sampleText(change));
    assert.match(blockedBy(activePlan(lost), lost.attempts, lost.substitutions).join(), /影像创作.*X404.*没有 X404/);
  }
  assert.deepEqual(blockedBy(activePlan(state), state.attempts, state.substitutions), []);
  assert.throws(() => parseAcademicText(sampleText(item => { item.substitutions = { from: 'P2' }; })), /替代声明/);
  assert.throws(() => parseAcademicText(sampleText(item => { item.attempts[3].substitute_for = { id: 'B2' }; })), /替代课程/);
});

test('课程组上没读懂的要求、没有归属的规则都转待核，不按剩下的字段照算', () => {
  const state = load(sampleText(data => { data.plan.groups[2].max_credits = '6'; data.plan.groups[1].min_credits = '4'; data.plan.unrecognized_rules = [{ id: 'r', group_ids: [], description: '美育课至少一门' }]; }));
  const { plan } = requestOf(state);
  assert.match(plan.groups[2].manual_rules[0], /max_credits/);
  assert.match(plan.groups[1].manual_rules[0], /min_credits/);
  assert.equal(plan.groups[0].manual_rules, undefined);
  assert.deepEqual(plan.unrecognized_rules, [{ id: 'rule-1', group_ids: [], description: '美育课至少一门' }]);
  assert.deepEqual(requestOf(load(exportAcademic(state, 0))).plan, plan);
});

test('修读学分写错不会被悄悄丢掉', () => {
  assert.match(errors(sampleText(data => { data.attempts[3].credits = '三'; })).join(), /学分要写成/);
  const state = load(sampleText());
  assert.throws(() => saveAttempt(state, { ...state.attempts[3], credits: '三' }), /学分/);
});

// ---- Codex 二次验收：归组对不上时不能替用户改判 ----
const stop = state => blockedBy(activePlan(state), state.attempts, state.substitutions).join();
const versionB = (change = () => {}) => { const data = structuredClone(CASES['12']); data.plan.version = '2026-B'; data.attempts = []; change(data); return data; };

test('复测 08、09、12：能先导入，但不核算；改选或取消后才放行，原始归组仍留着', () => {
  for (const [name, kind, id, options] of [['08', 'substitution', 's', ['breadth']], ['09', 'attempt', 'a4', ['elective']], ['12', 'attempt', 'a4', ['elective']]]) {
    const draft = parseAcademicText(JSON.stringify(CASES[name]));
    const issues = checkDraft(draft, emptyAcademic());
    assert.ok(!issues.some(item => item.level === 'error') && issues.some(item => item.field === 'group_id' && /核算会停下/.test(item.text)), name);
    const state = applyDraft(emptyAcademic(), draft).state;
    assert.match(stop(state), /指定归入.*没有对应的课/, name);
    const [conflict, ...rest] = groupConflicts(activePlan(state), state.attempts, state.substitutions);
    assert.deepEqual([conflict.kind, conflict.id, conflict.options, rest.length], [kind, id, options, 0]);
    assert.throws(() => assignGroup(state, kind, id, 'core'), /改选/);
    const listOf = value => (kind === 'attempt' ? value.attempts : value.substitutions);
    const original = listOf(state).find(item => item.id === id).group_id;
    for (const choice of [options[0], '']) {
      const fixed = assignGroup(state, kind, id, choice);
      assert.equal(stop(fixed), '');
      assert.equal(listOf(requestOf(fixed)).find(item => item.id === id).group_id, choice || undefined);
      assert.equal(listOf(fixed).find(item => item.id === id).group_id, original, '原始证据不改');
      assert.deepEqual(requestOf(load(exportAcademic(fixed, 0))), requestOf(fixed), '导出重导后决定还在');
      assert.deepEqual(importInto(fixed, CASES[name]).state, fixed, '再导入原文件不冲掉已做的决定');
    }
    assert.match(stop(load(exportAcademic(state, 0))), /指定归入/, '没定下来就导出，重导后照样停下');
  }
});

test('多方案共用一条记录：各方案的归组互不改写，换方案、改版本号、删课都不会悄悄改判', () => {
  const first = load(JSON.stringify(CASES['12']));
  const both = importInto(first, versionB()).state;
  assert.equal(activePlan(both).version, '2026-B');
  assert.match(stop(both), /指定归入/, '新方案同样对不上，不能退回自动归属');
  const fixed = assignGroup(both, 'attempt', 'a4', 'elective');
  assert.equal(stop(fixed), '');
  const back = { ...fixed, active: first.active };
  assert.match(stop(back), /指定归入「专业必修」/, '原方案的证据还在，仍要它自己定');
  const renamed = savePlan(fixed, { label: '新名', version: '2026-C' });
  assert.equal(stop(renamed), '', '改版本号后决定跟着走');
  const good = load(JSON.stringify(CASES['04']));
  const other = importInto(good, versionB(data => { data.attempts = [{ id: 'a4', course_id: 'P2', term: '2026-1', status: 'passed', group_id: 'core' }]; data.plan.groups[0].course_ids.push('P2'); })).state;
  assert.equal(requestOf(other).attempts.find(item => item.id === 'a4').group_id, 'core');
  assert.equal(requestOf({ ...other, active: good.active }).attempts.find(item => item.id === 'a4').group_id, 'elective', '导入另一方案不冲掉原方案的归组');
  const none = importInto(good, versionB(data => { data.attempts = [{ id: 'a4', course_id: 'P2', term: '2026-1', status: 'passed' }]; data.plan.groups[2].course_ids.push('P2'); })).state;
  assert.equal(requestOf(none).attempts.find(item => item.id === 'a4').group_id, undefined, '新方案没指定，就不沿用别的方案的');
  const cut = structuredClone(good); cut.plans[0].plan.groups[1].course_ids = ['P1', 'P3', 'P4'];
  assert.match(stop(cut), /没有对应的课/);
});

test('方案外的课带着归组来替代时也要先定；未通过的记录归组写错不拦', () => {
  const data = structuredClone(CASES['06']);
  data.attempts.push({ id: 'o', course_id: 'Z9', term: '2026-1', status: 'passed', group_id: 'breadth', substitute_for: 'B2' });
  const state = load(JSON.stringify(data));
  assert.deepEqual(groupConflicts(activePlan(state), state.attempts, []).map(item => item.options), [[]]);
  assert.equal(stop(assignGroup(state, 'attempt', 'o', '')), '');
  const failed = load(sampleText(item => { item.attempts[0].group_id = 'breadth'; }));
  assert.equal(stop(failed), '');
  assert.equal(requestOf(failed).attempts[0].group_id, undefined);
});

test('手动更正别的字段不会抹掉归组；选了对不上的组不给保存', () => {
  const state = importInto(load(JSON.stringify(CASES['04'])), versionB()).state;
  const a4 = state.attempts.find(item => item.id === 'a4');
  const saved = saveAttempt(state, { id: 'a4', course_id: 'P2', term: '2026-1', status: 'passed', group_id: '', credits: '', substitute_for: '' });
  assert.equal(designated(saved.attempts.find(item => item.id === 'a4'), activePlan(saved)), '');
  assert.equal(saved.attempts.find(item => item.id === 'a4').group_id, a4.group_id);
  assert.equal(requestOf({ ...saved, active: planKeyOf('2026-A') }).attempts.find(item => item.id === 'a4').group_id, 'elective');
  assert.throws(() => saveAttempt(state, { ...a4, group_id: 'core' }), /改选/);
});
const planKeyOf = version => JSON.stringify(['demo-plan', version]);

test('预览里改选或取消归组：第一次导入、已存过冲突、另有方案共用，三种情况都听用户的', () => {
  for (const [name, section, right] of [['08', 'substitutions', 'breadth'], ['09', 'attempts', 'elective'], ['12', 'attempts', 'elective']]) {
    const stored = load(JSON.stringify(CASES[name]));
    const other = load(JSON.stringify(versionB()));
    for (const [label, before] of [['第一次', emptyAcademic()], ['已存过', stored], ['共用', other]]) for (const choice of [right, '']) {
      const draft = parseAcademicText(JSON.stringify(CASES[name]));
      const row = draft[section].find(item => item.group_id);
      const id = row.id;
      row.group_id = choice;
      assert.ok(!checkDraft(draft, before).some(item => item.field === 'group_id'), name);
      const { state } = applyDraft(before, draft);
      const note = `${name} ${label} ${choice || '取消'}`;
      assert.equal(stop(state), '', note);
      assert.equal(requestOf(state)[section].length, CASES[name][section].length, `${note} 不多出重复行`);
      assert.equal(requestOf(state)[section].find(item => item.id === id).group_id, choice || undefined, note);
      if (label === '共用') assert.equal(section === 'attempts' && designated(state.attempts.find(item => item.id === id), other.plans[0].plan), section === 'attempts' && '', '不波及另一方案');
      else assert.equal(state[section].find(item => item.id === id).group_id, CASES[name][section].find(item => item.id === id).group_id, '原始归组仍在');
    }
  }
});
