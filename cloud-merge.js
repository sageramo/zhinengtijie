/**
 * 云端合并。两种情形：
 *
 * 一、这台设备记得上次与云端一致时的样子（基线）：mergeWithBase 三方对照。只有一边动过的照那边，删除也算动过；
 *    两边都动过的逐个字段看，同一字段以本机为准；一边删、另一边改，留下改过的。平时走的都是这条（2026-12-23）。
 *    在这之前没有基线，只能两边取并集：在一台设备上删掉、勾掉的，会被另一台没更新的页面放回来。
 *
 * 二、没有基线（刚登录、旧版本留下的数据）：mergeWorkspaces 取并集。规则只有一条，宁可多留不可丢：凡是带 id 的列表（任务、来源、目标、手札、砚耕记录……）取并集，
 * 同一 id 两边都有时以本机为准（用户正在这台设备上编辑）；只在云端有的条目（来自另一台设备）补进来。
 * 代价是一边删掉、另一边没删的条目会回来——比静默丢数据好。纯函数，不碰 DOM 与存储，可单测。
 * 例外只有从学校同步来的条目：学校改了截止、考试或上课安排、而用户在本机没改过这一处时，以云端为准，
 * 否则没刷新的网页会拿旧截止把新的盖回去。
 */
import { mergeItemMeta } from './item-meta.js';
import { emptyCard } from './card.js';

const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function unionById(localList, serverList) {
  const local = Array.isArray(localList) ? localList : [];
  const server = Array.isArray(serverList) ? serverList : [];
  const seen = new Set(local.map(item => item?.id).filter(Boolean));
  const extra = server.filter(item => item && item.id && !seen.has(item.id));
  return extra.length ? [...local, ...extra] : local;
}

const CAMPUS_SOURCE = 'src-campus-bridge';
const evidenceOf = (item, field) => (Array.isArray(item.evidence) ? item.evidence.find(entry => entry?.field === field) : null);
const fromCampus = entry => entry?.source_id === CAMPUS_SOURCE && entry.origin !== 'user_input';

/** 把学校那边的改动跟进本机已有的同一条，返回 [列表, 改动数]。 */
function followSchool(list, serverList, follow) {
  const server = new Map((Array.isArray(serverList) ? serverList : []).filter(item => item?.id).map(item => [item.id, item]));
  let count = 0;
  const next = list.map(item => {
    const patch = server.has(item?.id) ? follow(item, server.get(item.id)) : null;
    if (patch) count += 1;
    return patch ? { ...item, ...patch } : item;
  });
  return [count ? next : list, count];
}
function followDeadline(local, server) {
  const theirs = evidenceOf(server, 'deadline_at');
  const mine = evidenceOf(local, 'deadline_at');
  if (!fromCampus(theirs) || !mine || mine.origin === 'user_input' || local.status !== 'active' || local.deadline_at === server.deadline_at) return null;
  return { deadline_at: server.deadline_at, evidence: [...local.evidence.filter(entry => entry !== mine), theirs] };
}
/** 考试。开始和结束是一对，用户动过其中一个就都不跟，免得拼出结束早于开始；地点单独看。 */
function followEvent(local, server) {
  if (server.source_id !== CAMPUS_SOURCE || local.status !== 'active') return null;
  const fields = [['start_at', 'end_at'], ['location']].filter(group => group.some(field => local[field] !== server[field])
    && group.every(field => fromCampus(evidenceOf(server, field)) && evidenceOf(local, field)?.origin !== 'user_input')).flat();
  if (!fields.length) return null;
  return { ...Object.fromEntries(fields.map(field => [field, server[field]])),
    evidence: [...(local.evidence || []).filter(entry => !fields.includes(entry?.field)), ...server.evidence.filter(entry => fields.includes(entry?.field))] };
}
function followRoutine(local, server) {
  if (server.source_id !== CAMPUS_SOURCE || !local.source_id) return null;
  const patch = Object.fromEntries(['from', 'until', 'location', 'week_interval', 'source_id'].filter(field => local[field] !== server[field]).map(field => [field, server[field]]));
  const skips = [...new Set([...(local.skip_dates || []), ...(server.skip_dates || [])])].sort();
  if (skips.length > (local.skip_dates || []).length) patch.skip_dates = skips; // 学校停的课补进来，本机标的不丢
  return Object.keys(patch).length ? patch : null;
}

function isIdList(value) {
  return Array.isArray(value) && value.length > 0 && value.every(item => item && typeof item === 'object' && typeof item.id === 'string');
}

function mergeRecord(local, server) {
  if (!server || typeof server !== 'object') return { value: local, added: 0 };
  if (!local || typeof local !== 'object') return { value: server, added: 0 };
  const out = { ...local };
  let added = 0;
  for (const [key, serverValue] of Object.entries(server)) {
    const localValue = local[key];
    if (localValue === undefined) {
      out[key] = serverValue;
      continue;
    }
    if ((isIdList(localValue) || isIdList(serverValue)) && Array.isArray(localValue) && Array.isArray(serverValue)) {
      const merged = unionById(localValue, serverValue);
      added += merged.length - localValue.length;
      out[key] = merged;
    } else if (key === 'slots' && localValue && serverValue && typeof localValue === 'object' && typeof serverValue === 'object' && !Array.isArray(localValue)) {
      out[key] = { ...serverValue, ...localValue };
    } else if (key === 'card' && isRecord(serverValue)) {
      out[key] = Object.fromEntries(Object.keys({ ...serverValue, ...localValue }).map(field => [field, localValue[field] || serverValue[field] || '']));
    } else if (key === 'itemMeta') {
      out[key] = mergeItemMeta(localValue, serverValue); // 同一事项取更早的创建时间，两台设备不会互相“刷新”它
    } else if (key === 'wishOrder' && Array.isArray(localValue) && Array.isArray(serverValue)) {
      const seen = new Set(localValue);
      out[key] = [...localValue, ...serverValue.filter(id => id && !seen.has(id))];
    }
  }
  return { value: out, added };
}

/** 合并本机与云端的 snapshot / xieyi，返回合并结果与从云端补进来（含跟着学校更新）的条目数。 */
export function mergeWorkspaces(local, server) {
  const snap = mergeRecord(local?.snapshot, server?.snapshot);
  if (snap?.value && local?.snapshot && server?.snapshot) {
    for (const [key, follow] of [['tasks', followDeadline], ['events', followEvent], ['routines', followRoutine]]) {
      if (!Array.isArray(snap.value[key])) continue;
      const [list, count] = followSchool(snap.value[key], server.snapshot[key], follow);
      if (!count) continue;
      snap.value = { ...snap.value, [key]: list };
      snap.added += count;
    }
  }
  const xieyi = mergeRecord(local?.xieyi, server?.xieyi);
  const snapshot = snap?.value ?? local?.snapshot ?? server?.snapshot ?? null;
  if (snapshot && typeof snapshot === 'object') {
    const revs = [local?.snapshot?.revision, server?.snapshot?.revision].map(Number).filter(Number.isFinite);
    if (revs.length) snapshot.revision = Math.max(...revs);
  }
  return {
    snapshot,
    xieyi: xieyi?.value ?? local?.xieyi ?? server?.xieyi ?? null,
    added: (snap?.added || 0) + (xieyi?.added || 0),
  };
}

/** 本机是否还是一张白纸（清过浏览记录、换了设备）：这时云端版本直接整份取回。 */
export function isBlankWorkspace(snapshot, xieyi) {
  const list = value => (Array.isArray(value) ? value.length : 0);
  const snapEmpty = !snapshot || (list(snapshot.tasks) + list(snapshot.sources) + list(snapshot.availability) + list(snapshot.events) + list(snapshot.routines)) === 0;
  const xieyiEmpty = !xieyi || (list(xieyi.goals) + list(xieyi.notes) + list(xieyi.logs) + list(xieyi.wishes) + list(xieyi.days)) === 0 && !Object.values(xieyi.card || {}).some(Boolean);
  return snapEmpty && xieyiEmpty;
}

// ---- 三方对照 --------------------------------------------------------------------------------------------------
const STAMPS = new Set(['created_at', 'updated_at', 'first_seen_at']); // 后端存的时候会补上，不算改动
const OWN = new Set(['mode', 'goalTab', 'version', 'schema_version', 'revision', 'reference_time']); // 各台设备自己的，不跟着走
const isEmpty = value => value === undefined || value === null;

/** 与键的先后、空字段、后端补的时间戳无关的写法，只用来比较。 */
function canon(value, skip = STAMPS) {
  if (isEmpty(value)) return 'null';
  if (Array.isArray(value)) return `[${value.map(item => canon(item)).join(',')}]`;
  if (typeof value !== 'object') return JSON.stringify(value);
  return `{${Object.keys(value).filter(key => !skip.has(key) && !isEmpty(value[key])).sort().map(key => `${JSON.stringify(key)}:${canon(value[key])}`).join(',')}}`;
}
const same = (a, b) => canon(a) === canon(b);
export { same as sameValue, mergeValue }; // 培养方案那条通道（academic-sync.js）用同一套对照
const PARTS = ['snapshot', 'xieyi', 'focus', 'calibration', 'memory'];
const partCanon = part => (isRecord(part) ? canon(part, new Set([...STAMPS, ...OWN])) : canon(part));
/** 两份工作区的内容是否一样。空的一节（云端没存过）写作 {} 或 null 都算一样。 */
export const sameWorkspace = (a, b) => PARTS.every(part => {
  const [x, y] = [partCanon(a?.[part]), partCanon(b?.[part])].map(text => (text === '{}' || text === '[]' ? 'null' : text));
  return x === y;
});

const keyOf = list => (list.every(item => isRecord(item) && typeof item.id === 'string') ? 'id'
  : list.every(item => isRecord(item) && typeof item.field === 'string') ? 'field' : null);
// 这些字段成对才有意义：两边各改了其中一个时整对照本机，免得拼出结束早于开始。
const PAIRS = [['start_at', 'end_at'], ['start', 'end'], ['from', 'until'], ['weekdays', 'week_interval'], ['estimate_minutes', 'min_block_minutes', 'splittable'], ['status', 'linkId'], ['kind', 'min_courses', 'min_credits']];

function mergeValue(base, local, server) {
  if (same(local, server)) return local;
  if (same(local, base)) return server;
  if (same(server, base)) return local;
  if (isEmpty(local)) return server; // 一边删、另一边改：留下改过的
  if (isEmpty(server)) return local;
  if (Array.isArray(local) && Array.isArray(server)) return mergeList(Array.isArray(base) ? base : [], local, server);
  if (isRecord(local) && isRecord(server)) return mergeFields(isRecord(base) ? base : {}, local, server);
  return local;
}

function mergeFields(base, local, server) {
  const out = {};
  for (const key of new Set([...Object.keys(local), ...Object.keys(server)])) {
    const value = mergeValue(base[key], local[key], server[key]);
    if (value !== undefined) out[key] = value;
  }
  for (const pair of PAIRS) {
    const moved = side => pair.some(key => !same(side[key], base[key]));
    if (!pair.some(key => key in local) || !moved(local) || !moved(server)) continue;
    for (const key of pair) if (key in local) out[key] = local[key]; else delete out[key];
    if (Array.isArray(out.evidence) && Array.isArray(local.evidence)) out.evidence = [...out.evidence.filter(entry => !pair.includes(entry?.field)), ...local.evidence.filter(entry => pair.includes(entry?.field))];
  }
  // 学校把截止提前到了自己排的开始之前：截止是硬的，开始时间照云端那份重来。
  if (out.earliest_start_at && out.deadline_at && Date.parse(out.earliest_start_at) >= Date.parse(out.deadline_at)) {
    out.earliest_start_at = server.earliest_start_at ?? null;
    out.deadline_at = server.deadline_at ?? null;
  }
  return out;
}

function mergeList(base, local, server) {
  const key = keyOf([...base, ...local, ...server]);
  if (!key) {
    if (![...base, ...local, ...server].every(item => typeof item === 'string')) return local;
    const [had, mine, theirs] = [base, local, server].map(list => new Set(list));
    const out = [...local.filter(item => theirs.has(item) || !had.has(item)), ...server.filter(item => !mine.has(item) && !had.has(item))];
    const sorted = list => list.every((item, i) => !i || list[i - 1] <= item);
    return sorted(local) && sorted(server) ? out.sort() : out;
  }
  const [had, mine, theirs] = [base, local, server].map(list => new Map(list.map(item => [item[key], item])));
  const order = list => list.map(item => item[key]).filter(id => had.has(id) && mine.has(id) && theirs.has(id)).join('\n');
  const [first, second] = order(local) === order(base) ? [server, local] : [local, server]; // 本机没重排过就照云端的顺序
  const out = [];
  for (const id of new Set([...first, ...second].map(item => item[key]))) {
    // 依据按字段整条取舍，不把两边的原文拼在一起
    const value = key === 'field' && mine.has(id) && theirs.has(id) && !same(mine.get(id), had.get(id)) ? mine.get(id) : mergeValue(had.get(id), mine.get(id), theirs.get(id));
    if (!isEmpty(value)) out.push(value);
  }
  return out;
}

const ITEM_LISTS = { snapshot: ['tasks', 'events', 'routines', 'availability', 'free_adjustments'], xieyi: ['goals', 'notes', 'logs', 'wishes', 'days'] };
const itemsOf = (workspace, parts = ['snapshot', 'xieyi']) => parts.flatMap(part => ITEM_LISTS[part].flatMap(name => (Array.isArray(workspace?.[part]?.[name]) ? workspace[part][name] : [])
  .filter(item => item?.id).map(item => [`${name}/${item.id}`, item])));

/** 从一份到另一份，多了、少了、变了哪些条目（只看有标题的那几类，来源与排序不算）。 */
export function workspaceChanges(from, to) {
  const [before, after] = [new Map(itemsOf(from)), new Map(itemsOf(to))];
  return {
    added: [...after].filter(([id]) => !before.has(id)).map(([, item]) => item),
    removed: [...before].filter(([id]) => !after.has(id)).map(([, item]) => item),
    changed: [...after].filter(([id, item]) => before.has(id) && !same(before.get(id), item)).map(([, item]) => item),
  };
}

/** 基线里明明有一批，本机这一节却整个空了：是浏览器丢了数据，不是用户一条条删的，整节照云端取回。 */
const vanished = (part, base, local) => !itemsOf(local, [part]).length && itemsOf(base, [part]).length >= 3;

/**
 * 后来才有的字段。旧页面不认识它们，读进来再写出去就没了，看着像是被删掉。新页面总会写出空值，
 * 所以“整个键不见了”只可能是旧页面干的：拿另一边的补上，不算删除。
 */
const LATE = { xieyi: { days: () => [], card: emptyCard }, goals: { steps: () => [], hours: () => 0 } };
function withLate(xieyi, other, blank = false) {
  if (!isRecord(xieyi)) return xieyi;
  const fill = (own, theirs, rules) => { const lost = Object.keys(rules).filter(key => own[key] === undefined && (blank || theirs?.[key] !== undefined)); return lost.length ? { ...own, ...Object.fromEntries(lost.map(key => [key, theirs?.[key] ?? rules[key]()])) } : own; };
  const out = fill(xieyi, isRecord(other) ? other : null, LATE.xieyi); if (!Array.isArray(out.goals)) return out;
  const theirs = new Map((Array.isArray(other?.goals) ? other.goals : []).map(goal => [goal?.id, goal]));
  const goals = out.goals.map(goal => (isRecord(goal) ? fill(goal, theirs.get(goal.id), LATE.goals) : goal));
  return goals.some((goal, index) => goal !== out.goals[index]) ? { ...out, goals } : out;
}

/** 三方对照。base 是上次与云端一致时的工作区；返回合并后的五节。 */
export function mergeWithBase(before, mine, theirs) {
  const base = before && { ...before, xieyi: withLate(before.xieyi, null, true) };
  const local = mine && { ...mine, xieyi: withLate(mine.xieyi, theirs?.xieyi) };
  const server = theirs && { ...theirs, xieyi: withLate(theirs.xieyi, mine?.xieyi) };
  const out = {};
  for (const part of PARTS) {
    const [b, l, s] = [base?.[part], local?.[part], server?.[part]];
    // 除了估时记录，每一节都有固定骨架；云端是个空壳，说明没存过，不是清空了
    if (isEmpty(s) || (part !== 'memory' && isRecord(s) && !Object.keys(s).length)) { out[part] = l; continue; }
    if (isEmpty(l) || (ITEM_LISTS[part] && vanished(part, base, local))) { out[part] = s; continue; }
    out[part] = mergeValue(b, l, s);
    if (!isRecord(out[part])) continue;
    out[part] = { ...out[part] };
    for (const key of OWN) if (key in l) out[part][key] = l[key];
  }
  const { snapshot, xieyi } = out;
  if (isRecord(xieyi)) xieyi.itemMeta = mergeItemMeta(local?.xieyi?.itemMeta, server?.xieyi?.itemMeta);
  if (isRecord(snapshot)) {
    const revisions = [local?.snapshot?.revision, server?.snapshot?.revision].map(Number).filter(Number.isFinite);
    if (revisions.length) snapshot.revision = Math.max(...revisions);
    // 一边删了来源、另一边的条目还指着它：把来源留住，否则整份清单通不过校验
    const kept = new Set((snapshot.sources || []).map(source => source.id));
    const wanted = new Set(['tasks', 'events', 'routines'].flatMap(name => (snapshot[name] || []).map(item => item.source_id)).filter(id => id && !kept.has(id)));
    const spare = [local, server, base].flatMap(side => side?.snapshot?.sources || []).filter(source => wanted.has(source.id) && wanted.delete(source.id));
    if (spare.length) snapshot.sources = [...(snapshot.sources || []), ...spare];
  }
  return out;
}
