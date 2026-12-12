/**
 * 云端冲突合并（.113）：本机与云端各自改过同一份工作区时（409），不再卡死等刷新，而是按条目合并后再推上去。
 * 规则只有一条，宁可多留不可丢：凡是带 id 的列表（任务、来源、目标、手札、砚耕记录……）取并集，
 * 同一 id 两边都有时以本机为准（用户正在这台设备上编辑）；只在云端有的条目（来自另一台设备）补进来。
 * 代价是一边删掉、另一边没删的条目会回来——比静默丢数据好。纯函数，不碰 DOM 与存储，可单测。
 */
import { mergeItemMeta } from './item-meta.js';

function unionById(localList, serverList) {
  const local = Array.isArray(localList) ? localList : [];
  const server = Array.isArray(serverList) ? serverList : [];
  const seen = new Set(local.map(item => item?.id).filter(Boolean));
  const extra = server.filter(item => item && item.id && !seen.has(item.id));
  return extra.length ? [...local, ...extra] : local;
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

/** 合并本机与云端的 snapshot / xieyi，返回合并结果与从云端补进来的条目数。 */
export function mergeWorkspaces(local, server) {
  const snap = mergeRecord(local?.snapshot, server?.snapshot);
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
