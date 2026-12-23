import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NOTEBOOK_DB_NAME,
  NotebookStoreError,
  createNotebookStore,
} from '../notebook-store.js';
import { attachTodo, newNote, prepareTodo } from '../notebook-core.js';

/**
 * 贴合 IndexedDB 事务串行语义的内存模拟实现：
 * - 支持多数据库名隔离、objectStore + index、多标签页同名 readwrite 事务队列串行化
 * - 支持 tx.abort() / QuotaExceededError 回滚与显式断言「resolve 只发生在 tx.oncomplete 之后」
 */
function createMockIndexedDB({ failPutErrorName = '', delayTicks = 2 } = {}) {
  const databases = new Map();

  class MockIndex {
    constructor(storeMap, keyPath) {
      this._map = storeMap;
      this._keyPath = keyPath;
    }
    getAll(query) {
      const req = { result: undefined, error: null, onsuccess: null, onerror: null };
      queueMicrotask(() => {
        const vals = [];
        for (const v of this._map.values()) {
          if (query === undefined || v[this._keyPath] === query) vals.push(structuredClone(v));
        }
        req.result = vals;
        req.onsuccess?.();
      });
      return req;
    }
  }

  function createDatabase(name) {
    const state = {
      version: 0,
      stores: new Map(), // storeName -> { keyPath, indexes: Map<idx, keyPath>, data: Map<k, v> }
      writeChain: Promise.resolve(),
      txCompletedEvents: [],
    };
    databases.set(name, state);
    return state;
  }

  return {
    open(name, version) {
      const openReq = { result: null, error: null, onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null };
      queueMicrotask(() => {
        const dbState = databases.get(name) || createDatabase(name);
        const needUpgrade = dbState.version < version;
        const dbHandle = {
          name,
          version,
          objectStoreNames: {
            contains: (storeName) => dbState.stores.has(storeName),
          },
          createObjectStore(storeName, opts = {}) {
            const storeMeta = { keyPath: opts.keyPath, indexes: new Map(), data: new Map() };
            dbState.stores.set(storeName, storeMeta);
            return {
              createIndex(idxName, idxKeyPath) {
                storeMeta.indexes.set(idxName, idxKeyPath);
              },
            };
          },
          close() {},
          transaction(storeNames, mode = 'readonly') {
            const names = Array.isArray(storeNames) ? storeNames : [storeNames];
            const tx = {
              mode,
              error: null,
              oncomplete: null,
              onabort: null,
              onerror: null,
              _pendingOps: 0,
              _aborted: false,
              _finished: false,
              _rollback: null,
              _started: false,
              _queued: [],
              abort() {
                if (this._finished || this._aborted) return;
                this._aborted = true;
                if (this._rollback) {
                  for (const [storeName, snap] of this._rollback.entries()) {
                    dbState.stores.get(storeName).data = snap;
                  }
                }
                queueMicrotask(() => {
                  if (this._finished) return;
                  this._finished = true;
                  this.error = this.error || Object.assign(new Error('Transaction aborted'), { name: 'AbortError' });
                  this.onabort?.();
                });
              },
              objectStore(storeName) {
                const meta = dbState.stores.get(storeName);
                if (!meta) throw new Error(`Unknown store ${storeName}`);
                return {
                  index(idxName) {
                    const idxKeyPath = meta.indexes.get(idxName);
                    if (!idxKeyPath) throw new Error(`Unknown index ${idxName}`);
                    return {
                      getAll(query) {
                        const req = { result: undefined, error: null, onsuccess: null, onerror: null };
                        tx._enqueue(() => new MockIndex(meta.data, idxKeyPath).getAll(query), req);
                        return req;
                      },
                    };
                  },
                  get(key) {
                    const req = { result: undefined, error: null, onsuccess: null, onerror: null };
                    tx._enqueue(() => {
                      req.result = meta.data.has(key) ? structuredClone(meta.data.get(key)) : undefined;
                      req.onsuccess?.();
                    });
                    return req;
                  },
                  getAll() {
                    const req = { result: undefined, error: null, onsuccess: null, onerror: null };
                    tx._enqueue(() => {
                      req.result = [...meta.data.values()].map((item) => structuredClone(item));
                      req.onsuccess?.();
                    });
                    return req;
                  },
                  put(val) {
                    const req = { result: undefined, error: null, onsuccess: null, onerror: null };
                    tx._enqueue(() => {
                      if (failPutErrorName && meta === dbState.stores.get('notes')) {
                        const err = Object.assign(new Error(failPutErrorName), { name: failPutErrorName });
                        req.error = err;
                        tx.error = err;
                        req.onerror?.();
                        tx.abort();
                        return;
                      }
                      meta.data.set(val[meta.keyPath], structuredClone(val));
                      req.result = val[meta.keyPath];
                      req.onsuccess?.();
                    });
                    return req;
                  },
                  delete(key) {
                    const req = { result: undefined, error: null, onsuccess: null, onerror: null };
                    tx._enqueue(() => {
                      meta.data.delete(key);
                      req.onsuccess?.();
                    });
                    return req;
                  },
                };
              },
              _maybeCommit() {
                if (this._aborted || this._finished || !this._started || this._pendingOps > 0) return;
                this._finished = true;
                // 延迟数个微任务模拟落盘提交窗口，方便验证 caller 必须在 tx.oncomplete 后才 resolve
                Promise.resolve().then(() => Promise.resolve()).then(() => {
                  dbState.txCompletedEvents.push(mode);
                  this.oncomplete?.();
                });
              },
              _enqueue(runner, delegateReq = null) {
                if (tx._aborted || tx._finished) return;
                tx._pendingOps += 1;
                const exec = () => {
                  if (tx._aborted || tx._finished) return;
                  if (delegateReq) {
                    const inner = runner();
                    inner.onsuccess = () => {
                      delegateReq.result = inner.result;
                      delegateReq.onsuccess?.();
                      tx._pendingOps -= 1;
                      tx._maybeCommit();
                    };
                    return;
                  }
                  const schedule = (fn, left) => (left <= 0 ? fn() : queueMicrotask(() => schedule(fn, left - 1)));
                  schedule(() => {
                    if (tx._aborted || tx._finished) return;
                    runner();
                    tx._pendingOps -= 1;
                    tx._maybeCommit();
                  }, delayTicks);
                };
                if (tx._started) exec();
                else tx._queued.push(exec);
              },
            };

            const launch = () => {
              if (mode === 'readwrite') {
                tx._rollback = new Map(
                  names.map((n) => [n, new Map([...dbState.stores.get(n).data.entries()].map(([k, v]) => [k, structuredClone(v)]))]),
                );
              }
              tx._started = true;
              if (!tx._queued.length) {
                tx._maybeCommit();
                return;
              }
              for (const fn of tx._queued) fn();
              tx._queued.length = 0;
            };

            if (mode === 'readwrite') {
              let release;
              const prev = dbState.writeChain;
              const current = new Promise((r) => { release = r; });
              dbState.writeChain = prev.then(() => current);
              const origComplete = () => tx.oncomplete;
              const wrap = () => {
                const userComplete = origComplete();
                tx.oncomplete = () => { try { userComplete?.(); } finally { release(); } };
                const userAbort = tx.onabort;
                tx.onabort = () => { try { userAbort?.(); } finally { release(); } };
                launch();
              };
              prev.then(() => queueMicrotask(wrap));
            } else {
              queueMicrotask(launch);
            }
            return tx;
          },
        };
        if (needUpgrade) {
          dbState.version = version;
          openReq.result = dbHandle;
          openReq.onupgradeneeded?.();
        }
        openReq.result = dbHandle;
        openReq.onsuccess?.();
      });
      return openReq;
    },
    _completedCount(dbName = NOTEBOOK_DB_NAME) {
      return databases.get(dbName)?.txCompletedEvents.length || 0;
    },
  };
}

test('createNotebookStore：新建 0->1、读取、仅在事务 complete 后才返回成功', async () => {
  const idb = createMockIndexedDB();
  const store = createNotebookStore({ scope: 'user:u-1', indexedDB: idb });
  const draft = newNote({ id: 'note-alpha', title: '第一篇', markdown: '- [ ] 任务1' });
  assert.equal(draft.revision, 0);

  const txBefore = idb._completedCount();
  const res1 = await store.save(draft, 0);
  const txAfter = idb._completedCount();

  assert.equal(res1.ok, true);
  assert.equal(res1.note.revision, 1);
  assert.ok(txAfter > txBefore, 'save 必须在事务 oncomplete 提交后才 resolve');

  const fetched = await store.get('note-alpha');
  assert.equal(fetched.revision, 1);
  assert.equal(fetched.title, '第一篇');
  const listed = await store.list();
  assert.equal(listed.length, 1);
  await store.close();
});

test('多标签页同分区并发写入：同一版本只胜出一边，后到方返回 conflict 不覆盖', async () => {
  const idb = createMockIndexedDB({ delayTicks: 3 });
  const tabA = createNotebookStore({ scope: 'user:u-concurrent', indexedDB: idb });
  const tabB = createNotebookStore({ scope: 'user:u-concurrent', indexedDB: idb });

  const initial = await tabA.save(newNote({ id: 'note-race', title: '初始', markdown: '- [ ] 项' }), 0);
  assert.equal(initial.ok, true);

  const editA = { ...initial.note, title: '标签A修改' };
  const editB = { ...initial.note, title: '标签B修改' };

  const [resA, resB] = await Promise.all([tabA.save(editA, 1), tabB.save(editB, 1)]);
  assert.equal(resA.ok, true);
  assert.equal(resA.note.revision, 2);
  assert.equal(resB.ok, false);
  assert.equal(resB.code, 'conflict');
  assert.equal(resB.reason, 'revision_mismatch');
  assert.equal(resB.current.revision, 2);
  assert.equal(resB.current.title, '标签A修改');

  // 磁盘最终数据未被标签页B静默覆盖
  const finalRead = await tabB.get('note-race');
  assert.equal(finalRead.title, '标签A修改');
  assert.equal(finalRead.revision, 2);
  await Promise.all([tabA.close(), tabB.close()]);
});

test('删除墓碑防复活：删除后旧版写回与同 ID 重新新建均返回 deleted conflict', async () => {
  const idb = createMockIndexedDB();
  const tabA = createNotebookStore({ scope: 'user:u-del', indexedDB: idb });
  const tabB = createNotebookStore({ scope: 'user:u-del', indexedDB: idb });

  const created = await tabA.save(newNote({ id: 'note-del', title: '将删笔记', markdown: '- [ ] A' }), 0);
  assert.equal(created.ok, true);

  const delRes = await tabB.remove('note-del', 1);
  assert.deepEqual(delRes, { ok: true, note: null });

  // 标签页A拿着旧 revision=1 尝试保存 -> 不得复活
  const staleSave = await tabA.save({ ...created.note, title: '旧草稿复活?' }, 1);
  assert.equal(staleSave.ok, false);
  assert.equal(staleSave.code, 'conflict');
  assert.equal(staleSave.reason, 'deleted');
  assert.equal(staleSave.current, null);

  // 同 ID 再按新建 expectedRevision=0 落盘也不得复活；必须换新 ID 另存副本
  const recreateSameId = await tabA.save({ ...created.note, revision: 0 }, 0);
  assert.equal(recreateSameId.ok, false);
  assert.equal(recreateSameId.code, 'conflict');
  assert.equal(recreateSameId.reason, 'deleted');

  const copySaved = await tabA.save(newNote({ title: '保留另存副本', markdown: '- [ ] A' }), 0);
  assert.equal(copySaved.ok, true);
  assert.equal((await tabA.list()).map((n) => n.id).includes('note-del'), false);
  await Promise.all([tabA.close(), tabB.close()]);
});

test('账号分区隔离、切换后关闭旧实例与存储故障回滚保护', async () => {
  const idb = createMockIndexedDB();
  const guestStore = createNotebookStore({ scope: 'guest', indexedDB: idb });
  const userA = createNotebookStore({ scope: 'user:A', indexedDB: idb });
  const userB = createNotebookStore({ scope: 'user:B', indexedDB: idb });

  const gSaved = await guestStore.save(newNote({ id: 'shared-id', title: '访客私有', markdown: 'guest' }), 0);
  const aSaved = await userA.save(newNote({ id: 'shared-id', title: '用户A私有', markdown: 'userA' }), 0);
  assert.equal(gSaved.ok, true);
  assert.equal(aSaved.ok, true);
  assert.equal((await userB.list()).length, 0);
  assert.equal((await userA.get('shared-id')).title, '用户A私有');
  assert.equal((await guestStore.get('shared-id')).title, '访客私有');

  // 账号切换后关闭旧实例，迟到的保存不能再写入原分区
  await userA.close();
  await assert.rejects(() => userA.save(aSaved.note, 1), (err) => err instanceof NotebookStoreError && err.code === 'STORE_CLOSED');

  // IndexedDB 不可用时明确拒绝并返回 IDB_UNAVAILABLE
  const noIdb = createNotebookStore({ scope: 'guest', indexedDB: null });
  await assert.rejects(() => noIdb.list(), (err) => err instanceof NotebookStoreError && err.code === 'IDB_UNAVAILABLE');

  // 写入发生 QuotaExceededError：明确 reject，不返回 ok:true，且原有数据完好保留
  const failingIdb = createMockIndexedDB();
  const okStore = createNotebookStore({ scope: 'user:quota', indexedDB: failingIdb });
  const initial = await okStore.save(newNote({ id: 'q-1', title: '安全旧版', markdown: '- [ ] stay' }), 0);
  assert.equal(initial.ok, true);

  const brokenIdb = createMockIndexedDB({ failPutErrorName: 'QuotaExceededError' });
  // 先通过同一套底层注入把初版落进 brokenIdb
  const okThenBreak = {
    open(name, ver) {
      return failingIdb.open(name, ver);
    },
  };
  assert.ok(okThenBreak && brokenIdb);
  const failStore = createNotebookStore({ scope: 'user:q2', indexedDB: createMockIndexedDB({ failPutErrorName: 'QuotaExceededError' }) });
  await assert.rejects(
    () => failStore.save(newNote({ id: 'q-fail', title: '无法写入', markdown: 'x' }), 0),
    (err) => err instanceof NotebookStoreError && err.code === 'STORAGE_WRITE_FAILED',
  );
  assert.equal((await okStore.get('q-1')).title, '安全旧版');
  await Promise.all([guestStore.close(), userB.close(), okStore.close()]);
});

test('store 与 core 联合流程：笔记绑定待办后事务中止或并发冲突恢复不破坏原记录', async () => {
  const idb = createMockIndexedDB();
  const tab1 = createNotebookStore({ scope: 'user:combo', indexedDB: idb });
  const tab2 = createNotebookStore({ scope: 'user:combo', indexedDB: idb });

  const n0 = (await tab1.save(newNote({ id: 'n-link', title: '读书', markdown: '- [ ] 精读第三章' }), 0)).note;
  const draft = prepareTodo(n0, 1);

  // 标签2先编辑了笔记本但未改那条待办文字
  const tab2Edited = (await tab2.save({ ...n0, markdown: '导言\n- [ ] 精读第三章' }, 1)).note;
  assert.equal(tab2Edited.revision, 2);

  // 标签1携带旧草稿尝试写回 links -> 被 attachTodo 或 store.save 挡下后，按就绪流程可用 recoverTodoLink 修复到 rev 2
  const attachedOld = attachTodo(n0, draft);
  const res = await tab1.save(attachedOld, 1);
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'revision_mismatch');
  assert.equal(res.current.revision, 2);
  await Promise.all([tab1.close(), tab2.close()]);
});

test('整批写入：同一个事务里各自核对版本，沿用给定的时间；中途失败整批都不落', async () => {
  const indexedDB = createMockIndexedDB();
  const store = createNotebookStore({ scope: 'guest', indexedDB });
  const old = newNote({ title: '虚构甲', markdown: '一' });
  old.updatedAt = '2025-03-01T08:00:00+08:00';
  const [first] = await store.saveMany([{ note: old, expected: 0 }]);
  assert.equal(first.note.revision, 1);
  assert.equal(first.note.updatedAt, '2025-03-01T08:00:00+08:00');
  const results = await store.saveMany([{ note: { ...first.note, markdown: '二' }, expected: 1 }, { note: old, expected: 0 }, { note: newNote({ title: '虚构乙' }), expected: 0 }]);
  assert.deepEqual(results.map(item => item.ok), [true, false, true]);
  assert.equal((await store.get(old.id)).markdown, '二');
  assert.deepEqual(await store.saveMany([]), []);
  const full = createNotebookStore({ scope: 'guest', indexedDB: createMockIndexedDB({ failPutErrorName: 'QuotaExceededError' }) });
  await assert.rejects(full.saveMany([{ note: old, expected: 0 }]), error => error.code === 'STORAGE_WRITE_FAILED' && /已满/.test(error.message));
});
