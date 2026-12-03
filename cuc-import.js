/**
 * Deterministic browser/Node converter from local `cuc-cli --json` exports into Sixu Snapshot v3.
 * Runs 100% locally (never uploads CUC credentials or cookies).
 */
const DEFAULT_CUC_PERIODS = {
  1: ['08:00', '08:45'],
  2: ['08:50', '09:35'],
  3: ['09:50', '10:35'],
  4: ['10:40', '11:25'],
  5: ['11:30', '12:15'],
  6: ['13:30', '14:15'],
  7: ['14:20', '15:05'],
  8: ['15:20', '16:05'],
  9: ['16:10', '16:55'],
  10: ['17:00', '17:45'],
  11: ['18:30', '19:15'],
  12: ['19:20', '20:05'],
};

const pad2 = n => String(n).padStart(2, '0');
const clone = v => structuredClone(v);

function padHhmm(raw) {
  const m = String(raw || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (h === 24 && mi === 0) return '24:00';
  if (h >= 0 && h <= 23 && mi >= 0 && mi <= 59) return `${pad2(h)}:${pad2(mi)}`;
  return null;
}

function isoBeijing(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  let ms = NaN;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    ms = raw > 1e12 ? raw : raw * 1000;
  } else {
    let text = String(raw).trim();
    if (!text) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return `${text}T23:59:00+08:00`;
    if (text.length >= 16 && text[10] === ' ') text = `${text.slice(0, 10)}T${text.slice(11)}`;
    if (!/(?:Z|[+-]\d{2}:\d{2})$/i.test(text)) text += '+08:00';
    ms = Date.parse(text);
  }
  if (!Number.isFinite(ms)) return null;
  const d = new Date(ms + 8 * 3600000);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}T${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}+08:00`;
}

function parseYmd(ymd) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(ymd || '').trim())) return null;
  const ms = Date.parse(`${String(ymd).trim()}T00:00:00Z`);
  return Number.isFinite(ms) ? ms : null;
}

function formatYmdUtc(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

function mondayOfUtc(ms) {
  const d = new Date(ms);
  const diff = (d.getUTCDay() + 6) % 7;
  return ms - diff * 86400000;
}

function resolveTermStartMs(payload, current, overrideTermStart) {
  const candidates = [
    overrideTermStart,
    payload?.term_start,
    payload?.termStart,
    current?.termStart,
    current?.term_start,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim().length >= 10) {
      const ms = parseYmd(c.trim().slice(0, 10));
      if (ms !== null) return mondayOfUtc(ms);
    }
  }
  const weekNum = current?.week?.number;
  const weekDate = current?.week?.date;
  if (Number.isInteger(weekNum) && weekNum >= 1 && typeof weekDate === 'string' && weekDate.length >= 10) {
    const ms = parseYmd(weekDate.slice(0, 10));
    if (ms !== null) return mondayOfUtc(ms) - (weekNum - 1) * 7 * 86400000;
  }
  const todayBj = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  return mondayOfUtc(Date.parse(`${todayBj}T00:00:00Z`));
}

function stableHashId(prefix, seed) {
  // Fast deterministic 40-bit hex hash (zero async crypto required)
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < seed.length; i += 1) {
    const c = seed.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return `${prefix}-${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0').slice(0, 2)}`;
}

function extractPeriods(tt) {
  const table = { ...DEFAULT_CUC_PERIODS };
  const periods = tt?.periods;
  if (Array.isArray(periods)) {
    for (const p of periods) {
      const idx = p?.index;
      const st = padHhmm(p?.start);
      const en = padHhmm(p?.end);
      if (Number.isInteger(idx) && idx >= 1 && idx <= 20 && st && en && en > st) table[idx] = [st, en];
    }
  } else if (periods && typeof periods === 'object') {
    for (const [k, p] of Object.entries(periods)) {
      const idx = Number(k);
      const st = padHhmm(p?.start);
      const en = padHhmm(p?.end);
      if (Number.isInteger(idx) && idx >= 1 && idx <= 20 && st && en && en > st) table[idx] = [st, en];
    }
  }
  return table;
}

function unpackSections(raw) {
  const current = raw?.current && typeof raw.current === 'object' ? raw.current : null;
  let tt = raw?.timetable && typeof raw.timetable === 'object' ? raw.timetable : null;
  let todos = raw?.todos && typeof raw.todos === 'object' ? raw.todos : null;
  let exams = raw?.exams && typeof raw.exams === 'object' ? raw.exams : null;
  if (!tt && !todos && !exams) {
    if (Array.isArray(raw?.slots) || (Array.isArray(raw?.courses) && 'periods' in raw)) {
      tt = raw;
    } else if (Array.isArray(raw?.items)) {
      const sample = raw.items.find(x => x && typeof x === 'object') || {};
      if ('endTime' in sample && !('startTime' in sample)) todos = raw;
      else if ('startTime' in sample || 'examType' in sample) exams = raw;
      else todos = raw;
    }
  }
  return { current, tt, todos, exams };
}

export function parseCucCliPayload(raw, { termStart = null } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('请上传有效的 cuc-cli JSON 对象文件。');
  }
  const { current, tt, todos, exams } = unpackSections(raw);
  if (!tt && !todos && !exams) {
    throw new Error('没有在文件里找到 cuc-cli 课表（slots）或畅课待办/考试（items）。');
  }

  const termStartMs = resolveTermStartMs(raw, current, termStart);
  const periods = extractPeriods(tt);
  const skipped = [];

  const routines = [];
  const seenR = new Set();
  for (const slot of tt?.slots || []) {
    if (!slot || typeof slot !== 'object') continue;
    const title = String(slot.displayName || slot.courseName || '').trim().slice(0, 200);
    const weekday = slot.weekday;
    if (!title || !Number.isInteger(weekday) || weekday < 1 || weekday > 7) {
      skipped.push(title || '未命名课程');
      continue;
    }
    let start = padHhmm(slot.startTime || slot.start);
    let end = padHhmm(slot.endTime || slot.end);
    const sp = slot.startPeriod;
    const ep = slot.endPeriod || sp;
    if ((!start || !end) && Number.isInteger(sp) && Number.isInteger(ep) && periods[sp] && periods[ep]) {
      start = periods[sp][0];
      end = periods[ep][1];
    }
    if (!start || !end || end <= start) {
      skipped.push(title);
      continue;
    }
    const rawWeeks = Array.isArray(slot.weeks) ? slot.weeks.filter(w => Number.isInteger(w) && w >= 1 && w <= 30) : [];
    const weeks = [...new Set(rawWeeks)].sort((a, b) => a - b);
    if (!weeks.length) for (let w = 1; w <= 16; w += 1) weeks.push(w);
    const minW = weeks[0];
    const maxW = weeks[weeks.length - 1];
    const allOdd = weeks.length >= 2 && weeks.every(w => w % 2 === 1);
    const allEven = weeks.length >= 2 && weeks.every(w => w % 2 === 0);
    const interval = allOdd || allEven ? 2 : 1;

    const weekSet = new Set(weeks);
    const skipDates = [];
    for (let w = minW; w <= maxW; w += interval) {
      if (!weekSet.has(w)) {
        skipDates.push(formatYmdUtc(termStartMs + ((w - 1) * 7 + (weekday - 1)) * 86400000));
      }
    }
    const firstMonday = formatYmdUtc(termStartMs + (minW - 1) * 7 * 86400000);
    const lastSunday = formatYmdUtc(termStartMs + ((maxW - 1) * 7 + 6) * 86400000);
    const location = String(slot.location || slot.building || '').trim().slice(0, 120) || null;
    const rid = stableHashId('cuc-r', String(slot.key || `${title}|${weekday}|${start}|${end}|${location || ''}`));
    if (seenR.has(rid)) continue;
    seenR.add(rid);
    routines.push({
      id: rid,
      title,
      weekdays: [weekday],
      start,
      end,
      from: firstMonday,
      until: lastSunday,
      week_interval: interval,
      skip_dates: skipDates,
      location,
      source_id: 'src-cuc-cli',
    });
  }

  const tasks = [];
  const seenT = new Set();
  for (const item of todos?.items || []) {
    if (!item || typeof item !== 'object') continue;
    const rawTitle = String(item.title || '').trim();
    const courseName = String(item.courseName || '').trim();
    if (!rawTitle) continue;
    if (item.isLocked) {
      skipped.push(`${rawTitle}（已锁定）`);
      continue;
    }
    const deadline = isoBeijing(item.endTime);
    if (!deadline) {
      skipped.push(`${rawTitle}（缺少截止时刻）`);
      continue;
    }
    const fullTitle = (courseName && !rawTitle.includes(courseName) ? `[${courseName}] ${rawTitle}` : rawTitle).slice(0, 200);
    const tid = item.id !== null && item.id !== undefined
      ? `cuc-lms-${item.id}`
      : stableHashId('cuc-lms', `${courseName}|${rawTitle}|${deadline}`);
    if (seenT.has(tid)) continue;
    seenT.add(tid);
    const notes = ['畅课同步', ...(courseName ? [courseName.slice(0, 60)] : [])];
    tasks.push({
      id: tid,
      title: fullTitle,
      deadline_at: deadline,
      estimate_minutes: null,
      splittable: true,
      min_block_minutes: null,
      earliest_start_at: null,
      priority: null,
      status: 'active',
      location: null,
      materials: [],
      source_id: 'src-cuc-cli',
      evidence: [],
      notes,
    });
  }

  const events = [];
  const seenE = new Set();
  for (const item of exams?.items || []) {
    if (!item || typeof item !== 'object' || item.isClosed) continue;
    const rawTitle = String(item.title || item.courseName || '').trim();
    const courseName = String(item.courseName || '').trim();
    if (!rawTitle) continue;
    const startAt = isoBeijing(item.startTime || item.examStartTime);
    if (!startAt) {
      skipped.push(`考试 ${rawTitle}（缺开考时间）`);
      continue;
    }
    let endAt = isoBeijing(item.endTime || item.examEndTime);
    if (!endAt || Date.parse(endAt) <= Date.parse(startAt)) {
      endAt = isoBeijing(Date.parse(startAt) + 120 * 60000);
    }
    const title = `考试｜${courseName && !rawTitle.includes(courseName) ? `${courseName} ` : ''}${rawTitle}`.slice(0, 200);
    const eid = item.id !== null && item.id !== undefined
      ? `cuc-exam-${item.id}`
      : stableHashId('cuc-exam', `${title}|${startAt}`);
    if (seenE.has(eid)) continue;
    seenE.add(eid);
    const location = String(item.location || item.room || '').trim().slice(0, 120) || null;
    events.push({
      id: eid,
      kind: 'appointment',
      title,
      start_at: startAt,
      end_at: endAt,
      location,
      status: 'active',
      source_id: 'src-cuc-cli',
      evidence: [],
      notes: ['畅课/教务考试'],
    });
  }

  const nowIso = isoBeijing(Date.now());
  return {
    source: {
      id: 'src-cuc-cli',
      kind: 'timetable',
      text: 'cuc-cli 本地同步（课表与畅课）',
      published_at: nowIso,
    },
    routines,
    tasks,
    events,
    term_start: formatYmdUtc(termStartMs),
    summary: { routines: routines.length, tasks: tasks.length, events: events.length, skipped },
  };
}

/**
 * Idempotently merge parsed `cuc-cli` routines, tasks and exams into Snapshot v3.
 * Preserves existing user completion states, time estimates, priorities and manual skips.
 */
export function mergeCucCliIntoSnapshot(snapshot, parsed) {
  const next = clone(snapshot);
  const src = clone(parsed.source);
  const srcIdx = next.sources.findIndex(s => s.id === src.id);
  if (srcIdx >= 0) next.sources[srcIdx] = src;
  else next.sources.push(src);

  let added = { routines: 0, tasks: 0, events: 0 };
  let updated = { routines: 0, tasks: 0, events: 0 };

  if (parsed.routines.length > 0) {
    const prevById = new Map(next.routines.filter(r => String(r.id).startsWith('cuc-r-')).map(r => [r.id, r]));
    const keptOther = next.routines.filter(r => !String(r.id).startsWith('cuc-r-'));
    const incoming = parsed.routines.map(r => {
      const prev = prevById.get(r.id);
      if (prev) {
        updated.routines += 1;
        const mergedSkips = [...new Set([...(r.skip_dates || []), ...(prev.skip_dates || [])])].sort();
        return { ...r, skip_dates: mergedSkips };
      }
      added.routines += 1;
      return r;
    });
    next.routines = [...keptOther, ...incoming];
    next.routines_confirmed = true;
  }

  const existingTaskMap = new Map(next.tasks.map(t => [t.id, t]));
  for (const incoming of parsed.tasks) {
    const prev = existingTaskMap.get(incoming.id);
    if (!prev) {
      next.tasks.push(clone(incoming));
      added.tasks += 1;
      continue;
    }
    updated.tasks += 1;
    const edited = new Set(prev.edited_fields || []);
    if (!edited.has('title')) prev.title = incoming.title;
    if (!edited.has('deadline_at')) prev.deadline_at = incoming.deadline_at;
    prev.source_id = incoming.source_id;
  }

  const existingEventMap = new Map(next.events.map(e => [e.id, e]));
  for (const incoming of parsed.events) {
    const prev = existingEventMap.get(incoming.id);
    if (!prev) {
      next.events.push(clone(incoming));
      added.events += 1;
      continue;
    }
    updated.events += 1;
    const edited = new Set(prev.edited_fields || []);
    if (!edited.has('title')) prev.title = incoming.title;
    if (!edited.has('start_at')) prev.start_at = incoming.start_at;
    if (!edited.has('end_at')) prev.end_at = incoming.end_at;
    if (!edited.has('location')) prev.location = incoming.location;
    prev.source_id = incoming.source_id;
  }

  next.revision = (snapshot.revision || 0) + 1;
  return { snapshot: next, stats: { added, updated } };
}
