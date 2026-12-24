/**
 * 培养方案与修读记录跟着账号走。单独一条通道、单独的版本号，不和日程那份混在一起：
 * 否则没换到新版的网页会先把日程同步到最新，换上新版后就拿自己那份修读记录盖掉别的设备传上来的。
 *
 * 合并规则：
 *   记得上次与账号一致时的样子（基线），三方对照：只有一边动过的照那边，删除也算动过；一边删、另一边改，留下改过的。
 *   没有基线（第一次登录、第一次用上同步），两边都留着，不丢。
 *   同一门课、同一学期，在两台设备上各记了一条，编号不同也认成一条。
 *   两边说法不一样：在修让位给结果；都是结果，或几选一选得不同，先照这台的，并留一句话请用户核对，不悄悄定。
 */
import { ACADEMIC_KEY_PREFIX, GUEST_SCOPE, academicScope, createAcademicStore, emptyAcademic, isEmptyAcademic, normalizeState } from './academic-store.js';
import { planKey } from './academic-import.js';
import { mergeValue, sameValue } from './cloud-merge.js';
import { choiceSets } from './plan-core.js';
import { createWorkspaceSync } from './workspace-sync.js';

export const ACADEMIC_BASE_PREFIX = ACADEMIC_KEY_PREFIX.replace('academic', 'academic-base');
const SAID = { passed: '过了', in_progress: '在修', failed: '没过', withdrawn: '退课' };
const setKey = groups => groups.map(group => group.id).sort()[0];
const byId = list => new Map(list.map(item => [item.id, item]));
const refOf = choice => JSON.stringify([choice.plan_id, choice.plan_version]);

// ---- 写成每样东西都有编号的样子，才好逐条对照 --------------------------------------------------------------
const packChoices = item => (item.plan_groups ? { ...item, plan_groups: Object.fromEntries(item.plan_groups.map(choice => [refOf(choice), choice])) } : item);
const unpackChoices = item => (item.plan_groups ? { ...item, plan_groups: Object.values(item.plan_groups) } : item);
const pack = state => ({
  active: state.active,
  plans: state.plans.map(({ plan, picks = [] }) => ({ id: planKey(plan), plan, picks: Object.fromEntries(choiceSets(plan).map(set => [setKey(set), set.find(group => picks.includes(group.id))?.id]).filter(([, id]) => id)) })),
  attempts: state.attempts.map(packChoices),
  substitutions: state.substitutions.map(packChoices),
  actions: state.actions.map(action => ({ ...action, id: action.task_id })),
});
/** 核算结论不参与对照，哪边新用哪边；方案或记录变过的，页面会按指纹认出它过时。 */
const latestResult = (key, ...states) => states.map(state => state.plans.find(entry => planKey(entry.plan) === key)?.result).filter(Boolean).sort((a, b) => (b.at || 0) - (a.at || 0))[0] || null;
const unpack = (packed, ...states) => normalizeState({
  active: packed.active,
  plans: packed.plans.map(({ id, plan, picks = {} }) => ({ plan, picks: Object.values(picks), result: latestResult(id, ...states) })),
  attempts: packed.attempts.map(unpackChoices), substitutions: packed.substitutions.map(unpackChoices),
  actions: packed.actions.map(({ id, ...action }) => action),
});

/** 两边各自新记的同一件事，编号照账号那份的，后面就当同一条来对。同一处有好几条时，只认内容一模一样的。 */
function align(mine, theirs, had, slotOf) {
  const [known, served] = [byId(had), byId(theirs)];
  const fresh = mine.filter(item => !known.has(item.id) && !served.has(item.id));
  const spare = theirs.filter(item => !known.has(item.id) && !mine.some(other => other.id === item.id));
  const taken = new Map();
  for (const item of fresh) {
    const slot = slotOf(item); if (!slot) continue;
    const options = spare.filter(other => slotOf(other) === slot && !taken.has(other.id));
    const twin = options.find(other => sameValue({ ...other, id: item.id }, item)) || (options.length === 1 && fresh.filter(other => slotOf(other) === slot).length === 1 ? options[0] : null);
    if (twin) taken.set(twin.id, item.id);
  }
  const renamed = new Map([...taken].map(([to, from]) => [from, to]));
  return mine.map(item => (renamed.has(item.id) ? { ...item, id: renamed.get(item.id) } : item));
}
const attemptSlot = item => (item.course_id || item.title) && item.term ? JSON.stringify([item.course_id, item.course_id ? '' : item.title, item.term]) : '';
const substitutionSlot = item => JSON.stringify([item.from_course_id, item.to_course_id]);

/** 纯函数。返回合并后的学业数据、要请用户核对的几处，和本机这份因此变了多少。 */
export function mergeAcademic(before, mine, theirs) {
  const base = pack(before || emptyAcademic()); const local = pack(mine); const server = pack(theirs);
  local.attempts = align(local.attempts, server.attempts, base.attempts, attemptSlot);
  local.substitutions = align(local.substitutions, server.substitutions, base.substitutions, substitutionSlot);
  const start = byId(local.attempts); const was = byId(base.attempts); const doubts = [];
  const titleOf = item => [local, server].flatMap(side => side.plans.flatMap(entry => entry.plan.courses)).find(course => course.id === item.course_id)?.title || item.title || item.course_id;
  // 一门课刚记成在修，另一台已经有了结果：听结果的。
  const settle = (list, others) => { const at = byId(others); return list.map(item => { const other = at.get(item.id); return other && !was.has(item.id) && item.status === 'in_progress' && other.status !== 'in_progress' ? { ...item, status: other.status } : item; }); };
  [local.attempts, server.attempts] = [settle(local.attempts, server.attempts), settle(server.attempts, local.attempts)];
  const held = byId(local.attempts);
  for (const item of server.attempts) {
    const own = held.get(item.id); const old = was.get(item.id)?.status;
    if (own && own.status !== item.status && own.status !== old && item.status !== old) doubts.push({ id: item.id, what: `《${titleOf(item)}》`, mine: SAID[own.status], theirs: SAID[item.status] });
  }
  for (const entry of server.plans) {
    const own = local.plans.find(other => other.id === entry.id); const old = base.plans.find(other => other.id === entry.id)?.picks || {};
    const label = (side, id) => side.plan.groups.find(group => group.id === id)?.label || id;
    for (const [key, id] of Object.entries(entry.picks)) {
      const chosen = own?.picks[key];
      if (chosen && chosen !== id && chosen !== old[key] && id !== old[key]) doubts.push({ id: key, what: '几选一里', mine: `「${label(own, chosen)}」`, theirs: `「${label(entry, id)}」` });
    }
  }
  const merged = mergeValue(base, local, server);
  if (!mine.active) merged.active = server.active;
  const state = unpack(merged, mine, theirs); const end = byId(pack(state).attempts);
  const count = {
    added: [...end.keys()].filter(id => !start.has(id)).length,
    removed: [...start.keys()].filter(id => !end.has(id)).length,
    changed: [...end].filter(([id, item]) => start.has(id) && !sameValue(start.get(id), item)).length,
    plan: !sameValue(pack(state).plans, local.plans),
  };
  return { state, doubts, count };
}

const TROUBLE = {
  400: '账号没有收下这份记录，先留在这台设备上。', 401: '登录过期了，重新登录后接着同步。', 404: '服务还没更新，等它更新后就会同步。', 413: '方案和记录太大，账号里存不下，先留在这台设备上。',
  newer: '账号里那份是更新的网页写的。刷新一下，换到新版再看。',
};

export function createAcademicSync({ storage, session, base, request, tell, changed = () => {}, timers = globalThis }) {
  const scope = () => academicScope(session());
  const store = createAcademicStore({ storage, scope });
  const baseKey = () => `${ACADEMIC_BASE_PREFIX}${scope()}`;
  let trouble = '';

  /** 上次与账号一致时的样子。记录整个不见了是浏览器丢的，不是用户删的（删除会留下一份空的）：当作没有基线，从账号取回。 */
  function readBase() {
    if (scope() === GUEST_SCOPE || store.read().raw === null) return null;
    try {
      const kept = JSON.parse(storage.getItem(baseKey()));
      return kept?.api === base() && Number.isInteger(kept.revision) && kept.state?.schema === 1 ? { ...kept, state: normalizeState(kept.state) } : null;
    } catch { return null; }
  }
  function writeBase(next) {
    try { storage.setItem(baseKey(), JSON.stringify({ doubts: [], ...next, api: base() })); } catch { /* 存不下就留着旧的，下次多对照一遍 */ }
  }
  const clean = () => { const { state } = store.read(); const kept = readBase(); return kept ? sameValue(kept.state, state) : isEmptyAcademic(state); };
  function say(code) { const next = TROUBLE[code] || ''; if (next === trouble) return; trouble = next; changed(); }

  function absorb(remote) {
    if (remote.data?.schema !== 1) return say('newer');
    const kept = readBase(); const local = store.read(); const server = normalizeState(remote.data);
    const { state, doubts, count } = mergeAcademic(kept?.state, local.state, server);
    try { store.update(() => state, scope()); } catch (failure) { tell(failure.message, 'error'); return; }
    writeBase({ revision: remote.revision, state: server, doubts: [...(kept?.doubts || []).filter(old => !doubts.some(item => item.id === old.id)), ...doubts] });
    trouble = '';
    changed();
    if (doubts.length) return tell(`培养方案有 ${doubts.length} 处两台设备记得不一样，先照这台的。到培养方案页核对一下。`, 'warning');
    if (isEmptyAcademic(local.state)) { if (!isEmptyAcademic(state)) tell('已从账号取回培养方案和修读记录。'); return; }
    const parts = [count.added && `新增 ${count.added} 条`, count.removed && `删去 ${count.removed} 条`, count.changed && `改了 ${count.changed} 条`].filter(Boolean);
    if (parts.length) tell(`修读记录已跟上别处的改动：${parts.join('，')}。`);
    else if (count.plan) tell('培养方案已跟上别处的改动。');
  }

  const channel = createWorkspaceSync({
    timers, request, clean,
    paths: { read: '/api/v3/academic/record', write: '/api/v3/academic/record' },
    session: () => ({ token: session()?.token, base: base() }),
    payload: () => ({ base_revision: readBase()?.revision ?? 0, data: store.read().state }),
    held: () => trouble === TROUBLE.newer || Boolean(store.read().error), // 本机这份读不出来时，绝不拿空的去盖账号里的
    merge: absorb,
    saved(result, _silent, sent) {
      const kept = readBase(); const revision = Number(result.revision) || 0;
      if (kept && revision < kept.revision) return;
      writeBase({ revision, state: sent.data, doubts: kept?.doubts || [] });
      trouble = '';
      changed();
    },
    failed: error => say(error.status),
  });

  return {
    schedule: channel.schedule, pull: channel.pull,
    reset() { channel.reset(); trouble = ''; },
    /** 给「整理方案」那一栏的一句话。没登录返回空。 */
    line() {
      if (scope() === GUEST_SCOPE) return '';
      if (trouble) return trouble;
      if (!clean()) return '还有改动没传上去，连上网会自动补传。';
      return isEmptyAcademic(store.read().state) ? '导入以后会存进账号。' : '已经存进账号。';
    },
    doubts: () => readBase()?.doubts || [],
    settled() { const kept = readBase(); if (kept) writeBase({ ...kept, doubts: [] }); changed(); },
  };
}
