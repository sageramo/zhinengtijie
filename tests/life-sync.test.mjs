import test from 'node:test';
import assert from 'node:assert/strict';
import { dropRecord, emptyLife, putRecord, recordsOf } from '../life-core.js';
import { blindId, createLifeSync, deriveKeys, newSalt, openRecord, passphraseProblem, sealRecord } from '../life-sync.js';

const FAST = 1000; // 测试里少跑几轮；真正的轮数下限由服务器把关
const memory = () => { const map = new Map(); return { getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, value), removeItem: key => map.delete(key) }; };
const shelf = () => { const map = new Map(); return { get: async key => map.get(key), set: async (key, value) => map.set(key, value), drop: async key => map.delete(key) }; };
/** 与后端 life_vault.py 同一套规则的内存服务器，看得到的只有它收到的东西。 */
function server() {
  let vault = null; let seq = 0; let rows = new Map(); let n = 0; const seen = []; let page = 1000;
  const fail = code => Object.assign(new Error(code), { code });
  return {
    seen, rows: () => rows, page: size => { page = size; },
    request: async (path, body) => {
      if (body) seen.push(JSON.stringify(body));
      if (path.endsWith('/vault')) {
        if (!body) return vault ? { exists: true, ...vault, seq } : { exists: false };
        if (body.action === 'delete') { vault = null; rows = new Map(); return { exists: false }; }
        if (body.action === 'create' && vault) throw fail('vault_exists');
        rows = new Map(); seq = 0; vault = { epoch: `epoch-${n += 1}`, salt: body.salt, iterations: body.iterations, check: body.check };
        return { exists: true, ...vault, seq };
      }
      if (!vault) throw fail('vault_missing');
      if (body.epoch !== vault.epoch) throw fail('vault_changed');
      for (const record of body.records) { seq += 1; const held = rows.get(record.id); if (!held || record.hlc > held.hlc) rows.set(record.id, { ...record, seq }); }
      const list = [...rows.values()].filter(row => row.seq > body.since).sort((a, b) => a.seq - b.seq); const more = list.length > page; const out = list.slice(0, page);
      return { epoch: vault.epoch, seq: more ? out.at(-1).seq : seq, more, records: out.map(({ seq: _, ...row }) => row) };
    },
  };
}
function device(api, name) {
  let life = emptyLife(name);
  const sync = createLifeSync({ request: api.request, getLife: () => life, setLife: next => { life = next; }, storage: memory(), scope: 'user:1', shelf: shelf(), iterations: FAST });
  return { sync, get life() { return life; }, put(entry, now) { [life] = putRecord(life, entry, now); return Object.values(life.records).at(-1); }, drop(id, now) { life = dropRecord(life, id, now); } };
}
const T = Date.parse('2026-12-22T12:00:00+08:00');

test('a sealed record opens only with the same passphrase, id and clock', async () => {
  const salt = newSalt(); const keys = await deriveKeys('冬至大如年吃饺子', salt, FAST); const other = await deriveKeys('冬至大如年吃饺子。', salt, FAST);
  const [, record] = putRecord(emptyLife('a'), { kind: 'mood', data: { score: 2, word: '难过' } }, T);
  const sealed = await sealRecord(keys, record);
  assert.deepEqual(await openRecord(keys, sealed), record);
  await assert.rejects(openRecord(other, sealed));
  await assert.rejects(openRecord(keys, { ...sealed, hlc: `${sealed.hlc.slice(0, -1)}b` }));
  await assert.rejects(openRecord(keys, { ...sealed, id: await blindId(keys, 'lr-other') }));
  assert.match(sealed.id, /^[\w-]{32}$/);
  assert.ok(!JSON.stringify(sealed).includes(record.id));
});

test('short and long records have the same ciphertext length', async () => {
  const keys = await deriveKeys('冬至大如年吃饺子', newSalt(), FAST);
  const size = async data => (await sealRecord(keys, putRecord(emptyLife('a'), { kind: 'expense', data }, T)[1])).ct.length;
  assert.equal(await size({ amount: 5 }), await size({ amount: 8888.88, category: '餐饮', note: '和室友吃火锅' }));
});

test('two devices converge, deletions included, and the server never sees plain text', async () => {
  const api = server(); const phone = device(api, 'phone'); const laptop = device(api, 'laptop');
  phone.put({ kind: 'expense', data: { amount: 23, category: '餐饮', note: '食堂' } }, T);
  const doomed = phone.put({ kind: 'diary', data: { line: '今天有点想家' } }, T + 1);
  assert.equal((await phone.sync.look()).state, 'off');
  await phone.sync.create('冬至大如年吃饺子');
  laptop.put({ kind: 'mood', data: { score: 4 } }, T + 5);
  assert.equal((await laptop.sync.look()).state, 'locked');
  await assert.rejects(laptop.sync.unlock('冬至大如年'), /口令不对/);
  await laptop.sync.unlock('冬至大如年吃饺子');
  phone.drop(doomed.id, T + 10);
  await phone.sync.sync(); await laptop.sync.sync(); await phone.sync.sync();
  assert.deepEqual(laptop.life.records, phone.life.records);
  assert.equal(recordsOf(laptop.life, 'diary').length, 0);
  assert.equal(recordsOf(phone.life, 'mood').length, 1);
  assert.equal(phone.sync.status().waiting, 0);
  for (const word of ['食堂', '想家', '23', 'expense', 'diary', '"del"', doomed.id, '冬至']) assert.ok(!api.seen.some(line => line.includes(word === '23' ? ':23' : word)), word);
});

test('sync pages through long histories and is idempotent', async () => {
  const api = server(); api.page(7); const a = device(api, 'a'); const b = device(api, 'b');
  for (let i = 0; i < 30; i += 1) a.put({ kind: 'expense', data: { amount: i + 1 } }, T + i);
  await a.sync.look(); await a.sync.create('一句很长的口令啊'); await b.sync.look(); await b.sync.unlock('一句很长的口令啊');
  assert.deepEqual(b.life.records, a.life.records);
  const before = api.seen.length; await b.sync.sync(); await b.sync.sync();
  assert.equal(JSON.parse(api.seen.at(-1)).records.length, 0); assert.equal(api.seen.length, before + 2);
});

test('a reset elsewhere locks this device without touching its data', async () => {
  const api = server(); const a = device(api, 'a'); const b = device(api, 'b');
  a.put({ kind: 'mood', data: { score: 5 } }, T); await a.sync.look(); await a.sync.create('第一方印的旧口令');
  await b.sync.look(); await b.sync.unlock('第一方印的旧口令'); await b.sync.reset('换一方新印的口令');
  a.put({ kind: 'mood', data: { score: 3 } }, T + 9);
  const after = await a.sync.sync();
  assert.equal(after.state, 'locked'); assert.equal(recordsOf(a.life, 'mood').length, 2);
  await a.sync.look(); await a.sync.unlock('换一方新印的口令'); await b.sync.sync();
  assert.deepEqual(b.life.records, a.life.records);
});

test('weak passphrases are refused before anything leaves the device', async () => {
  assert.ok(passphraseProblem('123')); assert.ok(passphraseProblem('aaaaaaaaaa')); assert.equal(passphraseProblem('山重水复疑无路'.concat('。')), '');
  const api = server(); const a = device(api, 'a'); await assert.rejects(a.sync.create('短')); assert.equal(api.seen.length, 0);
});
