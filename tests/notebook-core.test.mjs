import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  NOTEBOOK_LINK_PREFIX,
  NOTEBOOK_SCHEMA_VERSION,
  NOTEBOOK_TASK_PREFIX,
  NotebookError,
  attachTodo,
  completeTodo,
  exportMarkdown,
  exportNotebook,
  importMarkdown,
  importNotebook,
  listTodos,
  newNote,
  prepareTodo,
  recoverTodoLink,
  searchNotes,
} from '../notebook-core.js';

const SAMPLE_URL = new URL('../../../outputs/第三阶段-草堂笔记/样例.json', import.meta.url);

function loadSharedSample() {
  try {
    return JSON.parse(readFileSync(SAMPLE_URL, 'utf8'));
  } catch {
    return {
      schema_version: 1,
      notes: [
        {
          id: 'note-demo-01',
          revision: 1,
          title: '传播学 · 议程设置',
          markdown: '# 议程设置\n\n本地隐私哨兵 SIXU_PRIVATE_72A\n\n- [ ] 周五前整理两篇论文的研究方法\n- [ ] 查文献\n- [ ] 查文献\n- [x] 看完第一章\n\n```md\n- [ ] 代码示例不能加入日程\n```\n',
          course: { planId: 'demo-plan', version: '2026-A', courseId: 'C1', title: '传播学概论' },
          focusLogId: 'demo-log-01',
          taskId: null,
          links: [],
          createdAt: '2026-12-12T10:00:00+08:00',
          updatedAt: '2026-12-12T10:05:00+08:00',
        },
      ],
    };
  }
}

test('样例.json：围栏代码块隔离、待办识别与多维度课程检索', () => {
  const sample = loadSharedSample();
  const note = sample.notes[0];
  const todos = listTodos(note.markdown);
  assert.deepEqual(todos, [
    { line: 5, text: '周五前整理两篇论文的研究方法', checked: false },
    { line: 6, text: '查文献', checked: false },
    { line: 7, text: '查文献', checked: false },
    { line: 8, text: '看完第一章', checked: true },
  ]);

  const other = newNote({ title: '数值分析', markdown: '- [ ] 推导牛顿迭代收敛阶', course: null });
  const notes = [note, other];
  assert.deepEqual(searchNotes(notes, '议程设置').map((n) => n.id), ['note-demo-01']);
  assert.deepEqual(searchNotes(notes, 'SIXU_PRIVATE_72A').map((n) => n.id), ['note-demo-01']);
  assert.deepEqual(searchNotes(notes, '传播学概论').map((n) => n.id), ['note-demo-01']);
  assert.deepEqual(searchNotes(notes, '传播学 方法').map((n) => n.id), ['note-demo-01']);
  assert.deepEqual(searchNotes(notes, { courseId: 'C1', version: '2026-A' }).map((n) => n.id), ['note-demo-01']);
  assert.deepEqual(searchNotes(notes, { courseId: 'C2' }), []);
  assert.equal(searchNotes(notes, '').length, 2);
});

test('listTodos 正确跳过 ~~~ 围栏、四反引号嵌套与未闭合代码块，忽略行内反引号', () => {
  const md = [
    '说明里提到 ```- [ ] 行内不是代码块``` 后继续：',
    '* [ ] 有效任务一',
    '~~~~md',
    '- [ ] 波浪线围栏内部不能识别',
    '~~~~',
    '````markdown',
    '```',
    '- [ ] 四反引号围栏内部也不能识别',
    '````',
    '  2. [X] 有序列表大写X已完成',
    '```python',
    '- [ ] 未闭合代码块直达文件末尾',
  ].join('\n');

  assert.deepEqual(listTodos(md), [
    { line: 2, text: '有效任务一', checked: false },
    { line: 10, text: '有序列表大写X已完成', checked: true },
  ]);
});

test('prepareTodo / attachTodo：同版反复预览 ID 一致、已关联行复用原 taskId、过期预览拒绝与去重', () => {
  const sampleNote = loadSharedSample().notes[0];
  const d1 = prepareTodo(sampleNote, 5);
  const d2 = prepareTodo(sampleNote, 5);
  assert.equal(d1.linkId, d2.linkId);
  assert.equal(d1.taskId, d2.taskId);
  assert.ok(d1.linkId.startsWith(NOTEBOOK_LINK_PREFIX));
  assert.ok(d1.taskId.startsWith(NOTEBOOK_TASK_PREFIX));
  assert.ok(d1.taskId.length <= 64);
  assert.equal(d1.alreadyLinked, false);

  // 同名两行获得不同的稳定编号
  const dupA = prepareTodo(sampleNote, 6);
  const dupB = prepareTodo(sampleNote, 7);
  assert.notEqual(dupA.taskId, dupB.taskId);
  assert.notEqual(dupA.linkId, dupB.linkId);

  // 代码块行与已完成行被拒绝
  assert.throws(() => prepareTodo(sampleNote, 11), (err) => err instanceof NotebookError && err.code === 'NOT_A_TODO');
  assert.throws(() => prepareTodo(sampleNote, 8), (err) => err instanceof NotebookError && err.code === 'TODO_ALREADY_COMPLETED');

  // 关联落盘后重复 attach 去重，再预览同条或唯一迁移行复用原 taskId
  const attached1 = attachTodo(sampleNote, d1);
  const attached2 = attachTodo(attached1, d1);
  assert.equal(attached2.links.length, 1);
  assert.equal(attached2.links[0].taskId, d1.taskId);

  const rePreview = prepareTodo(attached2, 5);
  assert.equal(rePreview.alreadyLinked, true);
  assert.equal(rePreview.taskId, d1.taskId);

  // 在行 5 上方插入两行空行（行 5 顺移到行 7），再预览仍复用原 taskId
  const shiftedNote = {
    ...attached2,
    revision: 2,
    markdown: attached2.markdown.replace('\n\n- [ ] 周五前整理', '\n\n\n\n- [ ] 周五前整理'),
  };
  const shiftedPreview = prepareTodo(shiftedNote, 7);
  assert.equal(shiftedPreview.alreadyLinked, true);
  assert.equal(shiftedPreview.taskId, d1.taskId);

  // 笔记已变更后使用旧草稿 attach 必须拒绝 STALE_DRAFT
  assert.throws(() => attachTodo(shiftedNote, d1), (err) => err instanceof NotebookError && err.code === 'STALE_DRAFT');
  const editedInline = { ...sampleNote, markdown: sampleNote.markdown.replace('两篇论文', '三篇论文') };
  assert.throws(() => attachTodo(editedInline, d1), (err) => err instanceof NotebookError && err.code === 'STALE_DRAFT');
});

test('completeTodo：调整行序可唯一回写，同名多行、改字、拆行、删后余一与代码块行一律 needs_review', () => {
  const base = loadSharedSample().notes[0];
  const uniqueDraft = prepareTodo(base, 5);
  const linkedNote = attachTodo(base, uniqueDraft);

  // 1) 调整行序（把行5移到末尾）+ CRLF 换行保留：仍能唯一定位并勾选
  const reorderedMd = [
    '# 议程设置',
    '',
    '- [ ] 查文献',
    '- [ ] 查文献',
    '- [x] 看完第一章',
    '  * [ ] 周五前整理两篇论文的研究方法',
  ].join('\r\n');
  const movedNote = { ...linkedNote, markdown: reorderedMd };
  const doneRes = completeTodo(movedNote, uniqueDraft.taskId);
  assert.equal(doneRes.status, 'updated');
  assert.equal(doneRes.line, 6);
  assert.ok(doneRes.note.markdown.includes('\r\n  * [x] 周五前整理两篇论文的研究方法'));
  assert.ok(doneRes.note.links[0].completedAt);

  // 2) 已勾选再回调 -> unchanged
  const again = completeTodo(doneRes.note, uniqueDraft.taskId);
  assert.equal(again.status, 'unchanged');

  // 3) 撤销勾选 [x] -> [ ] 后再完成可再次更新
  const unchecked = { ...doneRes.note, markdown: doneRes.note.markdown.replace('  * [x] ', '  * [ ] ') };
  assert.equal(completeTodo(unchecked, uniqueDraft.taskId).status, 'updated');

  // 4) 同文两行（查文献 line 6 & 7）绝不猜勾任何一行
  const dupDraft = prepareTodo(base, 6);
  const withDup = attachTodo(base, dupDraft);
  const dupComplete = completeTodo(withDup, dupDraft.taskId);
  assert.equal(dupComplete.status, 'needs_review');
  assert.equal(dupComplete.note.markdown, withDup.markdown);
  assert.equal(dupComplete.candidates.length, 2);

  // 5) 原本同名两条后来删掉其中一条（totalSameText=2 现仅剩 1 条）：仍不得盲勾
  const shrinkNote = { ...withDup, markdown: withDup.markdown.replace('- [ ] 查文献\n', '') };
  const shrinkRes = completeTodo(shrinkNote, dupDraft.taskId);
  assert.equal(shrinkRes.status, 'needs_review');

  // 6) 原行被改写、拆行或移入代码块 -> needs_review
  const splitNote = { ...linkedNote, markdown: linkedNote.markdown.replace('研究方法', '\n  研究方法') };
  assert.equal(completeTodo(splitNote, uniqueDraft.taskId).status, 'needs_review');

  const fencedNote = { ...linkedNote, markdown: '```\n- [ ] 周五前整理两篇论文的研究方法\n```\n' };
  assert.equal(completeTodo(fencedNote, uniqueDraft.taskId).status, 'needs_review');

  // 7) 缺失关联任务 -> missing
  assert.equal(completeTodo(linkedNote, 't-note-nonexistent').status, 'missing');
});

test('recoverTodoLink：任务已创建但笔记并发冲突时安全重新挂载', () => {
  const base = loadSharedSample().notes[0];
  const draft = prepareTodo(base, 5);
  // 并发写入导致最新版本上方多了一段话，行号挪到第 7 行
  const newer = {
    ...base,
    revision: 2,
    markdown: `${base.markdown.slice(0, 8)}\n补充导言\n${base.markdown.slice(8)}`,
  };
  const rec = recoverTodoLink(newer, draft);
  assert.equal(rec.status, 'recovered');
  assert.equal(rec.note.links[0].taskId, draft.taskId);

  // 若另一标签页把同行删掉或改字，则退回 needs_review，绝不乱挂
  const altered = { ...newer, markdown: newer.markdown.replace('两篇论文', '多篇论文') };
  assert.equal(recoverTodoLink(altered, draft).status, 'needs_review');
});

test('.md 与整本 JSON 往返导入导出：中文/换行保留、不覆盖异同内容、跨账号解绑与多次导入去重', () => {
  const sampleNote = loadSharedSample().notes[0];
  const draft = prepareTodo(sampleNote, 5);
  const linked = attachTodo(sampleNote, draft);

  // .md 仅含正文，保留换行与中文
  const mdText = exportMarkdown(linked);
  assert.equal(mdText, linked.markdown);
  assert.ok(!mdText.includes('schema_version'));
  const mdImported = importMarkdown(mdText, '课程/2026-传播学.md');
  assert.equal(mdImported.revision, 0);
  assert.equal(mdImported.title, '2026-传播学');
  assert.equal(mdImported.markdown, mdText);
  assert.equal(importMarkdown('# 围栏外标题\n正文', '').title, '围栏外标题');

  // JSON 往返
  const exported = exportNotebook([linked]);
  assert.equal(exported.schema_version, NOTEBOOK_SCHEMA_VERSION);
  const jsonStr = JSON.stringify(exported);

  // 1) 跨账号默认：新建副本、revision=0、解除 links/taskId/focusLogId 防止跨账号偷关联
  const cross = importNotebook(jsonStr, { existingNotes: [], sameAccount: false });
  assert.equal(cross.summary.createCopy, 1);
  assert.equal(cross.summary.detachedLinks, 1);
  assert.equal(cross.notes.length, 1);
  assert.notEqual(cross.notes[0].id, linked.id);
  assert.equal(cross.notes[0].revision, 0);
  assert.deepEqual(cross.notes[0].links, []);
  assert.equal(cross.notes[0].focusLogId, null);

  // 2) 同内容再次导入 -> skip_duplicate，不再造新笔记
  const repeat = importNotebook(jsonStr, { existingNotes: [cross.notes[0]], sameAccount: false });
  assert.equal(repeat.summary.skipDuplicate, 1);
  assert.equal(repeat.notes.length, 0);

  // 3) 同 ID 但不同内容：禁止静默覆盖，生成新副本 create_copy
  const modifiedLocal = { ...linked, title: '本地已改标题', markdown: `${linked.markdown}\n补充` };
  const conflictImport = importNotebook(jsonStr, { existingNotes: [modifiedLocal], sameAccount: true, existingTaskIds: new Set([draft.taskId]) });
  assert.equal(conflictImport.summary.createCopy, 1);
  assert.notEqual(conflictImport.notes[0].id, modifiedLocal.id);
  assert.equal(conflictImport.items[0].conflictWithId, modifiedLocal.id);

  // 4) 同账号恢复（新空库）且任务存在于调度里 -> 保留有效任务关联
  const sameRestore = importNotebook(jsonStr, { existingNotes: [], sameAccount: true, existingTaskIds: new Set([draft.taskId]) });
  assert.equal(sameRestore.summary.create, 1);
  assert.equal(sameRestore.notes[0].id, linked.id);
  assert.equal(sameRestore.notes[0].links.length, 1);
  assert.equal(sameRestore.notes[0].links[0].taskId, draft.taskId);

  // 5) 畸形输入拒收
  assert.throws(() => importNotebook('{bad json'), (err) => err.code === 'INVALID_NOTEBOOK');
  assert.throws(() => importNotebook({ schema_version: 2, notes: [] }), (err) => err.code === 'INVALID_NOTEBOOK');
  assert.throws(
    () => importNotebook({ schema_version: 1, notes: [linked, linked] }),
    (err) => err.code === 'DUPLICATE_NOTE_ID',
  );
});

test('importNotebook 严格预校验：拒绝损坏字段且整批回拒、报错定位篇目与字段且不泄露正文，同时兼容合法缺省与导出往返', () => {
  const sample = loadSharedSample();
  const sampleNote = sample.notes[0];
  const validDraft = prepareTodo(sampleNote, 5);
  const linkedNote = attachTodo(sampleNote, validDraft);
  const doneSource = newNote({ title: '已完成归档', markdown: '- [ ] 归档实验记录' });
  const doneDraft = prepareTodo(doneSource, 1);
  const completedNote = completeTodo(attachTodo(doneSource, doneDraft), doneDraft.taskId).note;

  // 1) 合法导出往返、样例与缺省可选字段旧备份必须通过，且保留跨账号解除关联
  const exported = exportNotebook([newNote({ title: '空课程', markdown: '- [ ] 预习' }), linkedNote, completedNote]);
  const roundtrip = importNotebook(JSON.stringify(exported), { existingNotes: [], sameAccount: false });
  assert.equal(roundtrip.notes.length, 3);
  assert.equal(roundtrip.summary.detachedLinks, 2);

  const sampleRes = importNotebook(sample, { existingNotes: [], sameAccount: false });
  assert.equal(sampleRes.notes.length, 1);

  const legacyMinimal = {
    schema_version: 1,
    notes: [
      {
        id: 'note-legacy-01',
        title: '合法旧备份',
        markdown: '- [ ] 补写实验结论',
        course: { planId: 'p1', version: 'v1', courseId: 'C2' },
        focusLogId: null,
        taskId: null,
        links: [
          {
            linkId: 'lnk-legacy01',
            taskId: 't-note-legacy01',
            line: 1,
            text: '补写实验结论',
            completedAt: null,
          },
        ],
      },
    ],
  };
  const legacyRes = importNotebook(legacyMinimal, { existingNotes: [], sameAccount: false });
  assert.equal(legacyRes.notes.length, 1);
  assert.equal(legacyRes.summary.detachedLinks, 1);
  assert.deepEqual(legacyRes.notes[0].links, []);

  // 2) Codex 复现场景：仅含 title 的 course、links=[null]、createdAt="not-date" 整批拒收且绝不泄露正文/标题
  const secretTitle = '绝密个人笔记标题';
  const secretBody = '隐私内容哨兵 SIXU_PRIVATE_72A';
  const baseSecret = newNote({ title: secretTitle, markdown: secretBody });
  const codexBad = {
    ...baseSecret,
    course: { title: '传播学' },
    links: [null],
    createdAt: 'not-date',
  };
  assert.throws(
    () => importNotebook({ schema_version: 1, notes: [codexBad] }),
    (err) => err instanceof NotebookError
      && err.code === 'INVALID_NOTEBOOK'
      && err.message.includes('第 1 篇')
      && err.message.includes('course.planId')
      && !err.message.includes(secretTitle)
      && !err.message.includes('SIXU_PRIVATE_72A'),
  );

  // 3) 合法与损坏混合整批拒绝，精准定位第 2 篇与字段名
  const goodFirst = newNote({ title: '第一篇正常', markdown: '正常正文' });
  const assertRejectsSecond = (patch, expectedField) => {
    const second = { ...baseSecret, ...patch };
    assert.throws(
      () => importNotebook({ schema_version: 1, notes: [goodFirst, second] }),
      (err) => err instanceof NotebookError
        && err.code === 'INVALID_NOTEBOOK'
        && err.message.includes('第 2 篇')
        && err.message.includes(expectedField)
        && !err.message.includes(secretTitle)
        && !err.message.includes('SIXU_PRIVATE_72A'),
      `expected field ${expectedField} to fail on second note`,
    );
  };

  assertRejectsSecond({ course: [] }, 'course');
  assertRejectsSecond({ course: { title: '只有标题' } }, 'course.planId');
  assertRejectsSecond({ course: { planId: 'p1', courseId: 'c1' } }, 'course.version');
  assertRejectsSecond({ course: { planId: 'p1', version: 'v1' } }, 'course.courseId');
  assertRejectsSecond({ course: { planId: 'p1', version: 'v1', courseId: 'c1', title: 123 } }, 'course.title');

  assertRejectsSecond({ focusLogId: 123 }, 'focusLogId');
  assertRejectsSecond({ focusLogId: '   ' }, 'focusLogId');
  assertRejectsSecond({ taskId: { raw: 1 } }, 'taskId');
  assertRejectsSecond({ taskId: '' }, 'taskId');

  const validLink = {
    linkId: 'lnk-ok1',
    taskId: 't-note-ok1',
    line: 1,
    text: '正常待办',
    attachedAt: '2026-12-12T10:00:00+08:00',
    completedAt: null,
  };
  assertRejectsSecond({ links: [null] }, 'links[0]');
  assertRejectsSecond({ links: [{ ...validLink, linkId: '' }] }, 'links[0].linkId');
  assertRejectsSecond({ links: [{ linkId: 'lnk-1', line: 1, text: '缺任务号' }] }, 'links[0].taskId');
  assertRejectsSecond({ links: [{ ...validLink, text: '  ' }] }, 'links[0].text');
  assertRejectsSecond({ links: [{ ...validLink, line: 0 }] }, 'links[0].line');
  assertRejectsSecond({ links: [{ ...validLink, line: '1' }] }, 'links[0].line');
  assertRejectsSecond({ links: [{ ...validLink, attachedRevision: -1 }] }, 'links[0].attachedRevision');
  assertRejectsSecond({ links: [{ ...validLink, attachedAt: 'bad-ts' }] }, 'links[0].attachedAt');
  assertRejectsSecond({ links: [{ ...validLink, completedAt: '2026-02-30T10:00:00+08:00' }] }, 'links[0].completedAt');
  assertRejectsSecond({ links: [validLink, { ...validLink, taskId: 't-note-ok2' }] }, 'links[1].linkId');
  assertRejectsSecond({ links: [validLink, { ...validLink, linkId: 'lnk-ok2' }] }, 'links[1].taskId');

  assertRejectsSecond({ createdAt: 'not-date' }, 'createdAt');
  assertRejectsSecond({ createdAt: null }, 'createdAt');
  assertRejectsSecond({ createdAt: '2026-02-30T10:00:00+08:00' }, 'createdAt');
  assertRejectsSecond({ updatedAt: 'not-date' }, 'updatedAt');
  assertRejectsSecond({ updatedAt: 1700000000000 }, 'updatedAt');
});

test('completeTodo 仅替换复选框单字符：严格保留行末空格、制表符、混合换行与文件末尾换行', () => {
  // 1) Codex 复现输入：保留末尾双空格与混合 \n / \r\n
  const mixedMd = '- [ ] 查文献  \n接续内容\n- [ ] 看书\r\n';
  const note1 = newNote({ title: '格式保留', markdown: mixedMd });
  const draft1 = prepareTodo(note1, 1);
  const attached1 = attachTodo(note1, draft1);
  const done1 = completeTodo(attached1, draft1.taskId);
  assert.equal(done1.status, 'updated');
  assert.equal(done1.note.markdown, '- [x] 查文献  \n接续内容\n- [ ] 看书\r\n');

  // 2) 保留前导/行中/末尾制表符、混合换行及无末尾换行
  const tabbedMd = '\t-\t[ ]\t整理笔记\t  \r\n下一行\n  * [ ] 另一条  ';
  const note2 = newNote({ title: '制表符与无末尾换行', markdown: tabbedMd });
  const draft2 = prepareTodo(note2, 1);
  const attached2 = attachTodo(note2, draft2);
  const done2 = completeTodo(attached2, draft2.taskId);
  assert.equal(done2.status, 'updated');
  assert.equal(done2.note.markdown, '\t-\t[x]\t整理笔记\t  \r\n下一行\n  * [ ] 另一条  ');

  // 3) 完成无末尾换行的末行，绝不额外补换行
  const draft3 = prepareTodo(done2.note, 3);
  const attached3 = attachTodo(done2.note, draft3);
  const done3 = completeTodo(attached3, draft3.taskId);
  assert.equal(done3.status, 'updated');
  assert.equal(done3.note.markdown, '\t-\t[x]\t整理笔记\t  \r\n下一行\n  * [x] 另一条  ');

  // 4) 行位移动时在混合换行文档中只改目标复选框单字符
  const movedMixed = {
    ...attached1,
    markdown: '前置段落\r\n- [ ] 看书\n- [ ] 查文献  \r\n收尾',
  };
  const doneMoved = completeTodo(movedMixed, draft1.taskId);
  assert.equal(doneMoved.status, 'updated');
  assert.equal(doneMoved.line, 3);
  assert.equal(doneMoved.note.markdown, '前置段落\r\n- [ ] 看书\n- [x] 查文献  \r\n收尾');
});

test('静态约束：本地数据与核心模块不得包含 DOM、网络请求、大模型或 xieyi.notes 写入', () => {
  for (const rel of ['../notebook-core.js', '../notebook-store.js']) {
    const raw = readFileSync(new URL(rel, import.meta.url), 'utf8');
    const codeOnly = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.doesNotMatch(codeOnly, /\bfetch\s*\(/);
    assert.doesNotMatch(codeOnly, /XMLHttpRequest/);
    assert.doesNotMatch(codeOnly, /localStorage/);
    assert.doesNotMatch(codeOnly, /xieyi\.notes/);
    assert.doesNotMatch(codeOnly, /\bdocument\./);
  }
});
