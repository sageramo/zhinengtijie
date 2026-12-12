// 扩展的学业读取：自制表格结构，不是真实教务页面的样本。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { buildAcademicExport, readRule } from '../extensions/sixu-campus-bridge/academic-extract.js';
import { applyDraft, checkDraft, parseAcademicText } from '../academic-import.js';
import { emptyAcademic } from '../academic-store.js';

const CODE = readFileSync(new URL('../extensions/sixu-campus-bridge/academic-scan.js', import.meta.url), 'utf8');
function scan(html) {
  const { window } = new JSDOM(`<body>${html}</body>`, { url: 'https://bkjw.cuc.edu.cn/x', runScripts: 'outside-only' });
  let listener;
  window.chrome = { runtime: { onMessage: { addListener: fn => { listener = fn; } } } };
  window.eval(CODE);
  let reply;
  listener({ type: 'SIXU_SCAN_PAGE' }, null, value => { reply = value; });
  assert.equal(reply, undefined, '别的消息不触发学业读取');
  listener({ type: 'SIXU_SCAN_ACADEMIC' }, null, value => { reply = JSON.parse(JSON.stringify(value)); });
  window.close();
  return reply;
}
const transcript = `<p>姓名：某同学 学号：20260001</p><table><tr><th>学年学期</th><th>课程号</th><th>课程名称</th><th>学分</th><th>成绩</th><th>绩点</th></tr>
  <tr><td>2025-1</td><td>001023</td><td>大学英语</td><td>2</td><td>87</td><td>3.7</td></tr><tr><td>2025-1</td><td>001024</td><td>体育</td><td>1</td><td>合格</td><td></td></tr>
  <tr style="display:none"><td>2025-2</td><td>001099</td><td>隐藏课</td><td>1</td><td>合格</td><td></td></tr></table><div>共 3 页</div>`;

test('成绩单：分数、绩点、姓名、学号都不带出页面；只有分数时状态留空', () => {
  const reply = scan(transcript);
  assert.doesNotMatch(JSON.stringify(reply), /87|3\.7|某同学|20260001|隐藏课/);
  const [table] = reply.tables;
  assert.equal(table.guess, 'attempts');
  assert.deepEqual(table.rows.map(row => [row.course_id, row.status]), [['001023', ''], ['001024', 'passed']]);
  assert.equal(reply.incomplete.length, 2);
  const draft = parseAcademicText(JSON.stringify(buildAcademicExport(table, 'attempts', reply)));
  const issues = checkDraft(draft, emptyAcademic()).filter(item => item.level === 'error');
  assert.deepEqual(issues.map(item => item.field).sort(), ['acknowledged', 'status'], '内容不全与状态不明都要人处理');
});

test('要求树：合并单元格不串列；只转换写明的规则，其余待核', () => {
  const reply = scan(`<table><tr><th>课程组</th><th>课程代码</th><th>课程名称</th><th>学分</th></tr>
    <tr><td rowspan="2">专业选修（至少修满 4 学分）</td><td>0001</td><td>甲</td><td>2</td></tr><tr><td>0002</td><td>乙</td><td>2.5</td></tr><tr><td>学科必修</td><td>0003</td><td>丙</td><td>3</td></tr></table>`);
  const data = buildAcademicExport(reply.tables[0], reply.tables[0].guess, reply);
  assert.deepEqual(data.plan.groups.map(group => [group.kind, group.course_ids]), [['credits', ['0001', '0002']], ['manual_rule', ['0003']]]);
  const draft = parseAcademicText(JSON.stringify(data));
  assert.deepEqual(checkDraft(draft, emptyAcademic()).filter(item => item.level === 'error').map(item => item.field), ['version'], '版本要人来填');
  draft.plan.version = '2024 级';
  assert.equal(applyDraft(emptyAcademic(), draft).state.plans[0].plan.courses.length, 3);
});

test('指导计划与成绩单分开；认不出的页面不带走内容', () => {
  const [plan] = scan('<table><tr><th>建议修读学期</th><th>课程编号</th><th>课程名称</th><th>学分</th></tr><tr><td>2026-1</td><td>0001</td><td>甲</td><td>2</td></tr></table>').tables;
  assert.equal(plan.guess, 'guidance');
  assert.deepEqual(buildAcademicExport(plan, 'guidance').schedule, [{ course_id: '0001', title: '甲', term: '2026-1' }]);
  assert.deepEqual(scan('<table><tr><td>第一节</td><td>高数</td></tr></table><iframe src="about:blank"></iframe>').tables, []);
});

test('规则识别宁可待核', () => {
  assert.equal(readRule('任选 2 门').min_courses, 2);
  assert.equal(readRule('实践（选修 2 门且不少于 4 学分）').kind, 'manual_rule');
  assert.equal(readRule('通识必修 12 学分').kind, 'manual_rule');
});

test('带上限、子条件、多个数字、例外的规则都保留原文待核，不取其中一个数', () => {
  for (const text of ['选修不超过6学分', '至少修满6学分，其中艺术类至少2学分', '任选2门，其中至少1门为实践课', '至少6学分，至多10学分', '最多选2门', '选修6学分以内', '任选2至3门', '四选一', '每学期选修2门', '选修（每学期至少2门）', '超过6学分', '除体育外全部必修',
    '专业选修（至少6学分）（含实践2学分）', '不超过6学分的选修（至少修2学分）', '专业选修（6学分）', '至少修满0学分', `至少修满6学分${'，详见说明'.repeat(30)}`, `${'长'.repeat(114)}（选修2门）`]) assert.deepEqual(readRule(text), { kind: 'manual_rule', rule_text: text }, text);
  for (const [text, rule] of [['至少修满 6 学分', { kind: 'credits', min_credits: '6' }], ['专业选修（至少修满 4.5 学分）', { kind: 'credits', min_credits: '4.5' }], ['实践课：任选 1 门', { kind: 'choose', min_courses: 1 }], ['不少于2门', { kind: 'choose', min_courses: 2 }], ['学科基础（全部必修）', { kind: 'all' }]]) assert.deepEqual(readRule(text), rule, text);
});

test('子条件单独成行时与上一句合在一起；末尾的说明要提醒核对', () => {
  const head = '<tr><th>课程代码</th><th>课程名称</th><th>学分</th></tr>';
  const line = text => `<tr><td colspan="3">${text}</td></tr>`;
  const course = id => `<tr><td>${id}</td><td>课${id}</td><td>2</td></tr>`;
  const groupsOf = html => { const reply = scan(`<table>${html}</table>`); return { reply, groups: buildAcademicExport(reply.tables[0], 'requirements', reply).plan.groups }; };
  const nested = groupsOf(head + line('专业选修（至少修满6学分）') + line('其中艺术类至少2学分') + course('0001'));
  assert.equal(nested.groups[0].kind, 'manual_rule');
  assert.match(nested.groups[0].rule_text, /6学分.*2学分/);
  const tail = groupsOf(head + line('专业选修（至少修满6学分）') + course('0001') + line('注：本组最多计8学分'));
  assert.match(tail.reply.incomplete.join(), /单独成行的说明/);
  const plain = groupsOf(head + line('专业选修（至少修满6学分）') + course('0001') + line('学科基础（全部必修）') + course('0002'));
  assert.deepEqual(plain.groups.map(group => group.kind), ['credits', 'all']);
  assert.deepEqual(plain.reply.incomplete, []);
});

test('学业读取脚本不联网、不存储、不碰 Cookie；弹窗里的学业部分不写云端', () => {
  assert.doesNotMatch(CODE, /fetch|XMLHttp|cookie|storage|innerHTML|outerHTML/i);
  const popup = readFileSync(new URL('../extensions/sixu-campus-bridge/popup.js', import.meta.url), 'utf8');
  const part = popup.slice(popup.indexOf('// ---- 学业'), popup.indexOf('const saved = await'));
  assert.doesNotMatch(part, /apiJson\(|fetch\(|chrome\.storage\./);
  const manifest = JSON.parse(readFileSync(new URL('../extensions/sixu-campus-bridge/manifest.json', import.meta.url), 'utf8'));
  assert.deepEqual(manifest.permissions, ['activeTab', 'storage']);
  assert.deepEqual(manifest.content_scripts.find(item => item.js.includes('academic-scan.js')).matches, ['https://bkjw.cuc.edu.cn/*']);
});
