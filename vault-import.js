/**
 * 从 Obsidian 收笔记：读到的文件和已有的笔记怎么对上、哪些能动、哪些不能动，双链怎么找到人。
 * 纯函数，没有 DOM、没有网络。对得上靠笔记里的 source：{ path 原来的位置, hash 上次收进来时的内容 }。
 */
import { beijingIso, importMarkdown, stableHash } from './notebook-core.js';

/** 再长的一篇，输入框会卡住，搜索也会被拖慢；说明白之后不收。 */
export const MAX_VAULT_NOTE = 500000;
const ROW_DEPTH = 3; // 预览里最多分到「库 / 夹 / 子夹」

export const cleanPath = path => String(path || '').normalize('NFC').replace(/\\/g, '/').split('/').filter(part => part && part !== '.').join('/').slice(-400);
const nameOf = path => path.split('/').pop();
const dirOf = path => path.split('/').slice(0, -1).join('/');
const bare = path => path.replace(/\.(md|markdown|txt)$/i, '');
/** 整个文件夹里只认 .md；单独挑的也认 .txt。点开头的（.obsidian、.trash）是软件自己的东西。 */
export const isNoteFile = path => (path.includes('/') ? /\.(md|markdown)$/i : /\.(md|markdown|txt)$/i).test(path) && !path.split('/').some(part => part.startsWith('.'));

/**
 * files: [{ path, text, at }]。kind：
 *   new 这里没有 · update 只有 Obsidian 那边改过 · same 没变 · both 两边都改过（不动）
 * loose 表示只凭文件名认出来的，位置对不上，动手前要问一声。
 */
export function sortVault(files, notes) {
  const byPath = new Map(); const byName = new Map(); const byTitle = new Map();
  const push = (map, key, note) => { const list = map.get(key); if (list) list.push(note); else map.set(key, [note]); };
  for (const note of notes) {
    if (note.source) { byPath.set(note.source.path, note); push(byName, nameOf(note.source.path), note); }
    push(byTitle, note.title, note);
  }
  const taken = new Set(); const seen = new Set(); const entries = [];
  for (const { path: raw, text, at } of files) {
    const path = cleanPath(raw);
    if (seen.has(path)) continue;
    seen.add(path);
    const hash = stableHash(text);
    const entry = { path, title: bare(nameOf(path)), text, hash, at, kind: 'new', note: null, loose: false };
    entries.push(entry);
    let note = byPath.get(path);
    if (!note) {
      const near = (byName.get(nameOf(path)) || []).filter(item => item.source.path.endsWith(`/${path}`) || path.endsWith(`/${item.source.path}`));
      if (near.length === 1) { [note] = near; entry.loose = !path.includes('/') || !note.source.path.includes('/'); }
    }
    if (note && !taken.has(note.id)) {
      taken.add(note.id);
      entry.note = note;
      const mine = stableHash(note.markdown);
      entry.kind = hash === note.source.hash || hash === mine ? 'same' : mine === note.source.hash ? 'update' : 'both';
      continue;
    }
    const twin = (byTitle.get(entry.title) || []).find(item => !taken.has(item.id) && item.markdown === text);
    if (twin) { taken.add(twin.id); Object.assign(entry, { kind: 'same', note: twin }); }
  }
  return entries;
}
/** 真正要写下去的那一份。时间跟着文件走，目录里才不会整库都挤在今天。 */
export function toSave(entry, now = Date.now()) {
  const at = beijingIso(Number.isFinite(entry.at) && entry.at > 0 ? Math.min(entry.at, now) : now);
  if (entry.kind === 'update') return { note: { ...entry.note, markdown: entry.text, updatedAt: at, source: { path: entry.note.source.path, hash: entry.hash } }, expected: entry.note.revision };
  return { note: { ...importMarkdown(entry.text, entry.path, { now }), createdAt: at, updatedAt: at, source: { path: entry.path, hash: entry.hash } }, expected: 0 };
}

// ---- 文件夹 ----
/** 笔记所在的每一层文件夹，连同里面一共几篇（含子夹）。paths 里没有斜杠的不算在任何夹里。 */
export function foldersOf(paths, depth = Infinity) {
  const all = new Map();
  for (const path of paths) {
    const parts = path.split('/').slice(0, -1);
    for (let n = 1; n <= Math.min(parts.length, depth); n += 1) { const key = parts.slice(0, n).join('/'); all.set(key, (all.get(key) || 0) + 1); }
  }
  return [...all].map(([key, count]) => ({ key, count, name: nameOf(key), depth: key.split('/').length - 1 })).sort((a, b) => a.key.split('/').join('\u0001').localeCompare(b.key.split('/').join('\u0001'), 'zh-Hans-CN', { numeric: true }));
}
export const inFolder = (path, key) => Boolean(path) && path.startsWith(`${key}/`);
export const rowOf = path => dirOf(path).split('/').slice(0, ROW_DEPTH).join('/');
export const vaultRows = entries => foldersOf(entries.map(entry => entry.path), ROW_DEPTH);

// ---- 双链 ----
const key = text => String(text || '').normalize('NFC').trim().toLowerCase();
/** [[名字]]、[[夹/名字]]、[[名字#小节]] 指的是哪一篇。同名的取位置最浅的那篇，和 Obsidian 一样。 */
export function linkIndex(notes) {
  const names = new Map();
  const add = (name, note, depth) => { const id = key(name); if (!id) return; const had = names.get(id); if (!had || depth < had.depth) names.set(id, { note, depth }); };
  for (const note of notes) {
    const parts = note.source ? bare(note.source.path).split('/') : [];
    for (let n = 0; n < parts.length; n += 1) add(parts.slice(n).join('/'), note, parts.length);
    add(note.title, note, parts.length || 1);
  }
  return name => names.get(key(bare(String(name).split(/[#^]/)[0])))?.note || null;
}
/** 哪些笔记提到了这一篇。 */
export function mentionsOf(notes, note, limit = 40) {
  const names = [...new Set([note.title, note.source && bare(nameOf(note.source.path))].map(key).filter(Boolean))];
  if (!names.length) return [];
  const found = [];
  for (const item of notes) {
    if (item.id === note.id || !item.markdown.includes('[[')) continue;
    const hit = [...item.markdown.matchAll(/\[\[([^[\]\n|#^]+)/g)].some(match => names.includes(key(bare(nameOf(match[1])))));
    if (hit) { found.push(item); if (found.length >= limit) break; }
  }
  return found;
}
