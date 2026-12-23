// 从 Obsidian 收笔记：对账规则、双链，以及面板里从选文件到落盘的整条路。
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { exportNotebook, importNotebook, normalizeNote } from '../notebook-core.js';
import { createNotebookPanel } from '../notebook-panel.js';
import { displayTitle, listMarkup, renderMarkdown } from '../notebook-view.js';
import { foldersOf, isNoteFile, linkIndex, mentionsOf, sortVault, toSave } from '../vault-import.js';

const NOW = Date.parse('2026-12-12T10:00:00+08:00');
const DAY = 86400000;
const wait = (ms = 20) => new Promise(resolve => setTimeout(resolve, ms));
const file = (path, text, at = NOW - 9 * DAY) => ({ path, text, at });
const keep = (files, notes = []) => sortVault(files, notes).map(entry => normalizeNote({ ...toSave(entry, NOW).note, revision: 1 }));

test('只认笔记文件：软件自己的目录、附件一律不要', () => {
  assert.ok(isNoteFile('虚构库/课/甲.md') && isNoteFile('乙.txt') && isNoteFile('丙.MARKDOWN'));
  for (const path of ['虚构库/.obsidian/app.md', '虚构库/.trash/旧.md', '虚构库/图.png', '虚构库/日志.txt', '.隐.md']) assert.equal(isNoteFile(path), false, path);
});

test('再收一次：没变的不动，只更新那边改过的，两边都改过的不碰', () => {
  const [a, b, c] = keep([file('库/甲.md', '甲一'), file('库/乙.md', '乙一'), file('库/课/丙.md', '丙一')]);
  assert.equal(a.title, '甲'); assert.equal(a.updatedAt.slice(0, 10), '2026-12-03', '时间跟着文件走');
  const notes = [a, { ...b, markdown: '乙在司序里改过' }, { ...c, markdown: '丙在司序里改过' }];
  const next = sortVault([file('库/甲.md', '甲二'), file('库/乙.md', '乙一'), file('库/课/丙.md', '丙二'), file('库/丁.md', '丁')], notes);
  assert.deepEqual(next.map(entry => entry.kind), ['update', 'same', 'both', 'new']);
  const { note, expected } = toSave(next[0], NOW);
  assert.equal(note.id, a.id); assert.equal(note.markdown, '甲二'); assert.equal(expected, 1);
  assert.equal(sortVault([file('库/甲.md', '甲二')], [normalizeNote(note)])[0].kind, 'same', '更新过就算对上了');
});

test('换个层级选文件夹也认得；同名却不同位置的不会张冠李戴', () => {
  const notes = keep([file('库/课/甲.md', '一'), file('库/读书/甲.md', '二')]);
  assert.equal(sortVault([file('课/甲.md', '一改')], notes)[0].note.id, notes[0].id);
  assert.equal(sortVault([file('甲.md', '三')], notes)[0].kind, 'new', '两篇都叫甲，认不准就当新的');
  const [only] = sortVault([file('甲.md', '三')], notes.slice(0, 1));
  assert.ok(only.kind === 'update' && only.loose, '只凭名字认出来的要先问');
  const own = normalizeNote({ id: 'note-x', revision: 1, title: '手写', markdown: '同一段' });
  assert.equal(sortVault([file('库/手写.md', '同一段')], [own])[0].kind, 'same');
});

test('来处跟着整本备份走，恢复之后还对得上', () => {
  const [note] = keep([file('库/甲.md', '甲一')]);
  const back = importNotebook(JSON.stringify(exportNotebook([note])), { existingNotes: [] }).notes[0];
  assert.deepEqual(back.source, note.source);
  assert.equal('source' in normalizeNote({ id: 'note-y', title: '', markdown: '' }), false);
});

test('文件夹逐层计数；双链按名字、按位置都找得到，反过来也查得到谁提到了它', () => {
  const notes = keep([file('库/课/控制.md', '见 [[感知|那篇]] 和 [[课/规划#二]]'), file('库/课/规划.md', ''), file('库/感知.md', '不提别人')]);
  assert.deepEqual(foldersOf(notes.map(note => note.source.path)).map(({ key, count, depth }) => [key, count, depth]), [['库', 3, 0], ['库/课', 2, 1]]);
  const find = linkIndex(notes);
  assert.equal(find('感知').title, '感知'); assert.equal(find('课/规划#二').title, '规划'); assert.equal(find('没有'), null);
  assert.deepEqual(mentionsOf(notes, notes[2]).map(note => note.title), ['控制']);
  assert.deepEqual(mentionsOf(notes, notes[0]), []);
});

test('预览：文首属性收起、双链是按钮、引用表格分割线都成形，仍然不放行任何外部标签', () => {
  const html = renderMarkdown('---\ntags: [虚构, "<b>"]\nbad: 1\n---\n# 题\n[[甲|别名]] [[缺]] ![[图.png]] [站](https://e.invalid/?a==b==c) ==要紧==\n\n> [!note] 提醒\n> 一句 **重**\n\n| 名 | 数 |\n|---|---:|\n| [[甲\\|乙]] | 1 |\n\n---\n- [ ] 做', line => `<i data-line="${line}"></i>`, { known: name => name === '甲' });
  assert.doesNotMatch(html, /<(img|a|script|b|iframe)[\s>]/i); assert.doesNotMatch(html, /bad: 1/);
  assert.match(html, /nb-tags"><span>虚构<\/span><span>&lt;b&gt;<\/span>/);
  assert.match(html, /<button type="button" class="nb-wiki" data-nb="wiki" data-name="甲">别名<\/button>/);
  assert.match(html, /nb-wiki is-missing" data-nb="wiki" data-name="缺"/); assert.match(html, /附件「图\.png」还在 Obsidian 里/);
  assert.match(html, /data-url="https:\/\/e\.invalid\/\?a==b==c"/); assert.match(html, /<mark>要紧<\/mark>/);
  assert.match(html, /<blockquote class="nb-call"><p class="nb-call-name">提醒<\/p><p>一句 <strong>重<\/strong><\/p><\/blockquote>/);
  assert.match(html, /<th>名<\/th><th>数<\/th>.*data-name="甲">乙<\/button><\/td><td>1<\/td>/s); assert.match(html, /<hr>/);
  assert.match(html, /data-line="16"/, '行号仍是原文里的行号');
  const note = { id: 'n', title: '', markdown: '---\ntags: a\n---\n第一句\n> 引', updatedAt: '' };
  assert.equal(displayTitle(note), '第一句');
  assert.match(listMarkup({ notes: [note], total: 9, reviews: new Set(), more: 8 }), /下面还有 8 篇/);
});

function memory() {
  const rows = new Map(); const control = { rows, batches: [], failAt: 0 };
  const save = async (note, expected) => { const had = rows.get(note.id); if ((had?.revision || 0) !== expected) return { ok: false, current: had || null }; const next = { ...normalizeNote(note), revision: expected + 1 }; rows.set(note.id, next); return { ok: true, note: next }; };
  control.open = () => ({
    list: async () => [...rows.values()].map(note => normalizeNote(note)), get: async id => (rows.has(id) ? normalizeNote(rows.get(id)) : null), save, close: async () => {},
    async saveMany(jobs) { control.batches.push(jobs.length); if (control.failAt && control.batches.length === control.failAt) throw new Error('浏览器本地存储空间已满。'); return Promise.all(jobs.map(job => save(job.note, job.expected))); },
  });
  return control;
}
async function boot(t, { confirm = () => true } = {}) {
  const { window } = new JSDOM('<body><div id="n" hidden></div></body>', { url: 'http://localhost/' });
  t.after(() => window.close());
  const store = memory(); const said = [];
  const host = window.document.querySelector('#n');
  const panel = createNotebookPanel({ host, scope: () => 'guest', openStore: store.open, now: () => NOW, confirm, tell: text => said.push(text), copy: async () => true, download() {}, courses: () => [], slots: [['chen', '晨']], logOf: () => null, tasks: { get: () => null, when: () => '', save: async () => ({ ok: true }) } });
  panel.show(true); await wait();
  const pick = async (kind, files) => {
    const input = host.querySelector(`[data-nb-file="${kind}"]`);
    const list = files.map(([path, text]) => { const made = new window.File([text], path.split('/').pop(), { lastModified: NOW - DAY }); made.text = async () => text; Object.defineProperty(made, 'webkitRelativePath', { value: path.includes('/') ? path : '' }); return made; });
    Object.defineProperty(input, 'files', { value: list, configurable: true }); Object.defineProperty(input, 'value', { value: '', writable: true, configurable: true });
    input.dispatchEvent(new window.Event('change', { bubbles: true })); await wait(40);
  };
  const submit = async () => { host.querySelector('[data-nb-form="vault"]').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })); await wait(40); };
  return { window, host, store, said, pick, submit, find: selector => host.querySelector(selector), texts: selector => [...host.querySelectorAll(selector)].map(el => el.textContent) };
}

test('选整个文件夹：先给看，按夹去掉不要的，点了才写；目录能按夹筛', async t => {
  const app = await boot(t);
  await app.pick('dir', [['库/甲.md', '见 [[丙]]'], ['库/课/丙.md', '丙'], ['库/私/丁.md', '丁'], ['库/.obsidian/x.md', 'x'], ['库/图.png', '']]);
  assert.equal(app.store.rows.size, 0, '没点之前一篇都不写'); assert.match(app.find('.nb-sheet').textContent, /3 篇这里还没有/);
  const row = app.find('[data-nb-row="库/私"]'); row.checked = false; row.dispatchEvent(new app.window.Event('change', { bubbles: true }));
  assert.match(app.find('.nb-sheet .primary-button').textContent, /收下 2 篇/); assert.equal(app.find('[data-nb-row="库"]').indeterminate, true);
  await app.submit();
  assert.deepEqual([...app.store.rows.values()].map(note => note.title).sort(), ['丙', '甲']); assert.match(app.said.at(-1), /收下了 2 篇/); assert.equal(app.find('.nb-sheet'), null);
  const filter = app.find('[data-nb-course]'); filter.value = 'dir:库/课'; filter.dispatchEvent(new app.window.Event('change', { bubbles: true }));
  assert.deepEqual(app.texts('.nb-entry strong'), ['丙']);
  filter.value = ''; filter.dispatchEvent(new app.window.Event('change', { bubbles: true }));
  [...app.host.querySelectorAll('.nb-entry')].find(el => /甲/.test(el.textContent)).click(); await wait();
  app.find('#nbRead .nb-wiki').click(); await wait();
  assert.equal(app.find('.nb-title').value, '丙'); assert.match(app.find('.nb-back-links').textContent, /提到这一篇的甲/);
  await app.pick('dir', [['库/甲.md', '见 [[丙]]'], ['库/课/丙.md', '丙二']]);
  assert.match(app.find('.nb-sheet').textContent, /1 篇在 Obsidian 里改过，1 篇没变/); await app.submit();
  assert.equal(app.store.rows.size, 2); assert.match(app.find('#nbRead').textContent, /丙二/, '开着的那篇跟着更新');
});

test('中途存不下：说清收了多少，接着收不会重复', async t => {
  const app = await boot(t); app.store.failAt = 2;
  await app.pick('dir', Array.from({ length: 230 }, (_, n) => [`库/${n}.md`, `第 ${n}`]));
  await app.submit();
  assert.equal(app.store.rows.size, 100); assert.match(app.find('.nb-error').textContent, /已收 100 篇.*已满/); assert.match(app.find('.nb-sheet .primary-button').textContent, /收下 130 篇/);
  await app.submit(); assert.equal(app.store.rows.size, 230); assert.equal(app.texts('.nb-entry').length, 80, '目录一次只画一截');
});

test('只挑一篇：直接打开；两边都改过时不肯就什么都不动', async t => {
  let answer = true; const app = await boot(t, { confirm: () => answer });
  await app.pick('md', [['甲.md', '一']]); assert.equal(app.find('.nb-title').value, '甲'); assert.ok(app.find('#nbRead'));
  await app.pick('md', [['甲.md', '一']]); assert.match(app.said.at(-1), /内容没变/); assert.equal(app.store.rows.size, 1);
  const [note] = app.store.rows.values(); app.store.rows.set(note.id, { ...note, markdown: '我改的', revision: 2 });
  app.find('[data-nb="back"]').click(); await wait(); app.host.hidden = true; await wait();
  answer = false; await app.pick('md', [['甲.md', '二']]);
  assert.equal(app.store.rows.size, 1); assert.equal([...app.store.rows.values()][0].markdown, '我改的');
});
