import test from 'node:test';
import assert from 'node:assert/strict';
import { isBlankWorkspace, mergeWorkspaces } from '../cloud-merge.js';

const snap = (tasks, extra = {}) => ({ schema_version: 2, revision: 3, timezone: 'Asia/Shanghai', reference_time: '2026-11-30T08:00:00+08:00', sources: [], tasks, availability: [], ...extra });

test('409 merge keeps everything: union by id, this device wins on the same id, the other device fills in the rest', () => {
  const local = {
    snapshot: snap([{ id: 'task-a', title: '本机改过的标题' }, { id: 'task-b', title: '只在本机' }], { revision: 5 }),
    xieyi: { goals: [{ id: 'g1', title: '本机目标' }], notes: [], logs: [{ id: 'l1', minutes: 30 }], slots: { 'task-a': 'chen' } },
  };
  const server = {
    revision: 9,
    snapshot: snap([{ id: 'task-a', title: '云端旧标题' }, { id: 'task-c', title: '另一台设备新建' }], { revision: 7 }),
    xieyi: { goals: [{ id: 'g2', title: '手机上立的目标' }], notes: [{ id: 'n1', title: '手机手札' }], logs: [{ id: 'l1', minutes: 30 }], slots: { 'task-c': 'bu', 'task-a': 'mu' } },
  };
  const merged = mergeWorkspaces(local, server);
  assert.deepEqual(merged.snapshot.tasks.map(t => t.id), ['task-a', 'task-b', 'task-c']);
  assert.equal(merged.snapshot.tasks[0].title, '本机改过的标题');
  assert.equal(merged.snapshot.revision, 7);
  assert.deepEqual(merged.xieyi.goals.map(g => g.id), ['g1', 'g2']);
  assert.deepEqual(merged.xieyi.notes.map(n => n.id), ['n1']);
  assert.equal(merged.xieyi.logs.length, 1, 'same log id is not duplicated');
  assert.deepEqual(merged.xieyi.slots, { 'task-c': 'bu', 'task-a': 'chen' });
  assert.equal(merged.added, 3, 'task-c, g2, n1 came from the other device');
  assert.equal(local.snapshot.tasks.length, 2, 'inputs are not mutated');
});

test('nothing new on the server means nothing added', () => {
  const local = { snapshot: snap([{ id: 'task-a' }]), xieyi: { goals: [], notes: [], logs: [] } };
  assert.equal(mergeWorkspaces(local, { snapshot: snap([{ id: 'task-a' }]), xieyi: { goals: [] } }).added, 0);
  assert.equal(mergeWorkspaces(local, null).added, 0);
});

test('a cleared browser is a blank workspace; one task or one 手札 is not', () => {
  assert.equal(isBlankWorkspace(snap([]), { goals: [], notes: [], logs: [] }), true);
  assert.equal(isBlankWorkspace(null, null), true);
  assert.equal(isBlankWorkspace(snap([{ id: 'task-a' }]), null), false);
  assert.equal(isBlankWorkspace(snap([]), { notes: [{ id: 'n1' }] }), false);
  // 只在卧游里记了几条的新浏览器不是白纸：登录时要合并，不能被云端整份覆盖
  assert.equal(isBlankWorkspace(snap([]), { goals: [], notes: [], logs: [], wishes: [{ id: 'wish-1' }] }), false);
});

test('学校改了截止、考试、停课：没刷新的网页跟着云端走，用户自己改过的不动', () => {
  const S = 'src-campus-bridge';
  const from = (field, origin = 'inferred') => ({ field, origin, source_id: S, quote: '虚构' });
  const task = { id: 't1', title: '虚构作业', status: 'active', deadline_at: '2027-01-01T23:59:00+08:00', source_id: S, evidence: [from('deadline_at')] };
  const event = { id: 'e1', title: '考试 · 虚构课程', status: 'active', start_at: '2027-01-08T09:00:00+08:00', end_at: '2027-01-08T11:00:00+08:00', location: null, source_id: S, evidence: ['start_at', 'end_at', 'location'].map(f => from(f)) };
  const routine = { id: 'r1', title: '虚构课程', weekdays: [3], start: '08:00', end: '09:50', from: '2026-09-09', until: '2026-12-30', week_interval: 1, skip_dates: ['2026-10-14'], location: '虚构楼101', source_id: 'src-old-import' };
  const local = { snapshot: { tasks: [task], events: [event], routines: [routine] } };
  const server = { snapshot: {
    tasks: [{ ...task, deadline_at: '2027-01-03T23:59:00+08:00' }],
    events: [{ ...event, start_at: '2027-01-09T14:00:00+08:00', end_at: '2027-01-09T16:00:00+08:00', location: '虚构楼202' }],
    routines: [{ ...routine, source_id: S, skip_dates: ['2026-12-30'] }],
  } };
  const merged = mergeWorkspaces(local, server);
  assert.equal(merged.added, 3);
  assert.equal(merged.snapshot.tasks[0].deadline_at, '2027-01-03T23:59:00+08:00');
  assert.deepEqual([merged.snapshot.events[0].start_at, merged.snapshot.events[0].location], ['2027-01-09T14:00:00+08:00', '虚构楼202']);
  assert.deepEqual(merged.snapshot.routines[0].skip_dates, ['2026-10-14', '2026-12-30']);
  assert.equal(mergeWorkspaces(merged, server).added, 0);

  const mine = { snapshot: {
    tasks: [{ ...task, evidence: [from('deadline_at', 'user_input')] }],
    events: [{ ...event, evidence: [from('start_at', 'user_input'), from('end_at'), from('location')] }],
    routines: [{ ...routine, source_id: null }],
  } };
  const kept = mergeWorkspaces(mine, server).snapshot;
  assert.deepEqual([kept.tasks[0].deadline_at, kept.events[0].start_at, kept.events[0].end_at, kept.events[0].location, kept.routines[0].skip_dates],
    [task.deadline_at, event.start_at, event.end_at, '虚构楼202', ['2026-10-14']]);
});
