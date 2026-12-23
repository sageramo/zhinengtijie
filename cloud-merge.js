/**
 * 云端冲突合并（.113）：本机与云端各自改过同一份工作区时（409），不再卡死等刷新，而是按条目合并后再推上去。
 * 规则只有一条，宁可多留不可丢：凡是带 id 的列表（任务、来源、目标、手札、砚耕记录……）取并集，
 * 同一 id 两边都有时以本机为准（用户正在这台设备上编辑）；只在云端有的条目（来自另一台设备）补进来。
 * 代价是一边删掉、另一边没删的条目会回来——比静默丢数据好。纯函数，不碰 DOM 与存储，可单测。
 * 例外只有从学校同步来的条目：学校改了截止、考试或上课安排、而用户在本机没改过这一处时，以云端为准，
 * 否则没刷新的网页会拿旧截止把新的盖回去。
 */
import { mergeItemMeta } from './item-meta.js';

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
  const xieyiEmpty = !xieyi || (list(xieyi.goals) + list(xieyi.notes) + list(xieyi.logs) + list(xieyi.wishes)) === 0;
  return snapEmpty && xieyiEmpty;
}
