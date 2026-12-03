/**
 * 100% original DOM & text extractors for Sixu Companion Extension (Manifest V3).
 * Operates strictly on rendered schedule/task text in the user's own browser tab;
 * strips student IDs, teacher names, cookies and credentials.
 */

const SOURCE_ID = 'src-campus-bridge';
const CHROME_LINE_RE = /^(?:待办任务|课程任务|校园公告|我的待办|全部任务|任务名称|作业名称|课程名称|所属课程|截止时间|状态|操作|暂无数据|上一页|下一页|<|>|\d{1,3}|共\s*\d+\s*条.*|显示第\s*\d+.*)$/;
const TS_MATCH_RE = /(\d{4})[-/](\d{1,2})[-/](\d{1,2})[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?/;
const PURE_TS_RE = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(?:截止|到期|未提交|已逾期|进行中))?$/;
const ITEM_LINE_RE = /^(.+?)周(?:\((单|双)\))?\s*[,，]\s*星期\s*([1-7一二三四五六日天])\s*[,，]\s*(\d{1,2}:\d{2})\s*[-~—]\s*(\d{1,2}:\d{2})\s*[,，]?\s*(.*)$/;
const CHINESE_DAY = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7 };

const pad2 = n => String(n).padStart(2, '0');
const padClock = clock => String(clock || '').trim().padStart(5, '0');
const squash = text => String(text ?? '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
const normalizeTitleKey = text => squash(text).toLowerCase();
const clone = v => structuredClone(v);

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

function toBjIso(y, m, d, hh, mm, ss = '00') {
  const year = Number(y);
  const month = Number(m);
  const day = Number(d);
  const hour = Number(hh);
  const minute = Number(mm);
  const second = Number(ss || '00');
  if (year < 1970 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) return null;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() + 1 !== month || check.getUTCDate() !== day) return null;
  const iso = `${year}-${pad2(month)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}:${pad2(second)}+08:00`;
  return Number.isFinite(Date.parse(iso)) ? iso : null;
}

function isShortField(text) {
  return Boolean(text) && text.length <= 80 && !CHROME_LINE_RE.test(text) && !/[。；！？]/.test(text);
}

function buildTask({ title, course, deadlineIso, quote }) {
  const t = squash(title);
  const c = squash(course);
  if (!t || !deadlineIso) return null;
  const fullTitle = (c && !t.includes(c) ? `${c} · ${t}` : t).slice(0, 180);
  return {
    id: stableId('campus-t', normalizeTitleKey(fullTitle)),
    title: fullTitle,
    deadline_at: deadlineIso,
    estimate_minutes: null,
    splittable: true,
    min_block_minutes: null,
    earliest_start_at: null,
    priority: null,
    status: 'active',
    location: null,
    materials: [],
    source_id: SOURCE_ID,
    evidence: [
      { field: 'title', origin: 'inferred', source_id: SOURCE_ID, quote: String(quote || fullTitle).slice(0, 160) },
      { field: 'deadline_at', origin: 'inferred', source_id: SOURCE_ID, quote: String(quote || deadlineIso).slice(0, 160) },
    ],
    notes: ['司序伴侣端侧同步'],
  };
}

/** Extract assignments from rendered `i.cuc.edu.cn` or `courses.cuc.edu.cn` document or serialized scan payload. */
export function extractPortalTasksFromDocument(docOrScan) {
  const doc = docOrScan?.querySelectorAll ? docOrScan : null;
  const rows = Array.isArray(docOrScan?.rows) ? docOrScan.rows : [];
  const tasks = [];
  const seen = new Set();

  const addCandidate = (title, course, deadlineIso, quote) => {
    const task = buildTask({ title, course, deadlineIso, quote });
    if (!task) return;
    const key = `${task.title}|${task.deadline_at}`;
    if (seen.has(key)) return;
    seen.add(key);
    tasks.push(task);
  };

  // 1. Pre-collected DOM cell rows from content.js OR live DOM table rows
  const domRows = doc
    ? [...doc.querySelectorAll('table tr, .task-item, .todo-item, [class*="task-row"], [class*="assignment"], li')]
      .map(el => {
        const tds = [...el.querySelectorAll('td, [class*="title"], [class*="name"], [class*="course"], [class*="time"], [class*="date"], span')]
          .map(node => squash(node.textContent))
          .filter(Boolean);
        return tds.length >= 2 ? tds : squash(el.textContent).split(/\t+|\s{2,}/).filter(Boolean);
      })
    : rows;

  for (const cells of domRows) {
    if (!Array.isArray(cells) || cells.length < 2) continue;
    const tsIdx = cells.findIndex(c => TS_MATCH_RE.test(c));
    if (tsIdx === -1) continue;
    const m = cells[tsIdx].match(TS_MATCH_RE);
    const deadlineIso = m && toBjIso(m[1], m[2], m[3], m[4], m[5], m[6]);
    if (!deadlineIso) continue;
    const textCols = cells.slice(0, tsIdx).map(squash).filter(isShortField);
    if (!textCols.length) continue;
    addCandidate(textCols[0], textCols[1] || '', deadlineIso, `${textCols.join(' ')} ${m[0]}`);
  }

  // 2. Fallback: visible line stack scan (handles div/flex cards used in i.cuc.edu.cn)
  if (!tasks.length) {
    const rawText = doc ? (doc.body?.textContent || '') : String(docOrScan?.pageText || '');
    const lines = rawText.split(/\r?\n/).map(s => squash(s)).filter(Boolean);
    const stack = [];
    for (const line of lines) {
      if (CHROME_LINE_RE.test(line)) {
        stack.length = 0;
        continue;
      }
      const m = line.match(PURE_TS_RE);
      if (m) {
        const deadlineIso = toBjIso(m[1], m[2], m[3], m[4], m[5], m[6]);
        if (deadlineIso && stack.length >= 1) {
          const title = stack.length >= 2 ? stack[stack.length - 2] : stack[stack.length - 1];
          const course = stack.length >= 2 ? stack[stack.length - 1] : '';
          addCandidate(title, course, deadlineIso, `${title} ${course} ${line}`);
        }
        stack.length = 0;
        continue;
      }
      if (isShortField(line)) {
        stack.push(line);
        if (stack.length > 2) stack.shift();
      } else {
        stack.length = 0;
      }
    }
  }

  const rawText = tasks.map(t => `${t.title}  ${t.deadline_at.slice(0, 16).replace('T', ' ')}`).join('\n');
  return { tasks, rawText };
}

function weekRanges(text) {
  const ranges = [];
  for (const part of String(text || '').split(/[,，、]/).map(squash).filter(Boolean)) {
    const m = part.match(/^(\d{1,2})(?:\s*[-~—]\s*(\d{1,2}))?$/);
    if (!m) return null;
    const low = Number(m[1]);
    const high = Number(m[2] ?? m[1]);
    if (low < 1 || high > 30 || low > high) return null;
    ranges.push([low, high]);
  }
  return ranges.length ? ranges : null;
}

function cleanCourseTitle(raw) {
  return squash(raw).replace(/^[A-Za-z]?\d{5,}\s*/, '').replace(/\s*\[[^\]]*\]\s*$/, '').trim();
}

function defaultTermStartYmd() {
  const bj = new Date(Date.now() + 8 * 3600000);
  const year = bj.getUTCFullYear();
  const month = bj.getUTCMonth() + 1;
  // Approximate semester Monday anchor when page omits current week
  const anchor = month >= 8 ? `${year}-09-01` : `${year}-03-01`;
  const ms = Date.parse(`${anchor}T00:00:00Z`);
  const day = new Date(ms).getUTCDay();
  const diff = (day + 6) % 7;
  return new Date(ms - diff * 86400000).toISOString().slice(0, 10);
}

/** Extract course routines from a 金智 `bkjw.cuc.edu.cn` timetable table (`table.wut_table`). */
export function extractTimetableFromDocument(doc, { termStart = null } = {}) {
  if (!doc?.querySelector) return { routines: [], coursesCount: 0, currentWeek: null };
  const table = doc.querySelector('table.wut_table') || doc.querySelector('[data-begin-unit]')?.closest('table');
  if (!table) return { routines: [], coursesCount: 0, currentWeek: null };

  const weekNum = Number(squash(doc.querySelector('#zkbzc')?.textContent));
  const currentWeek = Number.isInteger(weekNum) && weekNum > 0 ? weekNum : null;
  let anchorMonday = termStart;
  if (!anchorMonday && currentWeek) {
    const todayBj = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
    const ms = Date.parse(`${todayBj}T00:00:00Z`);
    const monMs = ms - ((new Date(ms).getUTCDay() + 6) % 7) * 86400000 - (currentWeek - 1) * 7 * 86400000;
    anchorMonday = new Date(monMs).toISOString().slice(0, 10);
  }
  if (!anchorMonday) anchorMonday = defaultTermStartYmd();
  const anchorMs = Date.parse(`${anchorMonday}T00:00:00Z`);

  const routines = [];
  const seen = new Set();
  let coursesCount = 0;

  for (const cell of table.querySelectorAll('td[data-role="item"]')) {
    for (const item of cell.querySelectorAll('.mtt_arrange_item')) {
      const title = cleanCourseTitle(item.querySelector('.mtt_item_kcmc')?.textContent);
      const line = squash(item.querySelector('.mtt_item_room')?.textContent);
      if (!title || !line) continue;
      const key = `${title}|${line}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const m = line.match(ITEM_LINE_RE);
      const weeks = m && weekRanges(m[1]);
      if (!m || !weeks) continue;
      const weekday = CHINESE_DAY[m[3]] || Number(m[3]);
      if (!Number.isInteger(weekday) || weekday < 1 || weekday > 7) continue;
      const start = padClock(m[4]);
      const end = padClock(m[5]);
      if (end <= start) continue;
      coursesCount += 1;
      const parity = m[2] === '单' ? 'odd' : m[2] === '双' ? 'even' : 'all';
      const interval = parity === 'all' ? 1 : 2;
      const location = squash(m[6]) || null;

      for (const [wStart, wEnd] of weeks) {
        const effectiveStartWeek = (interval === 2 && ((parity === 'odd' && wStart % 2 === 0) || (parity === 'even' && wStart % 2 === 1)))
          ? wStart + 1
          : wStart;
        if (effectiveStartWeek > wEnd) continue;
        const from = new Date(anchorMs + (effectiveStartWeek - 1) * 7 * 86400000).toISOString().slice(0, 10);
        const until = new Date(anchorMs + ((wEnd - 1) * 7 + 6) * 86400000).toISOString().slice(0, 10);
        routines.push({
          id: stableId('campus-r', `${title}|${weekday}|${start}|${end}|${wStart}-${wEnd}|${interval}`),
          title,
          weekdays: [weekday],
          start,
          end,
          from,
          until,
          week_interval: interval,
          skip_dates: [],
          location,
          source_id: SOURCE_ID,
        });
      }
    }
  }
  return { routines, coursesCount, currentWeek };
}

/** Idempotently merge extracted campus tasks & routines into an existing Snapshot v3 workspace. */
export function mergeCampusItemsIntoSnapshot(snapshot, { tasks = [], routines = [] } = {}) {
  const bjNow = new Date(Date.now() + 8 * 3600000);
  const nowIso = `${bjNow.toISOString().slice(0, 19)}+08:00`;
  const next = snapshot && typeof snapshot === 'object'
    ? clone(snapshot)
    : {
      schema_version: 3,
      revision: 0,
      timezone: 'Asia/Shanghai',
      reference_time: nowIso,
      sources: [],
      daily_window: null,
      routines_confirmed: false,
      routines: [],
      free_adjustments: [],
      events: [],
      tasks: [],
    };
  next.sources = Array.isArray(next.sources) ? next.sources : [];
  next.routines = Array.isArray(next.routines) ? next.routines : [];
  next.tasks = Array.isArray(next.tasks) ? next.tasks : [];

  if ((tasks.length || routines.length) && !next.sources.some(s => s?.id === SOURCE_ID)) {
    next.sources.push({
      id: SOURCE_ID,
      kind: 'manual',
      text: '司序校园伴侣端侧同步（门户作业与课表，凭证不出本机）',
      published_at: null,
    });
  }

  let addedTasks = 0;
  let updatedTasks = 0;
  for (const incoming of tasks) {
    const incomingKey = normalizeTitleKey(incoming.title);
    const sameDeadlineExists = next.tasks.some(
      t => t && normalizeTitleKey(t.title) === incomingKey && t.deadline_at === incoming.deadline_at,
    );
    if (sameDeadlineExists) continue;

    let idx = next.tasks.findIndex(
      t => t && (t.status === 'active' || t.status === undefined) && t.id === incoming.id,
    );
    if (idx === -1) {
      const matches = [];
      next.tasks.forEach((t, i) => {
        if (t && (t.status === 'active' || t.status === undefined) && normalizeTitleKey(t.title) === incomingKey) {
          matches.push(i);
        }
      });
      if (matches.length === 1) idx = matches[0];
    }

    if (idx === -1) {
      let toAdd = clone(incoming);
      if (next.tasks.some(t => t && t.id === toAdd.id)) {
        const disambiguatedId = stableId('campus-t', `${incomingKey}|${incoming.deadline_at || ''}`);
        if (next.tasks.some(t => t && t.id === disambiguatedId)) continue;
        toAdd.id = disambiguatedId;
      }
      next.tasks.push(toAdd);
      addedTasks += 1;
    } else {
      const prev = next.tasks[idx];
      if (prev.deadline_at !== incoming.deadline_at) {
        const dlEv = (Array.isArray(incoming.evidence) ? incoming.evidence.find(e => e?.field === 'deadline_at') : null)
          || { field: 'deadline_at', origin: 'inferred', source_id: SOURCE_ID, quote: incoming.deadline_at };
        const prevEv = Array.isArray(prev.evidence) ? prev.evidence.filter(e => e && e.field !== 'deadline_at') : [];
        next.tasks[idx] = {
          ...prev,
          deadline_at: incoming.deadline_at,
          evidence: [...prevEv, { ...dlEv, origin: 'inferred', source_id: SOURCE_ID }],
        };
        updatedTasks += 1;
      }
    }
  }

  let addedRoutines = 0;
  let updatedRoutines = 0;
  for (const incoming of routines) {
    const idx = next.routines.findIndex(
      r => r && (r.id === incoming.id
        || (r.title === incoming.title && JSON.stringify(r.weekdays) === JSON.stringify(incoming.weekdays)
          && r.start === incoming.start && r.end === incoming.end && r.from === incoming.from)),
    );
    if (idx === -1) {
      next.routines.push(clone(incoming));
      addedRoutines += 1;
    } else {
      const prev = next.routines[idx];
      const changed = prev.until !== incoming.until || prev.location !== incoming.location || prev.week_interval !== incoming.week_interval;
      if (changed) {
        next.routines[idx] = { ...incoming, id: prev.id, skip_dates: prev.skip_dates || [] };
        updatedRoutines += 1;
      }
    }
  }

  if (routines.length) next.routines_confirmed = true;
  return {
    snapshot: next,
    stats: { addedTasks, updatedTasks, addedRoutines, updatedRoutines },
  };
}

/** Build a /api/v3/workspace/sync body preserving focus, calibration and memory sections. */
export function buildWorkspaceSyncPayload(currentWorkspace, mergedSnapshot) {
  const cur = currentWorkspace && typeof currentWorkspace === 'object' ? currentWorkspace : {};
  return {
    base_revision: Number.isInteger(cur.revision) ? cur.revision : 0,
    snapshot: mergedSnapshot,
    xieyi: cur.xieyi && typeof cur.xieyi === 'object' ? cur.xieyi : {},
    focus: cur.focus && typeof cur.focus === 'object' ? cur.focus : {},
    calibration: Array.isArray(cur.calibration) ? cur.calibration : [],
    memory: cur.memory && typeof cur.memory === 'object' ? cur.memory : {},
  };
}
