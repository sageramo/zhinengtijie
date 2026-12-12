// 第一阶段稳定性修复（2026-12-12）· P1 研墨多事项输入与错误反馈。Codex 实测用例原样入测。
import test from 'node:test';
import assert from 'node:assert/strict';
import { inputKind, referenceFor, splitSpoken, friendlyWarning, friendlyError, needsReferenceDate, mergeExtractions, cleanImportedTitle, beijingToday } from '../ink-input.js';

const SAID = '明天下午三点到四点在图书馆开摄影社例会。明晚八点前提交摄影作业。';
const NOW = Date.parse('2026-12-12T10:00:00+08:00');

test('spoken input is dated from today; a forwarded notice is not guessed', () => {
  assert.equal(inputKind(SAID), 'spoken');
  assert.deepEqual(referenceFor(SAID, null, NOW), { date: '2026-12-12', basis: 'today' });
  const notice = '【通知】各位同学：明天下午三点在学活204召开摄影社例会，请准时参加。';
  assert.equal(inputKind(notice), 'notice');
  assert.deepEqual(referenceFor(notice, null, NOW), { date: null, basis: 'none' });
  assert.deepEqual(referenceFor(notice, '2026-12-01', NOW), { date: '2026-12-01', basis: 'chosen' });
  assert.equal(beijingToday(Date.parse('2026-12-12T23:30:00+08:00')), '2026-12-12', '北京时间深夜仍是当天');
});

test('two spoken sentences are extracted one by one; a notice stays whole', () => {
  assert.deepEqual(splitSpoken(SAID), ['明天下午三点到四点在图书馆开摄影社例会。', '明晚八点前提交摄影作业。']);
  assert.deepEqual(splitSpoken('明晚八点前提交摄影作业'), ['明晚八点前提交摄影作业']);
  const notice = '【通知】明天开会。后天交表。';
  assert.deepEqual(splitSpoken(notice), [notice]);
});

test('merged extraction keeps both items under one source and keeps what was not recognized', () => {
  const src = id => ({ id, kind: 'pasted_notice', text: 'x', published_at: null });
  const ev = { id: 'e1', title: '图书馆开摄影社例会', start_at: '2026-12-13T15:00:00+08:00', end_at: '2026-12-13T16:00:00+08:00', source_id: 's1', evidence: [{ field: 'title', source_id: 's1', quote: '明天下午三点到四点在图书馆开摄影社例会' }] };
  const task = { id: 't1', title: '提交摄影作业', deadline_at: '2026-12-13T20:00:00+08:00', source_id: 's2', evidence: [{ field: 'title', source_id: 's2', quote: '明晚八点前提交摄影作业' }] };
  const merged = mergeExtractions(SAID + '顺便想想周末干嘛。', [
    { part: '明天下午三点到四点在图书馆开摄影社例会。', result: { source: src('s1'), events: [ev], tasks: [], warnings: [] } },
    { part: '明晚八点前提交摄影作业。', result: { source: src('s2'), events: [], tasks: [task], warnings: [] } },
    { part: '顺便想想周末干嘛。', result: { source: src('s3'), events: [], tasks: [], warnings: [] } },
  ]);
  assert.equal(merged.events.length + merged.tasks.length, 2, '两件事都在，不再只剩一条');
  assert.equal(merged.source.id, 's1');
  assert.ok([...merged.events, ...merged.tasks].every(item => item.source_id === 's1' && item.evidence.every(e => e.source_id === 's1')));
  assert.ok(merged.tasks[0].evidence.every(e => merged.source.text.includes(e.quote)), '引文仍是原话的子串');
  assert.deepEqual(merged.unrecognized, ['顺便想想周末干嘛。']);
});

test('backend wording never reaches the page with field names', () => {
  const raw = '未采纳时间「明天」：相对日期缺少 reference_date；需指定原通知发布日或用户确认的参照日';
  assert.ok(needsReferenceDate([raw]));
  const friendly = friendlyWarning(raw);
  assert.doesNotMatch(friendly, /reference_date|additionalProperties/);
  assert.match(friendly, /明天/);
  assert.equal(friendlyWarning('相对日期基于用户指定参照日 2026-12-12，请核对是否为原通知语境。'), '');
  assert.doesNotMatch(friendlyWarning("Additional properties are not allowed ('created_at' was unexpected)"), /created_at|Additional/);
  for (const message of ['reference_date must be a date', "data must NOT have additionalProperties", 'Unexpected token < in JSON at position 0']) {
    assert.doesNotMatch(friendlyError(new Error(message)), /reference_date|additionalProperties|JSON|token/);
  }
  assert.equal(friendlyError(new Error('连接超时，请稍后重试；当前清单仍保留。')), '连接超时，请稍后重试；当前清单仍保留。', '已经是人话的照旧');
});

test('a title broken by a split relative date is cleaned on import; normal titles are untouched', () => {
  assert.equal(cleanImportedTitle('明提交摄影作业'), '提交摄影作业');
  assert.equal(cleanImportedTitle('今交实验报告'), '交实验报告');
  assert.equal(cleanImportedTitle('明天的讲座'), '明天的讲座');
  assert.equal(cleanImportedTitle('明德楼值班'), '明德楼值班', '「明德楼」是地名，不是残留');
  assert.equal(cleanImportedTitle('今晨跑步'), '今晨跑步');
});

test('timestamps reach only a backend that declared task_created_at_v1; an older one never sees the fields', async () => {
  const { snapshotForService, userEditedFields } = await import('../item-meta.js');
  const snapshot = { tasks: [{ id: 't1', title: 'a' }, { id: 't2', title: 'b', created_at: '2026-12-12T10:00:00+08:00' }], events: [{ id: 'e1', title: 'c' }] };
  const meta = { t1: { first_seen_at: '2026-12-01T08:00:00+08:00', title_edited_at: '2026-12-02T08:00:00+08:00' }, e1: { created_at: '2026-12-11T08:00:00+08:00' } };
  const newer = snapshotForService(snapshot, meta, true);
  assert.equal(newer.tasks[0].first_seen_at, '2026-12-01T08:00:00+08:00');
  assert.equal(newer.tasks[0].created_at, undefined, '不伪造创建时间');
  assert.equal(newer.tasks[1].created_at, '2026-12-12T10:00:00+08:00');
  assert.equal(newer.events[0].created_at, '2026-12-11T08:00:00+08:00');
  const older = snapshotForService(snapshot, meta, false);
  assert.ok([...older.tasks, ...older.events].every(item => !('created_at' in item) && !('first_seen_at' in item)), '旧后端 additionalProperties: false');
  assert.deepEqual(userEditedFields(meta), { t1: ['title'] });
});
