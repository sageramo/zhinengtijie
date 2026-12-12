import test from 'node:test';
import assert from 'node:assert/strict';
import { createServiceClient } from '../service-client.js';
import { stampUnseen, itemOrigin, snapshotForService } from '../item-meta.js';

const base = 'http://localhost:8765';
const ready = () => Response.json({ok:true, capabilities:['time_layers_v3','task_created_at_v1']});
const client = (fetch, extra={}) => createServiceClient({getBase:()=>base, getToken:()=>null, getMeta:()=>({}), tell(){}, connected(){}, fetch, ...extra});
const first = '2026-12-07T09:00:00+08:00';
test('首次观察沿用旧端时间，不伪造创建时间', () => {
  const task = {id:'a',first_seen_at:first};
  const meta = stampUnseen({}, {tasks:[task]}, {now:Date.parse('2026-12-10T09:00:00+08:00')});
  assert.deepEqual(itemOrigin(meta, {id:'a'}), {at:Date.parse(first), exact:false});
  assert.deepEqual(snapshotForService({tasks:[{id:'a'}]},meta,true).tasks[0],task);
});
test('能力探测决定出站字段，原快照不变', async () => {
  const bodies = [];
  const c = client(async (_,options) => options.body ? (bodies.push(JSON.parse(options.body)), Response.json({})) : ready());
  const body = {snapshot:{tasks:[{id:'t',created_at:first}],events:[]}};
  await c.request('/test',body,base);
  await c.ensureHealth(base);
  await c.request('/test',body,base);
  assert.equal(bodies[0].snapshot.tasks[0].created_at,undefined);
  assert.equal(bodies[1].snapshot.tasks[0].created_at,first);
  assert.equal(body.snapshot.tasks[0].created_at,first);
});
test('重置后迟到的健康检查不能恢复在线状态', async () => {
  let finish;
  const c = client(()=>new Promise(resolve=>{finish=resolve}),{connected:()=>assert.fail()});
  const wait = c.ensureHealth(base);
  c.resetHealth();
  finish(ready());
  await wait;
  assert.equal(c.online,false);
});
test('保留 409 冲突版本，诊断不记录收件标识和查询参数', async () => {
  const c = client(async ()=>Response.json({code:'workspace_conflict',server_workspace:{revision:9}}, {status:409}));
  for(let i=0;i<42;i++) await assert.rejects(c.request('/api/inbox/example-id?q=secret',undefined,base),
    {status:409,code:'workspace_conflict',serverWorkspace:{revision:9}});
  assert.equal(c.traces.length,40);
  assert.doesNotMatch(JSON.stringify(c.traces),/secret|example-id/);
});
test('口令重试耗尽时不再要求用户输入', async () => {
  let prompts = 0;
  const c = client(async ()=>Response.json({code:'access_code_invalid'},{status:403}),{askAccessCode:()=>String(++prompts)});
  await assert.rejects(c.modelRequest('/test',{},base),{status:403});
  assert.equal(prompts,2);
});
