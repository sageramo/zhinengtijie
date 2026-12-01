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
