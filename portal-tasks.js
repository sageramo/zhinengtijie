/**
 * Deterministic local parser for copied/scraped assignment lists from
 * `i.cuc.edu.cn` (课程任务) and `courses.cuc.edu.cn` (畅课待办).
 * 100% original, zero network/credential handling.
 */

const CHROME_LINE_RE = /^(?:待办任务|课程任务|校园公告|我的待办|全部任务|任务名称|作业名称|课程名称|所属课程|截止时间|状态|操作|暂无数据|上一页|下一页|<|>|\d{1,3}|共\s*\d+\s*条.*|显示第\s*\d+.*)$/;
const PURE_TS_RE = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(?:截止|到期|未提交|已逾期|进行中))?$/;
const TRAILING_TS_RE = /^(.*?)(?:\t+|\s{2,})(\d{4})[-/](\d{1,2})[-/](\d{1,2})[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*$/;

const pad2 = n => String(n).padStart(2, '0');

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

function toBeijingIso(y, m, d, hh, mm, ss = '00') {
  const year = Number(y);
  const month = Number(m);
  const day = Number(d);
  const hour = Number(hh);
  const minute = Number(mm);
  const second = Number(ss || '00');
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) return null;
  const iso = `${year}-${pad2(month)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}:${pad2(second)}+08:00`;
  return Number.isFinite(Date.parse(iso)) ? iso : null;
}

function isShortFieldLine(line) {
  return Boolean(line) && line.length <= 80 && !CHROME_LINE_RE.test(line) && !/[。；！？]/.test(line);
}

function makePortalTask({ title, course, deadlineIso, sourceId, sourceText, titleQuote, deadlineQuote }) {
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
  return {
    id: stableId('portal', `${trimmedTitle}|${deadlineIso}`),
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
    notes: ['中传门户课程任务'],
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

  const pushTask = (item, titleQuote, deadlineQuote) => {
    const key = `${item.course || ''}|${item.title}|${item.deadlineIso}`;
    if (seen.has(key)) return;
    seen.add(key);
    const task = makePortalTask({
      title: item.title,
      course: item.course,
      deadlineIso: item.deadlineIso,
      sourceId,
      sourceText,
      titleQuote,
      deadlineQuote,
    });
    if (task) parsed.push(task);
  };

  // Pass 1: single-line tabular rows (tab-separated or multi-space columns ending in YYYY-MM-DD HH:MM)
  const remaining = [];
  for (const line of lines) {
    const match = line.match(TRAILING_TS_RE);
    if (match) {
      const deadlineIso = toBeijingIso(match[2], match[3], match[4], match[5], match[6], match[7]);
      if (deadlineIso) {
        const cols = match[1].split(/\t+|\s{2,}/).map(s => s.trim()).filter(Boolean);
        if (cols.length >= 1 && cols.every(isShortFieldLine)) {
          const title = cols[0];
          const course = cols.length >= 2 ? cols[1] : '';
          const tsIdx = line.lastIndexOf(match[2]);
          const deadlineQuote = tsIdx >= 0 ? line.slice(tsIdx).trim() : line;
          pushTask({ title, course, deadlineIso }, title, deadlineQuote);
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
      const deadlineIso = toBeijingIso(ts[1], ts[2], ts[3], ts[4], ts[5], ts[6]);
      if (deadlineIso && stack.length >= 1) {
        const title = stack.length >= 2 ? stack[stack.length - 2] : stack[stack.length - 1];
        const course = stack.length >= 2 ? stack[stack.length - 1] : '';
        pushTask({ title, course, deadlineIso }, title, line);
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
  };
}

/** Remove tasks whose (title, deadline_at) already exist in active snapshot tasks. */
export function dedupePortalImport(snapshot, imported) {
  const existingKeys = new Set(
    (snapshot?.tasks || [])
      .filter(t => t && (t.status === 'active' || t.status === undefined))
      .map(t => `${String(t.title || '').trim()}|${t.deadline_at || ''}`),
  );
  const existingIds = new Set((snapshot?.tasks || []).map(t => t?.id).filter(Boolean));
  const freshTasks = [];
  let skippedCount = 0;
  for (const task of imported?.tasks || []) {
    const key = `${String(task.title || '').trim()}|${task.deadline_at || ''}`;
    if (existingKeys.has(key) || existingIds.has(task.id)) {
      skippedCount += 1;
      continue;
    }
    existingKeys.add(key);
    freshTasks.push(task);
  }
  return {
    imported: { ...imported, tasks: freshTasks },
    addedCount: freshTasks.length,
    skippedCount,
  };
}
