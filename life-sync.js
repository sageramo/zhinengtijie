/**
 * 六司的端到端加密同步（v4）。
 *
 * 睡眠、心情、花销比通知私密得多，所以服务器只存它看不懂的东西：
 *   口令「印信」 —PBKDF2-SHA256（60 万轮）→ 一把加密钥 + 一把编号钥，口令和钥匙都不离开这台设备；
 *   每条记录单独 AES-GCM 加密，长度先补齐到 256 字节的整数倍，编号用 HMAC 盲化，删除也藏在密文里；
 *   服务器只见 {盲化编号, 逻辑时钟, 随机数, 密文}，它能做的只有“同一编号留时钟大的那条”。
 * 合并在两头都是同一条规则（LWW），所以断网、乱序、重复上传都没有关系。
 *
 * 代价也要说清：口令丢了，云端那份谁也打不开，包括我们；本机的数据不受影响，可以换一方新印重来。
 */
import { absorb, cleanRecord, isHlc } from './life-core.js';

export const ITERATIONS = 600000;
const CHECK_TEXT = 'sixu-seal-v1';
const BLOCK = 256;
const BATCH = 200;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
export const toB64 = bytes => { let text = ''; for (const byte of new Uint8Array(bytes)) text += String.fromCharCode(byte); return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
export const fromB64 = text => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));
const subtle = () => { const api = globalThis.crypto?.subtle; if (!api) throw new Error('这个浏览器不支持加密（需要 https 或 localhost）'); return api; };

export function passphraseProblem(value) {
  const text = String(value || '').normalize('NFKC').trim();
  if ([...text].length < 8) return '口令至少 8 个字，越长越好，一句话最容易记。';
  if (new Set(text).size < 4) return '这个口令太单调了，换一句话试试。';
  return '';
}
/** 口令 → 两把不可导出的钥匙。 */
export async function deriveKeys(passphrase, salt, iterations = ITERATIONS) {
  const api = subtle();
  const base = await api.importKey('raw', encoder.encode(String(passphrase).normalize('NFKC').trim()), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await api.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromB64(salt), iterations }, base, 512));
  const [seal, name] = await Promise.all([
    api.importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']),
    api.importKey('raw', bits.slice(32), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']),
  ]);
  bits.fill(0);
  return { seal, name };
}
export const newSalt = () => toB64(crypto.getRandomValues(new Uint8Array(24)));
export const blindId = async (keys, id) => toB64(await subtle().sign('HMAC', keys.name, encoder.encode(id))).slice(0, 32);

const pad = bytes => { const size = Math.ceil((bytes.length + 4) / BLOCK) * BLOCK; const out = new Uint8Array(size); new DataView(out.buffer).setUint32(0, bytes.length); out.set(bytes, 4); return out; };
const unpad = bytes => { const size = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0); if (size > bytes.length - 4) throw new Error('密文损坏'); return bytes.subarray(4, 4 + size); };
/** 编号与时钟作为附加数据一起认证：服务器把密文张冠李戴、或改了时钟，都解不开。 */
export async function sealRecord(keys, record) {
  const id = await blindId(keys, record.id);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(`${id}|${record.hlc}`) }, keys.seal, pad(encoder.encode(JSON.stringify(record))));
  return { id, hlc: record.hlc, iv: toB64(iv), ct: toB64(ct) };
}
export async function openRecord(keys, sealed) {
  const plain = await subtle().decrypt({ name: 'AES-GCM', iv: fromB64(sealed.iv), additionalData: encoder.encode(`${sealed.id}|${sealed.hlc}`) }, keys.seal, fromB64(sealed.ct));
  const record = cleanRecord(JSON.parse(decoder.decode(unpad(new Uint8Array(plain)))));
  if (!record || record.hlc !== sealed.hlc || await blindId(keys, record.id) !== sealed.id) throw new Error('密文与编号对不上');
  return record;
}
async function makeCheck(keys) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return { iv: toB64(iv), ct: toB64(await subtle().encrypt({ name: 'AES-GCM', iv }, keys.seal, encoder.encode(CHECK_TEXT))) };
}
async function passes(keys, check) {
  try { return decoder.decode(await subtle().decrypt({ name: 'AES-GCM', iv: fromB64(check.iv) }, keys.seal, fromB64(check.ct))) === CHECK_TEXT; } catch { return false; }
}

/** 钥匙放在 IndexedDB 里，以“不可导出”的形式保存：页面能用它，但读不出它的内容。 */
export function createKeyShelf(factory = globalThis.indexedDB) {
  const run = (mode, act) => new Promise((resolve, reject) => {
    if (!factory) { reject(new Error('没有本机数据库')); return; }
    const open = factory.open('sixu-seal', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('keys');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result; const tx = db.transaction('keys', mode); const request = act(tx.objectStore('keys'));
      tx.oncomplete = () => { db.close(); resolve(request?.result); }; tx.onerror = () => { db.close(); reject(tx.error); };
    };
  });
  return { get: scope => run('readonly', store => store.get(scope)), set: (scope, value) => run('readwrite', store => store.put(value, scope)), drop: scope => run('readwrite', store => store.delete(scope)) };
}

const sameError = (error, code) => error?.code === code || error?.data?.code === code || String(error?.message || '').includes(code);
/**
 * 同步器。request(path, body?) 负责带上登录信息；getLife / setLife 读写本机的那份。
 * 状态：off（没登录或没开）→ locked（云端有印，这台设备还没输口令）→ open（在同步）。
 */
export function createLifeSync({ request, getLife, setLife, storage, scope, shelf = createKeyShelf(), iterations = ITERATIONS }) {
  const key = `sixu.life.sync.v1:${scope}`;
  let keys = null; let vault = null; let state = 'off'; let running = null; let again = false; let lastError = ''; let lastAt = 0;
  // known：服务器上已有的版本（编号 → 时钟），只有比它新的才需要上传
  let mark = { epoch: '', seq: 0, known: {} };
  try { const held = JSON.parse(storage.getItem(key) || 'null'); if (held?.epoch && held.known) mark = held; } catch { /* 坏了就从头对一遍，多传几条而已 */ }
  const keep = () => { try { storage.setItem(key, JSON.stringify(mark)); } catch { /* 存不下就下次多传一些 */ } };
  const restart = epoch => { mark = { epoch, seq: 0, known: {} }; keep(); };
  const status = () => ({ state, vault, error: lastError, at: lastAt, waiting: state === 'open' ? pending().length : 0 });
  const pending = () => Object.values(getLife().records).filter(record => !(record.id in mark.known) || record.hlc > mark.known[record.id]);

  async function look() {
    vault = await request('/api/v3/life/vault');
    if (!vault.exists) { keys = null; state = 'off'; return status(); }
    if (keys && mark.epoch === vault.epoch) { state = 'open'; return status(); }
    const held = await shelf.get(scope).catch(() => null);
    if (held?.epoch === vault.epoch && held.keys) { keys = held.keys; if (mark.epoch !== vault.epoch) restart(vault.epoch); state = 'open'; } else { keys = null; state = 'locked'; }
    return status();
  }
  async function begin(passphrase, action) {
    const problem = passphraseProblem(passphrase); if (problem) throw new Error(problem);
    const salt = newSalt(); const made = await deriveKeys(passphrase, salt, iterations);
    vault = await request('/api/v3/life/vault', { action, salt, iterations, check: await makeCheck(made), ...(action === 'reset' ? { confirm: true } : {}) });
    keys = made; state = 'open'; restart(vault.epoch); await shelf.set(scope, { epoch: vault.epoch, keys }).catch(() => {});
    return sync();
  }
  async function unlock(passphrase) {
    if (!vault?.exists) await look();
    if (!vault?.exists) throw new Error('云端还没有印，请先设口令。');
    const made = await deriveKeys(passphrase, vault.salt, vault.iterations);
    if (!await passes(made, vault.check)) throw new Error('口令不对。大小写、空格和标点都要和当初一样。');
    keys = made; state = 'open'; if (mark.epoch !== vault.epoch) restart(vault.epoch);
    await shelf.set(scope, { epoch: vault.epoch, keys }).catch(() => {});
    return sync();
  }
  async function round() {
    let unreadable = 0;
    for (let turn = 0; turn < 400; turn += 1) {
      const batch = pending().slice(0, BATCH);
      const records = await Promise.all(batch.map(record => sealRecord(keys, record)));
      const back = await request('/api/v3/life/sync', { epoch: mark.epoch, since: mark.seq, records });
      for (const record of batch) mark.known[record.id] = record.hlc;
      const opened = [];
      for (const sealed of back.records || []) {
        if (!isHlc(sealed.hlc)) continue;
        try { opened.push(await openRecord(keys, sealed)); } catch { unreadable += 1; }
      }
      for (const record of opened) if (!(mark.known[record.id] > record.hlc)) mark.known[record.id] = record.hlc;
      const before = getLife(); const after = absorb(before, opened);
      if (after !== before) setLife(after);
      mark.seq = back.seq; keep();
      if (!back.more && !pending().length) break;
    }
    lastError = unreadable ? `有 ${unreadable} 条密文打不开，已跳过` : ''; lastAt = Date.now();
    return status();
  }
  /** 同一时刻只有一轮在跑；期间又有新记录，跑完接着再跑一轮。 */
  function sync() {
    if (state !== 'open' || !keys) return Promise.resolve(status());
    if (running) { again = true; return running; }
    running = round().catch(error => {
      if (sameError(error, 'vault_changed') || sameError(error, 'vault_missing')) { keys = null; state = sameError(error, 'vault_missing') ? 'off' : 'locked'; restart(''); shelf.drop(scope).catch(() => {}); lastError = '云端的印换过了，请重新输入口令。'; } else lastError = error?.message || '同步没有成功，稍后再试';
      return status();
    }).finally(() => { running = null; if (again) { again = false; sync(); } });
    return running;
  }
  return {
    status, look, sync, unlock,
    create: passphrase => begin(passphrase, 'create'),
    /** 忘了口令：清空云端密文，用本机这份重新来过。 */
    reset: passphrase => begin(passphrase, 'reset'),
    async remove() { await request('/api/v3/life/vault', { action: 'delete', confirm: true }); await shelf.drop(scope).catch(() => {}); keys = null; vault = { exists: false }; state = 'off'; restart(''); return status(); },
    /** 只让这台设备忘掉钥匙，云端不动。 */
    async forget() { await shelf.drop(scope).catch(() => {}); keys = null; state = vault?.exists ? 'locked' : 'off'; return status(); },
  };
}
