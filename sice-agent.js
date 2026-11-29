/**
 * 「司策」：独立于「作画（研墨/铺纸/画卷）」与「观澜（专注与学休）」的个人管理代理层。
 * 承载 01 动态长期记忆 + 07 28天执行反馈与对齐 + 02 留白约束志向拆解 + 06 时间机会成本推演 + 04/08 主动感知信箱与周报。
 * 纯数据变换与 HTML 片段渲染，不绑定 DOM，可独立单测。
 */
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
    preferred_focus_slots: ['chen', 'bu'],
    memory_facts: [],
    push_channel: { webhook_url: '', email_enabled: false },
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
  if (Array.isArray(raw.preferred_focus_slots)) {
    const clean = raw.preferred_focus_slots.map(s => String(s)).filter(s => VALID_SLOTS.has(s));
    if (clean.length) base.preferred_focus_slots = [...new Set(clean)];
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
      title: `28 天专注仅 ${goalAlignmentPct}% 对齐「青云之志」`,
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

export function localWeeklyReport({ xieyiState, feedback, start, now = Date.now() } = {}) {
  const base = start || (Math.floor((now + OFFSET) / DAY) * DAY - OFFSET);
  const p = `${ymdAt(base).slice(5).replace('-', '月')}日 — ${ymdAt(base + 6 * DAY).slice(5).replace('-', '月')}日`;
  const fb = feedback || computeLocalFeedback({ xieyiState, now });
  const highlights = [
    `近 7 天砚耕专注 ${minutesLabel(fb.study_7d_minutes)}，闲暇休歇 ${minutesLabel(fb.leisure_7d_minutes)}（四周活跃 ${fb.active_days_28d} 天）。`,
    `已完成任务 ${fb.completed_tasks} 项、在途 ${fb.active_tasks} 项、逾期 ${fb.overdue_tasks} 项；实际/预估耗时系数 ×${fb.optimism_factor}。`,
    `28 天专注时间中约 ${fb.goal_alignment_pct}% 对齐当前「青云之志」。`,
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

export function accountMenuMarkup({ auth = null, syncStatus = '', open = false, mode = 'login' } = {}) {
  if (auth?.user) {
    return `<div class="hdr-acc-wrap">
      <button type="button" class="hdr-account-btn is-signed" id="hdrAccountBtn" data-sice-auth-toggle aria-expanded="${open}" aria-haspopup="dialog">
        <i class="hdr-acc-dot" aria-hidden="true"></i>
        <span>${escapeHTML(auth.user.display_name || auth.user.email)}</span>
      </button>
      ${open ? `<div class="hdr-account-pop" id="accountPopover" role="dialog" aria-label="云端账号与同步">
        <div class="hdr-pop-head"><strong>${escapeHTML(auth.user.display_name || '司序学友')}</strong><span>${escapeHTML(auth.user.email)}</span></div>
        <p class="hdr-pop-status"><i aria-hidden="true"></i>${escapeHTML(syncStatus || '云端已连接')}</p>
        <div class="hdr-pop-ops"><button type="button" class="primary-button" data-sice-sync="now">立即同步</button><button type="button" class="text-button" data-sice-logout>退出登录</button></div>
      </div>` : ''}
    </div>`;
  }
  return `<div class="hdr-acc-wrap">
    <button type="button" class="hdr-account-btn" id="hdrAccountBtn" data-sice-auth-toggle aria-expanded="${open}" aria-haspopup="dialog">
      <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><circle cx="12" cy="8.5" r="3.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M5.5 19.5c.8-3.4 3.4-5 6.5-5s5.7 1.6 6.5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
      <span>登录 / 同步</span>
    </button>
    ${open ? `<div class="hdr-account-pop" id="accountPopover" role="dialog" aria-label="云端账号登录与注册">
      <form class="hdr-pop-form" data-sice-auth-form>
        <div class="sc-auth-switch" role="group" aria-label="账号操作">
          <button type="button" data-sice-auth-mode="login" aria-pressed="${mode === 'login'}">登录</button>
          <button type="button" data-sice-auth-mode="register" aria-pressed="${mode === 'register'}">注册</button>
        </div>
        <p class="hdr-pop-why">登录后可将清单、手札、专注记录与记忆同步上云，换设备不丢并支持后台巡检。</p>
        <label>邮箱<input type="email" name="email" required placeholder="you@edu.cn"></label>
        <label>密码<input type="password" name="password" minlength="6" required placeholder="至少 6 位"></label>
        ${mode === 'register' ? '<label>昵称<input type="text" name="display_name" maxlength="40" placeholder="怎么称呼你"></label>' : ''}
        <button type="submit" class="primary-button hdr-pop-submit">${mode === 'register' ? '注册并同步上云' : '登录并同步'}</button>
      </form>
    </div>` : ''}
  </div>`;
}

export function sicePageMarkup({
  activeTool = 'goals',
  settingsOpen = false,
  inboxOpen = false,
  auth = null,
  profile = createProfile(),
  feedback = null,
  subscriptions = [],
  inbox = [],
  goals = [],
  decomposition = null,
  simulation = null,
  report = null,
  loading = '',
} = {}) {
  const fb = feedback || computeLocalFeedback({ profile });
  const unreadCount = inbox.filter(i => i.status === 'unread').length;
  const topRec = (fb.adaptive_recommendations || [])[0];

  const facts = (profile.memory_facts || []).map(f =>
    `<li class="sc-fact-item"><span>${escapeHTML(f.text)}</span><button type="button" class="xy-del" data-sice-fact-del="${escapeHTML(f.id)}" aria-label="删除记忆">×</button></li>`
  ).join('') || '<p class="xy-empty-hint">暂无额外记忆条。例如：“周三晚上通常不开新坑”“论文精读需要连续 90 分钟”。</p>';

  const subRows = subscriptions.length
    ? `<ul class="sc-sub-list">${subscriptions.map(s => `<li><div><strong>${escapeHTML(s.name)}</strong><span>${escapeHTML(s.url)}</span><em>${escapeHTML((s.keywords || []).join('、') || '按青云之志自动匹配')} · ${escapeHTML(s.last_status || '待巡检')}</em></div><button type="button" class="xy-del" data-sice-sub-del="${escapeHTML(s.id)}" aria-label="删除订阅">×</button></li>`).join('')}</ul>`
    : '<p class="xy-empty-hint">还没有订阅公开通知源。可添加院系公告 RSS、Atom 或公开通知页链接（出于安全仅允许公网地址）。</p>';

  const settingsDrawer = settingsOpen
    ? `<section class="sc-settings-drawer" aria-label="长期画像与通知订阅设置">
        <div class="sc-two-col">
          <div class="sc-stack">
            <form class="sc-card" data-sice-profile-form>
              <h3>个人画像与长期记忆</h3>
              <p class="sc-muted">这些事实会在「研墨」对话、拆志向与机会筛选时自动作为背景记忆注入。</p>
              <div class="sc-form-grid">
                <label>专业方向<input name="major" type="text" maxlength="60" value="${escapeHTML(profile.major)}" placeholder="如：智能科学与技术"></label>
                <label>年级阶段<input name="grade" type="text" maxlength="40" value="${escapeHTML(profile.grade)}" placeholder="如：大三上"></label>
                <label class="sc-wide">当前阶段主线<input name="stage" type="text" maxlength="60" value="${escapeHTML(profile.stage)}" placeholder="如：科研产出 + 保研/竞赛准备"></label>
                <label class="sc-wide">核心长期目标（逗号分隔）<input name="primary_goals" type="text" maxlength="200" value="${escapeHTML((profile.primary_goals || []).join(', '))}" placeholder="如：多智能体论文, 六级冲刺, 嵌入式视觉"></label>
                <label class="sc-wide">兴趣与关注标签（逗号分隔）<input name="interests" type="text" maxlength="160" value="${escapeHTML((profile.interests || []).join(', '))}" placeholder="如：具身智能, 机器人竞赛, 大创"></label>
                <label class="sc-wide">硬性作息/习惯约束<input name="constraints" type="text" maxlength="240" value="${escapeHTML(profile.constraints)}" placeholder="如：23:30 必睡，周六晚保留运动与放松"></label>
              </div>
              <div class="sc-form-foot"><button type="submit" class="primary-button">保存长期画像</button></div>
              <div class="sc-facts-wrap">
                <h4>已确认长期记忆条</h4>
                <ul class="sc-fact-list">${facts}</ul>
              </div>
            </form>
            <form class="sc-card sc-inline-add" data-sice-fact-form>
              <label class="sr-only" for="siceFactInput">新增一条长期记忆</label>
              <input id="siceFactInput" name="text" type="text" maxlength="140" placeholder="＋ 记一条习惯或偏好（如：推导类任务排在上午）" required>
              <button type="submit">记住</button>
            </form>
          </div>
          <section class="sc-card sc-sub-box">
            <h3>校园公开通知订阅源</h3>
            <p class="sc-muted">后台定时扫描这些来源，并按你的「青云之志」或关键词自动筛选投递到主动信箱。</p>
            ${subRows}
            ${auth ? `<form class="sc-sub-form" data-sice-sub-form>
              <input name="name" type="text" maxlength="60" placeholder="来源名称（如：人工智能学院通知）" required>
              <input name="url" type="url" maxlength="500" placeholder="https://... 公开 RSS / Atom / 网页链接" required>
              <select name="kind" aria-label="来源类型"><option value="rss">RSS</option><option value="atom">Atom</option><option value="html_links">公开网页链接</option><option value="json_feed">JSON Feed</option></select>
              <input name="keywords" type="text" maxlength="120" placeholder="关键词（逗号分隔，如：竞赛, 科研, 奖学金）">
              <button type="submit" class="primary-button">添加订阅</button>
            </form>` : '<div class="sc-sub-guest"><p class="xy-empty-hint">后台定时抓取与通知推送需要绑定云端账号。</p><button type="button" data-sice-open-auth>在右上角登录 / 注册</button></div>'}
          </section>
        </div>
      </section>`
    : '';

  const inboxCards = inbox.length
    ? inbox.map(item => {
        const kindLabel = item.kind === 'weekly_report' ? '复盘周报' : (item.kind === 'deadline_alert' ? '截止雷达' : '校园机会');
        const statusCls = item.status === 'unread' ? 'is-unread' : `is-${item.status}`;
        return `<article class="sc-inbox-item ${statusCls}" data-inbox-id="${escapeHTML(item.id)}">
          <header class="sc-inbox-head"><span class="sc-pill is-${escapeHTML(item.kind)}">${kindLabel}</span><strong>${escapeHTML(item.title)}</strong><small>${escapeHTML((item.created_at || '').slice(0, 10))}</small></header>
          <p class="sc-inbox-sum">${escapeHTML(item.summary)}</p>
          ${item.payload?.markdown ? `<pre class="sc-report-pre">${escapeHTML(item.payload.markdown)}</pre>` : ''}
          <footer class="sc-inbox-ops">
            ${item.status === 'unread' && item.kind === 'opportunity' ? `<button type="button" class="primary-button" data-sice-inbox-accept="${escapeHTML(item.id)}">收入手札与笔墨</button>` : ''}
            ${item.status === 'unread' ? `<button type="button" data-sice-inbox-dismiss="${escapeHTML(item.id)}">已阅忽略</button>` : `<em class="sc-done-tag">${item.status === 'accepted' ? '已采纳落卷' : '已忽略'}</em>`}
          </footer>
        </article>`;
      }).join('')
    : '<p class="xy-empty-hint">暂无主动消息。点击「立即巡检」扫描近期截止风险与已订阅通知，或直接生成本周复盘周报。</p>';

  const inboxDrawer = inboxOpen
    ? `<section class="sc-inbox-drawer" aria-label="主动巡检信箱与周报">
        ${report ? `<div class="sc-card sc-report-box"><div class="sc-report-head"><strong>${escapeHTML(report.title)}</strong><button type="button" data-sice-copy-report>复制 Markdown</button></div><pre class="sc-report-pre">${escapeHTML(report.markdown)}</pre></div>` : ''}
        <div class="sc-inbox-list">${inboxCards}</div>
      </section>`
    : '';

  // 没有砚耕记录时，「志向对齐」不报 100%，免得空白账本看起来像满分。
  const alignText = fb.study_28d_minutes ? `${fb.goal_alignment_pct}%` : '—';
  const briefStrip = `<section class="sc-brief sc-card" aria-label="近期状态简报">
    <div class="sc-brief-top">
      <div class="sc-brief-metrics">
        <span><em>近七日砚耕</em><strong>${minutesLabel(fb.study_7d_minutes)}</strong></span>
        <span><em>四周动笔</em><strong>${fb.active_days_28d} 天</strong></span>
        <span><em>志向对齐</em><strong class="is-accent">${alignText}</strong></span>
        <span><em>耗时偏差</em><strong>×${fb.optimism_factor}</strong></span>
      </div>
      <div class="sc-toolbar-btns">
        <button type="button" data-sice-inbox-toggle aria-expanded="${inboxOpen}">主动信箱${unreadCount ? ` · ${unreadCount}` : ''}</button>
        <button type="button" data-sice-run-now ${loading === 'run-now' ? 'disabled' : ''}>${loading === 'run-now' ? '巡检中…' : '立即巡检'}</button>
        <button type="button" data-sice-weekly-report ${loading === 'report' ? 'disabled' : ''}>${loading === 'report' ? '生成中…' : '复盘周报'}</button>
      </div>
    </div>
    ${topRec ? `<p class="sc-brief-note is-${escapeHTML(topRec.level || 'info')}"><i class="sc-seal" aria-hidden="true">批</i><strong>${escapeHTML(topRec.title)}</strong> · ${escapeHTML(topRec.detail)}</p>` : ''}
  </section>`;

  let toolHtml = '';
  if (activeTool === 'simulate') {
    const simHtml = simulation
      ? `<div class="sc-sim-cards">${(simulation.results || []).map(r => {
          const tone = r.offline ? 'idle' : (r.pressure_level === '超载' || !r.feasible ? 'warn' : (r.pressure_level === '紧凑' ? 'tight' : 'ok'));
          return `<article class="sc-card sc-sim-card ${r.feasible ? 'is-ok' : 'is-warn'}">
          <header><strong>${escapeHTML(r.title)}</strong><span class="sc-pressure is-${tone}">${escapeHTML(r.pressure_level)}</span></header>
          <p class="sc-sim-sum">${escapeHTML(r.tradeoff_summary)}</p>
          <div class="sc-kpis is-compact">
            <div><em>投入</em><strong>${minutesLabel(r.weekly_minutes)}</strong></div>
            <div><em>余留白</em><strong>${r.offline ? '—' : minutesLabel(r.remaining_free_minutes)}</strong></div>
            <div><em>最长连续</em><strong>${r.offline ? '—' : minutesLabel(r.longest_free_minutes)}</strong></div>
          </div>
          <div class="sc-form-foot"><button type="button" data-sice-adopt-sim="${escapeHTML(r.title)}">定为青云之志</button></div>
        </article>`;
        }).join('')}</div>`
      : '<p class="xy-empty-hint">把犹豫不决的两个承诺并排摆在这里（如「再接竞赛 6h/周」vs「专注科研 4h/周」），司策按你当前的课表与本周真实留白推演时间机会成本。</p>';

    toolHtml = `<section class="sc-section">
      <form class="sc-card" data-sice-sim-form>
        <h3>时间机会成本推演（What-if 对照）</h3>
        <div class="sc-sim-inputs">
          <div class="sc-sim-row"><input name="title_a" type="text" maxlength="80" value="参与学院智能体竞赛" placeholder="方案 A"><input name="hours_a" type="number" step="0.5" min="0.5" max="60" value="6"><span>h/周</span></div>
          <div class="sc-sim-row"><input name="title_b" type="text" maxlength="80" value="聚焦课题组论文推进" placeholder="方案 B"><input name="hours_b" type="number" step="0.5" min="0.5" max="60" value="4"><span>h/周</span></div>
          <div class="sc-sim-row"><input name="title_c" type="text" maxlength="80" placeholder="方案 C（可选）"><input name="hours_c" type="number" step="0.5" min="0.5" max="60" value=""><span>h/周</span></div>
        </div>
        <div class="sc-form-foot"><span class="sc-muted">所有推演只在独立沙箱快照里试算，不会直接改你的日历。</span><button type="submit" class="primary-button" ${loading === 'simulate' ? 'disabled' : ''}>${loading === 'simulate' ? '推演中…' : '推演时间机会成本'}</button></div>
      </form>
      ${simHtml}
    </section>`;
  } else {
    const goalOptions = goals.length
      ? `<div class="sc-goal-chips" role="group" aria-label="从青云之志选一个目标">${goals.slice(0, 6).map(g => `<button type="button" class="sc-chip-pick" data-sice-pick-goal="${escapeHTML(g.title)}">${escapeHTML(g.title)}</button>`).join('')}</div>`
      : '';
    const decHtml = decomposition
      ? `<div class="sc-card sc-verdict-box ${decomposition.feasible ? 'is-feasible' : 'is-overload'}">
          <header class="sc-verdict-head"><strong>${escapeHTML(decomposition.goal_title)}</strong><span>${decomposition.feasible ? '时间物理可行' : '留白过载预警'}</span></header>
          <p>${escapeHTML(decomposition.verdict)}</p>
          <ul class="sc-milestones">${(decomposition.milestones || []).map(m => `<li><b>第 ${m.week_offset + 1} 周 · ${escapeHTML(SLOT_LABELS[m.slot] || m.slot)}</b><strong>${escapeHTML(m.title)}</strong><span>预计 ${minutesLabel(m.estimate_minutes)} · ${escapeHTML(m.rationale || '')}</span></li>`).join('')}</ul>
          <div class="sc-form-foot"><button type="button" class="primary-button" data-sice-adopt-plan>一键落入青云之志并排进手札 / 时序</button></div>
        </div>`
      : '<p class="xy-empty-hint">写下一个长期志向并填写每周计划投入，司策会先对照「铺纸 + 时序」的真实净留白核验可不可行，再拆成可执行里程碑。</p>';

    toolHtml = `<section class="sc-section">
      <form class="sc-card" data-sice-goal-form>
        <h3>长期志向留白拆解</h3>
        ${goalOptions}
        <div class="sc-form-grid">
          <label class="sc-wide">志向名称<input id="siceGoalTitle" name="goal_title" type="text" maxlength="80" required placeholder="例如：完成复杂网络传播论文初稿 / 备考六级 600+"></label>
          <label>尺度<select name="horizon"><option value="week">周志</option><option value="month" selected>月志</option><option value="term">学期志</option></select></label>
          <label>每周计划投入（小时）<input name="weekly_hours_hint" type="number" step="0.5" min="0.5" max="60" value="4" required></label>
        </div>
        <div class="sc-form-foot"><span class="sc-muted">会自动校验是否超出你本周的真实可用留白。</span><button type="submit" class="primary-button" ${loading === 'decompose' ? 'disabled' : ''}>${loading === 'decompose' ? '正在核验留白并拆解…' : '按真实留白拆解'}</button></div>
      </form>
      ${decHtml}
    </section>`;
  }

  return `<section class="sice" aria-label="司策个人管理代理">
    <header class="sc-head">
      <div><p class="sc-eyebrow">司策 · 参谋与推演</p><h2>拿不准的事先在这里算清，再落入画卷</h2><p class="sc-sub">对照你真实的作息与留白试算，可行了再落笔；所有推演都不会改动画卷。</p></div>
      <button type="button" class="sc-settings-btn" data-sice-settings-toggle aria-expanded="${settingsOpen}">画像与订阅设置</button>
    </header>
    ${settingsDrawer}
    ${briefStrip}
    ${inboxDrawer}
    <div class="sc-stage-switch" role="tablist" aria-label="核心推演工具">
      <button type="button" class="sc-tab" data-sice-tool="goals" role="tab" aria-selected="${activeTool !== 'simulate'}" aria-pressed="${activeTool !== 'simulate'}"><b>拆志向</b><small>一个长志，拆成四步</small></button>
      <button type="button" class="sc-tab" data-sice-tool="simulate" role="tab" aria-selected="${activeTool === 'simulate'}" aria-pressed="${activeTool === 'simulate'}"><b>算取舍</b><small>几个承诺，并排试算</small></button>
    </div>
    <div class="sc-body">${toolHtml}</div>
  </section>`;
}
