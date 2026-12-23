/**
 * Deterministic local parser for copied/scraped assignment lists from
 * `i.cuc.edu.cn` (课程任务) and `courses.cuc.edu.cn` (畅课待办).
 * 100% original, zero network/credential handling.
 *
 * 门户「课程任务」把畅课的 UTC 截止原样显示出来，没有换算：15:59 其实是北京时间 23:59。
 * 2026-12-23 拿五份作业与畅课接口逐一核对过，都是这样；畅课自己的页面显示的是北京时间。
 */

const CHROME_LINE_RE = /^(?:待办任务|课程任务|校园公告|我的待办|全部任务|任务名称|作业名称|课程名称|所属课程|截止时间|状态|操作|暂无数据|上一页|下一页|<|>|\d{1,3}|共\s*\d+\s*条.*|显示第\s*\d+.*)$/;
const PURE_TS_RE = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(?:截止|到期|未提交|已逾期|进行中))?(\s*北京时间)?$/;
const TRAILING_TS_RE = /^(.*?)(?:\t+|\s{2,})(\d{4})[-/](\d{1,2})[-/](\d{1,2})[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?(\s*北京时间)?\s*$/;
const PORTAL_CUE_RE = /^(?:待办任务|课程任务|校园公告|共\s*\d+\s*条.*|显示第\s*\d+.*)$/;
const EIGHT_HOURS = 8 * 3600000;
export const PORTAL_UTC_NOTE = '门户显示的截止是 UTC，已加 8 小时换算成北京时间';

const normalizeTaskTitle = s => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();

function stableId(prefix, seed) {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < seed.length; i += 1) {
    const c = seed.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return `${prefix}-${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0').slice(0, 2)}`;
}

const beijingIso = ms => `${new Date(ms + EIGHT_HOURS).toISOString().slice(0, 19)}+08:00`;
/** 2026-12-23 以前把门户的 UTC 当北京时间存下的截止，正好早 8 小时。 */
const misreadDeadline = iso => (Number.isFinite(Date.parse(iso || '')) ? beijingIso(Date.parse(iso) - EIGHT_HOURS) : null);

/**
 * 一份清单的钟点按什么读。粘贴的文字不带网址，只能看内容：有门户的页签或页码就是 UTC；没有时，
 * 出现 23:59 说明已经是北京时间，出现 15:59 说明是没换算的 UTC（没人把截止定在下午三点五十九）。
 * 都没有就照字面读：宁可早，不可晚。
 */
function listClock(lines) {
  if (lines.some(line => PORTAL_CUE_RE.test(line))) return 'utc';
  if (lines.some(line => /\D23:59\b/.test(line))) return 'beijing';
  return lines.some(line => /\D15:59\b/.test(line)) ? 'utc' : 'beijing';
}

function toBeijingIso([y, m, d, hh, mm, ss], clock) {
  const year = Number(y);
  const month = Number(m);
  const day = Number(d);
  const hour = Number(hh);
  const minute = Number(mm);
  const second = Number(ss || '00');
  if (year < 1970 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) return null;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() + 1 !== month || check.getUTCDate() !== day) return null;
  return beijingIso(Date.UTC(year, month - 1, day, hour, minute, second) - (clock === 'utc' ? 0 : EIGHT_HOURS));
}

function isShortFieldLine(line) {
  return Boolean(line) && line.length <= 80 && !CHROME_LINE_RE.test(line) && !/[。；！？]/.test(line);
}

function makePortalTask({ title, course, deadlineIso, sourceId, sourceText, titleQuote, deadlineQuote, disambiguate = '', clock }) {
  const cleanTitle = String(title || '').trim();
  const cleanCourse = String(course || '').trim();
  if (!cleanTitle || !deadlineIso) return null;
  const fullTitle = cleanCourse && !cleanTitle.includes(cleanCourse)
    ? `${cleanCourse} · ${cleanTitle}`
    : cleanTitle;
  const trimmedTitle = fullTitle.slice(0, 180);
  const tq = String(titleQuote || cleanTitle).slice(0, 160);
  const dq = String(deadlineQuote || cleanTitle).slice(0, 160);
  const text = String(sourceText || '');
  const idSeed = disambiguate ? `${normalizeTaskTitle(trimmedTitle)}|${disambiguate}` : normalizeTaskTitle(trimmedTitle);
  return {
    id: stableId('portal', idSeed),
    title: trimmedTitle,
    deadline_at: deadlineIso,
    estimate_minutes: null,
    splittable: true,
    min_block_minutes: null,
    earliest_start_at: null,
    priority: null,
    status: 'active',
    location: null,
    materials: [],
    source_id: sourceId,
    evidence: [
      { field: 'title', origin: (tq && text.includes(tq)) ? 'source_text' : 'inferred', source_id: sourceId, quote: tq },
      { field: 'deadline_at', origin: (dq && text.includes(dq)) ? 'source_text' : 'inferred', source_id: sourceId, quote: dq },
    ],
    notes: ['中传门户课程任务', ...(clock === 'utc' ? [PORTAL_UTC_NOTE] : [])],
  };
}

/**
 * Parse pasted `i.cuc.edu.cn`「课程任务」or `courses.cuc.edu.cn` rows into Snapshot v3 import payload.
 * Returns `null` when text does not look like a structured portal assignment list.
 */
export function parsePortalTasksText(text) {
  const raw = String(text ?? '').trim();
  if (!raw) return null;
  const lines = raw.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (!lines.length) return null;

  const sourceText = raw.slice(0, 10000);
  const sourceId = stableId('src-portal', raw);
  const parsed = [];
  const seen = new Set();
  const clock = listClock(lines);

  const pushTask = (item, titleQuote, deadlineQuote) => {
    const key = `${item.course || ''}|${item.title}|${item.deadlineIso}`;
    if (seen.has(key)) return;
    seen.add(key);
    const fullTitle = item.course && !String(item.title || '').includes(item.course)
      ? `${item.course} · ${item.title}`
      : String(item.title || '');
    const tKey = normalizeTaskTitle(fullTitle.slice(0, 180));
    const disambiguate = parsed.some(t => normalizeTaskTitle(t.title) === tKey) ? item.deadlineIso : '';
    const task = makePortalTask({
      title: item.title,
      course: item.course,
      deadlineIso: item.deadlineIso,
      sourceId,
      sourceText,
      titleQuote,
      deadlineQuote,
      disambiguate,
      clock: item.clock,
    });
    if (task) parsed.push(task);
  };

  // Pass 1: single-line tabular rows (tab-separated or multi-space columns ending in YYYY-MM-DD HH:MM)
  const remaining = [];
  for (const line of lines) {
    const match = line.match(TRAILING_TS_RE);
    if (match) {
      const rowClock = match[8] ? 'beijing' : clock;
      const deadlineIso = toBeijingIso(match.slice(2, 8), rowClock);
      if (deadlineIso) {
        const cols = match[1].split(/\t+|\s{2,}/).map(s => s.trim()).filter(Boolean);
        if (cols.length >= 1 && cols.every(isShortFieldLine)) {
          const title = cols[0];
          const course = cols.length >= 2 ? cols[1] : '';
          const tsIdx = line.lastIndexOf(match[2]);
          const deadlineQuote = tsIdx >= 0 ? line.slice(tsIdx).trim() : line;
          pushTask({ title, course, deadlineIso, clock: rowClock }, title, deadlineQuote);
          continue;
        }
      }
    }
    remaining.push(line);
  }

  // Pass 2: stacked 2-line / 3-line portal blocks (`作业名\n课程名\n2026-12-10 15:59`)
  const stack = [];
  for (const line of remaining) {
    if (CHROME_LINE_RE.test(line)) {
      stack.length = 0;
      continue;
    }
    const ts = line.match(PURE_TS_RE);
    if (ts) {
      const rowClock = ts[7] ? 'beijing' : clock;
      const deadlineIso = toBeijingIso(ts.slice(1, 7), rowClock);
      if (deadlineIso && stack.length >= 1) {
        const title = stack.length >= 2 ? stack[stack.length - 2] : stack[stack.length - 1];
        const course = stack.length >= 2 ? stack[stack.length - 1] : '';
        pushTask({ title, course, deadlineIso, clock: rowClock }, title, line);
        stack.length = 0;
        continue;
      }
      stack.length = 0;
      continue;
    }
    if (isShortFieldLine(line)) {
      stack.push(line);
      if (stack.length > 2) stack.shift();
    } else {
      stack.length = 0;
    }
  }

  if (!parsed.length) return null;
  return {
    source: { id: sourceId, kind: 'pasted_notice', text: sourceText, published_at: null },
    events: [],
    tasks: parsed,
    warnings: parsed.some(task => task.notes.includes(PORTAL_UTC_NOTE)) ? [`${PORTAL_UTC_NOTE}。如果这份清单不是从门户复制的，请核对一下。`] : [],
  };
}

/** Remove duplicates and detect rescheduled deadlines against existing active tasks. */
export function dedupePortalImport(snapshot, imported) {
  const existingTasks = (snapshot?.tasks || []).filter(Boolean);
  const existingKeys = new Set(
    existingTasks.map(t => `${normalizeTaskTitle(t.title)}|${t.deadline_at || ''}`),
  );
  const activeByTitle = new Map();
  for (const t of existingTasks) {
    if (t.status !== 'active' && t.status !== undefined) continue;
    const tKey = normalizeTaskTitle(t.title);
    if (!tKey) continue;
    const arr = activeByTitle.get(tKey) || [];
    arr.push(t);
    activeByTitle.set(tKey, arr);
  }
  const existingIds = new Set(existingTasks.map(t => t.id).filter(Boolean));
  const freshTasks = [];
  const updates = [];
  let skippedCount = 0;

  for (const task of imported?.tasks || []) {
    const tKey = normalizeTaskTitle(task.title);
    const key = `${tKey}|${task.deadline_at || ''}`;
    if (existingKeys.has(key)) {
      skippedCount += 1;
      continue;
    }
    const misread = task.notes?.includes(PORTAL_UTC_NOTE) ? misreadDeadline(task.deadline_at) : null;
    if (misread && existingTasks.some(t => t.status !== 'active' && t.status !== undefined
      && normalizeTaskTitle(t.title) === tKey && t.deadline_at === misread)) {
      skippedCount += 1; // 旧版按错误钟点导入、已经办完的那一件，不再加一遍
      continue;
    }
    let matched = existingTasks.find(t => t.id && t.id === task.id && (t.status === 'active' || t.status === undefined));
    if (!matched) {
      const sameTitle = activeByTitle.get(tKey) || [];
      matched = sameTitle.length === 1 ? sameTitle[0] : misread && sameTitle.find(t => t.deadline_at === misread);
    }
    if (matched) {
      if (matched.deadline_at !== task.deadline_at) {
        const deadlineEvidence = Array.isArray(task.evidence)
          ? task.evidence.find(e => e && e.field === 'deadline_at') || null
          : null;
        updates.push({
          id: matched.id,
          title: matched.title,
          previousDeadline: matched.deadline_at || null,
          nextDeadline: task.deadline_at,
          deadlineEvidence,
        });
      } else {
        skippedCount += 1;
      }
      existingKeys.add(key);
      continue;
    }
    let nextTask = task;
    if (existingIds.has(nextTask.id)) {
      const disambiguatedId = stableId('portal', `${tKey}|${nextTask.deadline_at || ''}`);
      if (existingIds.has(disambiguatedId)) {
        skippedCount += 1;
        continue;
      }
      nextTask = { ...nextTask, id: disambiguatedId };
    }
    existingKeys.add(key);
    existingIds.add(nextTask.id);
    freshTasks.push(nextTask);
  }
  return {
    imported: { ...imported, tasks: freshTasks },
    addedCount: freshTasks.length,
    updatedCount: updates.length,
    skippedCount,
    updates,
  };
}

/** Apply deadline updates from a rescheduled portal paste in place without duplicating tasks. */
export function applyPortalDeadlineUpdates(snapshot, updates, source) {
  if (!Array.isArray(updates) || !updates.length || !snapshot || typeof snapshot !== 'object') return snapshot;
  const next = structuredClone(snapshot);
  next.sources = Array.isArray(next.sources) ? next.sources : [];
  next.tasks = Array.isArray(next.tasks) ? next.tasks : [];

  let actualSourceId = source?.id || null;
  if (source) {
    const existingSrc = next.sources.find(s => s && (s.id === source.id || (source.text && s.text === source.text)));
    if (existingSrc) {
      actualSourceId = existingSrc.id;
    } else {
      next.sources.push(structuredClone(source));
      actualSourceId = source.id;
    }
  }
  const actualSource = actualSourceId ? next.sources.find(s => s && s.id === actualSourceId) : null;
  const sourceText = String(actualSource?.text || '');

  for (const upd of updates) {
    const task = next.tasks.find(t => t && t.id === upd.id);
    if (!task) continue;
    task.deadline_at = upd.nextDeadline;
    const evList = Array.isArray(task.evidence) ? task.evidence.filter(e => e && e.field !== 'deadline_at') : [];
    const rawEv = upd.deadlineEvidence;
    const quote = String(rawEv?.quote || upd.nextDeadline || '').slice(0, 160);
    const origin = rawEv?.origin === 'source_text' && actualSourceId && quote && sourceText.includes(quote)
      ? 'source_text'
      : 'inferred';
    if (actualSourceId) {
      evList.push({ field: 'deadline_at', origin, source_id: actualSourceId, quote });
    } else {
      evList.push({ field: 'deadline_at', origin: 'inferred', source_id: task.source_id || 'user_edit', quote });
    }
    task.evidence = evList;
  }
  next.revision = (Number.isInteger(next.revision) ? next.revision : 0) + 1;
  return next;
}
