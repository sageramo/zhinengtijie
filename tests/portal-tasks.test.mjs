import assert from 'node:assert/strict';
import test from 'node:test';
import { dedupePortalImport, parsePortalTasksText } from '../portal-tasks.js';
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

test('parsePortalTasksText parses 3-line stacked i.cuc.edu.cn portal list matching user screenshot', () => {
  const res = parsePortalTasksText(SCREENSHOT_STACKED);
  assert.ok(res);
  assert.equal(res.tasks.length, 5);
  assert.equal(res.tasks[0].title, '复变函数 · 第一次作业');
  assert.equal(res.tasks[0].deadline_at, '2026-12-10T15:59:00+08:00');
  assert.equal(res.tasks[3].title, 'C++基础与AI辅助编程 · vibe coding综合项目实验');
  assert.equal(res.tasks[3].deadline_at, '2026-12-20T15:59:00+08:00');
  assert.equal(res.tasks[4].title, 'C++基础与AI辅助编程 · ch16');
  assert.equal(res.tasks[4].deadline_at, '2026-12-07T15:59:00+08:00');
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

test('parsePortalTasksText ignores regular prose notices so normal extraction runs untouched', () => {
  assert.equal(parsePortalTasksText('今天下午三点在42教开组会，本周五23:59前提交实验报告。'), null);
  assert.equal(parsePortalTasksText('关于开展2026年校园科技节的通知：请于2026-12-10 15:59前扫码报名。'), null);
  assert.equal(parsePortalTasksText('提醒我明天背50个单词，30分钟'), null);
});

test('dedupePortalImport filters already-existing active tasks cleanly', () => {
  const first = parsePortalTasksText('第一次作业\t复变函数\t2026-12-10 15:59\nch16\tC++\t2026-12-07 15:59');
  const existing = {
    tasks: [
      { id: 'prev-1', title: '复变函数 · 第一次作业', deadline_at: '2026-12-10T15:59:00+08:00', status: 'active' },
    ],
  };
  const { imported, addedCount, skippedCount } = dedupePortalImport(existing, first);
  assert.equal(addedCount, 1);
  assert.equal(skippedCount, 1);
  assert.equal(imported.tasks[0].title, 'C++ · ch16');
});
