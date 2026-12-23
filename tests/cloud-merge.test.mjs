import test from 'node:test';
import assert from 'node:assert/strict';
import { isBlankWorkspace, mergeWithBase, mergeWorkspaces, sameWorkspace, workspaceChanges } from '../cloud-merge.js';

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

// ---- 三方对照：base 是上次与云端一致时的样子 ----
const wish = (id, extra = {}) => ({ id, kind: 'homework', title: `虚构心愿 ${id}`, detail: '', status: 'open', linkId: null, createdAt: 1, ...extra });
const todo = (id, extra = {}) => ({ id, title: `虚构任务 ${id}`, status: 'active', deadline_at: null, earliest_start_at: null, source_id: null, evidence: [], ...extra });
const space = ({ tasks = [], events = [], routines = [], sources = [], wishes = [], slots = {}, wishOrder = wishes.map(w => w.id), ...rest } = {}) => ({
  snapshot: { schema_version: 3, revision: 1, reference_time: '2026-12-01T08:00:00+08:00', tasks, events, routines, sources }, xieyi: { version: 2, mode: 'gongbi', goals: [], notes: [], logs: [], wishes, wishOrder, slots, itemMeta: {} }, focus: {}, calibration: [], memory: {}, ...rest });
const ids = list => list.map(item => item.id).join('');

test('别处删掉的，这里跟着删；这里删掉的，不会被别处放回来；各自新加的都在', () => {
  const all = [...'abcdef'].map(id => wish(id));
  const base = space({ wishes: all });
  const local = space({ wishes: [...all.filter(w => w.id !== 'b'), wish('x')] });
  const server = space({ wishes: [...all.filter(w => !'cde'.includes(w.id)), wish('y')] });
  const merged = mergeWithBase(base, local, server);
  assert.deepEqual([...merged.xieyi.wishes.map(w => w.id)].sort(), ['a', 'f', 'x', 'y']);
  assert.deepEqual([...merged.xieyi.wishOrder].sort(), ['a', 'f', 'x', 'y']);
  assert.equal(mergeWorkspaces(local, server).xieyi.wishes.length, 8, '没有基线时只能取并集，删掉的会回来');
  const moved = workspaceChanges(local, merged);
  assert.deepEqual([ids(moved.added), ids(moved.removed), moved.changed.length], ['y', 'cde', 0]);
  assert.ok(sameWorkspace(mergeWithBase(server, merged, server), merged), '再合一次不变');
});

test('别处勾掉、改期，没动过的页面照着变；两边改了不同的地方，都留下', () => {
  const base = space({ tasks: [todo('a'), todo('b', { deadline_at: '2027-01-01T20:00:00+08:00' })], slots: { a: 'chen' } });
  const local = space({ tasks: [todo('a'), todo('b', { title: '本机改的名字', deadline_at: '2027-01-01T20:00:00+08:00' })], slots: { a: 'chen', b: 'wu' } });
  const server = space({ tasks: [todo('a', { status: 'completed', created_at: '2026-12-01T00:00:00+08:00' }), todo('b', { deadline_at: '2027-01-02T20:00:00+08:00' })], slots: { a: 'mu' } });
  const { snapshot, xieyi } = mergeWithBase(base, local, server);
  assert.equal(snapshot.tasks[0].status, 'completed');
  assert.deepEqual([snapshot.tasks[1].title, snapshot.tasks[1].deadline_at], ['本机改的名字', '2027-01-02T20:00:00+08:00']);
  assert.deepEqual(xieyi.slots, { a: 'mu', b: 'wu' });
});

test('一边删、另一边改：留下改过的；同一字段都改过：以本机为准', () => {
  const base = space({ tasks: [todo('a'), todo('b'), todo('c')] });
  const local = space({ tasks: [todo('b', { title: '本机改' }), todo('c', { title: '本机名' })] });
  const server = space({ tasks: [todo('a', { title: '云端改' }), todo('c', { title: '云端名' })] });
  assert.deepEqual(mergeWithBase(base, local, server).snapshot.tasks.map(t => t.title).sort(), ['云端改', '本机名', '本机改'].sort());
});

test('考试时间成对取舍，不会拼出结束早于开始；截止被提前到开始之前时，开始时间让路', () => {
  const at = (day, hour) => `2027-01-${day}T${hour}:00:00+08:00`;
  const proof = (field, origin) => ({ field, origin, source_id: null, quote: '虚构' });
  const exam = (start, end, origin = 'inferred') => ({ id: 'e', title: '虚构考试', status: 'active', start_at: start, end_at: end, location: null, evidence: [proof('start_at', origin), proof('end_at', 'inferred')] });
  const merged = mergeWithBase(space({ events: [exam(at('05', '09'), at('05', '11'))] }), space({ events: [exam(at('05', '10'), at('05', '11'), 'user_input')] }), space({ events: [exam(at('04', '08'), at('04', '09'))] }));
  assert.deepEqual([merged.snapshot.events[0].start_at, merged.snapshot.events[0].end_at], [at('05', '10'), at('05', '11')]);
  assert.equal(merged.snapshot.events[0].evidence.find(e => e.field === 'start_at').origin, 'user_input');
  const task = (start, end) => todo('t', { earliest_start_at: start, deadline_at: end });
  const pulled = mergeWithBase(space({ tasks: [task(null, at('09', '20'))] }), space({ tasks: [task(at('08', '09'), at('09', '20'))] }), space({ tasks: [task(null, at('07', '20'))] }));
  assert.deepEqual([pulled.snapshot.tasks[0].deadline_at, pulled.snapshot.tasks[0].earliest_start_at], [at('07', '20'), null]);
});

test('停课日两边都补：学校停的、自己标的都在；撤掉的不再回来', () => {
  const course = skip => ({ id: 'r', title: '虚构课程', weekdays: [3], start: '08:00', end: '09:50', skip_dates: skip });
  const merged = mergeWithBase(space({ routines: [course(['2026-12-02', '2026-12-09'])] }), space({ routines: [course(['2026-12-09', '2026-12-16'])] }), space({ routines: [course(['2026-12-02', '2026-12-09', '2026-12-30'])] }));
  assert.deepEqual(merged.snapshot.routines[0].skip_dates, ['2026-12-09', '2026-12-16', '2026-12-30']);
});

test('浏览器丢了整节数据不当成删光；还被引用的来源不会没了；云端的空壳不清掉本机的设置', () => {
  const three = [...'abc'].map(id => todo(id));
  assert.equal(mergeWithBase(space({ tasks: three }), space({ wishes: [wish('w')] }), space({ tasks: three })).snapshot.tasks.length, 3);
  const source = { id: 's', kind: 'notice', text: '虚构来源' };
  const kept = mergeWithBase(space({ tasks: [todo('a', { source_id: 's' })], sources: [source] }), space(), space({ tasks: [todo('a', { source_id: 's', title: '改过' })], sources: [source] })).snapshot;
  assert.deepEqual([kept.tasks.length, kept.sources.length], [1, 1]);
  const focus = { windows: [{ id: 'w1', weekdays: [1], start: '19:00', end: '21:00' }], lowWindows: [], states: [], marks: {} };
  assert.deepEqual(mergeWithBase(space({ focus }), space({ focus }), space()).focus, focus);
});

test('后端补的时间戳、空字段、各台设备停在哪一页，都不算改动', () => {
  const one = space({ tasks: [todo('a')] });
  const two = structuredClone(one);
  two.snapshot.tasks[0].first_seen_at = '2026-12-01T00:00:00+08:00'; delete two.snapshot.tasks[0].deadline_at;
  two.snapshot.revision = 9; two.xieyi.mode = 'woyou'; two.focus = null;
  assert.ok(sameWorkspace(one, two));
  two.xieyi.slots = { a: 'chen' };
  assert.equal(sameWorkspace(one, two), false);
});
