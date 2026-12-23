import assert from 'node:assert/strict';
import test from 'node:test';
import { PORTAL_UTC_NOTE, applyPortalDeadlineUpdates, dedupePortalImport, parsePortalTasksText } from '../portal-tasks.js';
import { parseTimeSnapshot } from '../time-state.js';

const SCREENSHOT_STACKED = `
待办任务
课程任务
校园公告
第一次作业
复变函数
2026-12-10 15:59
前沿知识点自学讲解作业
智能科学与技术专业引领...
2026-12-12 15:59
课程心得与规划报告
智能科学与技术专业引领...
2026-12-12 15:59
vibe coding综合项目实验
C++基础与AI辅助编程
2026-12-20 15:59
ch16
C++基础与AI辅助编程
2026-12-07 15:59
共5条 显示第1~10条
< 1 >
`;

// 门户把 UTC 原样显示：15:59 是北京时间 23:59（2026-12-23 拿五份作业与畅课接口核对过）。
test('parsePortalTasksText parses the stacked portal list and converts its UTC deadlines to Beijing time', () => {
  const res = parsePortalTasksText(SCREENSHOT_STACKED);
  assert.ok(res);
  assert.equal(res.tasks.length, 5);
  assert.equal(res.tasks[0].title, '复变函数 · 第一次作业');
  assert.equal(res.tasks[0].deadline_at, '2026-12-10T23:59:00+08:00');
  assert.ok(res.tasks.every(t => t.notes.includes(PORTAL_UTC_NOTE)));
  assert.equal(res.warnings.length, 1);
  assert.equal(res.tasks[3].title, 'C++基础与AI辅助编程 · vibe coding综合项目实验');
  assert.equal(res.tasks[3].deadline_at, '2026-12-20T23:59:00+08:00');
  assert.equal(res.tasks[4].title, 'C++基础与AI辅助编程 · ch16');
  assert.equal(res.tasks[4].deadline_at, '2026-12-07T23:59:00+08:00');
  for (const t of res.tasks) {
    assert.ok(t.evidence.every(e => e.origin === 'source_text' && res.source.text.includes(e.quote)));
  }
});

test('parseTimeSnapshot auto-repairs legacy invalid evidence origins and mismatched source_text quotes', () => {
  const saved = JSON.stringify({
    schema_version: 3,
    revision: 1,
    timezone: 'Asia/Shanghai',
    reference_time: '2026-12-04T00:00:00+08:00',
    sources: [{ id: 's1', kind: 'pasted_notice', text: 'ch16\nC++\n2026-12-07 15:59', published_at: null }],
    daily_window: null,
    routines_confirmed: false,
    routines: [],
    free_adjustments: [],
    events: [{ id: 'e1', title: '讲座', evidence: [{ field: 'title', origin: 'user_input', source_id: null, quote: null }] }],
    tasks: [
      { id: 't1', title: 'ch16', evidence: [{ field: 'title', origin: 'rule', source_id: 's1', quote: 'ch16' }] },
      { id: 't2', title: '第一次作业', evidence: [{ field: 'title', origin: 'source_text', source_id: 's1', quote: 'ch16 C++ 2026-12-07 15:59' }] },
    ],
  });
  const parsed = parseTimeSnapshot(saved);
  assert.equal(parsed.tasks[0].evidence[0].origin, 'source_text');
  assert.equal(parsed.tasks[1].evidence[0].origin, 'inferred');
  assert.equal(parsed.events[0].evidence[0].origin, 'user_input');
});

test('parsePortalTasksText parses tab-separated and multi-space single-line rows', () => {
  const res = parsePortalTasksText([
    '第一次作业\t复变函数\t2026-12-10 15:59',
    '实验二报告  数据结构与算法  2026-12-11 23:59',
    '期末大作业\t2026-12-25 18:00',
  ].join('\n'));
  assert.ok(res);
  assert.equal(res.tasks.length, 3);
  assert.equal(res.tasks[0].title, '复变函数 · 第一次作业');
  assert.equal(res.tasks[1].title, '数据结构与算法 · 实验二报告');
  assert.equal(res.tasks[2].title, '期末大作业');
});

test('the list decides whose clock it is: portal cues or a lone 15:59 mean UTC, 23:59 or no hint means Beijing time', () => {
  const deadlines = text => parsePortalTasksText(text).tasks.map(t => t.deadline_at.slice(0, 16));
  assert.deepEqual(deadlines('报告\t课程甲\t2026-12-10 15:59'), ['2026-12-10T23:59']);
  assert.deepEqual(deadlines('课程任务\n报告\t课程甲\t2026-12-10 16:00'), ['2026-12-11T00:00'], '门户里跨日也要换算');
  assert.deepEqual(deadlines('报告\t课程甲\t2026-12-10 23:59\n测验\t课程乙\t2026-12-11 12:00'), ['2026-12-10T23:59', '2026-12-11T12:00']);
  assert.deepEqual(deadlines('报告\t课程甲\t2026-12-10 18:00'), ['2026-12-10T18:00']);
  // 扩展复制出来的清单已经换算过，写明了北京时间
  assert.deepEqual(deadlines('课程甲 · 报告  2026-12-10 15:59 北京时间'), ['2026-12-10T15:59']);
  assert.deepEqual(parsePortalTasksText('报告\t课程甲\t2026-12-10 18:00').warnings, []);
});

test('re-pasting repairs deadlines the old version stored 8 hours early, without reviving finished work', () => {
  const pasted = parsePortalTasksText('课程任务\n报告\t课程甲\t2026-12-10 15:59\n测验\t课程乙\t2026-12-11 15:59');
  const old = (task, status) => ({ ...structuredClone(task), status, deadline_at: task.deadline_at.replace('23:59', '15:59') });
  const { addedCount, updatedCount, skippedCount, updates } = dedupePortalImport({ tasks: [old(pasted.tasks[0], 'active'), old(pasted.tasks[1], 'completed')] }, pasted);
  assert.deepEqual([addedCount, updatedCount, skippedCount], [0, 1, 1]);
  assert.equal(updates[0].nextDeadline, '2026-12-10T23:59:00+08:00');
});

test('parsePortalTasksText ignores regular prose notices so normal extraction runs untouched', () => {
  assert.equal(parsePortalTasksText('今天下午三点在42教开组会，本周五23:59前提交实验报告。'), null);
  assert.equal(parsePortalTasksText('关于开展2026年校园科技节的通知：请于2026-12-10 15:59前扫码报名。'), null);
  assert.equal(parsePortalTasksText('提醒我明天背50个单词，30分钟'), null);
});

test('dedupePortalImport filters already-existing active tasks cleanly', () => {
  const first = parsePortalTasksText('第一次作业\t复变函数\t2026-12-10 15:59\nch16\tC++\t2026-12-07 15:59');
  const existing = {
    tasks: [
      { id: 'prev-1', title: '复变函数 · 第一次作业', deadline_at: '2026-12-10T23:59:00+08:00', status: 'active' },
    ],
  };
  const { imported, addedCount, skippedCount } = dedupePortalImport(existing, first);
  assert.equal(addedCount, 1);
  assert.equal(skippedCount, 1);
  assert.equal(imported.tasks[0].title, 'C++ · ch16');
});

test('parsePortalTasksText rejects impossible calendar dates like 2027-02-30 while accepting valid leap days', () => {
  const res = parsePortalTasksText([
    '实验报告\t人工智能导论\t2027-02-30 12:00',
    '非闰年日期\t离散数学\t2027-02-29 12:00',
    '小月三十一号\t线性代数\t2026-04-31 18:00',
    '闰年合法截止\t数值分析\t2028-02-29 18:00',
  ].join('\n'));
  assert.ok(res);
  assert.equal(res.tasks.length, 1);
  assert.equal(res.tasks[0].title, '数值分析 · 闰年合法截止');
  assert.equal(res.tasks[0].deadline_at, '2028-02-29T18:00:00+08:00');
});

test('rescheduled assignment updates deadline in place instead of creating a duplicate task', () => {
  const wed = parsePortalTasksText('实验报告\t传播学研究\t2026-12-09 18:00');
  const snap = {
    schema_version: 3,
    revision: 1,
    timezone: 'Asia/Shanghai',
    reference_time: '2026-12-04T08:00:00+08:00',
    sources: [wed.source],
    daily_window: null,
    routines_confirmed: false,
    routines: [],
    free_adjustments: [],
    events: [],
    tasks: wed.tasks,
  };
  const fri = parsePortalTasksText('实验报告\t传播学研究\t2026-12-11 22:00');
  const { imported, addedCount, updatedCount, skippedCount, updates } = dedupePortalImport(snap, fri);
  assert.equal(addedCount, 0);
  assert.equal(updatedCount, 1);
  assert.equal(skippedCount, 0);
  assert.equal(imported.tasks.length, 0);

  const updated = applyPortalDeadlineUpdates(snap, updates, imported.source);
  assert.equal(updated.tasks.length, 1);
  assert.equal(updated.tasks[0].deadline_at, '2026-12-11T22:00:00+08:00');
  const dlEv = updated.tasks[0].evidence.find(e => e.field === 'deadline_at');
  assert.equal(dlEv.origin, 'source_text');
  assert.equal(dlEv.quote, '2026-12-11 22:00');
  assert.ok(updated.sources.some(s => s.id === dlEv.source_id && s.text.includes(dlEv.quote)));
});
