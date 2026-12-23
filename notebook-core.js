/**
 * 草堂笔记纯逻辑模块（第三阶段）：Markdown 待办识别、稳定任务关联、完成回写、检索与导入导出。
 * 纯函数无 DOM、无网络请求、无模型调用；任务关联元数据仅保存在笔记侧 links[]，不污染日程快照。
 */

export const NOTEBOOK_SCHEMA_VERSION = 1;
export const NOTE_ID_PREFIX = 'note-';
export const NOTEBOOK_LINK_PREFIX = 'lnk-';
export const NOTEBOOK_TASK_PREFIX = 't-note-';
export const MAX_NOTEBOOK_IMPORT = 20000;

const FENCE_OPEN_RE = /^\s{0,3}(`{3,}|~{3,})(.*)$/;
const HEADING_RE = /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/;
const TODO_RE = /^(\s*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\]\s+)(.+?)\s*$/;
const SAFE_ID_RE = /^[A-Za-z0-9._:-]{1,80}$/;
const ISO_TIMESTAMP_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|([+-])(\d{2}):(\d{2}))$/;

function isValidIsoTimestamp(value) {
  if (typeof value !== 'string') return false;
  const match = value.match(ISO_TIMESTAMP_RE);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] === undefined ? 0 : Number(match[6]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59) return false;
  if (match[7] !== 'Z') {
    const tzHour = Number(match[9]);
    const tzMin = Number(match[10]);
    if (tzHour < 0 || tzHour > 23 || tzMin < 0 || tzMin > 59) return false;
  }
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
    return false;
  }
  return Number.isFinite(Date.parse(value));
}

export class NotebookError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'NotebookError';
    this.code = code;
    this.details = details;
  }
}

export function beijingIso(ms = Date.now()) {
  const ts = Number.isFinite(ms) ? ms : Date.now();
  return `${new Date(ts + 8 * 3600000).toISOString().slice(0, 19)}+08:00`;
}

/** 双路 FNV-1a 64-bit（16 位十六进制）确定性哈希：跨浏览器与 Node 字节级一致。 */
export function stableHash(text) {
  const input = String(text ?? '');
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    h1 ^= code & 0xff;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h1 ^= (code >>> 8) & 0xff;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= code ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

function makeOpaqueId(prefix, seed = '') {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function' && !seed) {
    return `${prefix}${cryptoObj.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }
  const rnd = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${seed}`;
  return `${prefix}${stableHash(rnd).slice(0, 12)}`;
}

export function normalizeCourseRef(course) {
  if (!course || typeof course !== 'object' || Array.isArray(course)) return null;
  const planId = typeof course.planId === 'string' ? course.planId.trim().slice(0, 120) : '';
  const version = typeof course.version === 'string' ? course.version.trim().slice(0, 64) : '';
  const courseId = typeof course.courseId === 'string' ? course.courseId.trim().slice(0, 64) : '';
  const title = typeof course.title === 'string' ? course.title.trim().slice(0, 120) : '';
  if (!planId || !version || !courseId) return null;
  return { planId, version, courseId, title };
}

function normalizeLinkEntry(link) {
  if (!link || typeof link !== 'object' || Array.isArray(link)) return null;
  const linkId = typeof link.linkId === 'string' ? link.linkId.trim() : '';
  const taskId = typeof link.taskId === 'string' ? link.taskId.trim() : '';
  const text = typeof link.text === 'string' ? link.text.trim() : '';
  const line = Number(link.line);
  if (!linkId || !taskId || !text || !Number.isInteger(line) || line < 1) return null;
  return {
    linkId,
    taskId,
    line,
    text,
    rawLine: typeof link.rawLine === 'string' ? link.rawLine : '',
    occurrence: Number.isInteger(link.occurrence) && link.occurrence >= 1 ? link.occurrence : 1,
    totalSameText: Number.isInteger(link.totalSameText) && link.totalSameText >= 1 ? link.totalSameText : 1,
    contextBefore: typeof link.contextBefore === 'string' ? link.contextBefore.slice(0, 120) : '',
    contextAfter: typeof link.contextAfter === 'string' ? link.contextAfter.slice(0, 120) : '',
    attachedRevision: Number.isInteger(link.attachedRevision) && link.attachedRevision >= 0 ? link.attachedRevision : 0,
    attachedAt: typeof link.attachedAt === 'string' && link.attachedAt ? link.attachedAt : beijingIso(),
    completedAt: typeof link.completedAt === 'string' && link.completedAt ? link.completedAt : null,
  };
}

/** 从别处（Obsidian）收来的笔记记着原来的位置和收进来时的内容，下次才对得上。 */
function normalizeSource(source) {
  const path = typeof source?.path === 'string' ? source.path.trim().slice(0, 400) : '';
  const hash = typeof source?.hash === 'string' ? source.hash.trim().slice(0, 64) : '';
  return path && hash ? { path, hash } : null;
}

export function normalizeNote(raw, { now = Date.now() } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new NotebookError('INVALID_NOTE', '笔记记录必须是对象。');
  }
  const at = beijingIso(now);
  const id = typeof raw.id === 'string' && SAFE_ID_RE.test(raw.id.trim()) ? raw.id.trim() : makeOpaqueId(NOTE_ID_PREFIX);
  const revision = Number.isInteger(raw.revision) && raw.revision >= 0 ? raw.revision : 0;
  const title = typeof raw.title === 'string' ? raw.title.slice(0, 200) : '';
  const markdown = typeof raw.markdown === 'string' ? raw.markdown : '';
  const course = normalizeCourseRef(raw.course);
  const focusLogId = typeof raw.focusLogId === 'string' && raw.focusLogId.trim() ? raw.focusLogId.trim().slice(0, 80) : null;
  const taskId = typeof raw.taskId === 'string' && raw.taskId.trim() ? raw.taskId.trim().slice(0, 80) : null;
  const links = [];
  const seenLinkIds = new Set();
  const seenTaskIds = new Set();
  for (const item of Array.isArray(raw.links) ? raw.links : []) {
    const clean = normalizeLinkEntry(item);
    if (!clean || seenLinkIds.has(clean.linkId) || seenTaskIds.has(clean.taskId)) continue;
    seenLinkIds.add(clean.linkId);
    seenTaskIds.add(clean.taskId);
    links.push(clean);
  }
  const source = normalizeSource(raw.source);
  const createdAt = typeof raw.createdAt === 'string' && raw.createdAt.trim() ? raw.createdAt.trim() : at;
  const updatedAt = typeof raw.updatedAt === 'string' && raw.updatedAt.trim() ? raw.updatedAt.trim() : createdAt;
  return {
    id,
    revision,
    title,
    markdown,
    course,
    focusLogId,
    taskId,
    links,
    ...(source ? { source } : {}),
    createdAt,
    updatedAt,
  };
}

export function newNote({ title = '', markdown = '', course = null, focusLogId = null, taskId = null, id = '', now = Date.now() } = {}) {
  const at = beijingIso(now);
  const cleanId = typeof id === 'string' && SAFE_ID_RE.test(id.trim()) ? id.trim() : makeOpaqueId(NOTE_ID_PREFIX);
  return {
    id: cleanId,
    revision: 0,
    title: typeof title === 'string' ? title.trim().slice(0, 200) : '',
    markdown: typeof markdown === 'string' ? markdown : '',
    course: normalizeCourseRef(course),
    focusLogId: typeof focusLogId === 'string' && focusLogId.trim() ? focusLogId.trim().slice(0, 80) : null,
    taskId: typeof taskId === 'string' && taskId.trim() ? taskId.trim().slice(0, 80) : null,
    links: [],
    createdAt: at,
    updatedAt: at,
  };
}

export function searchNotes(notes, query) {
  const list = Array.isArray(notes) ? notes : [];
  if (query === null || query === undefined || query === '') return [...list];

  let rawText = '';
  let filterCourseId = '';
  let filterPlanId = '';
  let filterVersion = '';

  if (typeof query === 'string') {
    rawText = query.trim();
  } else if (typeof query === 'object' && !Array.isArray(query)) {
    rawText = typeof query.text === 'string' ? query.text.trim() : '';
    filterCourseId = typeof query.courseId === 'string' ? query.courseId.trim() : '';
    filterPlanId = typeof query.planId === 'string' ? query.planId.trim() : '';
    filterVersion = typeof query.version === 'string' ? query.version.trim() : '';
  } else {
    throw new NotebookError('INVALID_QUERY', '检索参数必须是字符串或筛选对象。');
  }

  const terms = rawText ? rawText.toLowerCase().split(/\s+/).filter(Boolean) : [];
  if (!terms.length && !filterCourseId && !filterPlanId && !filterVersion) return [...list];

  return list.filter((note) => {
    if (!note || typeof note !== 'object') return false;
    const course = note.course || {};
    if (filterCourseId && course.courseId !== filterCourseId) return false;
    if (filterPlanId && course.planId !== filterPlanId) return false;
    if (filterVersion && course.version !== filterVersion) return false;
    if (!terms.length) return true;
    const haystack = [
      note.title || '',
      note.markdown || '',
      course.title || '',
      course.courseId || '',
      course.planId || '',
      course.version || '',
    ]
      .join('\n')
      .toLowerCase();
    return terms.every((token) => haystack.includes(token));
  });
}

function scanLinesWithFences(markdown) {
  const raw = String(markdown ?? '');
  const lines = [];
  const rows = [];
  let fence = null;
  let pos = 0;
  let lineNo = 0;

  while (true) {
    const nl = raw.indexOf('\n', pos);
    const hasNl = nl >= 0;
    const isCrlf = hasNl && nl > pos && raw.charCodeAt(nl - 1) === 13;
    const lineEnd = hasNl ? (isCrlf ? nl - 1 : nl) : raw.length;
    const rawLine = raw.slice(pos, lineEnd);
    const eol = hasNl ? (isCrlf ? '\r\n' : '\n') : '';
    lineNo += 1;
    lines.push(rawLine);

    if (fence) {
      const closeRe = new RegExp(`^\\s{0,3}${fence.char}{${fence.len},}\\s*$`);
      if (closeRe.test(rawLine)) {
        fence = null;
        rows.push({ line: lineNo, rawLine, start: pos, end: lineEnd, eol, inFence: true, isFenceBoundary: true });
      } else {
        rows.push({ line: lineNo, rawLine, start: pos, end: lineEnd, eol, inFence: true, isFenceBoundary: false });
      }
    } else {
      const openMatch = rawLine.match(FENCE_OPEN_RE);
      if (openMatch) {
        const marker = openMatch[1];
        const info = openMatch[2] || '';
        if (!(marker[0] === '`' && info.includes('`'))) {
          fence = { char: marker[0], len: marker.length };
          rows.push({ line: lineNo, rawLine, start: pos, end: lineEnd, eol, inFence: true, isFenceBoundary: true });
        } else {
          rows.push({ line: lineNo, rawLine, start: pos, end: lineEnd, eol, inFence: false, isFenceBoundary: false });
        }
      } else {
        rows.push({ line: lineNo, rawLine, start: pos, end: lineEnd, eol, inFence: false, isFenceBoundary: false });
      }
    }

    if (!hasNl) break;
    pos = nl + 1;
  }

  return { rows, lines };
}

export function listTodos(markdown) {
  if (markdown === null || markdown === undefined) return [];
  if (typeof markdown !== 'string') {
    throw new NotebookError('INVALID_MARKDOWN', '笔记正文必须是字符串。');
  }
  const { rows } = scanLinesWithFences(markdown);
  const todos = [];
  for (const row of rows) {
    if (row.inFence) continue;
    const match = row.rawLine.match(TODO_RE);
    if (!match) continue;
    todos.push({
      line: row.line,
      text: match[4].trim(),
      checked: match[2].toLowerCase() === 'x',
    });
  }
  return todos;
}

function occurrenceInfo(todos, lineNo, text) {
  const sameText = todos.filter((item) => item.text === text);
  const idx = sameText.findIndex((item) => item.line === lineNo);
  return {
    occurrence: idx >= 0 ? idx + 1 : 1,
    totalSameText: sameText.length || 1,
  };
}

function findExistingLinkForLine(links, lineNo, text, occurrence, totalSameText) {
  for (const link of links) {
    if (link.line === lineNo && link.text === text) {
      if (totalSameText === 1 || link.occurrence === occurrence) return link;
    }
  }
  if (totalSameText === 1) {
    const relocated = links.filter((link) => link.text === text && (link.totalSameText ?? 1) === 1);
    if (relocated.length === 1) return relocated[0];
  }
  return null;
}

export function prepareTodo(note, line) {
  if (!note || typeof note !== 'object') {
    throw new NotebookError('INVALID_NOTE', '准备关联时缺少有效笔记对象。');
  }
  const lineNo = Number(line);
  if (!Number.isInteger(lineNo) || lineNo < 1) {
    throw new NotebookError('INVALID_LINE', '清单行号必须是大于等于 1 的整数。');
  }
  const markdown = typeof note.markdown === 'string' ? note.markdown : '';
  const todos = listTodos(markdown);
  const target = todos.find((item) => item.line === lineNo);
  if (!target) {
    throw new NotebookError('NOT_A_TODO', '指定行不是可关联的 Markdown 待办项（可能位于代码块内或非任务行）。', { line: lineNo });
  }
  if (target.checked) {
    throw new NotebookError('TODO_ALREADY_COMPLETED', '该条待办已完成，不能再转为未完成行动。', { line: lineNo });
  }

  const { lines } = scanLinesWithFences(markdown);
  const rawLine = lines[lineNo - 1] ?? '';
  const contextBefore = lineNo > 1 ? String(lines[lineNo - 2] ?? '').trim().slice(0, 120) : '';
  const contextAfter = lineNo < lines.length ? String(lines[lineNo] ?? '').trim().slice(0, 120) : '';
  const { occurrence, totalSameText } = occurrenceInfo(todos, lineNo, target.text);
  const links = Array.isArray(note.links) ? note.links : [];
  const existing = findExistingLinkForLine(links, lineNo, target.text, occurrence, totalSameText);

  const noteId = typeof note.id === 'string' ? note.id : '';
  const noteRevision = Number.isInteger(note.revision) ? note.revision : 0;
  const seed = `${noteId}|r${noteRevision}|L${lineNo}|occ${occurrence}|${target.text}`;
  const digest = stableHash(seed);

  return {
    linkId: existing ? existing.linkId : `${NOTEBOOK_LINK_PREFIX}${digest.slice(0, 12)}`,
    taskId: existing ? existing.taskId : `${NOTEBOOK_TASK_PREFIX}${digest.slice(0, 12)}`,
    line: lineNo,
    text: target.text,
    noteId,
    noteRevision,
    rawLine,
    occurrence,
    totalSameText,
    contextBefore,
    contextAfter,
    markdownHash: stableHash(markdown),
    alreadyLinked: Boolean(existing),
  };
}

function buildLinkRecord(draft, noteRevision, attachedAt) {
  return {
    linkId: draft.linkId,
    taskId: draft.taskId,
    line: draft.line,
    text: draft.text,
    rawLine: typeof draft.rawLine === 'string' ? draft.rawLine : '',
    occurrence: Number.isInteger(draft.occurrence) ? draft.occurrence : 1,
    totalSameText: Number.isInteger(draft.totalSameText) ? draft.totalSameText : 1,
    contextBefore: typeof draft.contextBefore === 'string' ? draft.contextBefore : '',
    contextAfter: typeof draft.contextAfter === 'string' ? draft.contextAfter : '',
    attachedRevision: noteRevision,
    attachedAt,
    completedAt: null,
  };
}

export function attachTodo(note, draft, { now = Date.now() } = {}) {
  const cleanNote = normalizeNote(note, { now });
  if (!draft || typeof draft !== 'object' || !draft.linkId || !draft.taskId || !draft.text) {
    throw new NotebookError('INVALID_DRAFT', '缺少有效的待办预览草稿。');
  }
  if (draft.noteId !== cleanNote.id || draft.noteRevision !== cleanNote.revision || draft.markdownHash !== stableHash(cleanNote.markdown)) {
    throw new NotebookError('STALE_DRAFT', '笔记在预览后已发生修改或保存版本已变化，请重新预览再关联。', {
      expectedRevision: draft.noteRevision,
      currentRevision: cleanNote.revision,
    });
  }
  const todos = listTodos(cleanNote.markdown);
  const current = todos.find((item) => item.line === draft.line);
  if (!current || current.text !== draft.text || current.checked) {
    throw new NotebookError('STALE_DRAFT', '该条待办位置或内容已变化，请重新预览。', { line: draft.line });
  }

  const at = beijingIso(now);
  const entry = buildLinkRecord(draft, cleanNote.revision, at);
  const idx = cleanNote.links.findIndex((item) => item.linkId === draft.linkId || item.taskId === draft.taskId);
  const links = [...cleanNote.links];
  if (idx >= 0) {
    links[idx] = { ...links[idx], ...entry, attachedAt: links[idx].attachedAt || at };
  } else {
    links.push(entry);
  }
  return { ...cleanNote, links, updatedAt: at };
}

/**
 * 故障恢复：当日程任务（taskId）已经落盘成功，但笔记写回 links[] 因并发冲突失败时，
 * 在最新版本的笔记中重新安全定位唯一未完成待办行，避免产生重复日程或错勾同名行。
 */
export function recoverTodoLink(latestNote, draft, { now = Date.now() } = {}) {
  const cleanNote = normalizeNote(latestNote, { now });
  if (!draft || typeof draft !== 'object' || !draft.taskId || !draft.text) {
    return { status: 'needs_review', note: cleanNote, reason: '缺少有效的任务草稿信息，请手动定位关联。', candidates: [] };
  }
  if (cleanNote.links.some((item) => item.taskId === draft.taskId)) {
    return { status: 'unchanged', note: cleanNote };
  }
  const todos = listTodos(cleanNote.markdown);
  const exact = todos.filter((item) => item.text === draft.text);
  if (exact.length === 1 && (draft.totalSameText ?? 1) <= 1 && !exact[0].checked) {
    const at = beijingIso(now);
    const { lines } = scanLinesWithFences(cleanNote.markdown);
    const relocated = exact[0];
    const entry = {
      linkId: draft.linkId || `${NOTEBOOK_LINK_PREFIX}${stableHash(`${cleanNote.id}|${draft.taskId}`).slice(0, 12)}`,
      taskId: draft.taskId,
      line: relocated.line,
      text: relocated.text,
      rawLine: lines[relocated.line - 1] ?? '',
      occurrence: 1,
      totalSameText: 1,
      contextBefore: relocated.line > 1 ? String(lines[relocated.line - 2] ?? '').trim().slice(0, 120) : '',
      contextAfter: relocated.line < lines.length ? String(lines[relocated.line] ?? '').trim().slice(0, 120) : '',
      attachedRevision: cleanNote.revision,
      attachedAt: at,
      completedAt: null,
    };
    return {
      status: 'recovered',
      line: relocated.line,
      note: { ...cleanNote, links: [...cleanNote.links, entry], updatedAt: at },
    };
  }
  return {
    status: 'needs_review',
    note: cleanNote,
    reason: '笔记并发更新后无法唯一自动重新定位原待办行，请人工核对定位。',
    candidates: todos.filter((item) => !item.checked),
  };
}

export function completeTodo(note, taskId, { now = Date.now() } = {}) {
  const cleanNote = normalizeNote(note, { now });
  const targetTaskId = typeof taskId === 'string' ? taskId.trim() : '';
  if (!targetTaskId) {
    return { status: 'missing', note: cleanNote, reason: '缺少任务编号，无法核对回写。', candidates: [] };
  }
  const linkIdx = cleanNote.links.findIndex((item) => item.taskId === targetTaskId);
  if (linkIdx < 0) {
    return { status: 'missing', note: cleanNote, reason: '该笔记中没有对应任务编号的关联记录。', candidates: [] };
  }

  const link = cleanNote.links[linkIdx];
  const todos = listTodos(cleanNote.markdown);
  const matches = todos.filter((item) => item.text === link.text);

  if (matches.length !== 1 || (link.totalSameText ?? 1) > 1) {
    const reason =
      matches.length > 1 || (link.totalSameText ?? 1) > 1
        ? `笔记中存在多条或曾存在同名待办「${link.text}」，行号不足以唯一确认，请人工定位勾选。`
        : `未找到与「${link.text}」完全一致的待办行（可能已改写、拆行、删除或移入代码块），请人工定位。`;
    return {
      status: 'needs_review',
      note: cleanNote,
      reason,
      candidates: matches.length ? matches : todos.filter((item) => !item.checked),
    };
  }

  const matched = matches[0];
  if (matched.checked) {
    return { status: 'unchanged', note: cleanNote, line: matched.line };
  }

  const { rows } = scanLinesWithFences(cleanNote.markdown);
  const targetRow = rows[matched.line - 1];
  const rawLine = targetRow?.rawLine;
  const parsed = rawLine?.match(TODO_RE);
  if (!targetRow || !parsed) {
    return {
      status: 'needs_review',
      note: cleanNote,
      reason: '目标行结构发生变化，请人工定位勾选。',
      candidates: todos.filter((item) => !item.checked),
    };
  }

  const boxIndex = targetRow.start + parsed[1].length;
  if (cleanNote.markdown[boxIndex] !== ' ') {
    return {
      status: 'needs_review',
      note: cleanNote,
      reason: '目标复选框状态异常，请人工定位勾选。',
      candidates: todos.filter((item) => !item.checked),
    };
  }

  const nextMarkdown = `${cleanNote.markdown.slice(0, boxIndex)}x${cleanNote.markdown.slice(boxIndex + 1)}`;
  const at = beijingIso(now);
  const links = cleanNote.links.map((item, idx) =>
    idx === linkIdx ? { ...item, line: matched.line, completedAt: item.completedAt || at } : item,
  );
  return {
    status: 'updated',
    line: matched.line,
    note: { ...cleanNote, markdown: nextMarkdown, links, updatedAt: at },
  };
}

export function exportMarkdown(note) {
  if (!note || typeof note !== 'object' || typeof note.markdown !== 'string') {
    throw new NotebookError('INVALID_NOTE', '无法导出：缺少笔记正文。');
  }
  return note.markdown;
}

export function importMarkdown(text, filename = '', { now = Date.now() } = {}) {
  if (typeof text !== 'string') {
    throw new NotebookError('INVALID_MARKDOWN', 'Markdown 内容必须是字符串。');
  }
  const baseName = typeof filename === 'string'
    ? filename.split(/[/\\]/).pop().replace(/\.(md|markdown|txt)$/i, '').trim()
    : '';
  let title = baseName;
  if (!title) {
    const { rows } = scanLinesWithFences(text);
    for (const row of rows) {
      if (row.inFence) continue;
      const heading = row.rawLine.match(HEADING_RE);
      if (heading && heading[1].trim()) {
        title = heading[1].trim();
        break;
      }
    }
  }
  return newNote({ title: title || '未命名笔记', markdown: text, now });
}

export function exportNotebook(notes) {
  if (!Array.isArray(notes)) {
    throw new NotebookError('INVALID_NOTEBOOK', '导出参数必须是笔记数组。');
  }
  return {
    schema_version: NOTEBOOK_SCHEMA_VERSION,
    notes: notes.map((note) => normalizeNote(note)),
  };
}

function sameCourse(a, b) {
  const ca = normalizeCourseRef(a);
  const cb = normalizeCourseRef(b);
  if (!ca && !cb) return true;
  if (!ca || !cb) return false;
  return ca.planId === cb.planId && ca.version === cb.version && ca.courseId === cb.courseId;
}

function sameNoteContent(a, b) {
  return (a.title || '') === (b.title || '') && (a.markdown || '') === (b.markdown || '') && sameCourse(a.course, b.course);
}

function failImportField(index, field, reason) {
  const pos = index + 1;
  throw new NotebookError('INVALID_NOTEBOOK', `第 ${pos} 篇笔记的 ${field} ${reason}。`, {
    noteIndex: pos,
    field,
  });
}

function validateStrictOptionalId(value, index, field) {
  if (value === undefined || value === null) return;
  if (typeof value !== 'string') failImportField(index, field, '无效');
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 80) failImportField(index, field, '无效');
}

function validateStrictCourse(course, index) {
  if (course === undefined || course === null) return;
  if (typeof course !== 'object' || Array.isArray(course)) {
    failImportField(index, 'course', '必须是对象或 null');
  }
  const planId = typeof course.planId === 'string' ? course.planId.trim() : '';
  if (!planId || planId.length > 120) failImportField(index, 'course.planId', '缺失或无效');
  const version = typeof course.version === 'string' ? course.version.trim() : '';
  if (!version || version.length > 64) failImportField(index, 'course.version', '缺失或无效');
  const courseId = typeof course.courseId === 'string' ? course.courseId.trim() : '';
  if (!courseId || courseId.length > 64) failImportField(index, 'course.courseId', '缺失或无效');
  if (course.title !== undefined && typeof course.title !== 'string') {
    failImportField(index, 'course.title', '必须是字符串');
  }
}

function validateStrictLinks(links, index) {
  if (links === undefined) return;
  if (!Array.isArray(links)) failImportField(index, 'links', '必须是数组');
  const seenLinkIds = new Set();
  const seenTaskIds = new Set();
  for (let j = 0; j < links.length; j += 1) {
    const item = links[j];
    const prefix = `links[${j}]`;
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      failImportField(index, prefix, '必须是对象');
    }
    const lid = typeof item.linkId === 'string' ? item.linkId.trim() : '';
    if (!lid || lid.length > 80) failImportField(index, `${prefix}.linkId`, '缺失或无效');
    const tid = typeof item.taskId === 'string' ? item.taskId.trim() : '';
    if (!tid || tid.length > 80) failImportField(index, `${prefix}.taskId`, '缺失或无效');
    if (typeof item.text !== 'string' || !item.text.trim()) {
      failImportField(index, `${prefix}.text`, '缺失或无效');
    }
    if (!Number.isInteger(item.line) || item.line < 1) {
      failImportField(index, `${prefix}.line`, '必须是大于等于 1 的整数');
    }
    if (seenLinkIds.has(lid)) failImportField(index, `${prefix}.linkId`, '存在重复');
    if (seenTaskIds.has(tid)) failImportField(index, `${prefix}.taskId`, '存在重复');
    seenLinkIds.add(lid);
    seenTaskIds.add(tid);

    if (item.rawLine !== undefined && typeof item.rawLine !== 'string') {
      failImportField(index, `${prefix}.rawLine`, '必须是字符串');
    }
    if (item.occurrence !== undefined && (!Number.isInteger(item.occurrence) || item.occurrence < 1)) {
      failImportField(index, `${prefix}.occurrence`, '必须是大于等于 1 的整数');
    }
    if (item.totalSameText !== undefined && (!Number.isInteger(item.totalSameText) || item.totalSameText < 1)) {
      failImportField(index, `${prefix}.totalSameText`, '必须是大于等于 1 的整数');
    }
    if (item.contextBefore !== undefined && typeof item.contextBefore !== 'string') {
      failImportField(index, `${prefix}.contextBefore`, '必须是字符串');
    }
    if (item.contextAfter !== undefined && typeof item.contextAfter !== 'string') {
      failImportField(index, `${prefix}.contextAfter`, '必须是字符串');
    }
    if (item.attachedRevision !== undefined && (!Number.isInteger(item.attachedRevision) || item.attachedRevision < 0)) {
      failImportField(index, `${prefix}.attachedRevision`, '必须是非负整数');
    }
    if (item.attachedAt !== undefined && !isValidIsoTimestamp(item.attachedAt)) {
      failImportField(index, `${prefix}.attachedAt`, '不是合法 ISO 时间戳');
    }
    if (item.completedAt !== undefined && item.completedAt !== null && !isValidIsoTimestamp(item.completedAt)) {
      failImportField(index, `${prefix}.completedAt`, '不是合法 ISO 时间戳');
    }
  }
}

function validateStrictImportNote(raw, index, { now } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new NotebookError('INVALID_NOTEBOOK', `第 ${index + 1} 篇笔记不是合法对象。`, { noteIndex: index + 1 });
  }
  if (typeof raw.id !== 'string' || !SAFE_ID_RE.test(raw.id.trim())) {
    failImportField(index, 'id', '无效或缺失');
  }
  if (raw.revision !== undefined && (!Number.isInteger(raw.revision) || raw.revision < 0)) {
    failImportField(index, 'revision', '必须是非负整数');
  }
  if (typeof raw.title !== 'string') {
    failImportField(index, 'title', '必须是字符串');
  }
  if (typeof raw.markdown !== 'string') {
    failImportField(index, 'markdown', '必须是字符串');
  }
  validateStrictCourse(raw.course, index);
  validateStrictOptionalId(raw.focusLogId, index, 'focusLogId');
  validateStrictOptionalId(raw.taskId, index, 'taskId');
  validateStrictLinks(raw.links, index);
  if (raw.createdAt !== undefined && !isValidIsoTimestamp(raw.createdAt)) {
    failImportField(index, 'createdAt', '不是合法 ISO 时间戳');
  }
  if (raw.updatedAt !== undefined && !isValidIsoTimestamp(raw.updatedAt)) {
    failImportField(index, 'updatedAt', '不是合法 ISO 时间戳');
  }
  return normalizeNote(raw, { now });
}

export function importNotebook(input, { existingNotes = [], sameAccount = false, existingTaskIds = null, now = Date.now() } = {}) {
  let data = input;
  if (typeof input === 'string') {
    try {
      data = JSON.parse(input);
    } catch {
      throw new NotebookError('INVALID_NOTEBOOK', '整本笔记本 JSON 解析失败，请检查文件格式。');
    }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new NotebookError('INVALID_NOTEBOOK', '笔记本导入内容必须是 JSON 对象。');
  }
  if (!Number.isInteger(data.schema_version) || data.schema_version !== NOTEBOOK_SCHEMA_VERSION) {
    throw new NotebookError('INVALID_NOTEBOOK', '仅支持 schema_version = 1 的笔记本格式。');
  }
  if (!Array.isArray(data.notes)) {
    throw new NotebookError('INVALID_NOTEBOOK', '笔记本缺少 notes 数组。');
  }
  if (data.notes.length > MAX_NOTEBOOK_IMPORT) {
    throw new NotebookError('INVALID_NOTEBOOK', `单次最多导入 ${MAX_NOTEBOOK_IMPORT} 篇笔记。`);
  }

  const parsedNotes = [];
  const seenPayloadIds = new Set();
  for (let idx = 0; idx < data.notes.length; idx += 1) {
    const clean = validateStrictImportNote(data.notes[idx], idx, { now });
    if (seenPayloadIds.has(clean.id)) {
      throw new NotebookError('DUPLICATE_NOTE_ID', `导入文件内存在重复笔记 ID「${clean.id}」。`);
    }
    seenPayloadIds.add(clean.id);
    parsedNotes.push(clean);
  }

  const existingList = Array.isArray(existingNotes) ? existingNotes.map((item) => normalizeNote(item, { now })) : [];
  const existingById = new Map(existingList.map((item) => [item.id, item]));
  const taskIdSet = existingTaskIds ? new Set(existingTaskIds) : null;
  const takenIds = new Set(existingById.keys());
  const at = beijingIso(now);

  const readyNotes = [];
  const items = [];
  let createCount = 0;
  let createCopyCount = 0;
  let skipDuplicateCount = 0;
  let detachedLinksCount = 0;

  for (const incoming of parsedNotes) {
    const sameIdNote = existingById.get(incoming.id);
    const contentTwin = sameIdNote && sameNoteContent(sameIdNote, incoming)
      ? sameIdNote
      : existingList.find((item) => sameNoteContent(item, incoming));

    if (contentTwin) {
      skipDuplicateCount += 1;
      items.push({
        action: 'skip_duplicate',
        sourceId: incoming.id,
        targetId: contentTwin.id,
        title: incoming.title,
        reason: '本分区已存在内容完全相同的笔记，已跳过重复导入。',
        note: null,
      });
      continue;
    }

    const needCopy = !sameAccount || Boolean(sameIdNote);
    let nextId = incoming.id;
    if (needCopy || takenIds.has(nextId)) {
      do {
        nextId = makeOpaqueId(NOTE_ID_PREFIX, `${incoming.id}-${readyNotes.length}-${takenIds.size}`);
      } while (takenIds.has(nextId));
    }
    takenIds.add(nextId);

    let nextLinks = [];
    let nextTaskId = null;
    let nextFocusLogId = null;
    if (sameAccount && !sameIdNote && taskIdSet) {
      nextLinks = incoming.links.filter((lnk) => taskIdSet.has(lnk.taskId));
      detachedLinksCount += incoming.links.length - nextLinks.length;
      if (incoming.taskId && taskIdSet.has(incoming.taskId)) nextTaskId = incoming.taskId;
      nextFocusLogId = incoming.focusLogId;
    } else {
      detachedLinksCount += incoming.links.length + (incoming.taskId ? 1 : 0);
    }

    const prepared = {
      ...incoming,
      id: nextId,
      revision: 0,
      taskId: nextTaskId,
      focusLogId: nextFocusLogId,
      links: nextLinks,
      createdAt: sameAccount && !sameIdNote ? incoming.createdAt : at,
      updatedAt: at,
    };

    const action = needCopy ? 'create_copy' : 'create';
    if (action === 'create_copy') createCopyCount += 1;
    else createCount += 1;

    readyNotes.push(prepared);
    items.push({
      action,
      sourceId: incoming.id,
      targetId: prepared.id,
      conflictWithId: sameIdNote ? sameIdNote.id : null,
      title: prepared.title,
      detachedLinks: sameAccount && !sameIdNote && taskIdSet ? incoming.links.length - nextLinks.length : incoming.links.length,
      note: prepared,
    });
  }

  return {
    schema_version: NOTEBOOK_SCHEMA_VERSION,
    notes: readyNotes,
    items,
    summary: {
      total: parsedNotes.length,
      create: createCount,
      createCopy: createCopyCount,
      skipDuplicate: skipDuplicateCount,
      detachedLinks: detachedLinksCount,
    },
  };
}
