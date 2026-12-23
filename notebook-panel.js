/**
 * 草堂笔记的控制器（第三阶段）：接住点击与输入，调 notebook-core / notebook-store，再更新画面的那一小块。
 * 界面住在自己的宿主节点里，锦囊页整块重画时不会碰到它，所以光标、选区和输入法都不会被打断。
 * 这里没有网络。唯一离开笔记分区的，是用户选中、预览并确认的那一行，经 deps.tasks（既有个人任务入口）成为普通任务。
 *
 * 每个账号分区对应一个 session 对象：换账号就换一个 session，旧 session 迟到的结果只会落在它自己身上。
 */
import * as core from './notebook-core.js';
import { createNotebookStore } from './notebook-store.js';
import { slotBounds } from './time-state.js';
import { courseKey, coursesOf, displayTitle, editorMarkup, emptyDesk, filterMarkup, listMarkup, mentionsMarkup, noticeMarkup, planMarkup, renderMarkdown, restoreMarkup, shellMarkup, statusText, todoButton, todosMarkup, vaultMarkup } from './notebook-view.js';
import { MAX_VAULT_NOTE, cleanPath, inFolder, isNoteFile, linkIndex, mentionsOf, rowOf, sortVault, toSave, vaultRows } from './vault-import.js';

const SAVE_AFTER = 500;
const SAVE_AT_LEAST = 5000;
const MAX_FILE = 200 * 1048576; // 整本备份可能装着整个 Obsidian 库
const ROWS = 80; // 目录一次画这么多篇，其余点一下再接着画
const BATCH = 100;
const beijingDay = ms => new Date(ms + 8 * 3600000).toISOString().slice(0, 10);
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const why = link => `排的时候在第 ${link.line} 行。现在有几行一样，或那一行改写、挪走了，分不清是哪一条。请找到那一行勾上；已经核对过，就点「知道了」。`;
const plain = failure => (/[一-鿿]/.test(failure?.message || '') ? failure.message : '浏览器没有完成这次读写。');

export function createNotebookPanel({ host, scope, tasks, slots, courses, logOf, confirm, tell, download, copy, signedIn = () => false, openStore = owner => createNotebookStore({ scope: owner, indexedDB: globalThis.window?.indexedDB }), channel = null, onChange = () => {}, now = () => Date.now() }) {
  const doc = host.ownerDocument;
  const $ = selector => host.querySelector(selector);
  const stranded = new Map(); // 换账号时没存下的草稿，按原分区留在内存里，回到那个账号再还给它
  const ui = { query: '', course: '', mode: 'write', pane: 'list', folded: false, rows: ROWS };
  let session = null;
  let layer = null; // { type: 'plan' | 'restore' | 'vault', ... }
  let opener = null;
  let todoTimer = 0;
  let searchTimer = 0;

  function openSession(owner) {
    const next = { scope: owner, store: null, notes: [], loaded: false, loading: null, error: '', draft: null, reviews: new Map(), timer: 0, guest: 0 };
    try { next.store = openStore(owner); } catch (failure) { next.error = `这个浏览器存不了笔记：${plain(failure)} 可以先写，写完请复制或下载带走。`; }
    const kept = stranded.get(owner);
    if (kept) { stranded.delete(owner); next.draft = kept; ui.pane = 'note'; }
    return next;
  }
  const active = s => s === session;

  /** 账号变了：旧草稿只写回它原来的分区；新分区从头读。 */
  function sync() {
    const owner = scope();
    if (session?.scope === owner) return;
    const old = session;
    session = openSession(owner);
    layer = null;
    Object.assign(ui, { query: '', course: '', rows: ROWS, pane: session.draft ? 'note' : 'list' });
    if (old) {
      globalThis.clearTimeout(old.timer);
      const writing = !host.hidden && Boolean(old.draft);
      // 旧草稿先写完（旧实例只认原分区），再关掉旧实例；之后迟到的读写一律被拒绝。
      save(old).then(ok => {
        void old.store?.close?.();
        if (ok || !old.draft || !old.draft.dirty || !worthSaving(old.draft)) { if (writing && old.draft?.base.revision) tell('账号换了。刚才那篇存在原来的账号名下，回去就能看到。'); return; }
        if (session.scope === old.scope && !session.draft) { session.draft = old.draft; ui.pane = 'note'; paintAll(); } else stranded.set(old.scope, old.draft);
        tell('换账号前有一篇笔记没存下，还留在这个页面里。回到原来的账号就能看到，先别关页面。', 'error');
      });
    }
    paintAll();
    if (old && !host.hidden) enter();
  }
  /** 把当前分区读出来，再核对有没有做完的事。 */
  function enter() {
    const s = session;
    void load(s).then(() => { void countGuest(s); return settle(); });
  }

  // ---- 读 ----
  const upsert = (s, note) => { s.notes = [note, ...s.notes.filter(item => item.id !== note.id)]; };
  function load(s = session) {
    if (!s.store) return Promise.resolve(false);
    if (s.loading) return s.loading;
    s.loading = s.store.list().then(notes => {
      s.notes = notes; s.loaded = true; s.error = '';
      const draft = s.draft;
      const stored = draft && notes.find(note => note.id === draft.base.id);
      if (draft?.base.revision && !draft.dirty && !draft.saving && !draft.conflict) {
        if (!stored) { draft.conflict = { current: null }; draft.dirty = true; } else if (stored.revision > draft.base.revision) adoptNote(s, stored);
      }
      return true;
    }, failure => { s.error = `笔记没取出来：${plain(failure)} 已存的内容没有变。`; return false; }).finally(() => { s.loading = null; if (active(s)) paintAll({ keepEditor: true }); });
    return s.loading;
  }
  async function guestNotes() { const store = openStore('guest'); try { return await store.list(); } finally { void store.close?.(); } }
  async function countGuest(s) {
    if (s.scope === 'guest' || s.notes.length) return;
    s.guest = (await guestNotes().catch(() => [])).length;
    if (active(s) && s.guest) paintList();
  }

  // ---- 写 ----
  const draftOf = note => ({ base: note, title: note.title || '', markdown: note.markdown || '', course: note.course || null, links: note.links || [], dirty: false, status: '', error: '', conflict: null, saving: null, edit: 0, since: 0 });
  const compose = draft => ({ ...draft.base, title: draft.title, markdown: draft.markdown, course: draft.course, links: draft.links });
  const sameContent = (a, b) => a.title === b.title && a.markdown === b.markdown && courseKey(a.course) === courseKey(b.course);
  const worthSaving = draft => Boolean(draft.base.revision || draft.title.trim() || draft.markdown.trim());
  function touch(s) {
    const draft = s.draft;
    draft.edit += 1; draft.dirty = true;
    draft.since ||= now();
    globalThis.clearTimeout(s.timer);
    s.timer = globalThis.setTimeout(() => save(s), now() - draft.since > SAVE_AT_LEAST ? 0 : SAVE_AFTER);
    if (active(s)) paintStatus();
  }
  /** 存到没有新改动为止。同一篇同一时刻只有一次写入在途；返回 true 表示眼前的内容都已落盘。 */
  function save(s = session) {
    const draft = s.draft;
    globalThis.clearTimeout(s.timer);
    if (!draft) return Promise.resolve(true);
    if (draft.saving) return draft.saving;
    const run = async () => {
      while (draft.dirty && !draft.conflict && worthSaving(draft)) {
        if (!s.store) { draft.status = 'error'; draft.error = '这个浏览器不让保存笔记。'; return false; }
        const edit = draft.edit;
        draft.status = 'saving';
        if (active(s)) paintStatus();
        let result;
        try { result = await s.store.save(compose(draft), draft.base.revision); } catch (failure) { draft.status = 'error'; draft.error = plain(failure); return false; }
        // 两边写得一模一样（例如上次其实已落盘，只是没收到回音），不算冲突。
        if (!result.ok && result.current && draft.edit === edit && sameContent(result.current, compose(draft))) { draft.links = result.current.links; result = { ok: true, note: result.current }; }
        if (!result.ok) { draft.conflict = { current: result.current || null }; draft.status = ''; return false; }
        draft.base = result.note;
        draft.status = ''; draft.error = '';
        draft.dirty = draft.edit !== edit;
        draft.since = draft.dirty ? now() : 0;
        upsert(s, result.note);
        announce();
      }
      return !draft.dirty;
    };
    draft.saving = run().finally(() => { draft.saving = null; if (active(s)) { paintList(); paintStatus(); paintTodos(); } });
    return draft.saving;
  }
  function announce() { try { channel?.postMessage('changed'); } catch { /* 只是少一次即时刷新 */ } onChange(); }
  /** 离开眼前这一篇之前先存好；存不下就留在原地，不丢。 */
  async function leave() {
    const s = session;
    const draft = s.draft;
    if (!draft) return true;
    const ok = await save(s);
    if (!active(s) || s.draft !== draft) return false;
    if (ok || !worthSaving(draft)) return true;
    if (draft.dirty && (draft.conflict || draft.status === 'error')) {
      paintEditorNotice();
      if (!confirm('这篇还没存下。离开会丢掉没存的部分，要离开吗？')) return false;
    }
    return true;
  }
  function adoptNote(s, note) { s.draft = draftOf(note); if (active(s)) paintEditor(); }
  function show(note, { mode = 'write', focus = true } = {}) {
    session.draft = draftOf(note);
    Object.assign(ui, { mode, pane: 'note' });
    paintAll();
    if (focus) $(note.revision ? '[data-nb-field="markdown"], #nbRead' : '[data-nb-field="markdown"]')?.focus({ preventScroll: true });
  }
  async function open(id, options) {
    if (session.draft?.base.id === id && !options?.force) { ui.pane = 'note'; if (options?.mode) ui.mode = options.mode; paintAll(); return true; }
    const s = session;
    if (!await leave() || !active(s)) return false;
    let note = null;
    try { note = await s.store.get(id); } catch (failure) { tell(`没打开：${plain(failure)}`, 'error'); return false; }
    if (!active(s)) return false;
    if (!note) { tell('这篇笔记已经不在了。', 'warning'); await load(s); return false; }
    upsert(s, note);
    show(note, options);
    return true;
  }
  const blank = fields => core.newNote({ title: '', markdown: '', course: null, focusLogId: null, taskId: null, ...fields });

  /** 学习专注刚结束，用户点了「记下这次收获」。同一次专注只对应一篇；没写字就什么都不存。 */
  async function fromFocus({ logId, taskId = null }) {
    sync();
    const s = session;
    if (!s.loaded) await load(s);
    if (!active(s)) return;
    const draft = s.draft;
    const had = s.notes.find(note => note.focusLogId === logId);
    if (had) { await open(had.id); return; }
    if (draft?.base.focusLogId === logId) { ui.pane = 'note'; paintAll(); return; }
    if (!await leave() || !active(s)) return;
    show(blank({ focusLogId: logId, taskId }));
  }

  /** 锦囊里记着的一条，写成一篇笔记：先存下，再接着写。返回有没有存成。 */
  async function fromJot({ title, markdown = '' }) {
    sync();
    const s = session;
    if (!s.loaded) await load(s);
    if (!active(s) || !await leave() || !active(s)) return false;
    show(blank({ title, markdown }));
    s.draft.dirty = true;
    return Boolean(await save(s));
  }

  // ---- 笔记里的一行 → 日程 ----
  /** 这篇里每一件事现在的样子。能不能对上原来的那一行由 notebook-core 判断。 */
  function todosOf(draft) {
    const note = compose(draft);
    return core.listTodos(draft.markdown).map(todo => {
      let link = null;
      if (!todo.checked && draft.links.length) try { const found = core.prepareTodo(note, todo.line); if (found.alreadyLinked) link = found; } catch { /* 对不上就当没排过 */ }
      const task = link && tasks.get(link.taskId);
      return { ...todo, state: !link ? '' : !task || task.status === 'cancelled' ? 'gone' : task.status === 'completed' ? 'completed' : 'active', when: task ? tasks.when(task) : '' };
    });
  }
  const slotOver = (day, key) => Date.parse(slotBounds(day, key).deadline_at) <= now();
  async function plan(line, from) {
    const s = session;
    const draft = s.draft;
    if (!await save(s)) { if (active(s)) { paintEditorNotice(); tell('先把这篇存下，才能把其中一行排进日程。', 'warning'); } return; }
    if (!active(s) || s.draft !== draft) return;
    let todo;
    try { todo = core.prepareTodo(draft.base, line); } catch (failure) { tell(plain(failure), 'warning'); return; }
    const task = tasks.get(todo.taskId);
    if (task?.status === 'active') { tell('这件事已经在日程里了，没有重复添加。'); return; }
    if (task?.status === 'completed') { tell('这件事在日程里已经做完了，请把这一行勾上。要再做一次，就另写一行。', 'warning'); return; }
    const twin = todo.alreadyLinked ? null : draft.links.filter(link => link.text === todo.text).map(link => tasks.get(link.taskId)).find(item => item?.status === 'active');
    opener = from || null;
    layer = { type: 'plan', scope: s.scope, noteId: draft.base.id, revision: draft.base.revision, todo, title: todo.text.slice(0, 120), day: beijingDay(now()), slot: (slots.find(([key]) => !slotOver(beijingDay(now()), key)) || slots.at(-1))[0], start: '15:00', end: '16:00', twin: twin ? tasks.when(twin) : '', error: '', busy: false };
    paintLayer();
  }
  function sameLine(note, todo) {
    try { const found = core.prepareTodo(note, todo.line); return found.taskId === todo.taskId && found.text === todo.text; } catch { return false; }
  }
  /** 先在笔记里记下关联，再写任务：任务编号由笔记版本和行定死，中途失败再点一次，仍是同一条任务。 */
  async function confirmPlan(data) {
    const mine = layer;
    if (!mine || mine.busy) return;
    Object.assign(mine, { title: data.title.trim(), day: data.day, slot: data.slot, start: data.start || '', end: data.end || '', error: '' });
    const fail = message => { mine.busy = false; mine.error = message; if (layer === mine) paintLayer(); };
    if (!mine.title) return fail('要做的事不能空着。');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(mine.day) || mine.day < beijingDay(now())) return fail('这一天已经过去了，请重新选。');
    const clock = mine.slot === 'clock';
    if (clock && (!CLOCK.test(mine.start) || !CLOCK.test(mine.end) || mine.end <= mine.start)) return fail('结束要晚于开始。');
    if (clock && Date.parse(`${mine.day}T${mine.end}:00+08:00`) <= now()) return fail('这段时间已经过去了，请重新选。');
    if (!clock && !slots.some(([key]) => key === mine.slot)) return fail('请选一个时段。');
    if (!clock && slotOver(mine.day, mine.slot)) return fail('今天的这个时段已经过了，请换一个时段或换一天。');
    const s = session;
    if (s.scope !== mine.scope || scope() !== mine.scope) { layer = null; paintLayer(); return tell('账号已经换了，这次没有排进日程。', 'warning'); }
    mine.busy = true;
    paintLayer();
    const stale = () => { layer = null; paintLayer(); load(s); tell('笔记刚刚改过，这份预览作废了。请重新选那一行。', 'warning'); };
    try {
      let note = await s.store.get(mine.noteId);
      if (!active(s) || layer !== mine) return;
      // 有没有关联都一样核对：版本没变，选中的那一行也还是原来那件没做的事。只有自己刚写下的关联会推进 mine.revision。
      if (!note || note.revision !== mine.revision || s.draft?.dirty || !sameLine(note, mine.todo)) return stale();
      const linked = note.links.some(link => link.taskId === mine.todo.taskId);
      if (!linked) {
        let next;
        try { next = core.attachTodo(note, mine.todo); } catch { return stale(); }
        const result = await s.store.save(next, note.revision);
        if (!result.ok) return active(s) ? stale() : undefined;
        note = result.note;
        mine.revision = note.revision;
        upsert(s, note);
        if (s.draft?.base.id === note.id && !s.draft.dirty) { s.draft.base = note; s.draft.links = note.links; }
        announce();
        if (!active(s) || layer !== mine || scope() !== mine.scope) return;
      }
    } catch (failure) { if (active(s)) fail(`关联没存下，还没有排进日程。${plain(failure)} 可以再点一次，不会排重。`); return; }
    const task = tasks.get(mine.todo.taskId);
    let stored = true;
    if (task?.status === 'completed') return stale();
    if (task?.status !== 'active') {
      const saved = await tasks.save({ id: mine.todo.taskId, title: mine.title, day: mine.day, ...(clock ? { start: mine.start, end: mine.end } : { slot: mine.slot }) });
      if (!saved.ok) return fail(`${saved.error || '日程没有存下。'} 可以再点一次，不会排重。`);
      stored = saved.stored !== false;
    }
    if (layer === mine) closeLayer();
    if (!active(s)) return;
    paintTodos();
    if (!stored) { tell('已排进日程，但浏览器没能存下清单。先别关页面，请导出清单备份。', 'error'); return; }
    tell(task?.status === 'active' ? '这件事已经在日程里了，没有重复添加。' : `已排进${clock ? '日历' : '当日事'}。做完后会回到笔记里勾上。`);
  }

  // ---- 任务做完 → 回到笔记里勾上 ----
  let settling = null;
  let composing = false;
  const acknowledge = (note, taskId) => ({ ...note, links: note.links.map(link => (link.taskId === taskId ? { ...link, completedAt: core.beijingIso(now()) } : link)) });
  function settle() {
    settling = (settling || Promise.resolve()).then(settleNow, settleNow);
    return settling;
  }
  const tally = (markdown, texts) => {
    const todos = core.listTodos(markdown).filter(todo => texts.includes(todo.text));
    const done = todos.filter(todo => todo.checked).length;
    return { done, open: todos.length - done };
  };
  /** 定位之后，相关的行里是否有一行从没勾变成了勾上。一次定位只核对一条关联。 */
  function tickedSince(draft, taskId) {
    const from = draft.locating;
    if (from?.taskId !== taskId) return false;
    const to = tally(draft.markdown, from.texts);
    return to.done > from.done && to.open < from.open;
  }
  async function settleNow() {
    const s = session;
    if (!s?.store) return;
    if (!s.loaded && !await load(s)) return;
    for (const { id } of [...s.notes]) {
      const listed = s.notes.find(note => note.id === id);
      for (const link of listed?.links || []) {
        if (!active(s)) return;
        if (link.completedAt || tasks.get(link.taskId)?.status !== 'completed') { s.reviews.delete(link.taskId); continue; }
        const draft = s.draft?.base.id === id ? s.draft : null;
        if (draft?.conflict || (draft && composing)) continue; // 输入法正在拼字时不动正文，拼完再核对
        // 正在编辑的那篇一律用眼前的内容当场算，再走平常的保存；别的篇重新读一份最新的。
        for (let round = 0; round < 2; round += 1) {
          const note = draft ? compose(draft) : await s.store.get(id).catch(() => null);
          if (!note || !active(s)) break;
          if (note.links.find(item => item.taskId === link.taskId)?.completedAt) { s.reviews.delete(link.taskId); break; }
          const result = core.completeTodo(note, link.taskId);
          if (result.status === 'missing') break;
          let next = result.status === 'updated' ? result.note : null;
          if (result.status === 'needs_review') {
            // 正文里本来就有几个勾，说明不了用户核对过这一条：只认他从这条待核定位过去、亲手勾上的那一下。
            if (draft && tickedSince(draft, link.taskId)) { next = acknowledge(note, link.taskId); draft.locating = null; }
            else { s.reviews.set(link.taskId, { taskId: link.taskId, noteId: id, text: link.text, line: link.line, why: why(link) }); break; }
          }
          s.reviews.delete(link.taskId);
          if (!next) break;
          if (draft) { draft.links = next.links; draft.markdown = next.markdown; replaceText(draft.markdown); touch(s); await save(s); break; }
          const saved = await s.store.save(next, note.revision).catch(() => null);
          if (saved?.ok) { upsert(s, saved.note); announce(); break; }
        }
      }
    }
    if (active(s)) { paintList(); paintStatus(); paintTodos(); if (ui.mode === 'read') paintRead(); }
  }
  /** 只换 [ ] → [x]，字数不变，光标留在原处。 */
  function replaceText(text) {
    const area = $('[data-nb-field="markdown"]');
    if (!area || area.value === lf(text)) return;
    const at = [area.selectionStart, area.selectionEnd, area.scrollTop];
    area.value = lf(text);
    area.setSelectionRange(at[0], at[1]);
    area.scrollTop = at[2];
  }

  // ---- 导入导出 ----
  const safeName = text => text.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || '笔记';
  const readFile = async file => { if (file.size > MAX_FILE) throw new Error('文件超过 200 MB，不像是笔记，请检查是不是选错了。'); return file.text(); };
  /** 单独一篇：直接收下并打开。 */
  async function importMd({ file, path }) {
    const s = session;
    let text;
    try { text = await readFile(file); } catch (failure) { return tell(`没有导入：${plain(failure)}`, 'error'); }
    if (text.length > MAX_VAULT_NOTE) return tell('这一篇超过 50 万字，会把页面拖慢，没有收。可以拆成几篇再来。', 'warning');
    if (!s.loaded) await load(s);
    if (!active(s) || !await leave() || !active(s)) return;
    const [entry] = sortVault([{ path, text, at: file.lastModified }], s.notes);
    if (entry.kind === 'same') { await open(entry.note.id, { mode: 'read' }); return tell('这篇已经有了，内容没变。'); }
    let title = '';
    if (entry.kind === 'both') {
      if (!confirm(`「${entry.title}」在司序和 Obsidian 里都改过，不能直接合在一起。要把 Obsidian 里的这份另存一篇吗？`)) { await open(entry.note.id, { mode: 'read' }); return; }
      title = `${entry.title}（Obsidian 里的）`;
    } else if (entry.kind === 'update' && entry.loose && !confirm(`司序里已经收过「${entry.note.source.path}」。用这个文件的内容更新它吗？点“取消”就另存一篇。`)) title = `${entry.title}（另一份）`;
    if (title) entry.kind = 'new';
    const { note } = toSave(entry, now());
    if (title) { note.title = title; delete note.source; }
    show(note, { mode: 'read', focus: false });
    touch(s);
    if (await save(s) && active(s)) tell(entry.kind === 'update' ? '已按 Obsidian 里的新内容更新。' : '已导入为一篇新笔记。');
  }

  // ---- 整个文件夹：先读，再给看一眼，点了才写 ----
  const vaultOpen = mine => layer === mine && active(mine.session);
  const picked = mine => mine.entries.filter(entry => (entry.kind === 'new' || entry.kind === 'update') && !mine.off.has(rowOf(entry.path)));
  function tallyVault(mine) {
    const count = { new: 0, update: 0, same: 0, both: 0 };
    for (const entry of mine.entries) count[entry.kind] += 1;
    const wanted = mine.entries.filter(entry => entry.kind === 'new' || entry.kind === 'update');
    const loose = wanted.filter(entry => !entry.path.includes('/')).length;
    const rows = vaultRows(mine.entries).map(row => {
      const inside = wanted.filter(entry => inFolder(entry.path, row.key));
      const off = inside.filter(entry => mine.off.has(rowOf(entry.path))).length;
      return { ...row, todo: inside.length, on: inside.length > 0 && (!off ? true : off === inside.length ? false : 'some') };
    });
    if (loose && rows.length) rows.push({ key: '', name: '不在文件夹里的', depth: 0, todo: loose, on: !mine.off.has('') });
    Object.assign(mine, { count, rows, both: mine.entries.filter(entry => entry.kind === 'both').map(entry => entry.title), picked: picked(mine).length });
  }
  function toggleRow(key, on) {
    const mine = layer;
    if (mine?.type !== 'vault' || mine.state !== 'ready') return;
    for (const row of new Set(mine.entries.map(entry => rowOf(entry.path)))) if (row === key || (key && inFolder(`${row}/`, key))) mine.off[on ? 'delete' : 'add'](row);
    tallyVault(mine);
    const scroll = $('.nb-rows')?.scrollTop || 0;
    paintLayer();
    const list = $('.nb-rows');
    if (list) { list.scrollTop = scroll; [...list.querySelectorAll('[data-nb-row]')].find(el => el.dataset.nbRow === key)?.focus({ preventScroll: true }); }
  }
  function paintProgress(mine) {
    if (layer !== mine) return;
    const bar = $('#nbProgress');
    if (bar) bar.value = mine.done;
    const text = $('#nbProgressText');
    if (text) text.textContent = `${mine.done} / ${mine.total} 篇`;
  }
  /** files: [{ file, path }]，来自选文件、选文件夹或拖进来。 */
  async function takeIn(files) {
    sync();
    const s = session;
    const chosen = files.map(({ file, path }) => ({ file, path: cleanPath(path) })).filter(({ path }) => isNoteFile(path));
    if (!chosen.length) return tell(files.length ? '里面没有找到 .md 笔记。' : '这个文件夹是空的。', 'warning');
    if (layer?.busy) return;
    if (chosen.length === 1) return importMd(chosen[0]);
    if (!s.loaded && !await load(s)) return tell('笔记还没取出来，这次先不收。', 'error');
    if (!active(s) || !await leave() || !active(s)) return;
    const mine = { type: 'vault', session: s, scope: s.scope, state: 'reading', done: 0, total: chosen.length, entries: [], off: new Set(), long: [], failed: [], both: [], rows: [], error: '' };
    layer = mine;
    paintLayer();
    const read = new Array(chosen.length);
    let next = 0;
    const name = path => path.split('/').pop().replace(/\.(md|markdown|txt)$/i, '');
    const worker = async () => {
      while (next < chosen.length && vaultOpen(mine)) {
        const at = next; next += 1;
        const { file, path } = chosen[at];
        try {
          if (file.size > MAX_VAULT_NOTE * 4) mine.long.push(name(path));
          else { const text = await file.text(); if (text.length > MAX_VAULT_NOTE) mine.long.push(name(path)); else read[at] = { path, text, at: file.lastModified }; }
        } catch { mine.failed.push(name(path)); }
        mine.done += 1;
        if (mine.done % 25 === 0) paintProgress(mine);
      }
    };
    await Promise.all(Array.from({ length: 12 }, worker));
    if (!vaultOpen(mine)) return;
    mine.entries = sortVault(read.filter(Boolean), s.notes);
    mine.state = 'ready';
    tallyVault(mine);
    paintLayer();
  }
  /** 放下来的东西：整本备份走恢复，其余按笔记收。 */
  const take = transfer => filesIn(transfer).then(files => (files.length === 1 && /\.json$/i.test(files[0].path) ? importAll(files[0].file) : takeIn(files)));
  async function confirmVault() {
    const mine = layer;
    if (mine?.type !== 'vault' || mine.state !== 'ready') return;
    const s = session;
    if (s !== mine.session || scope() !== mine.scope) { layer = null; paintLayer(); return tell('账号已经换了，这次没有收。', 'warning'); }
    const todo = picked(mine);
    if (!todo.length) return;
    Object.assign(mine, { state: 'saving', busy: true, error: '', done: 0, total: todo.length });
    paintLayer();
    let kept = 0;
    let stopped = null;
    for (let from = 0; from < todo.length; from += BATCH) {
      const part = todo.slice(from, from + BATCH);
      try {
        const jobs = part.map(entry => toSave(entry, now()));
        const results = s.store.saveMany ? await s.store.saveMany(jobs) : await Promise.all(jobs.map(job => s.store.save(job.note, job.expected)));
        kept += results.filter(result => !result.ok).length; // 别的标签页刚改过或删掉的，以那边为准
      } catch (failure) { stopped = failure; break; }
      part.forEach(entry => { entry.kind = 'same'; });
      mine.done += part.length;
      paintProgress(mine);
    }
    mine.busy = false;
    if (mine.done) announce();
    await load(s);
    if (layer !== mine) return;
    if (stopped) { mine.state = 'ready'; mine.error = `${mine.done ? `已收 ${mine.done} 篇，` : ''}后面的没有存下：${plain(stopped)} 可以接着收，已收的不会重复。`; tallyVault(mine); paintLayer(); return; }
    layer = null;
    Object.assign(ui, { rows: ROWS, query: '', pane: s.draft ? ui.pane : 'list' });
    paintLayer();
    paintAll({ keepEditor: true });
    $('[data-nb-course]')?.focus({ preventScroll: true });
    void doc.defaultView.navigator.storage?.persist?.()?.catch?.(() => {}); // 请浏览器别在空间紧张时先清掉这里
    tell(`收下了 ${mine.done - kept} 篇。${kept ? `另有 ${kept} 篇在别的标签页刚改过，没有动。` : ''}`);
  }
  /** 拖进来的东西：文件夹要一层层走进去，每次最多给一百个，得要到空为止。 */
  async function filesIn(transfer) {
    const roots = [...(transfer.items || [])].map(item => item.webkitGetAsEntry?.()).filter(Boolean);
    if (!roots.length) return [...(transfer.files || [])].map(file => ({ file, path: file.name }));
    const found = [];
    const walk = async (entry, path) => {
      if (entry.name.startsWith('.')) return;
      if (entry.isFile) { if (isNoteFile(path) || roots.length === 1) found.push({ path, file: await new Promise((resolve, reject) => { entry.file(resolve, reject); }).catch(() => null) }); return; }
      const reader = entry.createReader();
      for (;;) {
        const part = await new Promise(resolve => { reader.readEntries(resolve, () => resolve([])); });
        if (!part.length) return;
        for (const child of part) await walk(child, `${path}/${child.name}`);
      }
    };
    for (const root of roots) await walk(root, root.name);
    return found.filter(item => item.file);
  }
  /** 整批先看后存。每篇都是新编号、不带任务关联的副本；内容完全一样的不再存第二份。文件里没有账号凭据，所以一律按跨账号处理。 */
  function previewRestore(batch, heading) {
    const { total, skipDuplicate: same } = batch.summary;
    layer = { type: 'restore', scope: session.scope, notes: batch.notes, heading, summary: batch.notes.length ? `共 ${total} 篇，${same ? `其中 ${same} 篇内容已经有了，不再重复存。` : '都是这里还没有的。'}` : total ? '这些笔记这里都已经有了，不用再存。' : '里面没有笔记。', error: '', busy: false };
    paintLayer();
  }
  async function importAll(file) {
    const s = session;
    try {
      const text = await readFile(file);
      if (!s.loaded && !await load(s)) return;
      if (active(s)) previewRestore(core.importNotebook(text, { existingNotes: s.notes }), '从整本恢复');
    } catch (failure) { if (active(s)) tell(`没有导入任何内容：${plain(failure)}`, 'error'); }
  }
  async function adoptGuest() {
    const s = session;
    try {
      const notes = await guestNotes();
      if (active(s)) previewRestore(core.importNotebook(core.exportNotebook(notes), { existingNotes: s.notes }), '把未登录时写的拷一份过来');
    } catch (failure) { tell(`没取出来：${plain(failure)}`, 'error'); }
  }
  async function confirmRestore() {
    const mine = layer;
    const s = session;
    if (!mine || mine.busy || mine.scope !== s.scope) return;
    mine.busy = true;
    paintLayer();
    let done = 0;
    while (mine.notes.length) {
      try { const result = await s.store.save(mine.notes[0], 0); if (!result.ok && !(result.current && sameContent(result.current, mine.notes[0]))) throw new Error('这一篇没有存下。'); if (!result.ok) result.note = result.current; upsert(s, result.note); } catch (failure) {
        mine.busy = false; mine.error = `${done ? `已存 ${done} 篇，` : ''}后面的没有存下：${plain(failure)} 可以接着存，已存的不会重复。`;
        if (layer === mine) paintLayer();
        if (active(s)) paintList();
        return;
      }
      done += 1;
      mine.notes = mine.notes.slice(1);
    }
    announce();
    if (!active(s)) return;
    closeLayer();
    paintAll({ keepEditor: true });
    tell(`已存下 ${done} 篇。`);
  }
  async function exportAll() {
    const s = session;
    if (!await save(s) && active(s) && !confirm('眼前这篇还没存下，整本里会是它上次存好的样子。继续导出吗？')) return;
    try {
      const notes = await s.store.list();
      if (!active(s)) return;
      if (!notes.length) return tell('还没有可以导出的笔记。');
      download(`司序笔记-${beijingDay(now())}.json`, JSON.stringify(core.exportNotebook(notes), null, 2), 'application/json');
      tell(`已导出 ${notes.length} 篇。文件里是明文，请妥善保存。`);
    } catch (failure) { tell(`没有导出：${plain(failure)}`, 'error'); }
  }

  // ---- 编辑区的小动作 ----
  const lf = text => text.replace(/\r\n/g, '\n'); // 文本框里只有 \n；原文用 \r\n 的，写回时还原
  const lineAt = (text, index) => text.slice(0, index).split('\n').length;
  function selectLine(line) {
    const area = $('[data-nb-field="markdown"]');
    if (!area) return;
    const lines = area.value.split('\n');
    const from = lines.slice(0, line - 1).reduce((sum, text) => sum + text.length + 1, 0);
    area.focus({ preventScroll: true });
    area.setSelectionRange(from, from + (lines[line - 1] || '').length);
    area.scrollTop = Math.max(0, (area.scrollHeight * (line - 1)) / Math.max(1, lines.length) - area.clientHeight / 3);
  }
  const bare = text => text.replace(/\s+/g, '').toLowerCase();
  const reviewOf = draft => [...session.reviews.values()].find(item => item.noteId === draft.base.id);
  function locate() {
    const draft = session.draft;
    const review = reviewOf(draft);
    if (!review) return;
    ui.mode = 'write';
    paintEditor();
    const todos = core.listTodos(draft.markdown);
    const wanted = bare(review.text);
    const hit = todos.find(todo => !todo.checked && todo.line === review.line && bare(todo.text) === wanted) || todos.find(todo => !todo.checked && bare(todo.text) === wanted) || todos.find(todo => bare(todo.text) === wanted) || todos.find(todo => !todo.checked && (bare(todo.text).includes(wanted.slice(0, 6)) || wanted.includes(bare(todo.text).slice(0, 6))));
    const texts = [...new Set([review.text, ...(hit ? [hit.text] : [])])];
    draft.locating = { taskId: review.taskId, texts, ...tally(draft.markdown, texts) };
    if (hit) selectLine(hit.line); else { $('[data-nb-field="markdown"]')?.focus(); tell('这篇里找不到相近的一行了。', 'warning'); }
  }
  function wrap(kind) {
    const area = $('[data-nb-field="markdown"]');
    if (!area) return;
    const { selectionStart: from, selectionEnd: to, value } = area;
    area.focus({ preventScroll: true });
    if (kind === 'bold') {
      const text = value.slice(from, to) || '重点';
      area.setRangeText(`**${text}**`, from, to, 'end');
      area.setSelectionRange(from + 2, from + 2 + text.length);
    } else {
      const start = value.lastIndexOf('\n', from - 1) + 1;
      const mark = { heading: '## ', list: '- ', todo: '- [ ] ' }[kind];
      area.setRangeText(mark, start, start, 'preserve');
      area.setSelectionRange(from + mark.length, to + mark.length);
    }
    area.dispatchEvent(new doc.defaultView.Event('input', { bubbles: true }));
  }
  function caretTodo() {
    const area = $('[data-nb-field="markdown"]');
    if (!area || !session.draft) return null;
    const line = lineAt(area.value, area.selectionStart);
    return lineAt(area.value, area.selectionEnd) === line ? todosOf(session.draft).find(todo => todo.line === line && !todo.checked && todo.state !== 'active' && todo.state !== 'completed') : null;
  }
  function paintCaret() { const button = $('[data-nb="plan-caret"]'); if (button) button.hidden = !caretTodo(); }

  // ---- 画 ----
  function ensureShell() {
    if (host.firstElementChild) return;
    host.innerHTML = shellMarkup();
    ui.folded = false;
  }
  function sourceOf(draft) {
    const { focusLogId, taskId } = draft.base;
    const task = taskId && tasks.get(taskId);
    const log = focusLogId && logOf(focusLogId);
    const parts = [];
    if (focusLogId) parts.push(log ? `来自 ${Number(log.date.slice(5, 7))}月${Number(log.date.slice(8))}日 专注 ${log.minutes} 分钟` : '来自一次专注，那条记录已经删了');
    if (task) parts.push(`当时在做「${task.title}」`); else if (taskId) parts.push('当时的任务已经不在了');
    return parts.join(' · ');
  }
  function paintList() {
    if (!$('#nbList') || !session) return;
    const s = session;
    let shown = core.searchNotes(s.notes, ui.query);
    const { course } = ui;
    if (course) shown = shown.filter(note => (course === 'none' ? !note.course : course === 'here' ? !note.source : course.startsWith('dir:') ? inFolder(note.source?.path, course.slice(4)) : courseKey(note.course) === course));
    shown = [...shown].sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0));
    const focused = doc.activeElement?.closest?.('#nbList [data-nb]');
    const key = focused && [focused.dataset.nb, focused.dataset.id];
    $('#nbList').innerHTML = listMarkup({ notes: shown.slice(0, ui.rows), more: Math.max(0, shown.length - ui.rows), total: s.notes.length, openId: s.draft?.base.id, draftNew: Boolean(s.draft && !s.draft.base.revision), reviews: new Set([...s.reviews.values()].map(item => item.noteId)), loading: !s.loaded && !s.error, error: s.error, guest: s.guest });
    if (key) [...host.querySelectorAll('#nbList [data-nb]')].find(el => el.dataset.nb === key[0] && el.dataset.id === key[1])?.focus({ preventScroll: true });
    const filter = $('[data-nb-course]');
    const options = filterMarkup({ notes: s.notes, course: ui.course });
    if (filter.dataset.options !== options) { filter.innerHTML = options; filter.dataset.options = options; }
    if (filter.value !== ui.course) { ui.course = filter.value; }
  }
  function paintStatus() {
    const box = $('#nbStatus');
    const draft = session?.draft;
    if (!box || !draft) return;
    const text = statusText(draft);
    if (box.textContent !== text) box.textContent = text;
    box.classList.toggle('is-warn', Boolean(draft.conflict || draft.status === 'error'));
    paintEditorNotice();
  }
  function paintEditorNotice() {
    const box = $('#nbNotice');
    const draft = session?.draft;
    if (!box || !draft) return;
    const html = noticeMarkup(draft, reviewOf(draft));
    if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
  }
  function paintTodos() {
    const box = $('#nbTodos');
    if (!box || !session?.draft) return;
    const html = todosMarkup(todosOf(session.draft));
    box.hidden = !html;
    if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
    paintCaret();
  }
  function paintRead() {
    const box = $('#nbRead');
    if (!box || !session.draft) return;
    const todos = new Map(todosOf(session.draft).map(todo => [todo.line, todo]));
    const find = linkIndex(session.notes);
    box.innerHTML = (renderMarkdown(session.draft.markdown, line => (todos.has(line) ? todoButton(todos.get(line)) : ''), { known: name => Boolean(find(name)) }) || '<p class="nb-empty">还没有正文。</p>') + mentionsMarkup(mentionsOf(session.notes, compose(session.draft)));
  }
  function paintEditor() {
    const desk = $('#nbDesk');
    if (!desk) return;
    const draft = session.draft;
    desk.innerHTML = draft ? editorMarkup({ draft, mode: ui.mode, courses: coursesOf([{ course: draft.course }], courses()), source: sourceOf(draft) }) : emptyDesk(session.notes.length);
    if (!draft) return;
    paintStatus(); paintTodos();
    if (ui.mode === 'read') paintRead();
  }
  function paintAll({ keepEditor = false } = {}) {
    if (!session || host.hidden) return;
    ensureShell();
    host.dataset.pane = ui.pane;
    host.dataset.folded = String(ui.folded);
    paintList();
    if (!keepEditor || !session.draft || !$('[data-nb-field="title"]')) paintEditor(); else { paintStatus(); paintTodos(); }
    if (!layer && $('#nbLayer').firstElementChild) paintLayer();
  }
  function paintLayer() {
    const box = $('#nbLayer');
    if (!box) return;
    const before = box.contains(doc.activeElement) ? doc.activeElement.name : '';
    const wasOpen = Boolean(box.firstElementChild);
    box.innerHTML = !layer ? '' : layer.type === 'plan' ? planMarkup({ plan: layer, days: { min: beijingDay(now()) }, slots, signedIn: signedIn() }) : layer.type === 'vault' ? vaultMarkup({ vault: layer }) : restoreMarkup({ restore: layer });
    if (!layer) return;
    for (const some of box.querySelectorAll('[data-some]')) some.indeterminate = true;
    const target = (before && box.querySelector(`[name="${before}"]`)) || (!wasOpen && box.querySelector('[name="title"]')) || box.querySelector('[role="dialog"]');
    target?.focus({ preventScroll: true });
  }
  function closeLayer() {
    layer = null;
    paintLayer();
    if (opener?.isConnected) opener.focus({ preventScroll: true }); else $('[data-nb-field="markdown"], #nbRead')?.focus({ preventScroll: true });
    opener = null;
  }

  const commands = {
    async new() { const s = session; if (s.draft && !s.draft.base.revision && !worthSaving(s.draft)) { ui.pane = 'note'; paintAll(); $('[data-nb-field="markdown"]')?.focus(); return; } if (await leave() && active(s)) show(blank()); },
    open: ({ id }) => open(id, { mode: session.notes.find(note => note.id === id)?.source ? 'read' : 'write' }),
    'more-rows'() { ui.rows += ROWS * 2; const at = $('#nbList').scrollTop; paintList(); $('#nbList').scrollTop = at; },
    async wiki({ name }) {
      const note = linkIndex(session.notes)(name);
      if (note) { await open(note.id, { mode: 'read' }); $('#nbRead')?.scrollTo?.(0, 0); } else tell(`这里还没有「${name.split('#')[0]}」这一篇。`);
    },
    out({ url }) { if (/^https?:\/\//i.test(url)) doc.defaultView.open(url, '_blank', 'noopener,noreferrer'); },
    resume() { ui.pane = 'note'; paintAll(); },
    async back() { const s = session; if (!await leave() || !active(s)) return; const id = s.draft?.base.id; if (s.draft && (!s.draft.base.revision || s.draft.dirty)) s.draft = null; ui.pane = 'list'; paintAll(); [...host.querySelectorAll('.nb-entry')].find(el => el.dataset.id === id)?.focus({ preventScroll: true }); },
    fold() { ui.folded = !ui.folded; host.dataset.folded = String(ui.folded); $(ui.folded ? '.nb-unfold' : '.nb-fold')?.focus({ preventScroll: true }); },
    mode({ id }) { ui.mode = id; paintEditor(); $(`[data-nb="mode"][data-id="${id}"]`)?.focus({ preventScroll: true }); },
    reload() { if (!session.store) session = openSession(session.scope); session.error = ''; paintList(); load(); },
    adopt: adoptGuest,
    async retry() { if (await save()) tell('存下了。'); },
    async 'copy-text'() { const text = session.draft?.markdown || ''; tell(await copy(text) ? '已复制全文。' : '浏览器不让复制，请改用下载。', ''); },
    'export-md'() { const note = compose(session.draft); download(`${safeName(displayTitle(note))}.md`, core.exportMarkdown(note), 'text/markdown'); },
    async 'save-copy'() {
      const s = session;
      const { title, markdown, course, conflict } = s.draft;
      const before = s.draft;
      s.draft = draftOf(blank({ title: conflict.current ? `${displayTitle({ title, markdown }).slice(0, 180)}（我这边的）` : title, markdown, course }));
      touch(s);
      if (!await save(s)) { if (s.draft?.base.revision === 0 && !s.draft.conflict) { const { error } = s.draft; s.draft = before; if (active(s)) { paintEditor(); tell(`副本没存下：${error}`, 'error'); } } return; }
      if (active(s)) { paintEditor(); paintList(); tell('已另存一篇，另一边的也还在。'); }
      load(s);
    },
    'take-other'() { if (!confirm('改用另一边的内容？你这边没存下的改动会丢掉。')) return; const note = session.draft.conflict.current; upsert(session, note); adoptNote(session, note); paintList(); },
    async delete() {
      const s = session;
      const draft = s.draft;
      if (!confirm('删除这篇笔记？删掉就找不回来了。已经排进日程的任务和专注记录不受影响。')) return;
      globalThis.clearTimeout(s.timer);
      if (draft.saving) await draft.saving;
      if (draft.base.revision) {
        try {
          const result = await s.store.remove(draft.base.id, draft.base.revision);
          if (!result.ok && result.current) { draft.conflict = { current: result.current }; draft.dirty = true; if (active(s)) paintStatus(); return; }
        } catch (failure) { if (active(s)) tell(`没有删掉：${plain(failure)}`, 'error'); return; }
        s.notes = s.notes.filter(note => note.id !== draft.base.id);
        for (const [key, item] of s.reviews) if (item.noteId === draft.base.id) s.reviews.delete(key);
        announce();
      }
      if (s.draft === draft) s.draft = null;
      if (!active(s)) return;
      ui.pane = 'list';
      paintAll();
      tell('已删除。');
      $('[data-nb="new"]')?.focus({ preventScroll: true });
    },
    plan: ({ line }, target) => plan(Number(line), target),
    'plan-caret'(_, target) { const todo = caretTodo(); if (todo) plan(todo.line, target); },
    wrap: ({ id }) => wrap(id),
    locate,
    /** 用户说「知道了」：只在这一条关联上记下已核对，刷新后不再问。正文一个字不动。 */
    'dismiss-review'({ id }) { const s = session; s.reviews.delete(id); s.draft.links = acknowledge(s.draft, id).links; touch(s); void save(s); paintList(); paintEditorNotice(); },
    'pick-md': () => $('[data-nb-file="md"]').click(),
    'pick-dir'() { const input = $('[data-nb-file="dir"]'); if ('webkitdirectory' in input) input.click(); else { tell('这个浏览器不能选文件夹，请一次选中多篇 .md。'); $('[data-nb-file="md"]').click(); } },
    'pick-json': () => $('[data-nb-file="json"]').click(),
    'export-all': exportAll,
    'close-layer'() { if (!layer?.busy) closeLayer(); },
  };

  host.addEventListener('click', event => {
    const target = event.target.closest('[data-nb]');
    if (!target || target.disabled) return;
    sync();
    const menu = target.closest('.nb-more');
    if (menu) menu.open = false;
    if (Object.hasOwn(commands, target.dataset.nb)) void commands[target.dataset.nb](target.dataset, target);
  });
  host.addEventListener('input', event => {
    const { target } = event;
    if (target.matches('[data-nb-search]')) { Object.assign(ui, { query: target.value, rows: ROWS }); globalThis.clearTimeout(searchTimer); if (session && session.notes.length > 300) searchTimer = globalThis.setTimeout(paintList, 160); else paintList(); return; }
    const field = target.dataset.nbField;
    if ((field !== 'title' && field !== 'markdown') || !session?.draft) return;
    session.draft[field] = field === 'markdown' && session.draft.markdown.includes('\r\n') ? target.value.replace(/\n/g, '\r\n') : target.value;
    touch(session);
    globalThis.clearTimeout(todoTimer);
    if (field === 'markdown') todoTimer = globalThis.setTimeout(() => { paintTodos(); if (session?.draft?.locating) void settle(); }, 300);
  });
  host.addEventListener('compositionstart', () => { composing = true; });
  host.addEventListener('compositionend', () => { composing = false; if (session?.loaded) void settle(); });
  host.addEventListener('change', event => {
    const { target } = event;
    if (target.matches('[data-nb-course]')) { Object.assign(ui, { course: target.value, rows: ROWS }); paintList(); return; }
    if (target.matches('[data-nb-row]')) { toggleRow(target.dataset.nbRow, target.checked); return; }
    if (target.dataset.nbField === 'course' && session?.draft) {
      session.draft.course = target.value ? coursesOf([{ course: session.draft.course }], courses()).find(course => courseKey(course) === target.value) || null : null;
      touch(session);
      return;
    }
    if (target.matches('[data-nb-form="plan"] [name]') && layer?.type === 'plan') { layer[target.name] = target.value; if (target.name === 'slot') paintLayer(); return; }
    if (target.matches('[data-nb-file]') && target.files?.[0]) {
      const files = [...target.files];
      const kind = target.dataset.nbFile;
      target.value = '';
      void (kind === 'json' ? importAll(files[0]) : takeIn(files.map(file => ({ file, path: file.webkitRelativePath || file.name }))));
    }
  });
  host.addEventListener('submit', event => {
    const form = event.target.closest('[data-nb-form]');
    if (!form) return;
    event.preventDefault();
    sync();
    if (form.dataset.nbForm === 'restore') void confirmRestore();
    else if (form.dataset.nbForm === 'vault') void confirmVault();
    else void confirmPlan(Object.fromEntries(['title', 'day', 'slot', 'start', 'end'].map(name => [name, form.elements.namedItem(name)?.value ?? ''])));
  });
  host.addEventListener('keydown', event => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') { event.preventDefault(); void save(); return; }
    const sheet = $('#nbLayer [role="dialog"]');
    if (!sheet) return;
    if (event.key === 'Escape') { event.stopPropagation(); commands['close-layer'](); return; }
    if (event.key !== 'Tab') return;
    const stops = [...sheet.querySelectorAll('button:not([disabled]), input, select')].filter(el => !el.closest('[hidden]'));
    const edge = event.shiftKey ? stops[0] : stops.at(-1);
    if (doc.activeElement === edge || doc.activeElement === sheet) { event.preventDefault(); (event.shiftKey ? stops.at(-1) : stops[0])?.focus(); }
  });
  const carriesFiles = event => [...(event.dataTransfer?.types || [])].includes('Files');
  host.addEventListener('dragover', event => { if (!carriesFiles(event)) return; event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; host.classList.add('is-drop'); });
  host.addEventListener('dragleave', event => { if (!host.contains(event.relatedTarget)) host.classList.remove('is-drop'); });
  host.addEventListener('drop', event => {
    if (!carriesFiles(event)) return;
    event.preventDefault();
    host.classList.remove('is-drop');
    void take(event.dataTransfer);
  });
  doc.addEventListener('selectionchange', () => { if (doc.activeElement?.matches?.('[data-nb-field="markdown"]') && host.contains(doc.activeElement)) paintCaret(); });
  // 手机键盘弹出时，写作区缩到看得见的那一截里，光标所在的行不被挡住。
  const viewport = doc.defaultView.visualViewport;
  viewport?.addEventListener('resize', () => { host.style.setProperty('--nb-vh', `${Math.round(viewport.height)}px`); });
  if (channel) channel.onmessage = () => { if (session?.loaded) void load().then(settle); };

  return {
    sync,
    fromFocus,
    fromJot,
    take,
    /** 进入或离开笔记视图。 */
    show(on) {
      if (host.hidden === !on) { if (on) sync(); return; }
      host.hidden = !on;
      if (!on) { void save(); return; }
      sync();
      paintAll();
      enter();
    },
    /** 日程变了：有做完的就回来勾。笔记没打开过也会核对，但只读本机这个分区。 */
    tasksChanged({ completed = false } = {}) {
      if (!session && !completed) return;
      sync();
      if (completed || session.reviews.size) void settle(); else if (!host.hidden) { paintTodos(); if (ui.mode === 'read') paintRead(); }
    },
    flush: () => (session ? save(session) : Promise.resolve(true)),
    refresh() { if (session?.loaded) void load().then(settle); },
    unsaved: () => Boolean((session?.draft?.dirty && worthSaving(session.draft)) || stranded.size),
  };
}
