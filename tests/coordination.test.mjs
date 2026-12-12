import test from 'node:test';
import assert from 'node:assert/strict';
import { createCalendarRefresh } from '../calendar-refresh.js';
import { createWorkspaceSync } from '../workspace-sync.js';

const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};

function calendar(calculate, ensureHealth = async () => {}) {
  const scope = { base: 'local', account: 'first', week: 1, revision: 0 };
  const output = [];
  const refresh = createCalendarRefresh({
    context: () => scope, ensureHealth, calculate, loading() {},
    success: value => output.push(value),
    failure: (_, result, stale) => output.push({ result, stale }),
  });
  return { refresh, scope, output };
}

test('clear removes last good calendar, even if a retry fails in the same week', async () => {
  let count = 0;
  const { refresh, output } = calendar(async () => {
    if (count++) throw new Error('offline');
    return 'old';
  });
  await refresh.run();
  refresh.reset();
  await refresh.run();
  assert.deepEqual(output, ['old', { result: null, stale: null }]);
});

test('late health check cannot submit a request under a different session', async () => {
  const pending = deferred();
  let sent = false;
  const { refresh, scope } = calendar(() => { sent = true; }, () => pending.promise);
  const job = refresh.run();
  scope.account = 'other';
  pending.resolve();
  await job;
  assert.equal(sent, false);
});

test('same-week fallback marks edits, never reuses another week or service', async () => {
  let count = 0;
  const { refresh, scope, output } = calendar(async () => {
    if (count++) throw new Error('offline');
    return 'first';
  });
  await refresh.run();
  scope.revision++;
  await refresh.run();
  assert.equal(output[1].result, 'first');
  assert.equal(output[1].stale.behind, true);
  scope.week++;
  await refresh.run();
  scope.week--;
  scope.base = 'other';
  await refresh.run();
  assert.deepEqual(output.slice(2), Array(2).fill({result:null, stale:null}));
});

test('an older calendar error does not replace a newer success', async () => {
  const pending = deferred();
  let count = 0;
  const {refresh, output} = calendar(() => count++ ? 'new' : pending.promise);
  const job = refresh.run();
  await Promise.resolve();
  await refresh.run();
  pending.reject(new Error('offline'));
  await job;
  assert.deepEqual(output, ['new']);
});

function writer(request) {
  const state = { token: 'a', base: 'local', revision: 0, title: 'one', failures: [], merged: [] };
  const queue = createWorkspaceSync({
    session: () => state, request,
    payload: () => ({base_revision:state.revision, title:state.title}),
    saved: response => { state.revision = response.revision; },
    failed: err => state.failures.push(err.status),
    merge: server => { state.merged.push(server.revision); state.revision = server.revision; },
  });
  return {queue, state};
}

test('simultaneous writes serialize and use the latest revision and local edit', async () => {
  const pending = deferred();
  const sent = [];
  const {queue,state} = writer((_, body) => {
    sent.push(body);
    return sent.length === 1 ? pending.promise : {revision:2};
  });
  const a = queue.sync();
  await Promise.resolve();
  const b = queue.sync();
  state.title = 'two';
  await Promise.resolve();
  assert.equal(sent.length,1);
  pending.resolve({revision:1});
  await Promise.all([a,b]);
  assert.deepEqual(sent[1],{base_revision:1,title:'two',merge_strategy:'strict'});
  assert.equal(state.revision,2);
});

test('a conflict retries once with an updated base and never forces overwrite', async () => {
  const bases = [];
  const {queue,state} = writer(async (_,body) => {
    assert.equal(body.merge_strategy,'strict');
    bases.push(body.base_revision);
    throw {status:409,serverWorkspace:{revision:4}};
  });
  await queue.sync();
  assert.deepEqual(bases,[0,4]);
  assert.deepEqual(state.failures,[409]);
});

test('reset invalidates queued writes, stale 401s, and delayed success', async () => {
  for (const ok of [true,false]) {
    const pending = deferred();
    let calls = 0;
    const {queue,state} = writer(() => { calls++; return pending.promise; });
    const a = queue.sync(), b = queue.sync();
    await Promise.resolve();
    queue.reset();
    if (ok) pending.resolve({revision:5}); else pending.reject({status:401});
    await Promise.all([a,b]);
    assert.equal(calls,1);
    assert.equal(state.revision,0);
    assert.deepEqual(state.failures,[]);
  }
});

test('a delayed conflict lookup cannot merge into a new account', async () => {
  const pending = deferred();
  const {queue,state} = writer(async (_,body) => {
    if (body) throw {status:409};
    return pending.promise;
  });
  const a = queue.sync();
  await Promise.resolve();
  await Promise.resolve();
  state.token = 'other';
  pending.resolve({revision:4});
  await a;
  assert.deepEqual(state.merged,[]);
});

import { extractNotice } from '../notice-extraction.js';
const input = {
  text:'明天下午三点到四点在图书馆开摄影社例会。明晚八点前提交摄影作业。',
  mode:'rules', referenceDate:'2026-12-12', progress(){}, base:'local',
};
test('legacy split stops before the second sentence on workspace replacement', async () => {
  let calls = 0;
  const result = await extractNotice({...input, capabilities:[], current:()=>false,
    request:async (_, body)=>{ calls++; assert.notEqual(body.text,input.text); return {}; }});
  assert.equal(result,null);
  assert.equal(calls,1);
});

test('native extraction keeps unrecognized fragments and pending dates', async () => {
  const result = await extractNotice({...input,capabilities:['multi_clause_personal_v1'],current:()=>true,
    request:async (_, body)=>{
      assert.equal(body.text,input.text);
      return {events:[],tasks:[],unrecognized:['时间另议'],pending_confirmations:[{kind:'missing_reference_date'}]};
    }});
  assert.deepEqual(result.unrecognized,['时间另议']);
  assert.equal(result.pending_confirmations.length,1);
});
