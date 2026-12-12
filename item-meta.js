/**
 * 事项元数据（第一阶段稳定性，2026-12-12）：每件任务 / 事件「第一次被创建」的时间，以及标题是否被用户亲手改过。
 *
 * v1.31.1 允许原生时间戳。itemMeta 在旧端、离线和迁移时保留时间及手改标题标志。
 * 规则：
 * - created_at 只在本机亲眼看到“新建”时写一次（手动、研墨导入、模型提取、聊天、校园扩展、草堂转入），之后编辑、
 *   改期、同步、重新导入都不覆盖。
 * - 旧数据、从云端 / 另一台设备 / 备份里第一次出现的事项，只记 first_seen_at（“最晚从这时起就在了”），绝不伪造 created_at。
 * - 记录只增不删：事项被删除后元数据仍保留，便于撤销与跨设备合并。
 * 纯函数，不碰 DOM 与存储，网页与小程序共用（scripts/sync-lib.mjs）。
 */
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;
const FIELDS = ['created_at', 'first_seen_at', 'title_edited_at'];
const MAX_ENTRIES = 20000;

const validIso = value => typeof value === 'string' && ISO_RE.test(value) && Number.isFinite(Date.parse(value));
const earlier = (a, b) => (!validIso(a) ? (validIso(b) ? b : null) : !validIso(b) ? a : (Date.parse(a) <= Date.parse(b) ? a : b));

/** 北京时间 ISO（+08:00），与快照里其他时间同一写法。 */
export function beijingIso(ms) {
  const local = new Date(ms + 8 * 3600000).toISOString().slice(0, 19);
  return `${local}+08:00`;
}

export function normalizeItemMeta(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [id, entry] of Object.entries(raw).slice(-MAX_ENTRIES)) {
    if (!id || !entry || typeof entry !== 'object') continue;
    const clean = {};
    for (const field of FIELDS) if (validIso(entry[field])) clean[field] = entry[field];
    if (Object.keys(clean).length) out[String(id).slice(0, 80)] = clean;
  }
  return out;
}

const liveIds = snapshot => [...(snapshot?.tasks || []), ...(snapshot?.events || [])].map(item => item?.id).filter(Boolean);

/**
 * 比较前后两份快照：新出现的 id 记 created_at（origin='created'）或 first_seen_at（origin='seen'，来自同步 / 恢复 / 迁移）。
 * 已有记录的 id 一律不动。返回新的 meta（未变化时返回原对象）。
 */
export function stampNewItems(meta, before, after, { now = Date.now(), origin = 'created' } = {}) {
  const known = new Set(liveIds(before));
  const at = beijingIso(now);
  let next = meta || {};
  for (const [id, item] of itemsById(after)) {
    if (known.has(id)) continue;
    const entry = next[id];
    if (entry?.created_at || (origin === 'seen' && entry?.first_seen_at)) continue;
    if (next === meta) next = { ...meta };
    const own = item.created_at; // 后端 1.31.1 导入时已写好的创建时间，以它为准
    next[id] = validIso(own) ? { ...entry, created_at: own } : origin === 'created' ? { ...entry, created_at: at } : { ...entry, first_seen_at: earlier(item.first_seen_at, at) };
  }
  return next;
}
const itemsById = snapshot => new Map([...(snapshot?.tasks || []), ...(snapshot?.events || [])].filter(item => item?.id).map(item => [item.id, item]));

const TIMESTAMP_FIELDS = ['created_at', 'updated_at', 'first_seen_at'];
/**
 * 发给后端的快照：后端声明 task_created_at_v1（1.31.1 起，契约见 Neon-第一阶段接口契约.md 第一节）时，把本机记下的
 * created_at / first_seen_at 填进任务（事件只有 created_at）；后端没有这项能力时一律去掉这些字段——旧版后端的 v3 校验
 * 是 additionalProperties: false，带上就会整单被拒（Codex 实测看到的 additionalProperties 报错即此）。
 */
export function snapshotForService(snapshot, meta, supportsTimestamps) {
  if (!snapshot || typeof snapshot !== 'object') return snapshot;
  const strip = item => {
    if (!TIMESTAMP_FIELDS.some(field => Object.hasOwn(item, field))) return item;
    const copy = { ...item };
    for (const field of TIMESTAMP_FIELDS) delete copy[field];
    return copy;
  };
  const fill = (item, kind) => {
    const entry = meta?.[item.id] || {};
    const created = validIso(item.created_at) ? item.created_at : entry.created_at;
    const out = { ...item };
    if (validIso(created)) out.created_at = created;
    const seen = earlier(item.first_seen_at, entry.first_seen_at);
    if (kind === 'task' && !validIso(created) && seen) out.first_seen_at = seen;
    if (kind === 'event') delete out.first_seen_at; // 契约里事件没有 first_seen_at
    return out;
  };
  if (!supportsTimestamps) {
    const tasks = (snapshot.tasks || []).map(strip);
    const events = (snapshot.events || []).map(strip);
    const changed = tasks.some((t, i) => t !== snapshot.tasks[i]) || events.some((e, i) => e !== snapshot.events[i]);
    return changed ? { ...snapshot, tasks, events } : snapshot;
  }
  return { ...snapshot, tasks: (snapshot.tasks || []).map(item => fill(item, 'task')), events: (snapshot.events || []).map(item => fill(item, 'event')) };
}

/** notice-diff 的 user_edited_fields：用户亲手改过标题的事项，变更比对不得静默覆盖。 */
export function userEditedFields(meta) {
  const out = {};
  for (const [id, entry] of Object.entries(meta || {})) if (entry?.title_edited_at) out[id] = ['title'];
  return out;
}

/** 兜底：清单里任何还没有元数据的事项（旧版本留下的数据）记 first_seen_at。幂等。 */
export function stampUnseen(meta, snapshot, { now = Date.now() } = {}) {
  const at = beijingIso(now);
  let next = meta || {};
  for (const [id, item] of itemsById(snapshot)) {
    const entry = next[id];
    if (entry?.created_at) continue;
    const seen = earlier(item.first_seen_at, entry?.first_seen_at) || at;
    if (!validIso(item.created_at) && seen === entry?.first_seen_at) continue;
    if (next === meta) next = { ...meta };
    next[id] = validIso(item.created_at) ? { ...entry, created_at: item.created_at } : { ...entry, first_seen_at: seen };
  }
  return next;
}

export function markTitleEdited(meta, id, { now = Date.now() } = {}) {
  if (!id) return meta;
  return { ...(meta || {}), [id]: { ...(meta?.[id] || {}), title_edited_at: beijingIso(now) } };
}

export function titleEdited(meta, id) {
  return Boolean(meta?.[id]?.title_edited_at);
}

/**
 * 一件事的“起始时间”：{ at: 毫秒, exact }。优先任务自带的 created_at（后端契约落地后），再看本机记录；
 * 只有 first_seen_at 时 exact=false，界面要说「至少」而不是假装知道确切创建时间。
 */
export function itemOrigin(meta, item) {
  const own = validIso(item?.created_at) ? item.created_at : null;
  const entry = item?.id ? meta?.[item.id] : null;
  const created = own || entry?.created_at;
  if (validIso(created)) return { at: Date.parse(created), exact: true };
  const seen = earlier(item?.first_seen_at, entry?.first_seen_at);
  if (seen) return { at: Date.parse(seen), exact: false };
  return null;
}

/** 两台设备的元数据合并：同一 id 取更早的 created_at / first_seen_at，标题改动取更晚的。 */
export function mergeItemMeta(local, server) {
  const a = normalizeItemMeta(local);
  const b = normalizeItemMeta(server);
  const out = { ...b, ...a };
  for (const id of Object.keys(b)) {
    if (!a[id]) continue;
    const merged = {};
    const created = earlier(a[id].created_at, b[id].created_at);
    const seen = earlier(a[id].first_seen_at, b[id].first_seen_at);
    const edits = [a[id].title_edited_at, b[id].title_edited_at].filter(validIso).sort((x, y) => Date.parse(y) - Date.parse(x));
    if (created) merged.created_at = created;
    if (seen) merged.first_seen_at = seen;
    if (edits[0]) merged.title_edited_at = edits[0];
    out[id] = merged;
  }
  return out;
}
