/**
 * 「题跋」：独立于研墨、铺纸、日历与观澜的个人管理代理层。
 * 页面只做「替你盯着」：主动信箱（机会、截止、周报）+ 长期记忆 + 通知订阅；志向拆解与机会成本对照作为「量力」嵌在青云。
 * 纯数据变换与 HTML 片段渲染，不绑定 DOM，可独立单测。
 */
import { defaultGovernance, normalizeGovernance } from './governance.js';

const DAY = 86400000;
const MINUTE = 60000;
const OFFSET = 8 * 3600000;

export const PROFILE_STORAGE_KEY = 'sixu.profile.v1';
export const AUTH_STORAGE_KEY = 'sixu.auth.v1';
export const SICE_LOCAL_STORAGE_KEY = 'sixu.sice.local.v1';

const SLOT_LABELS = { chen: '晨 · 上午', wu: '午 · 中午', bu: '晡 · 下午', mu: '暮 · 晚间' };
const VALID_SLOTS = new Set(Object.keys(SLOT_LABELS));
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const ymdAt = ms => new Date(ms + OFFSET).toISOString().slice(0, 10);
const minutesLabel = value => {
  const total = Math.max(0, Math.round(Number(value) || 0));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (!h) return `${m} 分钟`;
  return m ? `${h} 小时 ${m} 分` : `${h} 小时`;
};

export function createProfile() {
  return {
    major: '',
    grade: '',
    stage: '',
    primary_goals: [],
    interests: [],
    constraints: '',
    preferred_focus_slots: [],
    rhythm_customized: false,
    memory_facts: [],
    push_channel: { webhook_url: '', email_enabled: false },
    governance: defaultGovernance(),
  };
}

export function normalizeProfile(raw) {
  const base = createProfile();
  if (!raw || typeof raw !== 'object') return base;
  base.major = String(raw.major || '').trim().slice(0, 60);
  base.grade = String(raw.grade || '').trim().slice(0, 40);
  base.stage = String(raw.stage || '').trim().slice(0, 60);
  if (Array.isArray(raw.primary_goals)) {
    base.primary_goals = [...new Set(raw.primary_goals.map(s => String(s || '').trim().slice(0, 80)).filter(Boolean))].slice(0, 8);
  }
  if (Array.isArray(raw.interests)) {
    base.interests = [...new Set(raw.interests.map(s => String(s || '').trim().slice(0, 40)).filter(Boolean))].slice(0, 12);
  }
  base.constraints = String(raw.constraints || '').trim().slice(0, 240);
  base.rhythm_customized = Boolean(raw.rhythm_customized);
  if (Array.isArray(raw.preferred_focus_slots)) {
    const clean = raw.preferred_focus_slots.map(s => String(s)).filter(s => VALID_SLOTS.has(s));
    base.preferred_focus_slots = [...new Set(clean)];
  }
  if (Array.isArray(raw.memory_facts)) {
    base.memory_facts = raw.memory_facts.slice(0, 40).map((f, idx) => {
      if (typeof f === 'string') {
        const text = f.trim().slice(0, 140);
        return text ? { id: `mf-${idx}`, text, category: 'habit', confirmed: true, created_at: '' } : null;
      }
      if (!f || typeof f !== 'object') return null;
      const text = String(f.text || '').trim().slice(0, 140);
      if (!text) return null;
      return {
        id: String(f.id || `mf-${idx}`).slice(0, 40),
        text,
        category: String(f.category || 'habit').slice(0, 24),
        confirmed: f.confirmed !== false,
        created_at: String(f.created_at || '').slice(0, 40),
      };
    }).filter(Boolean);
  }
  if (raw.push_channel && typeof raw.push_channel === 'object') {
    base.push_channel = {
      webhook_url: String(raw.push_channel.webhook_url || '').trim().slice(0, 300),
      email_enabled: Boolean(raw.push_channel.email_enabled),
    };
  }
  if (raw.governance && typeof raw.governance === 'object') {
    base.governance = normalizeGovernance(raw.governance);
  }
  return base;
}

export function readProfile(storage) {
  try {
    const raw = storage?.getItem?.(PROFILE_STORAGE_KEY);
    return raw ? normalizeProfile(JSON.parse(raw)) : createProfile();
  } catch {
    return createProfile();
  }
}

export function writeProfile(storage, profile) {
  const clean = normalizeProfile(profile);
  try { storage?.setItem?.(PROFILE_STORAGE_KEY, JSON.stringify(clean)); } catch { /* ignore */ }
  return clean;
}

export function readAuth(storage) {
  try {
    const raw = storage?.getItem?.(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.token === 'string' && parsed.token && parsed.user?.email) return parsed;
    return null;
  } catch {
    return null;
  }
}

export function writeAuth(storage, auth) {
  try {
    if (!auth) storage?.removeItem?.(AUTH_STORAGE_KEY);
    else storage?.setItem?.(AUTH_STORAGE_KEY, JSON.stringify(auth));
  } catch { /* ignore */ }
  return auth || null;
}

function bigrams(text) {
  const s = String(text || '').toLowerCase().replace(/[\s，。、；：！？,.!?()（）「」【】\-]+/g, '');
  if (!s) return new Set();
  if (s.length < 2) return new Set([s]);
  const out = new Set();
  for (let i = 0; i < s.length - 1; i += 1) out.add(s.slice(i, i + 2));
  return out;
}

function matchesAnyGoal(text, goals) {
  const low = String(text || '').toLowerCase();
  const grams = bigrams(low);
  for (const g of goals) {
    const gLow = String(g || '').toLowerCase().trim();
    if (gLow.length >= 2 && low.includes(gLow)) return true;
    const gGrams = bigrams(gLow);
    let hits = 0;
    for (const k of grams) if (gGrams.has(k)) hits += 1;
    if (hits >= 2) return true;
  }
  return false;
}

export function computeLocalFeedback({ snapshot, xieyiState, calibration = [], profile = null, now = Date.now() } = {}) {
  const todayMs = Math.floor((now + OFFSET) / DAY) * DAY - OFFSET;
  const start7 = ymdAt(todayMs - 6 * DAY);
  const start28 = ymdAt(todayMs - 27 * DAY);
  const today = ymdAt(todayMs);

  const logs = Array.isArray(xieyiState?.logs) ? xieyiState.logs : [];
  const goals = [
    ...((xieyiState?.goals || []).map(g => g?.title).filter(Boolean)),
    ...((profile?.primary_goals || []).filter(Boolean)),
  ];
  const taskMap = new Map((snapshot?.tasks || []).map(t => [t.id, t]));

  let study7 = 0;
  let leisure7 = 0;
  let study28 = 0;
  let leisure28 = 0;
  let aligned28 = 0;
  const activeDays = new Set();

  for (const log of logs) {
    if (!log || !log.date || log.date > today) continue;
    const mins = Math.max(0, Math.round(Number(log.minutes) || 0));
    if (mins <= 0) continue;
    if (log.date >= start28) {
      activeDays.add(log.date);
      if (log.kind === 'study') {
        study28 += mins;
        const linked = log.taskId ? taskMap.get(log.taskId) : null;
        if (goals.length && matchesAnyGoal(`${log.title || ''} ${linked?.title || ''}`, goals)) aligned28 += mins;
      } else {
        leisure28 += mins;
      }
    }
    if (log.date >= start7) {
      if (log.kind === 'study') study7 += mins;
      else leisure7 += mins;
    }
  }

  let completed = 0;
  let active = 0;
  let overdue = 0;
  for (const t of snapshot?.tasks || []) {
    if (t.status === 'completed') completed += 1;
    else if (t.status === 'active') {
      active += 1;
      const dl = t.deadline_at ? Date.parse(t.deadline_at) : NaN;
      if (Number.isFinite(dl) && dl < now) overdue += 1;
    }
  }
  const completionRate = completed + active ? Number((completed / (completed + active)).toFixed(3)) : 1;

  const calEntries = [];
  if (Array.isArray(calibration)) {
    calEntries.push(...calibration);
  } else if (calibration && typeof calibration === 'object') {
    for (const v of Object.values(calibration)) if (Array.isArray(v)) calEntries.push(...v);
  }
  const ratios = calEntries
    .map(e => (e && e.estimated_minutes >= 5 && e.actual_minutes >= 1 ? Math.min(3, Math.max(0.3, e.actual_minutes / e.estimated_minutes)) : null))
    .filter(v => v !== null)
    .slice(-20);
  const optimismFactor = ratios.length ? Number((ratios.reduce((a, b) => a + b, 0) / ratios.length).toFixed(2)) : 1.0;

  const total28 = study28 + leisure28;
  const goalAlignmentPct = study28 && goals.length ? Math.round((aligned28 / study28) * 100) : (study28 ? 0 : 100);
  const recs = [];
  if (optimismFactor >= 1.2) {
    recs.push({
      code: 'optimism_bias',
      level: 'warn',
      title: `任务耗时低估偏置 ×${optimismFactor}`,
      detail: `近期实际耗时平均为预估的 ${optimismFactor} 倍，建议新建任务适当放大预计时长。`,
      action_hint: '给新增任务多留 25% 缓冲',
    });
  }
  if (overdue > 0) {
    recs.push({
      code: 'overdue_tasks',
      level: 'warn',
      title: `当前有 ${overdue} 项已过截止待清理`,
      detail: '请尽快在「笔墨」核对或重排，避免持续挤压后续留白。',
      action_hint: '优先清理逾期事项',
    });
  }
  if (study28 >= 60 && goals.length && goalAlignmentPct < 40) {
    recs.push({
      code: 'low_goal_alignment',
      level: 'info',
      title: `28 天专注仅 ${goalAlignmentPct}% 对齐「青云」`,
      detail: '大量专注流向了琐碎杂务，建议下周锁定「晨/晡」黄金整块留白给核心目标。',
      action_hint: '用「志向拆解」锁定本周核心块',
    });
  }
  if (!recs.length) {
    recs.push({
      code: 'healthy_loop',
      level: 'ok',
      title: '节奏稳健，行为与目标基本对齐',
      detail: '继续保持「观澜」记录习惯，每周日可一键生成复盘周报。',
      action_hint: '保持当前节律',
    });
  }

  return {
    study_7d_minutes: study7,
    leisure_7d_minutes: leisure7,
    study_28d_minutes: study28,
    leisure_28d_minutes: leisure28,
    active_days_28d: activeDays.size,
    study_leisure_ratio: total28 ? Number((study28 / total28).toFixed(3)) : 0,
    completed_tasks: completed,
    active_tasks: active,
    overdue_tasks: overdue,
    completion_rate: completionRate,
    optimism_factor: optimismFactor,
    goal_alignment_pct: goalAlignmentPct,
    adaptive_recommendations: recs,
  };
}

function freeMinutesFromCalendarResult(result, fromMs, toMs) {
  if (!result || result.definition?.free_time !== 'defined') return null;
  const frees = (result.layers?.free || []).map(f => [Math.max(fromMs, Date.parse(f.start)), Math.min(toMs, Date.parse(f.end))]).filter(([s, e]) => e > s);
  const works = (result.layers?.work || []).map(w => [Date.parse(w.start), Date.parse(w.end)]).filter(([s, e]) => e > s);
  let total = 0;
  let longest = 0;
  for (const [fs, fe] of frees) {
    let cursor = fs;
    for (const [ws, we] of works.sort((a, b) => a[0] - b[0])) {
      if (we <= cursor) continue;
      if (ws >= fe) break;
      if (ws > cursor) {
        const len = Math.floor((ws - cursor) / MINUTE);
        total += len;
        if (len > longest) longest = len;
      }
      cursor = Math.max(cursor, we);
    }
    if (cursor < fe) {
      const len = Math.floor((fe - cursor) / MINUTE);
      total += len;
      if (len > longest) longest = len;
    }
  }
  return { total, longest };
}

export function localDecomposeGoal({ goalTitle, horizon = 'month', weeklyHours = 4, result = null, start, now = Date.now() } = {}) {
  const cleanTitle = String(goalTitle || '').trim().slice(0, 80);
  const reqMins = Math.round(Math.max(0.5, Number(weeklyHours) || 4) * 60);
  const stepMins = Math.max(30, Math.min(180, Math.round(reqMins / 2 / 15) * 15 || 60));
  const span = horizon === 'week' ? 1 : (horizon === 'month' ? 3 : 6);
  const milestones = [
    { title: `${cleanTitle} · 明确边界与资料盘点`, week_offset: 0, slot: 'chen', estimate_minutes: stepMins, rationale: '先拆清验收口径与核心参考资料。' },
    { title: `${cleanTitle} · 核心模块推进`, week_offset: Math.min(1, span), slot: 'bu', estimate_minutes: stepMins, rationale: '利用下午大块留白集中突破关键难点。' },
    { title: `${cleanTitle} · 验证测试与修补`, week_offset: Math.min(2, span), slot: 'chen', estimate_minutes: stepMins, rationale: '对照目标逐项自测并修正短板。' },
    { title: `${cleanTitle} · 交付收尾与复盘`, week_offset: span, slot: 'mu', estimate_minutes: stepMins, rationale: '收尾整理成果并沉淀真实耗时数据。' },
  ];
  const free = start ? freeMinutesFromCalendarResult(result, Math.max(start, now), start + 7 * DAY) : null;
  const avail = free ? free.total : null;
  const feasible = avail === null ? true : avail >= reqMins;
  const ratio = avail === null ? 0 : Number((reqMins / Math.max(1, avail)).toFixed(2));
  const verdict = avail === null
    ? `当前为离线推算：每周需 ${minutesLabel(reqMins)}；前往「铺纸」定好作息后可做真实留白碰撞。`
    : feasible
      ? `本周真实可用留白 ${minutesLabel(avail)}，新志向每周约需 ${minutesLabel(reqMins)}（占比 ${Math.round(ratio * 100)}%），物理时间可行。`
      : `物理时间过载：本周剩余留白仅 ${minutesLabel(avail)}，按每周 ${minutesLabel(reqMins)} 还差 ${minutesLabel(reqMins - avail)}，建议削减并发或延后。`;
  return {
    goal_title: cleanTitle,
    horizon,
    mode: 'rules',
    weekly_required_minutes: reqMins,
    weekly_available_minutes: avail,
    feasible,
    pressure_ratio: ratio,
    verdict,
    milestones,
  };
}

export function localSimulateScenarios({ scenarios = [], result = null, start, now = Date.now() } = {}) {
  const free = start ? freeMinutesFromCalendarResult(result, Math.max(start, now), start + 7 * DAY) : null;
  const baseFree = free ? free.total : 0;
  const baseLongest = free ? free.longest : 0;
  return {
    baseline: { available_minutes: baseFree, longest_free_minutes: baseLongest, conflicts_count: result?.conflicts?.length || 0 },
    results: scenarios.map((sc, idx) => {
      const mins = Math.round(Math.max(0.5, Number(sc.weekly_hours) || 4) * 60);
      const rem = Math.max(0, baseFree - mins);
      const shortfall = free ? Math.max(0, mins - baseFree) : 0;
      const feasible = free ? shortfall === 0 : true;
      // 没有作息数据时无从判断松紧，只标「待核」，不冒充「超载」。
      const pressure = !free ? '待核' : (!feasible || rem < 180 ? '超载' : (rem < Math.max(360, baseFree / 2) ? '紧凑' : '轻松'));
      return {
        id: sc.id || `sc-${idx + 1}`,
        title: String(sc.title || `方案 ${idx + 1}`),
        weekly_minutes: mins,
        preferred_slot: sc.preferred_slot || 'bu',
        remaining_free_minutes: rem,
        free_delta_minutes: free ? rem - baseFree : -mins,
        longest_free_minutes: Math.min(baseLongest, rem),
        shortfall_minutes: shortfall,
        new_conflicts_count: 0,
        feasible,
        offline: !free,
        pressure_level: pressure,
        tradeoff_summary: free
          ? (shortfall > 0 ? `排不下：还差 ${minutesLabel(shortfall)}，余下留白降至 ${minutesLabel(rem)}。` : `可容纳：投入 ${minutesLabel(mins)} 后仍余 ${minutesLabel(rem)}，状态${pressure}。`)
          : `离线估算：每周扣除 ${minutesLabel(mins)}（前往「铺纸」定好作息可获精确空档）。`,
      };
    }),
  };
}

export function localWeeklyReport({ xieyiState, feedback, start, now = Date.now(), rhythm = null } = {}) {
  const base = start || (Math.floor((now + OFFSET) / DAY) * DAY - OFFSET);
  const p = `${ymdAt(base).slice(5).replace('-', '月')}日 — ${ymdAt(base + 6 * DAY).slice(5).replace('-', '月')}日`;
  const fb = feedback || computeLocalFeedback({ xieyiState, now });
  const highlights = [
    `近 7 天砚耕专注 ${minutesLabel(fb.study_7d_minutes)}，闲暇休歇 ${minutesLabel(fb.leisure_7d_minutes)}（四周活跃 ${fb.active_days_28d} 天）。`,
    `已完成任务 ${fb.completed_tasks} 项、在途 ${fb.active_tasks} 项、逾期 ${fb.overdue_tasks} 项；实际/预估耗时系数 ×${fb.optimism_factor}。`,
    `28 天专注时间中约 ${fb.goal_alignment_pct}% 对齐当前「青云」。`,
    ...(rhythm?.focusSummary ? [`个人作息记忆：专注 ${rhythm.focusSummary}${rhythm.lowSummary ? `，易倦 ${rhythm.lowSummary}` : ''}${rhythm.constraints ? `，作息约束「${rhythm.constraints}」` : ''}。`] : []),
  ];
  const md = [
    `# 司序周报 · ${p}`,
    '',
    '## 本周节奏与实绩',
    ...highlights.map(h => `- ${h}`),
    '',
    '## 自适应校准建议',
    ...(fb.adaptive_recommendations || []).map(r => `- **${r.title}**：${r.detail}`),
  ].join('\n');
  return { title: `司序周报 · ${p}`, period: p, highlights, markdown: md };
}

// 顶栏账号胶囊的小圆点：已同步为石绿，待同步为赭，出错为朱。
function syncTone(status = '') {
  const text = String(status);
  if (/过期|失败|不可达|冲突|离线/.test(text)) return 'warn';
  if (/稍后|待同步|同步中/.test(text)) return 'pending';
  return 'ok';
}

/** 已登录：账号与同步的小菜单。没登录：一个去登录页的按钮。 */
export function accountMenuMarkup({ auth = null, syncStatus = '', open = false, pwOpen = false } = {}) {
  if (auth?.user) {
    return `<div class="hdr-acc-wrap">
      <button type="button" class="hdr-account-btn is-signed is-sync-${syncTone(syncStatus)}" id="hdrAccountBtn" data-sice-auth-toggle aria-expanded="${open}" aria-haspopup="dialog" title="${escapeHTML(syncStatus || '云端已连接')}">
        <i class="hdr-acc-dot" aria-hidden="true"></i>
        <span>${escapeHTML(auth.user.display_name || auth.user.email)}</span>
      </button>
      ${open ? `<div class="hdr-account-pop" id="accountPopover" role="dialog" aria-label="云端账号与同步">
        <div class="hdr-pop-head"><strong>${escapeHTML(auth.user.display_name || '司序学友')}</strong><span>${escapeHTML(auth.user.email)}</span></div>
        <p class="hdr-pop-status"><i aria-hidden="true"></i>${escapeHTML(syncStatus || '云端已连接')}</p>
        <div class="hdr-pop-ops">
          <button type="button" class="primary-button" data-sice-sync="now">立即同步</button>
          <button type="button" class="text-button" data-sice-pw-toggle aria-expanded="${pwOpen}">${pwOpen ? '收起改密' : '修改密码'}</button>
          <button type="button" class="text-button" data-sice-logout>退出登录</button>
        </div>
        ${pwOpen ? `<form class="hdr-pop-form hdr-pop-pw" data-sice-pw-form>
          <label>当前密码<input type="password" name="current_password" autocomplete="current-password" required placeholder="输入当前密码"></label>
          <label>新密码<input type="password" name="new_password" autocomplete="new-password" minlength="6" maxlength="128" required placeholder="至少 6 位"></label>
          <label>确认新密码<input type="password" name="confirm_password" autocomplete="new-password" minlength="6" maxlength="128" required placeholder="再输一次新密码"></label>
          <button type="submit" class="primary-button hdr-pop-submit">确认修改密码</button>
        </form>` : ''}
      </div>` : ''}
    </div>`;
  }
  return `<div class="hdr-acc-wrap">
    <button type="button" class="hdr-account-btn" id="hdrAccountBtn" data-sice-auth-toggle>
      <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><circle cx="12" cy="8.5" r="3.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M5.5 19.5c.8-3.4 3.4-5 6.5-5s5.7 1.6 6.5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
      <span class="hdr-acc-word">登录 / 同步</span>
    </button>
  </div>`;
}

/** 时刻：后端的临近提醒存毫秒数，截止提醒存带时区的文字。 */
const momentOf = value => (typeof value === 'number' ? value : Date.parse(value || ''));
/** 标题里最后一个「几月几日」那天结束的时刻（北京时间）。标题不带年份，取离收到那天最近的一年。 */
function titleDayEnd(item) {
  const day = [...String(item.title || '').matchAll(/(\d{1,2})月(\d{1,2})日/g)].at(-1);
  const made = Date.parse(item.created_at || '');
  if (!day || !Number.isFinite(made)) return NaN;
  const year = new Date(made).getUTCFullYear();
  const ends = [year - 1, year, year + 1].map(y => Date.UTC(y, Number(day[1]) - 1, Number(day[2]) + 1) - 8 * 3600000);
  return ends.reduce((best, end) => (Math.abs(end - made) < Math.abs(best - made) ? end : best));
}

/** 时刻已经过去的提醒（.124）：过了就不再占信箱和角标——提醒一件做不了的事只会让人麻木。
 * 那件事勾掉了也算过去；本机扫出来的用 source_key 找回那件事，删了也算。每日安排与预告过了说的那天就撤。 */
export function isStaleAlert(item, now = Date.now(), tasks = []) {
  if (!item) return false;
  if (item.kind === 'daily_digest') return titleDayEnd(item) <= now;
  if (!['deadline_alert', 'reminder'].includes(item.kind)) return false;
  if (/^已过截止/.test(item.title || '')) return true;
  const find = id => (tasks || []).find(task => task.id === id);
  const about = find(item.payload?.task_id || item.payload?.target_id);
  if (about && about.status !== 'active') return true;
  const at = momentOf(item.payload?.deadline_at || item.payload?.at);
  if (Number.isFinite(at)) return at < now;
  const local = /^local-dl:(.+)$/.exec(item.source_key || '');
  if (local) {
    const task = find(local[1]);
    return !task || task.status !== 'active' || !(Date.parse(task.deadline_at) >= now);
  }
  return false;
}

/** 周报说的那一周过完了。刚写出来的不算：用户可能正是回头要上一周的。 */
const isPastReport = (item, now) => item.kind === 'weekly_report' && titleDayEnd(item) <= now && now - Date.parse(item.created_at) > 2 * 86400000;

/** 信箱此刻该给人看的：过期的提醒撤掉；往期周报不再算新到，收进「看过的」里还翻得到。 */
export function currentInbox(items = [], now = Date.now(), tasks = []) {
  return items.filter(item => !isStaleAlert(item, now, tasks)).map(item => (item.status === 'unread' && isPastReport(item, now) ? { ...item, status: 'past' } : item));
}

function inboxItemMarkup(item) {
  const kindLabel = { weekly_report: '复盘周报', deadline_alert: '截止将至', daily_digest: '今日安排', reminder: '临近提醒' }[item.kind] || '校园机会';
  const statusCls = item.status === 'unread' ? 'is-unread' : `is-${item.status}`;
  return `<article class="sc-inbox-item ${statusCls}" data-inbox-id="${escapeHTML(item.id)}">
    <header class="sc-inbox-head"><span class="sc-pill is-${escapeHTML(item.kind)}">${kindLabel}</span><strong>${escapeHTML(item.title)}</strong><small>${escapeHTML((item.created_at || '').slice(0, 10))}</small></header>
    <p class="sc-inbox-sum">${escapeHTML(item.summary)}</p>
    ${item.payload?.markdown ? `<details class="sc-inbox-more"><summary>展开全文</summary><pre class="sc-report-pre">${escapeHTML(item.payload.markdown)}</pre></details>` : ''}
    <footer class="sc-inbox-ops">
      ${item.status === 'unread' && item.kind === 'opportunity' ? `<button type="button" class="primary-button" data-sice-inbox-accept="${escapeHTML(item.id)}">记进当日事</button>` : ''}
      ${item.status === 'unread' ? `<button type="button" data-sice-inbox-dismiss="${escapeHTML(item.id)}">${item.kind === 'opportunity' ? '不必理会' : '知道了'}</button>` : `<em class="sc-done-tag">${item.status === 'accepted' ? '已记进当日事' : item.status === 'past' ? '往期' : '已读'}</em>`}
    </footer>
  </article>`;
}

// ---- 省（.115）：回头看实际花了多少时间，校准下次的预估 -------------------------------------------------------
const CAL_KINDS = ['展示', '填报', '写作', '复习', '作品', '阅读', '作业'];
const median = values => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
const ratioOf = e => Math.max(0.3, Math.min(4, e.actual_minutes / e.estimated_minutes));
const validPair = e => e && Number.isFinite(e.estimated_minutes) && Number.isFinite(e.actual_minutes) && e.estimated_minutes >= 5 && e.actual_minutes >= 5;

/** 把「预估 vs 实际」记录汇总成每类事的偏差系数；与 estimate-memory.js 的 calibrationFor 同一口径（中位数，夹在 0.3–4）。 */
export function calibrationSummary(calibration = [], memory = {}) {
  const pairs = (Array.isArray(calibration) ? calibration : []).filter(validPair);
  const overall = pairs.length >= 2 ? Math.round(median(pairs.slice(-12).map(ratioOf)) * 100) / 100 : null;
  const kinds = CAL_KINDS.map(kind => {
    const own = pairs.filter(e => e.kind === kind);
    const actuals = Array.isArray(memory?.[kind]) ? memory[kind].filter(Number.isFinite) : [];
    const factor = own.length >= 2 ? Math.round(median(own.slice(-12).map(ratioOf)) * 100) / 100 : null;
    const suggest = actuals.length ? Math.max(15, Math.round(median(actuals) / 15) * 15) : null;
    const est = own.length ? Math.round(median(own.slice(-12).map(e => e.estimated_minutes))) : null;
    const act = own.length ? Math.round(median(own.slice(-12).map(e => e.actual_minutes))) : null;
    return { kind, samples: own.length, factor, actuals: actuals.length, suggest, est, act };
  }).filter(k => k.samples || k.actuals);
  return { pairs: pairs.length, overall, kinds, recent: pairs.slice(-5).reverse() };
}

const pctText = factor => {
  const pct = Math.round((factor - 1) * 100);
  if (Math.abs(pct) < 8) return '和预想差不多';
  return pct > 0 ? `比预想多花 ${pct}%` : `比预想少花 ${-pct}%`;
};

/**
 * 「题跋 · 复盘与提醒」（.116 起的版式）：上面一张像观澜那样的大纸——一句话说清你一贯低估还是高估，
 * 右边一把「尺」：每类事的预想（空心）与实际（实墨）并排；下面两栏，左边消息成一条时间线，右边提醒、记得、巡检。
 */
function kindRuler(summary) {
  const rows = summary.kinds.filter(k => k.est && k.act).slice(0, 5);
  if (!rows.length) {
    return `<svg class="sc-ruler is-empty" viewBox="0 0 420 200" role="img" aria-label="还没有预想与实际的对照">
      <line x1="40" y1="150" x2="400" y2="150" class="sc-ruler-base"/>
      ${[0, 1, 2, 3, 4, 5, 6].map(i => `<line x1="${40 + i * 60}" y1="150" x2="${40 + i * 60}" y2="${i % 2 ? 144 : 140}" class="sc-ruler-tick"/>`).join('')}
      <text x="220" y="100" class="sc-ruler-hint">记下两次「预估 → 实际」，这把尺就会量出你的偏差</text>
    </svg>`;
  }
  const max = Math.max(...rows.flatMap(k => [k.est, k.act]));
  const W = 300;
  const x0 = 70;
  const rowH = 38;
  const H = rows.length * rowH + 34;
  const bar = v => Math.max(6, (v / max) * W);
  const body = rows.map((k, i) => {
    const y = 14 + i * rowH;
    // 百分比与「×系数」同一口径（每次 实际/预估 的中位数）；只有一次对照时才退回两条中位数之比。
    const pct = Math.round(((k.factor || k.act / k.est) - 1) * 100);
    const under = pct >= 10;
    return `<g class="sc-ruler-row${under ? ' is-under' : ''}">
      <text x="${x0 - 12}" y="${y + 17}" class="sc-ruler-kind">${escapeHTML(k.kind)}</text>
      <rect x="${x0}" y="${y + 2}" width="${bar(k.est).toFixed(1)}" height="9" rx="2" class="sc-ruler-est"><title>预想 ${minutesLabel(k.est)}</title></rect>
      <rect x="${x0}" y="${y + 14}" width="${bar(k.act).toFixed(1)}" height="11" rx="2" class="sc-ruler-act"><title>实际 ${minutesLabel(k.act)}</title></rect>
      <text x="${(x0 + Math.max(bar(k.est), bar(k.act)) + 8).toFixed(1)}" y="${y + 23}" class="sc-ruler-val">${pct > 0 ? '+' : ''}${pct}%</text>
    </g>`;
  }).join('');
  return `<svg class="sc-ruler" viewBox="0 0 420 ${H}" role="img" aria-label="${escapeHTML(rows.map(k => `${k.kind}预想${minutesLabel(k.est)}实际${minutesLabel(k.act)}`).join('，'))}">
    ${body}
    <g class="sc-ruler-legend" transform="translate(${x0} ${H - 10})"><rect width="18" height="7" rx="2" class="sc-ruler-est"/><text x="24" y="7">预想</text><rect x="70" width="18" height="9" rx="2" class="sc-ruler-act"/><text x="94" y="8">实际</text></g>
  </svg>`;
}

/** 周报的 Markdown 只用到标题、条目与加粗，这里就地排成段落，不再整块等宽字。 */
function markdownLite(md) {
  const lines = String(md || '').split('\n');
  const out = [];
  let list = false;
  const inline = text => escapeHTML(text).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  for (const raw of lines) {
    const line = raw.trim();
    if (/^-\s+/.test(line)) {
      if (!list) { out.push('<ul>'); list = true; }
      out.push(`<li>${inline(line.replace(/^-\s+/, ''))}</li>`);
      continue;
    }
    if (list) { out.push('</ul>'); list = false; }
    if (!line || /^#\s/.test(line)) continue; // 一级标题已在卡片标题里
    if (/^##\s/.test(line)) out.push(`<h4>${inline(line.replace(/^##\s+/, ''))}</h4>`);
    else out.push(`<p>${inline(line)}</p>`);
  }
  if (list) out.push('</ul>');
  return out.join('');
}

export function sicePageMarkup({
  auth = null,
  profile = createProfile(),
  subscriptions = [],
  inbox = [],
  report = null,
  loading = '',
  profileOpen = false, rhythmOpen = false,
  reachHtml = '',
  calibration = [],
  memory = {},
  feedback = null,
  droppedHtml = '',
  governanceHtml = '',
  rhythm = null,
  focus = null,
} = {}) {
  const messages = inbox.filter(i => i.kind !== 'opportunity');
  const caught = inbox.filter(i => i.kind === 'opportunity' && i.status === 'unread').length;
  const unread = messages.filter(i => i.status === 'unread');
  const read = messages.filter(i => i.status !== 'unread').slice(0, 8);
  const sum = calibrationSummary(calibration, memory);
  const fb = feedback || {};

  const headline = sum.overall
    ? `<h2 class="sc-hero-title">你做事平均<b>${pctText(sum.overall)}</b></h2><p class="sc-hero-sub">按最近 ${Math.min(12, sum.pairs)} 次「预估 → 实际」量出来的；新建同类事时，司序会照这个节奏建议预估。</p>`
    : `<h2 class="sc-hero-title">回头看一眼，下周排得更准</h2><p class="sc-hero-sub">给一件事填上预计时长，做完在观澜里记下实际砚耕并关联它。攒够两次，这里就会告诉你一贯低估还是高估。</p>`;
  const kpis = `<ul class="sc-hero-kpis">
    <li><em>近七日砚耕</em><strong>${minutesLabel(fb.study_7d_minutes || 0)}</strong></li>
    <li><em>预估对照</em><strong>${sum.pairs} 次</strong></li>
    <li><em>偏差系数</em><strong>${sum.overall ? `×${sum.overall.toFixed(2)}` : '—'}</strong></li>
    <li><em>新到消息</em><strong>${unread.length} 条</strong></li>
  </ul>`;
  const kindLines = sum.kinds.filter(k => k.suggest).slice(0, 4).map(k => `<li><b>${escapeHTML(k.kind)}</b>下次建议约 ${minutesLabel(k.suggest)}${k.factor ? `<span>×${k.factor.toFixed(2)}</span>` : ''}</li>`).join('');
  const recent = sum.recent.length
    ? `<details class="sc-cal-recent"><summary>最近几次对照</summary><ul>${sum.recent.map(e => `<li><span>${escapeHTML(e.title || e.kind || '一件事')}</span><em>预估 ${minutesLabel(e.estimated_minutes)} → 实际 ${minutesLabel(e.actual_minutes)}</em></li>`).join('')}</ul></details>`
    : '';
  const reportBox = report
    ? `<section class="sc-card sc-report-box" aria-label="本周复盘"><div class="sc-report-head"><div><p class="sc-sec-name">复 盘</p><strong>${escapeHTML(report.title)}</strong></div><div class="sc-report-ops"><button type="button" data-sice-weekly-report ${loading === 'report' ? 'disabled' : ''}>${loading === 'report' ? '正在写…' : '重写'}</button><button type="button" data-sice-copy-report>复制</button></div></div><div class="sc-report-body">${markdownLite(report.markdown)}</div></section>`
    : `<section class="sc-card sc-report-box is-empty" aria-label="本周复盘"><div class="sc-report-head"><div><p class="sc-sec-name">复 盘</p><strong>这周还没写复盘</strong></div></div><p class="sc-muted">按观澜里的砚耕、清单的完成情况和预估偏差写一份，指出下周该先保哪一块时间。登录后每周日 20:00 会自动写好。</p><div class="sc-report-ops"><button type="button" class="primary-button" data-sice-weekly-report ${loading === 'report' ? 'disabled' : ''}>${loading === 'report' ? '正在写…' : '写本周复盘'}</button></div></section>`;

  const timeline = unread.length || read.length
    ? `<ol class="sc-timeline">${unread.map(inboxItemMarkup).join('')}</ol>${read.length ? `<details class="sc-inbox-read"><summary>看过的 ${read.length} 条</summary><ol class="sc-timeline is-read">${read.map(inboxItemMarkup).join('')}</ol></details>` : ''}`
    : '<p class="xy-empty-hint">还没有消息。截止临近、每天的今日安排和每周复盘都会出现在这里。</p>';

  const facts = (profile.memory_facts || []).map(f =>
    `<li class="sc-fact-item"><span>${escapeHTML(f.text)}</span><button type="button" class="xy-del" data-sice-fact-del="${escapeHTML(f.id)}" aria-label="删除记忆">×</button></li>`
  ).join('');
  const portrait = [profile.major, profile.grade, profile.stage].filter(Boolean).join(' · ');
  const subRows = subscriptions.length
    ? `<ul class="sc-sub-list">${subscriptions.map(s => `<li><div><strong>${escapeHTML(s.name)}</strong><span>${escapeHTML(s.url)}</span><em>${escapeHTML((s.keywords || []).join('、') || '按青云自动匹配')} · ${escapeHTML(s.last_status || '待巡检')}</em></div><button type="button" class="xy-del" data-sice-sub-del="${escapeHTML(s.id)}" aria-label="删除订阅">×</button></li>`).join('')}</ul>`
    : '<p class="xy-empty-hint">还没有通知源。添加院系公告的 RSS、Atom 或公开通知页，筛中的会放进研墨的「待收」。</p>';

  // 校准：有数据时是一整节（一句话 + 一把尺）；没数据时只在侧栏留一张小卡说怎么开始，不占页首。
  const calHas = Boolean(sum.overall);
  const calSection = `<section class="sc-card sc-cal${calHas ? '' : ' is-empty'}" aria-label="校准 · 预想与实际">
      <div class="sc-cal-text">
        <p class="sc-sec-name">校 准</p>
        ${calHas ? `<h3 class="sc-hero-title">你做事平均<b>${pctText(sum.overall)}</b></h3><p class="sc-hero-sub">按最近 ${Math.min(12, sum.pairs)} 次「预估 → 实际」量出来的；新建同类事时，司序会照这个节奏建议预估。</p>` : '<h3>预想的时间，和真花的时间</h3><p class="sc-muted">给一件事填上预计时长，做完在观澜里记下实际砚耕并关联它。攒够两次，这里就会告诉你一贯低估还是高估。</p>'}
        ${kindLines ? `<ul class="sc-hero-next">${kindLines}</ul>` : ''}
        ${recent}
      </div>
      <figure class="sc-hero-figure"><figcaption>预想与实际 · 一把尺</figcaption>${kindRuler(sum)}</figure>
    </section>`;
  const r = rhythm || {};
  const wdWin = focus?.windows?.find(w => w.id === 'w-weekday') || null;
  const weWin = focus?.windows?.find(w => w.id === 'w-weekend') || null;
  const lwWin = focus?.lowWindows?.[0] || null;
  const prefSlots = new Set(profile.rhythm_customized ? (profile.preferred_focus_slots || []) : []);
  const hasSavedRhythm = Boolean(wdWin || weWin || lwWin || prefSlots.size || profile.constraints || r.wakeSleepText || (focus?.states?.length));
  const rhythmCard = `<section class="sc-card sc-rhythm" aria-label="作息与节律记忆">
    <div class="sc-rhythm-head">
      <div><p class="sc-sec-name">作 息</p><h3>记住你的作息与节律</h3></div>
      ${r.learned ? `<span class="sc-rhythm-pill">观澜实测 · ${escapeHTML(r.learned.shichen)}时（${escapeHTML(r.learned.start)}–${escapeHTML(r.learned.end)}）最入定</span>` : ''}
    </div>
    <p class="sc-muted">可以不设。设了，日历会标出宜专注与易困的时段，建议也会照着来。</p>
    <ul class="sc-rhythm-summary">
      <li><em>起居留白</em><strong>${escapeHTML(r.wakeSleepText || '未设（不影响使用）')}</strong></li>
      <li><em>常用专注</em><strong>${escapeHTML(r.focusSummary || '未设')}</strong>${r.focusSummary ? (r.focusInferred ? '<small>推断</small>' : '<small>自定</small>') : ''}</li>
      <li><em>易倦时段</em><strong>${escapeHTML(r.lowSummary || '未设')}</strong>${r.lowSummary ? '<small>自定</small>' : ''}</li>
    </ul>
    <details class="sc-rhythm-edit"${rhythmOpen ? ' open' : ''}><summary>${hasSavedRhythm ? '改作息' : '设作息'}</summary>
    <form class="sc-rhythm-form" data-sice-rhythm-form>
      <div class="sc-rhythm-slots" role="group" aria-label="偏好的黄金时段">
        <span>偏好黄金时段</span>
        ${Object.entries(SLOT_LABELS).map(([k, label]) => `<label class="sc-slot-chk"><input type="checkbox" name="preferred_focus_slots" value="${k}"${prefSlots.has(k) ? ' checked' : ''}><span>${label}</span></label>`).join('')}
      </div>
      <div class="sc-rhythm-rows">
        <label class="sc-rhythm-row"><span><input type="checkbox" name="wd_on"${wdWin ? ' checked' : ''}>工作日专注</span><input type="time" name="wd_start" value="${escapeHTML(wdWin?.start || '19:00')}"><i>–</i><input type="time" name="wd_end" value="${escapeHTML(wdWin?.end || '21:00')}"></label>
        <label class="sc-rhythm-row"><span><input type="checkbox" name="we_on"${weWin ? ' checked' : ''}>周末专注</span><input type="time" name="we_start" value="${escapeHTML(weWin?.start || '09:00')}"><i>–</i><input type="time" name="we_end" value="${escapeHTML(weWin?.end || '11:00')}"></label>
        <label class="sc-rhythm-row"><span><input type="checkbox" name="low_on"${lwWin ? ' checked' : ''}>易倦时段</span><input type="time" name="low_start" value="${escapeHTML(lwWin?.start || '13:30')}"><i>–</i><input type="time" name="low_end" value="${escapeHTML(lwWin?.end || '14:30')}"></label>
      </div>
      <label class="sc-rhythm-constraints">作息底线与避开时段<input name="constraints" type="text" maxlength="240" value="${escapeHTML(profile.constraints)}" placeholder="如：23:30 必睡，周三晚不开新坑"></label>
      <div class="sc-form-foot"><a class="text-button" href="#/time">去铺纸改课表与起居</a>${hasSavedRhythm ? '<button type="button" class="text-button" data-sice-rhythm-clear>清空作息记忆</button>' : ''}<button type="submit" class="primary-button">记住作息</button></div>
    </form></details>
  </section>`;

  const title = unread.length ? `有 ${unread.length} 条要留意` : '回头看一眼，下周排得更准';
  return `<section class="sice" aria-label="题跋 · 复盘与提醒">
    <header class="sc-head sc-head-lite">
      <div><p class="sc-eyebrow">题跋 · 复盘与提醒</p><h2>${title}</h2></div>
      ${kpis}
    </header>

    <div class="sc-body-cols">
      <div class="sc-main">
        <section class="sc-card sc-inbox" aria-label="消息">
          <header class="sc-col-head"><div><p class="sc-sec-name">消 息</p><h3>${unread.length ? `新到 ${unread.length} 条` : '暂无新到'}</h3></div><button type="button" class="sc-col-op" data-sice-run-now ${loading === 'run-now' ? 'disabled' : ''}>${loading === 'run-now' ? '巡检中…' : '现在巡检'}</button></header>
          ${caught ? `<p class="sc-caught">后台在学院通知里筛到 ${caught} 条机会，放在<a href="#/import">研墨的「待收」</a>里，收进来就能解析、排进日历。</p>` : ''}
          ${timeline}
        </section>
        ${droppedHtml}
        ${reportBox}
        ${calHas ? calSection : ''}
      </div>
      <aside class="sc-side">
        ${rhythmCard}
        ${calHas ? '' : calSection}
        ${reachHtml}
        ${governanceHtml}
        <section class="sc-card sc-memory" aria-label="它记得的事">
          <p class="sc-sec-name">记 得</p>
          <h3>关于你，它记得这些</h3>
          <p class="sc-muted">研墨对话、青云的量力和巡检筛选都会参照。${portrait ? `当前画像：${escapeHTML(portrait)}。` : ''}</p>
          ${facts ? `<ul class="sc-fact-list">${facts}</ul>` : '<p class="xy-empty-hint">比如：“周三晚上不开新坑”“论文精读要连续 90 分钟”。</p>'}
          <form class="sc-inline-add" data-sice-fact-form>
            <label class="sr-only" for="siceFactInput">新增一条长期记忆</label>
            <input id="siceFactInput" name="text" type="text" maxlength="140" placeholder="＋ 记一条习惯或偏好" required>
            <button type="submit">记住</button>
          </form>
          <details class="sc-profile"${profileOpen ? ' open' : ''}>
            <summary>专业、目标与作息约束</summary>
            <form data-sice-profile-form>
              <div class="sc-form-grid">
                <label>专业方向<input name="major" type="text" maxlength="60" value="${escapeHTML(profile.major)}" placeholder="如：智能科学与技术"></label>
                <label>年级阶段<input name="grade" type="text" maxlength="40" value="${escapeHTML(profile.grade)}" placeholder="如：大三上"></label>
                <label class="sc-wide">当前主线<input name="stage" type="text" maxlength="60" value="${escapeHTML(profile.stage)}" placeholder="如：科研产出 + 保研准备"></label>
                <label class="sc-wide">长期目标（逗号分隔）<input name="primary_goals" type="text" maxlength="200" value="${escapeHTML((profile.primary_goals || []).join(', '))}" placeholder="如：多智能体论文, 六级"></label>
                <label class="sc-wide">关注的方向（逗号分隔）<input name="interests" type="text" maxlength="160" value="${escapeHTML((profile.interests || []).join(', '))}" placeholder="如：具身智能, 机器人竞赛"></label>
                <label class="sc-wide">作息约束<input name="constraints" type="text" maxlength="240" value="${escapeHTML(profile.constraints)}" placeholder="如：23:30 必睡，周六晚留给运动"></label>
              </div>
              <div class="sc-form-foot"><button type="submit" class="primary-button">保存</button></div>
            </form>
          </details>
        </section>
        <section class="sc-card sc-sub-box" aria-label="替你看的通知源">
          <p class="sc-sec-name">巡 检</p>
          <h3>替你看的通知源</h3>
          ${subRows}
          ${auth ? `<form class="sc-sub-form" data-sice-sub-form>
            <input name="name" type="text" maxlength="60" placeholder="来源名称（如：人工智能学院通知）" required>
            <input name="url" type="url" maxlength="500" placeholder="https://… 公开 RSS / Atom / 网页链接" required>
            <select name="kind" aria-label="来源类型"><option value="rss">RSS</option><option value="atom">Atom</option><option value="html_links">公开网页链接</option><option value="json_feed">JSON Feed</option></select>
            <input name="keywords" type="text" maxlength="120" placeholder="关键词（逗号分隔，如：竞赛, 科研, 奖学金）">
            <button type="submit" class="primary-button">添加</button>
          </form>` : '<div class="sc-sub-guest"><p class="xy-empty-hint">后台巡检需要云端账号。</p><button type="button" data-sice-open-auth>登录 / 注册</button></div>'}
        </section>
      </aside>
    </div>
  </section>`;
}

/**
 * 「量力」（.112）：青云里立一朵云之前先核一核——这个志向每周要多少小时，本周真实留白放不放得下，
 * 拆成哪四步；可再填一个与之争时间的承诺，两相对照。数据来自 localDecomposeGoal / localSimulateScenarios 或后端同名接口。
 */
export function liangliMarkup({ goals = [], decomposition = null, simulation = null, loading = '' } = {}) {
  const picks = goals.length
    ? `<div class="sc-goal-chips" role="group" aria-label="从已立的云里选一个">${goals.slice(0, 6).map(g => `<button type="button" class="sc-chip-pick" data-yun-plan-pick="${escapeHTML(g.title)}">${escapeHTML(g.title)}</button>`).join('')}</div>`
    : '';
  // 没有作息就算不出真实留白（weekly_available_minutes 为 null），章上只写「待核」。
  const unknown = Boolean(decomposition) && 'weekly_available_minutes' in decomposition && decomposition.weekly_available_minutes === null;
  const verdict = decomposition
    ? `<div class="sc-verdict-box ${unknown ? 'is-unknown' : (decomposition.feasible ? 'is-feasible' : 'is-overload')}">
        <header class="sc-verdict-head"><strong>${escapeHTML(decomposition.goal_title)}</strong><span>${unknown ? '待核' : (decomposition.feasible ? '放得下' : '放不下')}</span></header>
        <p>${escapeHTML(decomposition.verdict)}</p>
        <ul class="sc-milestones">${(decomposition.milestones || []).map(m => `<li><b>第 ${m.week_offset + 1} 周 · ${escapeHTML(SLOT_LABELS[m.slot] || m.slot)}</b><strong>${escapeHTML(m.title)}</strong><span>预计 ${minutesLabel(m.estimate_minutes)} · ${escapeHTML(m.rationale || '')}</span></li>`).join('')}</ul>
        <div class="sc-form-foot"><span class="sc-muted">采纳后：这朵云立上天，四步排进日历。</span><button type="button" class="primary-button" data-yun-plan-adopt>立这朵云，并排进日历</button></div>
      </div>`
    : '';
  const compare = simulation && (simulation.results || []).length > 1
    ? `<div class="sc-sim-cards">${simulation.results.map(r => {
        const tone = r.offline ? 'idle' : (r.pressure_level === '超载' || !r.feasible ? 'warn' : (r.pressure_level === '紧凑' ? 'tight' : 'ok'));
        return `<article class="sc-sim-card">
          <header><strong>${escapeHTML(r.title)}</strong><span class="sc-pressure is-${tone}">${escapeHTML(r.pressure_level)}</span></header>
          <p class="sc-sim-sum">${escapeHTML(r.tradeoff_summary)}</p>
          <div class="sc-kpis is-compact">
            <div><em>每周投入</em><strong>${minutesLabel(r.weekly_minutes)}</strong></div>
            <div><em>余下留白</em><strong>${r.offline ? '—' : minutesLabel(r.remaining_free_minutes)}</strong></div>
            <div><em>最长整块</em><strong>${r.offline ? '—' : minutesLabel(r.longest_free_minutes)}</strong></div>
          </div>
        </article>`;
      }).join('')}</div>`
    : '';
  const busy = loading === 'plan';
  return `<section class="yun-plan sc-card" aria-label="量力 · 立志之前先核一核">
    <header><p class="sc-sec-name">量 力</p><h3>立一朵云之前，先看本周放不放得下</h3><p class="sc-muted">对照铺纸的作息与日历里已排的事，算出本周真实留白；只是试算，不会改动日历。</p></header>
    <form data-yun-plan-form>
      ${picks}
      <div class="sc-form-grid">
        <label class="sc-wide">志向<input id="yunPlanTitle" name="goal_title" type="text" maxlength="80" required placeholder="例如：完成复杂网络传播论文初稿"></label>
        <label>尺度<select name="horizon"><option value="week">周志</option><option value="month" selected>月志</option><option value="term">学期志</option></select></label>
        <label>每周投入（小时）<input name="weekly_hours_hint" type="number" step="0.5" min="0.5" max="60" value="4" required></label>
      </div>
      <details class="yun-plan-vs">
        <summary>它要和别的事争时间？再填一个对照</summary>
        <div class="sc-form-grid">
          <label class="sc-wide">另一个承诺<input name="compare_title" type="text" maxlength="80" placeholder="例如：参加学院智能体竞赛"></label>
          <label>每周投入（小时）<input name="compare_hours" type="number" step="0.5" min="0.5" max="60" placeholder="6"></label>
        </div>
      </details>
      <div class="sc-form-foot"><span class="sc-muted">没定作息时只能粗算；去「铺纸」定好作息，结果才准。</span><button type="submit" class="primary-button" ${busy ? 'disabled' : ''}>${busy ? '正在核算…' : '核一核'}</button></div>
    </form>
    ${compare}
    ${verdict}
  </section>`;
}

/**
 * 「提醒」（.114 + .146 Web Push）：网页关着也能提醒到人。
 * 三条路都在后端协同：iOS 主屏幕 / 浏览器原生锁屏推送（APNs Web Push）、系统日历订阅（webcal）、
 * 以及推送到微信/企微/飞书/钉钉/Bark。未登录时只能下载一次性的日历文件。
 */
export function reachCardMarkup({ auth = null, reach = null, apiBase = '', busy = '', testResult = null, webPush = null } = {}) {
  const intro = '<p class="sc-muted">网页关着也能提醒你。iPhone 添加到主屏幕可开原生锁屏弹窗，也支持系统日历闹钟与微信/Webhook 推送。</p>';
  if (!auth) {
    return `<section class="sc-card sc-reach" aria-label="提醒">
      <p class="sc-sec-name">提 醒</p><h3>网页关着，也能提醒到你</h3>${intro}
      <div class="sc-reach-guest">
        <p>锁屏推送、日历订阅与定时巡检都要靠云端替你看着，需要先登录。</p>
        <div class="sc-reach-ops"><button type="button" class="primary-button" data-sice-open-auth>登录 / 注册</button><button type="button" data-reach-ics-once>先下载一次性日历文件</button></div>
        <p class="sc-reach-note">一次性文件导入后不会跟着清单更新；开启锁屏推送或订阅才会。</p>
      </div>
    </section>`;
  }
  if (!reach) {
    return `<section class="sc-card sc-reach" aria-label="提醒"><p class="sc-sec-name">提 醒</p><h3>网页关着，也能提醒到你</h3>${intro}<p class="xy-empty-hint">${busy === 'load' ? '正在取推送与订阅配置…' : '暂时连不上云端，稍后再试。'}</p><button type="button" data-reach-reload>重新获取</button></section>`;
  }
  const httpsUrl = `${String(apiBase || '').replace(/\/$/, '')}${reach.feed_path}`;
  const webcal = httpsUrl.replace(/^https?:\/\//, 'webcal://');
  const push = reach.push || {};
  const wpServer = reach.web_push || {};
  const wp = webPush || {};
  const settings = reach.settings || {};
  const isWebPushTest = testResult && testResult.kind === 'web_push';
  const webPushNotice = isWebPushTest
    ? `<p class="sc-reach-test ${testResult.ok ? 'is-ok' : 'is-err'}">${testResult.ok ? `已发出，看看本机锁屏/通知中心（成功 ${Number(testResult.sent) || 1} 台设备）。` : `没发出去：${escapeHTML(testResult.error || '推送被拒绝')}`}</p>`
    : '';
  const test = testResult && !isWebPushTest
    ? `<p class="sc-reach-test ${testResult.ok ? 'is-ok' : 'is-err'}">${testResult.ok ? `已发出，去${escapeHTML(testResult.label || '手机')}看看。` : `没发出去：${escapeHTML(testResult.error || '推送服务拒绝了')}`}</p>`
    : '';
  let webPushBody = '';
  if (wp.iosNeedHomeScreen) {
    webPushBody = '<p>在 iPhone Safari 网页里收不到推送；点底部 <b>「分享」→「添加到主屏幕」</b>，再从桌面「司序」图标打开，就能一键开启苹果官方原生锁屏弹窗（免装 App）。</p>';
  } else if (!wp.supported) {
    webPushBody = '<p>当前浏览器环境暂不支持 Web Push（iOS 需 16.4+ 且从主屏幕打开），可使用下方系统日历订阅或微信推送。</p>';
  } else {
    const devCount = Number(wpServer.count) || 0;
    const statusText = wp.subscribed
      ? `本机已开启原生锁屏推送（账号下共 ${devCount || 1} 台设备接入），按下方 7:00 早报与 3 小时提醒规则弹窗。`
      : `当前浏览器未开启本机推送${devCount ? `（账号下已有其他 ${devCount} 台设备接入）` : ''}；点下面即可接收苹果/桌面原生通知。`;
    const ops = wp.subscribed
      ? `<button type="button" class="primary-button" data-reach-webpush-test ${busy === 'webpush' || busy === 'test' ? 'disabled' : ''}>${busy === 'test' ? '发送中…' : '试发锁屏推送'}</button><button type="button" class="text-button" data-reach-webpush-disable ${busy === 'webpush' ? 'disabled' : ''}>关闭本机推送</button>`
      : `<button type="button" class="primary-button" data-reach-webpush-enable ${busy === 'webpush' || !wpServer.public_key ? 'disabled' : ''}>${busy === 'webpush' ? '开启中…' : '开启本机锁屏推送'}</button>`;
    webPushBody = `<p>${statusText}</p><div class="sc-reach-ops">${ops}</div>${webPushNotice}`;
  }
  return `<section class="sc-card sc-reach" aria-label="提醒">
    <p class="sc-sec-name">提 醒</p><h3>网页关着，也能提醒到你</h3>${intro}
    <div class="sc-reach-grid">
      <div class="sc-reach-way is-webpush">
        <h4>手机锁屏推送（iPhone 主屏幕 / 浏览器原生）</h4>
        ${webPushBody}
      </div>
      <div class="sc-reach-way">
        <h4>订阅到手机日历</h4>
        <p>截止、课表与已排的落笔块都带提前 ${Number(settings.lead_minutes) || 30} 分钟的闹钟；清单改了，日历约一小时内跟着变。</p>
        <div class="sc-reach-ops">
          <a class="primary-button" href="${escapeHTML(webcal)}" data-reach-subscribe>在本机日历中订阅</a>
          <button type="button" data-reach-copy="${escapeHTML(httpsUrl)}">复制订阅地址</button>
        </div>
        <details class="sc-reach-how"><summary>手机上怎么订阅</summary>
          <p>iPhone：设置 → 日历 → 账户 → 添加账户 → 其他 → 添加已订阅的日历，粘贴地址。</p>
          <p>安卓 / 电脑：Google 日历「通过网址添加」，或 Outlook「从 Internet 订阅」，粘贴地址。</p>
          <p>地址泄露了？<button type="button" class="text-button" data-reach-rotate ${busy === 'rotate' ? 'disabled' : ''}>换一个地址</button>，旧地址立即失效。</p>
        </details>
      </div>
      <form class="sc-reach-way" data-reach-push-form>
        <h4>推送到微信 / Webhook</h4>
        <p>${push.configured ? `已接入 <b>${escapeHTML(push.label || '推送')}</b> · <span class="sc-reach-mask">${escapeHTML(push.masked_url || '')}</span>` : '贴上你自己的推送地址：Server酱（推到微信）、企业微信群机器人、飞书、钉钉或 Bark（iOS）。'}</p>
        <label class="sr-only" for="reachWebhook">推送地址</label>
        <input id="reachWebhook" name="webhook_url" type="url" maxlength="300" placeholder="${push.configured ? '换一个地址（留空不改）' : 'https://sctapi.ftqq.com/SCT….send'}">
        <div class="sc-reach-toggles">
          <label><input type="checkbox" data-reach-toggle="digest" ${settings.digest !== false ? 'checked' : ''}> 每天 ${Number(reach.digest_hour) || 7}:00 推今日安排</label>
          <label><input type="checkbox" data-reach-toggle="soon" ${settings.soon !== false ? 'checked' : ''}> 截止或开始前 3 小时提醒</label>
        </div>
        <div class="sc-reach-ops">
          <button type="submit" class="primary-button" ${busy === 'save' ? 'disabled' : ''}>${busy === 'save' ? '保存中…' : '保存'}</button>
          <button type="button" data-reach-test ${push.configured && busy !== 'test' ? '' : 'disabled'}>${busy === 'test' ? '发送中…' : '试发一条'}</button>
          ${push.configured ? '<button type="button" class="text-button" data-reach-clear>停用推送</button>' : ''}
        </div>
        ${test}
      </form>
    </div>
  </section>`;
}
