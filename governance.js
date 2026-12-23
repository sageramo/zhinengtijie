/**
 * 「静默与信任」+「锦囊清点」（UI .129）：
 * - 静默路径与打断代价 C(t) 门控（对照作息、课表、事件、观澜常用专注时段与休整状态）
 * - 可解释的意图筛选与静默过滤审计（展示拦截原因、支持「这条该推给我」与屏蔽关键词）
 * - 渐进式信任阶梯（L1 见习 / L2 熟手，永久锁死高风险红线）
 * - 站内悬空线头清点（48h 临近待收、搁置待书、过期未勾手札、久置锦囊）
 * 纯数据计算与 HTML 片段渲染，不绑定 DOM，可独立单测。
 */
import { itemOrigin } from './item-meta.js';

const DAY = 86400000;
const OFFSET = 8 * 3600000;

export const QUIET_MODES = [
  { key: 'strict', label: '少打扰', gloss: '上课、专注和夜里，不急的都不推' },
  { key: 'balanced', label: '平衡', gloss: '两小时内就截止的会破例推，不急的先收着' },
  { key: 'open', label: '有事就说', gloss: '只要你醒着，就尽早告诉你' },
];
export const TRUST_LABELS = {
  opportunity_capture: { name: '机会捕获', desc: '从订阅通知中筛出匹配你方向的机会' },
  light_todo: { name: '轻记待办', desc: '研墨识别「记一下…」记进锦囊或当日事' },
  goal_cloud: { name: '立云目标', desc: '研墨识别长远打算立入青云' },
};
export const HARD_GATES = ['改动已有约定', '制造叠墨冲突', '压缩睡眠底线', '自动删除事项'];

const MODE_OFFSETS = { strict: 25, balanced: 0, open: -15 };
const TRUST_KEYS = Object.keys(TRUST_LABELS);
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const ymdAt = ms => new Date(ms + OFFSET).toISOString().slice(0, 10);

function currentWeekStart(ms) {
  const bj = new Date(ms + OFFSET);
  const isoWd = bj.getUTCDay() === 0 ? 7 : bj.getUTCDay();
  const mondayUtc = Date.UTC(bj.getUTCFullYear(), bj.getUTCMonth(), bj.getUTCDate() - (isoWd - 1));
  return {
    ymd: new Date(mondayUtc).toISOString().slice(0, 10),
    ms: mondayUtc - OFFSET,
  };
}

export function defaultGovernance() {
  return {
    quiet_mode: 'balanced',
    muted_keywords: [],
    filtered_audit: [],
    gate_stats: { interrupted: 0, quiet_deferred: 0, quiet_archived: 0 },
    gate_log: [],
    trust: {
      categories: Object.fromEntries(TRUST_KEYS.map(k => [k, { accepted: 0, rejected: 0, undone: 0, level: 1 }])),
      hard_gates: [...HARD_GATES],
    },
  };
}

export function normalizeGovernance(raw) {
  const base = defaultGovernance();
  if (!raw || typeof raw !== 'object') return base;
  const mode = String(raw.quiet_mode || 'balanced').toLowerCase();
  if (mode === 'strict' || mode === 'balanced' || mode === 'open') base.quiet_mode = mode;

  if (Array.isArray(raw.muted_keywords)) {
    const seen = new Set();
    base.muted_keywords = raw.muted_keywords
      .map(s => String(s || '').trim().slice(0, 40))
      .filter(s => s && !seen.has(s.toLowerCase()) && seen.add(s.toLowerCase()))
      .slice(0, 24);
  }
  if (Array.isArray(raw.filtered_audit)) {
    const seenIds = new Set();
    base.filtered_audit = raw.filtered_audit
      .filter(it => it && typeof it === 'object' && String(it.title || '').trim())
      .slice(0, 30)
      .map((it, idx) => ({
        id: String(it.id || `fa-${idx}`).slice(0, 48),
        title: String(it.title || '').trim().slice(0, 100),
        url: String(it.url || '').trim().slice(0, 300),
        source_name: String(it.source_name || '').trim().slice(0, 60),
        score: Math.max(0, Math.min(100, Math.round(Number(it.score) || 0))),
        reason: String(it.reason || '').trim().slice(0, 160),
        checked_at: String(it.checked_at || '').trim().slice(0, 40),
      }))
      .filter(it => !seenIds.has(it.id) && seenIds.add(it.id));
  }
  if (raw.gate_stats && typeof raw.gate_stats === 'object') {
    base.gate_stats = {
      interrupted: Math.max(0, Math.round(Number(raw.gate_stats.interrupted) || 0)),
      quiet_deferred: Math.max(0, Math.round(Number(raw.gate_stats.quiet_deferred) || 0)),
      quiet_archived: Math.max(0, Math.round(Number(raw.gate_stats.quiet_archived) || 0)),
    };
  }
  if (Array.isArray(raw.gate_log)) {
    base.gate_log = raw.gate_log.slice(0, 20).filter(g => g && typeof g === 'object').map(g => ({
      at: String(g.at || '').slice(0, 40),
      kind: String(g.kind || '').slice(0, 32),
      title: String(g.title || '').slice(0, 80),
      decision: String(g.decision || '').slice(0, 24),
      urgency: Math.max(0, Math.min(100, Math.round(Number(g.urgency) || 0))),
      cost: Math.max(0, Math.min(100, Math.round(Number(g.cost) || 0))),
      reason: String(g.reason || '').slice(0, 140),
    }));
  }
  if (raw.trust?.categories && typeof raw.trust.categories === 'object') {
    for (const key of TRUST_KEYS) {
      const rec = raw.trust.categories[key];
      if (!rec || typeof rec !== 'object') continue;
      const accepted = Math.max(0, Math.round(Number(rec.accepted) || 0));
      const rejected = Math.max(0, Math.round(Number(rec.rejected) || 0));
      const undone = Math.max(0, Math.round(Number(rec.undone) || 0));
      const level = Number(rec.level) === 2 && undone === 0 ? 2 : 1;
      base.trust.categories[key] = { accepted, rejected, undone, level };
    }
  }
  return base;
}

function hhmmToMin(hhmm, fallback) {
  if (typeof hhmm !== 'string' || !/^\d{2}:\d{2}$/.test(hhmm)) return fallback;
  return Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
}

export function computeLocalInterruptionCost({ snapshot = null, focus = null, now = Date.now() } = {}) {
  const bj = new Date(now + OFFSET);
  const nowMin = bj.getUTCHours() * 60 + bj.getUTCMinutes();
  const isoWd = bj.getUTCDay() === 0 ? 7 : bj.getUTCDay();
  const todayYmd = ymdAt(now);

  let cost = 0;
  const reasons = [];

  let wStart = 7 * 60;
  let wEnd = 23 * 60;
  for (const win of snapshot?.daily_window || []) {
    if (win && Array.isArray(win.weekdays) && win.weekdays.includes(isoWd)) {
      wStart = hhmmToMin(win.start, wStart);
      wEnd = hhmmToMin(win.end, wEnd);
      break;
    }
  }
  if (wEnd === 0) wEnd = 24 * 60;
  if (nowMin < wStart || nowMin >= wEnd) {
    cost = Math.max(cost, 85);
    reasons.push('还没到你起床的时候，或者已经睡下了 (+85)');
  }

  for (const r of snapshot?.routines || []) {
    if (!r || !Array.isArray(r.weekdays) || !r.weekdays.includes(isoWd)) continue;
    if (r.from && todayYmd < String(r.from).slice(0, 10)) continue;
    if (r.until && todayYmd > String(r.until).slice(0, 10)) continue;
    if (Array.isArray(r.skip_dates) && r.skip_dates.includes(todayYmd)) continue;
    const s = hhmmToMin(r.start, -1);
    const e = hhmmToMin(r.end, -1);
    if (s >= 0 && e > s && nowMin >= s && nowMin < e) {
      cost = Math.max(cost, 75);
      reasons.push(`正在「${r.title || '课表时段'}」 (+75)`);
      break;
    }
  }

  for (const ev of snapshot?.events || []) {
    if (!ev || (ev.status && ev.status !== 'active')) continue;
    const s = ev.start_at ? Date.parse(ev.start_at) : NaN;
    const e = ev.end_at ? Date.parse(ev.end_at) : NaN;
    if (Number.isFinite(s) && Number.isFinite(e) && s <= now && now < e) {
      cost = Math.max(cost, 75);
      reasons.push(`正在「${ev.title || '日程事件'}」中 (+75)`);
      break;
    }
  }

  const winKey = isoWd >= 6 ? 'weekend' : 'weekday';
  const cw = focus?.common_windows?.[winKey];
  if (cw?.enabled) {
    const s = hhmmToMin(cw.start, -1);
    const e = hhmmToMin(cw.end, -1);
    if (s >= 0 && e > s && nowMin >= s && nowMin < e) {
      cost = Math.max(cost, 65);
      reasons.push('是你平时最专注的时候 (+65)');
    }
  }

  for (const st of focus?.states || []) {
    if (!st || (st.kind !== 'rest' && st.kind !== 'low_energy')) continue;
    const s = st.start_at ? Date.parse(st.start_at) : NaN;
    const e = st.end_at ? Date.parse(st.end_at) : NaN;
    if (Number.isFinite(s) && Number.isFinite(e) && s <= now && now < e) {
      cost = Math.max(cost, 55);
      reasons.push('是你容易犯困的时候 (+55)');
      break;
    }
  }

  if (!reasons.length) reasons.push('现在空着 (0)');
  const state_label = cost >= 65 ? '深度专注 / 休息中' : (cost >= 35 ? '略忙碌' : '适合触达');
  return { cost: Math.min(100, cost), state_label, reasons };
}

export function evaluateLocalInterruptionGate({ kind = 'opportunity', score = 50, minutesLeft = null, snapshot = null, focus = null, governance = null, now = Date.now() } = {}) {
  const gov = normalizeGovernance(governance);
  const costInfo = computeLocalInterruptionCost({ snapshot, focus, now });
  const cost = costInfo.cost;
  if ((kind === 'deadline_alert' || kind === 'reminder') && minutesLeft !== null && minutesLeft <= 45) {
    return { decision: 'interrupt', urgency: 100, cost, reason: '距截止不足 45 分钟，硬阈值穿透静默。' };
  }
  const urgency = kind === 'deadline_alert' || kind === 'reminder'
    ? (minutesLeft === null ? 75 : minutesLeft <= 60 ? 98 : minutesLeft <= 120 ? 90 : minutesLeft <= 180 ? 78 : 45)
    : Math.min(75, Math.max(0, Number(score) || 40)) + (minutesLeft !== null && minutesLeft <= 1440 ? 15 : 0);
  const eff = Math.max(0, Math.min(100, cost + (MODE_OFFSETS[gov.quiet_mode] || 0)));
  const margin = urgency - eff;
  const decision = margin >= 10 ? 'interrupt' : (cost >= 55 && urgency >= 45 ? 'defer_to_digest' : 'quiet_archive');
  return { decision, urgency, cost, reason: costInfo.reasons.join('；') };
}

export function trustSummary(governance) {
  const gov = normalizeGovernance(governance);
  const categories = {};
  for (const key of TRUST_KEYS) {
    const rec = gov.trust.categories[key];
    const total = rec.accepted + rec.rejected;
    const accept_rate = total ? Number((rec.accepted / total).toFixed(3)) : 0;
    const eligible_l2 = rec.accepted >= 5 && accept_rate >= 0.8 && rec.undone === 0;
    categories[key] = { ...rec, total, accept_rate, eligible_l2 };
  }
  return { categories, hard_gates: [...HARD_GATES] };
}

export function recordTrustOutcome(governance, category, outcome) {
  const gov = normalizeGovernance(governance);
  const rec = gov.trust.categories[category];
  if (!rec) return gov;
  if (outcome === 'accept') rec.accepted += 1;
  else if (outcome === 'reject') rec.rejected += 1;
  else if (outcome === 'undo') {
    rec.undone += 1;
    rec.level = 1;
  }
  return gov;
}

export function setTrustLevelLocal(governance, category, level) {
  const gov = normalizeGovernance(governance);
  const sum = trustSummary(gov).categories[category];
  if (!sum) return gov;
  const lvl = Number(level) === 2 ? 2 : 1;
  if (lvl === 2 && !sum.eligible_l2) return gov;
  gov.trust.categories[category].level = lvl;
  return gov;
}

function sharedBigrams(a, b) {
  const clean = s => String(s || '').toLowerCase().replace(/[\s，。、；：！？,.!?()（）「」【】\-]+/g, '');
  const ca = clean(a);
  const cb = clean(b);
  if (ca.length < 2 || cb.length < 2) return 0;
  const ga = new Set();
  for (let i = 0; i < ca.length - 1; i += 1) ga.add(ca.slice(i, i + 2));
  let hits = 0;
  for (let i = 0; i < cb.length - 1; i += 1) if (ga.has(cb.slice(i, i + 2))) hits += 1;
  return hits;
}

/**
 * 锦囊清点（第一阶段稳定性修复）：本周按自然周（北京时间周一 00:00）起算；更早未勾的手札不会在周一凌晨“消失”，
 * 而是带 carried=true 归入「上周未竟」；待书与锦囊的搁置天数跨周连续计算；48h 机会窗口始终滚动。
 * 只读，不删除任何记录。待书的起始时间来自 item-meta（created_at，或旧数据的 first_seen_at，后者措辞为「至少」）。
 */
export function detectDroppedThreads({ snapshot = null, xieyi = null, inbox = [], now = Date.now() } = {}) {
  const todayYmd = ymdAt(now);
  const { ymd: weekStartYmd, ms: weekStartMs } = currentWeekStart(now);
  const prevWeekStartYmd = ymdAt(weekStartMs - 7 * DAY);
  // 与后端 1.31.1 同一口径（Neon-第一阶段接口契约.md 3.2）：bucket 只决定放在「本周」还是「上周未竟」，age_days 跨周连续。
  const tag = (thread, carried, sinceMs) => ({ ...thread, carried, bucket: carried ? 'carryover' : 'this_week', age_days: Number.isFinite(sinceMs) ? Math.max(0, Math.floor((now - sinceMs) / DAY)) : null });
  const slots = xieyi?.slots || {};
  const meta = xieyi?.itemMeta || {};
  const activeGoals = (xieyi?.goals || []).filter(g => g && !g.done).map(g => String(g.title || ''));
  const threads = [];

  for (const item of inbox || []) {
    if (!item || item.kind !== 'opportunity' || item.status !== 'unread') continue;
    const dlIso = item.payload?.suggested_task?.deadline_at;
    const dlMs = dlIso ? Date.parse(dlIso) : NaN;
    if (Number.isFinite(dlMs) && dlMs >= now && dlMs <= now + 48 * 3600000) {
      const hoursLeft = Math.max(1, Math.round((dlMs - now) / 3600000));
      threads.push({
        id: `dt-catch-${item.id}`,
        kind: 'urgent_catch',
        ref_id: String(item.id),
        title: String(item.title || '').slice(0, 80),
        reason: `待收里的机会还有约 ${hoursLeft} 小时截止，尚未收进砚池`,
        urgency: 90,
        actions: [{ act: 'catch_in', label: '收进砚池' }, { act: 'dismiss_catch', label: '不必理会' }],
        carried: false, bucket: 'this_week', age_days: null,
      });
    }
  }

  for (const note of xieyi?.notes || []) {
    if (!note || note.done || note.promotedTaskId) continue;
    const ndate = String(note.date || '');
    if (ndate && ndate >= prevWeekStartYmd && ndate < todayYmd) { // 更早的不再主动泛起，原记录不删
      const carried = ndate < weekStartYmd;
      threads.push({
        id: `dt-note-${note.id}`,
        kind: 'stale_handnote',
        ref_id: String(note.id),
        title: String(note.title || '').slice(0, 80),
        reason: `${carried ? '上周未竟 · ' : ''}${ndate} 记下后尚未勾选，也未顺延`,
        urgency: carried ? 50 : 75,
        carried, bucket: carried ? 'carryover' : 'this_week', age_days: Math.max(0, Math.floor((Date.parse(`${todayYmd}T00:00:00+08:00`) - Date.parse(`${ndate}T00:00:00+08:00`)) / DAY)),
        actions: [
          { act: 'defer_tomorrow', label: '顺延明天' },
          { act: 'complete_note', label: '已做完' },
          { act: 'drop_note', label: '不了了之' },
        ],
      });
    }
  }

  for (const task of snapshot?.tasks || []) {
    if (!task || task.status !== 'active') continue;
    const isPersonal = Array.isArray(task.notes) && task.notes.some(n => typeof n === 'string' && n.includes('个人'));
    if (!isPersonal && !slots[task.id]) continue;
    const iso = task.earliest_start_at || task.deadline_at;
    const ms = iso ? Date.parse(iso) : NaN;
    if (!Number.isFinite(ms)) continue;
    const ndate = ymdAt(ms);
    if (ndate >= prevWeekStartYmd && ndate < todayYmd) {
      const carried = ndate < weekStartYmd;
      threads.push({
        id: `dt-task-${task.id}`,
        kind: 'stale_handnote',
        ref_id: String(task.id),
        title: String(task.title || '').slice(0, 80),
        reason: `${carried ? '上周未竟 · ' : ''}${ndate} 记下后尚未勾选，也未顺延`,
        urgency: carried ? 50 : 75,
        carried, bucket: carried ? 'carryover' : 'this_week', age_days: Math.max(0, Math.floor((Date.parse(`${todayYmd}T00:00:00+08:00`) - Date.parse(`${ndate}T00:00:00+08:00`)) / DAY)),
        actions: [
          { act: 'defer_tomorrow', label: '顺延明天' },
          { act: 'complete_note', label: '已做完' },
          { act: 'drop_note', label: '不了了之' },
        ],
      });
    }
  }

  for (const task of snapshot?.tasks || []) {
    if (!task || task.status !== 'active' || task.deadline_at) continue;
    const isPersonal = Array.isArray(task.notes) && task.notes.some(n => typeof n === 'string' && n.includes('个人'));
    if (isPersonal || slots[task.id]) continue;
    const origin = itemOrigin(meta, task);
    if (origin && (now - origin.at) >= 2 * DAY) {
      const daysOld = Math.max(2, Math.floor((now - origin.at) / DAY));
      threads.push(tag({
        id: `dt-meta-${task.id}`,
        kind: 'pending_meta',
        ref_id: String(task.id),
        title: String(task.title || '').slice(0, 80),
        reason: `${origin.at < weekStartMs ? '上周未竟 · ' : ''}${origin.exact ? '已' : '至少已'}在「待书」搁置 ${daysOld} 天，仍缺截止时间`,
        urgency: origin.at < weekStartMs ? 45 : 60,
        actions: [{ act: 'open_item', label: '去诸事补全' }],
      }, origin.at < weekStartMs, origin.at));
    }
  }

  for (const wish of xieyi?.wishes || []) {
    if (!wish || wish.status !== 'open') continue;
    const createdMs = Number(wish.createdAt) || now; // 跨周连续计龄：上周放进草堂的，这周照样在算
    const ageDays = Math.max(0, (now - createdMs) / DAY);
    const goalHit = activeGoals.find(g => sharedBigrams(wish.title, g) >= 2) || '';
    if (ageDays >= 5 || (goalHit && ageDays >= 1)) {
      threads.push(tag({
        id: `dt-wish-${wish.id}`,
        kind: 'dormant_wish',
        ref_id: String(wish.id),
        title: String(wish.title || '').slice(0, 80),
        reason: (createdMs < weekStartMs ? '上周未竟 · ' : '') + (goalHit ? `与青云「${goalHit.slice(0, 18)}」相关，已放 ${Math.max(1, Math.floor(ageDays))} 天` : `在「锦囊」放了 ${Math.floor(ageDays)} 天，尚未安排`),
        urgency: goalHit ? 55 : 40,
        actions: [{ act: 'schedule_wish', label: '明天开始做' }, { act: 'done_wish', label: '了却' }],
      }, createdMs < weekStartMs, createdMs));
    }
  }

  // 本周的线头至多 12 条；「上周未竟」另计，至多 30 条（折叠显示），不挤占本周的位置。
  const sorted = threads.sort((a, b) => b.urgency - a.urgency);
  return [...sorted.filter(t => !t.carried).slice(0, 12), ...sorted.filter(t => t.carried).slice(0, 30)];
}

/** 网页本地清点与云端清点按 id 取并集（云端旧版本仍按“仅本周”算，不能让它把上周未竟盖掉）。 */
export function unionThreads(local = [], server = []) {
  const seen = new Set(local.map(t => t.id));
  return [...local, ...(Array.isArray(server) ? server : []).filter(t => t && t.id && !seen.has(t.id))];
}

const THREAD_KIND_LABEL = {
  urgent_catch: '临近待收',
  stale_handnote: '当日事线头',
  pending_meta: '待书半截',
  dormant_wish: '锦囊关联',
};

export function droppedThreadsCardMarkup({ threads = [] } = {}) {
  if (!threads.length) return '';
  const row = t => `<li class="gov-thread" data-gov-thread="${escapeHTML(t.id)}">
    <div class="gov-thread-copy">
      <span class="gov-thread-tag is-${escapeHTML(t.kind)}">${escapeHTML(THREAD_KIND_LABEL[t.kind] || '待理')}</span>
      <strong>${escapeHTML(t.title)}</strong>
      <small>${escapeHTML(t.reason)}</small>
    </div>
    <div class="gov-thread-ops">${(t.actions || []).map((a, idx) => `<button type="button" class="${idx === 0 ? 'primary-button' : 'text-button'}" data-gov-thread-act="${escapeHTML(a.act)}" data-gov-ref="${escapeHTML(t.ref_id)}">${escapeHTML(a.label)}</button>`).join('')}</div>
  </li>`;
  const current = threads.filter(t => !t.carried);
  const carried = threads.filter(t => t.carried);
  const rows = current.map(row).join('');
  const older = carried.length ? `<details class="gov-carried"><summary>上周留下的 ${carried.length} 条</summary><ul class="gov-thread-list">${carried.map(row).join('')}</ul></details>` : '';
  return `<section class="sc-card gov-threads" aria-label="锦囊清点">
    <h3>这周还悬着的<small>${current.length}</small></h3>
    ${rows ? `<ul class="gov-thread-list">${rows}</ul>` : '<p class="sc-muted">这周没有新的。</p>'}${older}
  </section>`;
}

export function governanceSideCardMarkup({ governance = null, gate = null, auth = null } = {}) {
  const gov = normalizeGovernance(governance);
  const g = gate || { cost: 0, state_label: '适合触达', reasons: ['现在空着 (0)'] };
  const tSum = trustSummary(gov);
  const modeButtons = QUIET_MODES.map(m =>
    `<button type="button" class="gov-mode-btn" data-gov-quiet="${m.key}" aria-pressed="${gov.quiet_mode === m.key}">${m.label}</button>`
  ).join('');
  const plain = { 不在日常作息唤醒时段内: '还没到你起床的时候，或者已经睡下了', 处于常用深度专注时段: '是你平时最专注的时候', '处于休整/低精力状态': '是你容易犯困的时候', '标记了休整/低精力状态': '你说过这会儿在歇着', '本轮已触达，防连续打扰冷却': '刚提醒过你', 当前为空闲留白时段: '现在空着' };
  const why = (g.reasons || []).map(reason => String(reason).replace(/\s*[(（][+\-−]?\d+[)）]/g, '')).map(reason => plain[reason.trim()] || reason).filter(Boolean).join('，');

  const mutedChips = gov.muted_keywords.length
    ? `<div class="gov-muted-list"><span>这些词不再推：</span>${gov.muted_keywords.map(k => `<button type="button" class="gov-muted-chip" data-gov-unmute="${escapeHTML(k)}" title="点击取消屏蔽">${escapeHTML(k)} ×</button>`).join('')}</div>`
    : '';

  const auditRows = gov.filtered_audit.length
    ? `<ul class="gov-audit-list">${gov.filtered_audit.slice(0, 8).map(a => `<li>
        <div><strong>${escapeHTML(a.title)}</strong><small>${escapeHTML(a.source_name || '订阅源')} · ${escapeHTML(a.reason || `相关度 ${a.score} 分`)}</small></div>
        <button type="button" data-gov-rescue="${escapeHTML(a.id)}">这条该推给我</button>
      </li>`).join('')}</ul>`
    : '<p class="xy-empty-hint">还没有拦下过什么。以后没推给你的通知和原因都记在这里，拦错了可以捞回来。</p>';

  // 三类里只有「从通知里挑机会」真的会因为放手而少问一次，其余两类本来就先问你；没攒够采纳次数时不摆出来。
  const rec = tSum.categories.opportunity_capture;
  const trust = rec.level === 2
    ? `<p class="gov-trust">把握大的通知，它现在直接放进「待收」。<button type="button" class="text-button" data-gov-trust-level="opportunity_capture:1">还是先问我</button></p>`
    : rec.eligible_l2 ? `<p class="gov-trust">它挑的通知你收了 ${rec.accepted} 条。<button type="button" class="text-button" data-gov-trust-level="opportunity_capture:2">把握大的不用再问我</button></p>` : '';

  return `<section class="sc-card gov-card" aria-label="什么时候可以打扰你">
    <h3>什么时候可以打扰你</h3>
    <div class="gov-modes" role="group" aria-label="打扰的程度">${modeButtons}</div>
    <p class="gov-now">${escapeHTML(QUIET_MODES.find(m => m.key === gov.quiet_mode)?.gloss || '')}。${why ? `眼下${g.cost >= 60 ? '会先收着' : '可以推'}：${escapeHTML(why)}。` : ''}</p>
    <details class="gov-audit">
      <summary>它拦下的通知${gov.filtered_audit.length ? `（${gov.filtered_audit.length} 条）` : ''}</summary>
      ${mutedChips}
      ${auditRows}
    </details>
    ${trust}
    <p class="gov-redline">改约定、排出冲突、占掉睡觉的时间、删东西，这几样永远先问你。</p>
  </section>`;
}
