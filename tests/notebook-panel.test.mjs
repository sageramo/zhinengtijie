// 第三阶段 · 草堂笔记界面（jsdom + 内存存储）。真实 IndexedDB、多标签和四个尺寸的证据在协作目录的浏览器脚本里。
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { attachTodo, newNote, normalizeNote, prepareTodo } from '../notebook-core.js';
import { createNotebookPanel } from '../notebook-panel.js';
import { renderMarkdown } from '../notebook-view.js';

const SECRET = 'SIXU_PRIVATE_72A';
const wait = (ms = 20) => new Promise(resolve => setTimeout(resolve, ms));
const NOW = Date.parse('2026-12-12T10:00:00+08:00');

/** 与约定同形的内存存储；partitions 模拟磁盘，多个面板共用它就是多个标签页。 */
function memory(partitions = new Map()) {
  const control = { partitions, fail: false, hold: null, saves: [] };
  control.open = scope => {
    const rows = partitions.get(scope) || partitions.set(scope, new Map()).get(scope);
    const gate = async () => { if (control.hold) await control.hold; if (control.fail) throw new Error('浏览器本地存储空间已满。'); };
    return {
      async list() { await gate(); return [...rows.values()].filter(Boolean).map(note => normalizeNote(note)); },
      async get(id) { await gate(); return rows.get(id) ? normalizeNote(rows.get(id)) : null; },
      async save(note, expected) {
        await gate();
        const current = rows.get(note.id);
        if (rows.has(note.id) ? !current || current.revision !== expected : expected !== 0) return { ok: false, code: 'conflict', current: current ? normalizeNote(current) : null };
        const next = { ...normalizeNote(note), revision: expected + 1 };
        rows.set(note.id, next); control.saves.push({ scope, note: next });
        return { ok: true, note: normalizeNote(next) };
      },
      async remove(id, expected) { await gate(); const current = rows.get(id); if (!current || current.revision !== expected) return { ok: false, code: 'conflict', current: current || null }; rows.set(id, null); return { ok: true, note: null }; },
      async close() {},
    };
  };
  control.notes = scope => [...(partitions.get(scope) || new Map()).values()].filter(Boolean);
  return control;
}

async function boot(t, { scope = 'guest', store = memory(), openStore, notes = [], tasks = new Map(), saveTask, confirm = () => true } = {}) {
  const { window } = new JSDOM('<body><div id="n" hidden></div></body>', { url: 'http://localhost/' });
  t.after(() => window.close());
  for (const note of notes) await store.open(scope).save(note, 0);
  store.saves.length = 0;
  const state = { scope, messages: [], files: [], taskSaves: [], now: NOW };
  const host = window.document.querySelector('#n');
  const panel = createNotebookPanel({
    host, scope: () => state.scope, openStore: openStore || store.open, now: () => state.now, confirm,
    tell: message => state.messages.push(message), copy: async () => true,
    download: (name, text) => state.files.push({ name, text }),
    courses: () => [{ planId: 'p', version: '2026-A', courseId: 'C1', title: '传播学概论' }],
    slots: [['chen', '晨'], ['wu', '午'], ['bu', '晡'], ['mu', '暮']], logOf: () => null,
    tasks: { get: id => tasks.get(id), when: () => '12月12日', save: saveTask || (async item => { state.taskSaves.push(item); tasks.set(item.id, { ...item, status: 'active' }); return { ok: true, stored: true }; }) },
  });
  panel.show(true); await wait();
  const find = selector => host.querySelector(selector);
  const click = async selector => { assert.ok(find(selector), selector); find(selector).click(); await wait(); };
  const type = (selector, value, event = 'input') => { const el = find(selector); assert.ok(el, selector); el.value = value; el.dispatchEvent(new window.Event(event, { bubbles: true })); };
  const submit = () => find('[data-nb-form]').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  const openFirst = () => click('.nb-entry[data-id]');
  return { window, host, panel, state, store, tasks, find, click, type, submit, openFirst, text: selector => find(selector)?.textContent || '', all: selector => [...host.querySelectorAll(selector)] };
}
const sample = (markdown = `${SECRET}\n\n- [ ] 整理论文\n- [ ] 查文献\n- [ ] 查文献\n`, extra = {}) => newNote({ title: '议程设置', markdown, ...extra });

test('预览只认约定的几种写法，外部图片、链接和裸 HTML 都只是文字', () => {
  const html = renderMarkdown('# 标题\n\n**重** `a<b`\n\n- [ ] 做\n  - 内层\n\n![x](http://e.invalid/a.png) [l](javascript:alert(1)) <img src=x onerror=1><script>1</script>\n\n```html\n<b>- [ ] 假</b>\n```', line => `<i data-line="${line}"></i>`);
  assert.doesNotMatch(html, /<(img|a|script|b|iframe)[\s>]/i);
  assert.match(html, /<h3 class="nb-h1">标题<\/h3>.*<strong>重<\/strong> <code>a&lt;b<\/code>/s);
  assert.equal(html.match(/data-line/g).length, 1);
  assert.match(renderMarkdown('```\n没关上'), /<pre><code>没关上<\/code><\/pre>/);
});

test('点新建不落空笔记；写了才存；写完的字里标题和课程都在', async t => {
  const app = await boot(t);
  await app.click('[data-nb="new"]'); await app.panel.flush(); await app.click('[data-nb="new"]');
  assert.equal(app.store.saves.length, 0);
  app.type('[data-nb-field="markdown"]', '第一句'); app.type('[data-nb-field="course"]', JSON.stringify(['p', '2026-A', 'C1']), 'change');
  assert.equal(app.panel.unsaved(), true);
  await app.panel.flush();
  const [note] = app.store.notes('guest');
  assert.equal(note.markdown, '第一句'); assert.equal(note.course.courseId, 'C1'); assert.equal(app.panel.unsaved(), false);
  app.type('[data-nb-search]', '不存在的词'); assert.match(app.text('#nbList'), /没有找到/);
});

test('保存途中继续打字：不冲突、不丢字', async t => {
  const app = await boot(t, { notes: [sample()] }); await app.openFirst();
  let release; app.store.hold = new Promise(resolve => { release = resolve; });
  app.type('[data-nb-field="markdown"]', '甲'); const saving = app.panel.flush();
  app.type('[data-nb-field="markdown"]', '甲乙'); app.store.hold = null; release(); await saving;
  assert.equal(app.store.notes('guest')[0].markdown, '甲乙'); assert.equal(app.find('[data-nb="save-copy"]'), null);
});

test('存不下：说清楚、字还在、能带走、能重试', async t => {
  const app = await boot(t, { notes: [sample()], confirm: () => false }); await app.openFirst();
  app.store.fail = true; app.type('[data-nb-field="markdown"]', '要紧的内容'); await app.panel.flush();
  assert.match(app.text('#nbNotice'), /没有存下.*已满/s); assert.equal(app.find('[data-nb-field="markdown"]').value, '要紧的内容');
  await app.click('[data-nb="new"]'); assert.equal(app.find('[data-nb-field="markdown"]').value, '要紧的内容', '不确认就不离开');
  await app.click('#nbNotice [data-nb="export-md"]'); assert.equal(app.state.files[0].text, '要紧的内容');
  app.store.fail = false; await app.click('[data-nb="retry"]');
  assert.equal(app.store.notes('guest')[0].markdown, '要紧的内容'); assert.equal(app.text('#nbNotice'), '');
});

test('浏览器没有 IndexedDB：明说，草稿仍可写、可下载', async t => {
  const app = await boot(t, { openStore: () => { throw new Error('当前浏览器环境不支持。'); } });
  assert.match(app.text('#nbList'), /存不了笔记/);
  await app.click('[data-nb="new"]'); app.type('[data-nb-field="markdown"]', '草稿'); await app.panel.flush();
  assert.match(app.text('#nbNotice'), /没有存下/); await app.click('#nbNotice [data-nb="export-md"]'); assert.equal(app.state.files[0].text, '草稿');
});

test('换账号：迟到的写入只进原分区，新账号看不到；存不下的草稿回到原账号再还', async t => {
  const app = await boot(t, { scope: 'user:a', notes: [sample()] }); await app.openFirst();
  let release; app.store.hold = new Promise(resolve => { release = resolve; });
  app.type('[data-nb-field="markdown"]', `A 的改动 ${SECRET}`);
  app.state.scope = 'user:b'; app.panel.sync(); await wait();
  assert.doesNotMatch(app.host.innerHTML, new RegExp(SECRET));
  app.store.hold = null; release(); await wait();
  assert.equal(app.store.notes('user:a')[0].markdown, `A 的改动 ${SECRET}`); assert.equal(app.store.notes('user:b').length, 0); assert.doesNotMatch(app.host.innerHTML, new RegExp(SECRET));
  assert.match(app.text('#nbList'), /还没有笔记/); app.state.scope = 'user:a'; app.panel.sync(); await wait(); await app.openFirst();
  app.store.fail = true; app.type('[data-nb-field="markdown"]', '没存下的'); app.state.scope = 'user:b'; app.panel.sync(); await wait();
  assert.equal(app.panel.unsaved(), true); assert.doesNotMatch(app.host.innerHTML, /没存下的/); assert.doesNotMatch(app.state.messages.at(-1), /没存下的字|议程/);
  app.store.fail = false; app.state.scope = 'user:a'; app.panel.sync(); await wait();
  assert.equal(app.find('[data-nb-field="markdown"]').value, '没存下的');
  await app.panel.flush(); assert.equal(app.store.notes('user:a')[0].markdown, '没存下的'); assert.equal(app.store.notes('user:b').length, 0);
});

test('另一个标签页改过或删过：两边都留，删掉的不复活', async t => {
  const store = memory(); const one = await boot(t, { store, notes: [sample()] }); const two = await boot(t, { store });
  await one.openFirst(); await two.openFirst();
  one.type('[data-nb-field="markdown"]', '甲'); await one.panel.flush(); two.type('[data-nb-field="markdown"]', '乙'); await two.panel.flush();
  assert.match(two.text('#nbNotice'), /另一个标签页改过/); assert.equal(store.notes('guest')[0].markdown, '甲');
  await two.click('[data-nb="save-copy"]'); assert.deepEqual(store.notes('guest').map(note => note.markdown).sort(), ['乙', '甲'].sort());
  await one.click('[data-nb="delete"]'); one.panel.refresh(); assert.deepEqual(store.notes('guest').map(note => note.markdown), ['乙']);
  one.panel.refresh(); await wait(); await one.openFirst(); await two.click('[data-nb="delete"]');
  one.type('[data-nb-field="markdown"]', '晚到'); await one.panel.flush();
  assert.match(one.text('#nbNotice'), /别处被删掉/); assert.equal(store.notes('guest').length, 0);
});

test('排进日程：取消零写入，连点一条，只带走那一行', async t => {
  const app = await boot(t, { notes: [sample(undefined, { course: { planId: 'p', version: 'v', courseId: 'C1', title: '课名' } })] }); await app.openFirst();
  await app.click('#nbTodos [data-nb="plan"]'); assert.match(app.text('.nb-sheet'), /没有经过模型.*普通任务.*同步/s);
  await app.click('footer [data-nb="close-layer"]'); assert.equal(app.state.taskSaves.length + app.store.saves.length, 0);
  await app.click('#nbTodos [data-nb="plan"]'); app.submit(); app.submit(); await wait();
  assert.equal(app.state.taskSaves.length, 1); assert.deepEqual(Object.keys(app.state.taskSaves[0]).sort(), ['day', 'id', 'slot', 'title']);
  assert.equal(app.state.taskSaves[0].title, '整理论文'); assert.equal(app.store.notes('guest')[0].links[0].taskId, app.state.taskSaves[0].id);
  assert.match(app.text('#nbTodos'), /已排/);
});

test('任务没存下：再点仍是同一编号；时段已过、预览过期都不落任务', async t => {
  let broken = true; const ids = []; const tasks = new Map();
  const app = await boot(t, { tasks, notes: [sample()], saveTask: async item => { ids.push(item.id); if (broken) return { ok: false, error: '清单存不了。' }; tasks.set(item.id, { ...item, status: 'active' }); return { ok: true }; } });
  await app.openFirst(); await app.click('#nbTodos [data-nb="plan"]'); app.submit(); await wait(); assert.match(app.text('.nb-sheet'), /清单存不了/);
  broken = false; app.submit(); await wait(); assert.equal(ids.length, 2); assert.equal(ids[0], ids[1]); assert.equal(tasks.size, 1); assert.equal(app.store.notes('guest')[0].links.length, 1);
  await app.click('#nbTodos [data-nb="plan"]'); app.state.now = Date.parse('2026-12-12T12:30:00+08:00'); app.submit(); await wait(); assert.match(app.text('.nb-sheet'), /已经过了/); assert.equal(tasks.size, 1);
  app.type('.nb-sheet [name="slot"]', 'mu', 'change');
  const row = app.store.notes('guest')[0]; await app.store.open('guest').save({ ...row, markdown: `新的一行\n${row.markdown}` }, row.revision);
  app.submit(); await wait(); assert.equal(tasks.size, 1); assert.match(app.state.messages.at(-1), /预览作废/);
});

test('做完回写：唯一的一行勾上，同文两行转待核，说“知道了”不改正文', async t => {
  const app = await boot(t, { notes: [sample()] }); await app.openFirst();
  await app.click('#nbTodos [data-nb="plan"]'); app.submit(); await wait(); await app.click('#nbTodos [data-nb="plan"]'); app.submit(); await wait();
  const [first, second] = app.state.taskSaves; assert.equal(second.title, '查文献');
  app.tasks.get(first.id).status = 'completed'; app.panel.tasksChanged({ completed: true }); await wait(40);
  assert.match(app.store.notes('guest')[0].markdown, /- \[x\] 整理论文/); assert.match(app.find('[data-nb-field="markdown"]').value, /- \[x\] 整理论文/);
  app.tasks.get(second.id).status = 'completed'; app.panel.tasksChanged({ completed: true }); await wait(40);
  assert.match(app.store.notes('guest')[0].markdown, /- \[ \] 查文献\n- \[ \] 查文献/); assert.match(app.text('#nbNotice'), /没替你勾/); assert.match(app.text('#nbList'), /核/);
  await app.click('[data-nb="locate"]'); const area = app.find('[data-nb-field="markdown"]'); assert.equal(area.value.slice(area.selectionStart, area.selectionEnd), '- [ ] 查文献');
  const before = app.store.notes('guest')[0].markdown; await app.click('[data-nb="dismiss-review"]'); app.panel.tasksChanged({ completed: true }); await wait(40);
  assert.equal(app.store.notes('guest')[0].markdown, before); assert.equal(app.text('#nbNotice'), '');
});

test('Windows 换行的文件：编辑后仍是原来的换行', async t => {
  const app = await boot(t, { notes: [sample('一\r\n二\r\n')] }); await app.openFirst();
  app.type('[data-nb-field="markdown"]', '一\n二\n三'); await app.panel.flush(); assert.equal(app.store.notes('guest')[0].markdown, '一\r\n二\r\n三');
});

test('收香来源：同一次专注只有一篇，没写字不留痕', async t => {
  const app = await boot(t); await app.panel.fromFocus({ logId: 'log-1', taskId: 't-1' }); await app.panel.flush(); assert.equal(app.store.saves.length, 0);
  app.type('[data-nb-field="markdown"]', '学到的'); await app.panel.flush(); await app.click('[data-nb="new"]'); await app.panel.fromFocus({ logId: 'log-1' });
  assert.equal(app.find('[data-nb-field="markdown"]').value, '学到的'); const [note] = app.store.notes('guest'); assert.equal(note.focusLogId, 'log-1'); assert.equal(note.taskId, 't-1');
});

test('登录后不自动认领未登录时写的；点了才拷，且不带任务关联', async t => {
  const store = memory(); const guest = sample(); guest.focusLogId = 'log-1'; await store.open('guest').save(guest, 0);
  const app = await boot(t, { scope: 'user:a', store }); await wait(); assert.equal(store.notes('user:a').length, 0);
  await app.click('[data-nb="adopt"]'); app.submit(); await wait(40);
  const [copy] = store.notes('user:a'); assert.equal(copy.markdown, guest.markdown); assert.notEqual(copy.id, guest.id); assert.equal(copy.focusLogId, null); assert.equal(store.notes('guest').length, 1);
});

/** 打开第一行的预览，再让“另一端”先把同一条关联写进去（那边的任务没落盘），可再改一次正文。 */
async function previewThenElsewhere(t, change) {
  const app = await boot(t, { notes: [sample()] }); await app.openFirst(); await app.click('#nbTodos [data-nb="plan"]');
  const other = app.store.open('guest'); const [row] = app.store.notes('guest'); const note = await other.get(row.id);
  const linked = (await other.save(attachTodo(note, prepareTodo(note, 3)), note.revision)).note;
  if (change) await other.save({ ...linked, markdown: change(linked.markdown) }, linked.revision);
  app.submit(); await wait(40);
  return app;
}
test('预览过期：已有关联也不放行，提示重新预览', async t => {
  const app = await previewThenElsewhere(t, text => `${text}\n别处加的一行`);
  assert.equal(app.state.taskSaves.length, 0); assert.match(app.state.messages.at(-1), /预览作废.*重新选/); assert.equal(app.find('.nb-sheet'), null);
  await app.click('#nbTodos [data-nb="plan"]'); app.submit(); await wait(40);
  assert.equal(app.state.taskSaves.length, 1, '重新预览后能排'); assert.equal(app.store.notes('guest')[0].links.length, 1);
});
test('预览过期：已有关联而原行已删，不写旧任务', async t => {
  const app = await previewThenElsewhere(t, text => text.replace('- [ ] 整理论文', '撤销这个安排'));
  assert.equal(app.state.taskSaves.length, 0); assert.equal(app.tasks.size, 0); assert.match(app.state.messages.at(-1), /预览作废/);
});
test('没人改过：任务先失败两次再成功，同一张卡、同一编号、只有一条', async t => {
  const ids = []; const tasks = new Map();
  const app = await boot(t, { tasks, notes: [sample()], saveTask: async item => { ids.push(item.id); if (ids.length < 3) return { ok: false, error: '清单存不了。' }; tasks.set(item.id, { ...item, status: 'active' }); return { ok: true }; } });
  await app.openFirst(); await app.click('#nbTodos [data-nb="plan"]');
  for (let round = 0; round < 3; round += 1) { assert.ok(app.find('[data-nb-form="plan"]')); app.submit(); await wait(40); }
  assert.equal(new Set(ids).size, 1); assert.equal(ids.length, 3); assert.equal(tasks.size, 1); assert.equal(app.find('.nb-sheet'), null);
  const [note] = app.store.notes('guest'); assert.equal(note.links.length, 1); assert.equal(note.revision, 2);
});

const MANY = '- [ ] 查文献\n- [ ] 查文献\n- [x] 查文献\n';
/** 把前 count 条同文待办排进日程并做完。 */
async function finishSame(t, count) {
  const app = await boot(t, { notes: [sample(MANY)] }); await app.openFirst();
  for (let index = 0; index < count; index += 1) { await app.click('#nbTodos [data-nb="plan"]'); app.submit(); await wait(40); }
  assert.equal(app.state.taskSaves.length, count);
  for (const task of app.tasks.values()) task.status = 'completed';
  app.panel.tasksChanged({ completed: true }); await wait(60);
  const links = () => app.store.notes('guest')[0].links.map(link => Boolean(link.completedAt));
  const tick = async () => { const area = app.find('[data-nb-field="markdown"]'); area.setRangeText('- [x] 查文献', area.selectionStart, area.selectionEnd, 'end'); area.dispatchEvent(new app.window.Event('input', { bubbles: true })); await wait(400); await app.panel.flush(); await wait(40); };
  return { ...app, links, tick };
}
test('原本就勾着的同名行不算核对：一直待核，刷新后也在', async t => {
  const app = await finishSame(t, 1);
  assert.deepEqual(app.links(), [false]); assert.equal(app.store.notes('guest')[0].markdown, MANY); assert.ok(app.find('[data-nb="locate"]'));
  app.panel.tasksChanged({ completed: true }); await wait(40); assert.ok(app.find('[data-nb="locate"]'));
  const again = await boot(t, { store: app.store, tasks: app.tasks }); await wait(40); assert.match(again.text('#nbList'), /核/); await again.openFirst(); assert.ok(again.find('[data-nb="locate"]')); assert.deepEqual(app.links(), [false]);
});
test('没从待核定位过去就自己勾，不替他认定；定位后改别的字也不算', async t => {
  const app = await finishSame(t, 1); const area = app.find('[data-nb-field="markdown"]');
  area.setSelectionRange(0, 9); await app.tick(); assert.deepEqual(app.links(), [false]); assert.ok(app.find('[data-nb="locate"]'));
  await app.click('[data-nb="locate"]'); app.type('[data-nb-field="markdown"]', `${app.find('[data-nb-field="markdown"]').value}多写一句\n- [x] 查文献\n`); await wait(400); await app.panel.flush(); await wait(40);
  assert.deepEqual(app.links(), [false]); assert.ok(app.find('[data-nb="locate"]'));
});
test('定位后亲手勾上：只核对这一条，另一条仍待核', async t => {
  const app = await finishSame(t, 2); assert.deepEqual(app.links(), [false, false]);
  await app.click('[data-nb="locate"]'); await app.tick(); assert.deepEqual(app.links().sort(), [false, true]); assert.ok(app.find('[data-nb="locate"]'), '另一条还在');
  await app.click('[data-nb="locate"]'); await app.tick(); assert.deepEqual(app.links(), [true, true]); assert.equal(app.find('[data-nb="locate"]'), null);
});
test('「知道了」也只管这一条，正文不动', async t => {
  const app = await finishSame(t, 2); await app.click('[data-nb="dismiss-review"]'); app.panel.tasksChanged({ completed: true }); await wait(40);
  assert.deepEqual(app.links().sort(), [false, true]); assert.ok(app.find('[data-nb="locate"]')); assert.equal(app.store.notes('guest')[0].markdown, MANY);
});
