/**
 * 草堂笔记的浏览器本地 IndexedDB 存储（第三阶段）：
 * - 按 scope（guest / user:<id>）严格分区分隔，绝不写入 xieyi.notes 或 localStorage。
 * - 在单个 readwrite 事务内原子完成版本读取、墓碑防复活检查与落盘，且仅在事务 complete 后返回成功。
 */
import { beijingIso, normalizeNote } from './notebook-core.js';

export const NOTEBOOK_DB_NAME = 'sixu-notebook-v1';
export const NOTEBOOK_DB_VERSION = 1;
const STORE_NOTES = 'notes';
const STORE_TOMBSTONES = 'tombstones';
const INDEX_SCOPE = 'by_scope';

export class NotebookStoreError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'NotebookStoreError';
    this.code = code;
    this.details = details;
  }
}

function makeStorageKey(scope, id) {
  return `${scope}\u0000${id}`;
}

function stripInternalRecord(record) {
  if (!record || typeof record !== 'object') return null;
  const { storageKey: _k, scope: _s, ...rest } = record;
  return normalizeNote(rest);
}

function sortNotesDesc(notes) {
  return notes.sort((a, b) => {
    const timeCmp = String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
    return timeCmp !== 0 ? timeCmp : String(a.id || '').localeCompare(String(b.id || ''));
  });
}

function mapWriteFailure(err, fallback = '浏览器未完成保存写入，原有笔记已保留，请先导出或复制草稿。') {
  if (err instanceof NotebookStoreError) return err;
  const name = err?.name || '';
  if (name === 'QuotaExceededError') {
    return new NotebookStoreError('STORAGE_WRITE_FAILED', '浏览器本地存储空间已满，原有笔记保持不变，请先导出或复制草稿。', { cause: name });
  }
  return new NotebookStoreError('STORAGE_WRITE_FAILED', fallback, { cause: name || String(err || '') });
}

export function createNotebookStore({ scope, indexedDB = globalThis.indexedDB, dbName = NOTEBOOK_DB_NAME } = {}) {
  if (typeof scope !== 'string' || !scope.trim() || scope.length > 120) {
    throw new NotebookStoreError('INVALID_SCOPE', '笔记存储分区 scope 必须是非空字符串。');
  }
  const boundScope = scope.trim();
  let dbPromise = null;
  let closed = false;

  function assertOpen() {
    if (closed) {
      throw new NotebookStoreError('STORE_CLOSED', '账号已切换或当前存储实例已关闭，请切换到当前账号后再试。');
    }
    if (!indexedDB || typeof indexedDB.open !== 'function') {
      throw new NotebookStoreError('IDB_UNAVAILABLE', '当前浏览器环境不支持 IndexedDB，无法持久保存笔记，请复制或导出当前草稿。');
    }
  }

  function openDb() {
    assertOpen();
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      let openReq;
      try {
        openReq = indexedDB.open(dbName, NOTEBOOK_DB_VERSION);
      } catch (err) {
        dbPromise = null;
        reject(new NotebookStoreError('IDB_UNAVAILABLE', '无法打开浏览器本地笔记库，请复制或导出当前草稿。', { cause: String(err || '') }));
        return;
      }
      openReq.onupgradeneeded = () => {
        const db = openReq.result;
        if (!db.objectStoreNames.contains(STORE_NOTES)) {
          const noteStore = db.createObjectStore(STORE_NOTES, { keyPath: 'storageKey' });
          noteStore.createIndex(INDEX_SCOPE, 'scope', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_TOMBSTONES)) {
          const tombStore = db.createObjectStore(STORE_TOMBSTONES, { keyPath: 'storageKey' });
          tombStore.createIndex(INDEX_SCOPE, 'scope', { unique: false });
        }
      };
      openReq.onblocked = () => {
        dbPromise = null;
        reject(new NotebookStoreError('IDB_BLOCKED', '本地笔记库升级被其他标签页占用，请关闭闲置标签页后重试。'));
      };
      openReq.onerror = () => {
        dbPromise = null;
        reject(new NotebookStoreError('IDB_UNAVAILABLE', '打开本地笔记库失败，请复制或导出当前草稿。', { cause: openReq.error?.name || '' }));
      };
      openReq.onsuccess = () => {
        const db = openReq.result;
        if (closed) {
          try { db.close(); } catch { /* noop */ }
          dbPromise = null;
          reject(new NotebookStoreError('STORE_CLOSED', '当前存储实例已关闭。'));
          return;
        }
        db.onversionchange = () => {
          try { db.close(); } catch { /* noop */ }
          dbPromise = null;
        };
        resolve(db);
      };
    });
    return dbPromise;
  }

  async function list() {
    const db = await openDb();
    assertOpen();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_NOTES], 'readonly');
      const store = tx.objectStore(STORE_NOTES);
      let records = [];
      let failed = false;

      tx.oncomplete = () => {
        if (failed) return;
        try {
          assertOpen();
          const clean = [];
          for (const rec of records) {
            if (rec?.scope === boundScope) {
              const note = stripInternalRecord(rec);
              if (note) clean.push(note);
            }
          }
          resolve(sortNotesDesc(clean));
        } catch (err) {
          reject(err);
        }
      };
      tx.onabort = () => {
        failed = true;
        reject(mapWriteFailure(tx.error, '读取本地笔记列表被中止。'));
      };
      tx.onerror = () => {
        failed = true;
        reject(mapWriteFailure(tx.error, '读取本地笔记列表失败。'));
      };

      try {
        const idx = store.index(INDEX_SCOPE);
        const keyRange = typeof globalThis.IDBKeyRange?.only === 'function' ? globalThis.IDBKeyRange.only(boundScope) : boundScope;
        const req = idx.getAll(keyRange);
        req.onsuccess = () => { records = Array.isArray(req.result) ? req.result : []; };
      } catch {
        const req = store.getAll();
        req.onsuccess = () => { records = Array.isArray(req.result) ? req.result : []; };
      }
    });
  }

  async function get(id) {
    assertOpen();
    if (typeof id !== 'string' || !id.trim()) {
      throw new NotebookStoreError('INVALID_ID', '笔记 ID 不能为空。');
    }
    const db = await openDb();
    assertOpen();
    const key = makeStorageKey(boundScope, id.trim());
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_NOTES], 'readonly');
      const store = tx.objectStore(STORE_NOTES);
      let raw = null;
      let failed = false;

      tx.oncomplete = () => {
        if (failed) return;
        try {
          assertOpen();
          resolve(raw && raw.scope === boundScope ? stripInternalRecord(raw) : null);
        } catch (err) {
          reject(err);
        }
      };
      tx.onabort = () => {
        failed = true;
        reject(mapWriteFailure(tx.error, '读取单篇笔记被中止。'));
      };
      tx.onerror = () => {
        failed = true;
        reject(mapWriteFailure(tx.error, '读取单篇笔记失败。'));
      };

      const req = store.get(key);
      req.onsuccess = () => { raw = req.result || null; };
    });
  }

  /** 写不写得进去只看三样：删没删过、有没有、版本对不对。keepTime：整批收进来的沿用文件自己的时间。 */
  function decide(clean, expectedRevision, existingRaw, tombstoneRaw, keepTime = false) {
    const existing = existingRaw ? stripInternalRecord(existingRaw) : null;
    const no = (reason, current = null) => ({ outcome: { ok: false, code: 'conflict', reason, current } });
    if (tombstoneRaw) return no('deleted');
    if (expectedRevision === 0 && existing) return no('exists', existing);
    if (expectedRevision > 0 && !existing) return no('missing');
    if (existing && existing.revision !== expectedRevision) return no('revision_mismatch', existing);
    const nowIso = beijingIso();
    const saved = {
      ...clean,
      revision: expectedRevision + 1,
      createdAt: existing ? existing.createdAt : clean.createdAt || nowIso,
      updatedAt: keepTime ? clean.updatedAt : nowIso,
    };
    return { saved, outcome: { ok: true, note: normalizeNote(saved) } };
  }

  /** 一批在同一个事务里写：要么这一批都落盘，要么一篇都没动。entries: [{ note, expected }]，按顺序返回每篇的结果。 */
  async function saveMany(entries) {
    assertOpen();
    const rows = entries.map(({ note, expected }) => {
      if (!Number.isInteger(expected) || expected < 0) throw new NotebookStoreError('INVALID_REVISION', 'expected 必须是非负整数。');
      const clean = normalizeNote(note);
      return { clean, expected, key: makeStorageKey(boundScope, clean.id) };
    });
    if (!rows.length) return [];
    const db = await openDb();
    assertOpen();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_NOTES, STORE_TOMBSTONES], 'readwrite');
      const noteStore = tx.objectStore(STORE_NOTES);
      const tombStore = tx.objectStore(STORE_TOMBSTONES);
      const outcomes = [];
      tx.oncomplete = () => { try { assertOpen(); resolve(outcomes); } catch (err) { reject(err); } };
      tx.onabort = () => reject(mapWriteFailure(tx.error));
      tx.onerror = () => reject(mapWriteFailure(tx.error));
      rows.forEach(({ clean, expected, key }, index) => {
        const noteReq = noteStore.get(key);
        noteReq.onsuccess = () => {
          const tombReq = tombStore.get(key);
          tombReq.onsuccess = () => {
            const verdict = decide(clean, expected, noteReq.result, tombReq.result, true);
            outcomes[index] = verdict.outcome;
            if (verdict.saved) noteStore.put({ ...verdict.saved, storageKey: key, scope: boundScope });
          };
        };
      });
    });
  }

  async function save(note, expectedRevision) {
    assertOpen();
    if (!Number.isInteger(expectedRevision) || expectedRevision < 0) {
      throw new NotebookStoreError('INVALID_REVISION', 'expectedRevision 必须是非负整数。');
    }
    const cleanInput = normalizeNote(note);
    if (!cleanInput.id) {
      throw new NotebookStoreError('INVALID_ID', '保存失败：笔记缺少合法 id。');
    }

    const db = await openDb();
    assertOpen();
    const key = makeStorageKey(boundScope, cleanInput.id);

    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_NOTES, STORE_TOMBSTONES], 'readwrite');
      const noteStore = tx.objectStore(STORE_NOTES);
      const tombStore = tx.objectStore(STORE_TOMBSTONES);
      let outcome = null;
      let settled = false;

      const fail = (err) => {
        if (settled) return;
        settled = true;
        reject(mapWriteFailure(err));
      };

      tx.oncomplete = () => {
        if (settled) return;
        settled = true;
        try {
          assertOpen();
          resolve(outcome);
        } catch (err) {
          reject(err);
        }
      };
      tx.onabort = () => fail(tx.error);
      tx.onerror = () => fail(tx.error);

      const noteReq = noteStore.get(key);
      const tombReq = tombStore.get(key);
      let gotNote = false;
      let gotTomb = false;
      let existingRaw = null;
      let tombstoneRaw = null;

      const decideAndWrite = () => {
        if (!gotNote || !gotTomb || settled) return;
        if (closed) {
          try { tx.abort(); } catch { /* noop */ }
          return;
        }
        const verdict = decide(cleanInput, expectedRevision, existingRaw, tombstoneRaw);
        outcome = verdict.outcome;
        if (!verdict.saved) return;
        const putReq = noteStore.put({ ...verdict.saved, storageKey: key, scope: boundScope });
        putReq.onerror = () => fail(putReq.error);
      };

      noteReq.onsuccess = () => { existingRaw = noteReq.result || null; gotNote = true; decideAndWrite(); };
      noteReq.onerror = () => fail(noteReq.error);
      tombReq.onsuccess = () => { tombstoneRaw = tombReq.result || null; gotTomb = true; decideAndWrite(); };
      tombReq.onerror = () => fail(tombReq.error);
    });
  }

  async function remove(id, expectedRevision) {
    assertOpen();
    if (typeof id !== 'string' || !id.trim()) {
      throw new NotebookStoreError('INVALID_ID', '笔记 ID 不能为空。');
    }
    if (!Number.isInteger(expectedRevision) || expectedRevision < 1) {
      throw new NotebookStoreError('INVALID_REVISION', '删除已保存笔记时 expectedRevision 必须是正整数。');
    }
    const db = await openDb();
    assertOpen();
    const cleanId = id.trim();
    const key = makeStorageKey(boundScope, cleanId);

    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_NOTES, STORE_TOMBSTONES], 'readwrite');
      const noteStore = tx.objectStore(STORE_NOTES);
      const tombStore = tx.objectStore(STORE_TOMBSTONES);
      let outcome = null;
      let settled = false;

      const fail = (err) => {
        if (settled) return;
        settled = true;
        reject(mapWriteFailure(err, '删除笔记未能完成，原数据保持不变。'));
      };

      tx.oncomplete = () => {
        if (settled) return;
        settled = true;
        try {
          assertOpen();
          resolve(outcome);
        } catch (err) {
          reject(err);
        }
      };
      tx.onabort = () => fail(tx.error);
      tx.onerror = () => fail(tx.error);

      const noteReq = noteStore.get(key);
      const tombReq = tombStore.get(key);
      let gotNote = false;
      let gotTomb = false;
      let existingRaw = null;
      let tombstoneRaw = null;

      const decideAndDelete = () => {
        if (!gotNote || !gotTomb || settled) return;
        if (closed) {
          try { tx.abort(); } catch { /* noop */ }
          return;
        }
        const existing = existingRaw ? stripInternalRecord(existingRaw) : null;
        if (tombstoneRaw) {
          outcome = { ok: false, code: 'conflict', reason: 'deleted', current: null };
          return;
        }
        if (!existing) {
          outcome = { ok: false, code: 'conflict', reason: 'missing', current: null };
          return;
        }
        if (existing.revision !== expectedRevision) {
          outcome = { ok: false, code: 'conflict', reason: 'revision_mismatch', current: existing };
          return;
        }
        const delReq = noteStore.delete(key);
        delReq.onerror = () => fail(delReq.error);
        const putTombReq = tombStore.put({
          storageKey: key,
          scope: boundScope,
          id: cleanId,
          deletedRevision: existing.revision,
          deletedAt: beijingIso(),
        });
        putTombReq.onerror = () => fail(putTombReq.error);
        outcome = { ok: true, note: null };
      };

      noteReq.onsuccess = () => { existingRaw = noteReq.result || null; gotNote = true; decideAndDelete(); };
      noteReq.onerror = () => fail(noteReq.error);
      tombReq.onsuccess = () => { tombstoneRaw = tombReq.result || null; gotTomb = true; decideAndDelete(); };
      tombReq.onerror = () => fail(tombReq.error);
    });
  }

  async function close() {
    closed = true;
    const pending = dbPromise;
    dbPromise = null;
    if (!pending) return;
    try {
      const db = await pending;
      db.close();
    } catch {
      /* ignore close errors */
    }
  }

  return {
    scope: boundScope,
    dbName,
    list,
    get,
    save,
    saveMany,
    remove,
    close,
    isClosed: () => closed,
  };
}
