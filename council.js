/**
 * 六司 · 议序（v4）：用市场均衡分配一周的空闲时间。
 *
 * 六个「司」是六个只顾自己那一摊的智能体。每司有一份「声量」w_i（预算），对每个时段 j 有一个合适程度 f_ij，
 * 从分到的时间里得到效用 e_i = Σ_j f_ij·x_ij。要解的是 Eisenberg–Gale 规划（等价于按声量加权的比例公平）：
 *
 *     max  Σ_i w_i · log e_i      s.t.  Σ_i x_ij ≤ c_j ,  x_ij ≥ 0
 *
 * 不用集中求解，而用「比例响应」动力学（Wu & Zhang 2007；Birnbaum–Devanur–Xiao 2011 证明它是镜像下降，
 * 以 O(1/T) 收敛到均衡）：每一轮，各司只看上一轮自己从哪个时段得到多少效用，就按同样的比例重新出价；
 * 时段的「时价」就是收到的出价除以容量。各司互不知道对方的底细，只通过时价协商。
 *
 * 结果带一张最优性证书：对偶间隙 gap = Σ w_i·log(β_i·w_i / e_i) / Σ w_i，其中 β_i = max_j f_ij / p_j。
 * gap ≥ 0 恒成立，等于 0 即为最优；它不依赖求解过程，任何人都能拿结果自己复核。
 *
 * 声量来自反馈控制（见 voices）：欠得越多、欠得越久，说话越响——这是一个带抗饱和的比例积分控制器。
 */
import { DAY, HOUR, MINUTE, OFFICE_IDS, beijingClock, beijingHour, clamp, dayStart, minutesText, weekStartOf } from './life-core.js';
import { slotEnergy } from './life-state.js';

export const PERIODS = [
  { key: 'chen', char: '晨', name: '上午', from: 6, to: 12 },
  { key: 'wu', char: '午', name: '中午', from: 12, to: 13.5 },
  { key: 'bu', char: '晡', name: '下午', from: 13.5, to: 18 },
  { key: 'mu', char: '暮', name: '晚上', from: 18, to: 24 },
];
/** 各司对四个时段的天然偏好；学与志还要再乘上当时的精神。 */
const AFFINITY = {
  xue: { chen: 1, wu: 0.35, bu: 0.85, mu: 0.7 },
  shen: { chen: 0.55, wu: 0.15, bu: 1, mu: 0.6 },
  xin: { chen: 0.3, wu: 0.8, bu: 0.5, mu: 1 },
  qin: { chen: 0.25, wu: 0.75, bu: 0.5, mu: 1 },
  cai: { chen: 0.3, wu: 0.9, bu: 0.5, mu: 0.8 },
  zhi: { chen: 1, wu: 0.3, bu: 0.8, mu: 0.75 },
};
const COGNITIVE = new Set(['xue', 'zhi']);
const WEEKEND = { xue: 0.85, shen: 1.1, xin: 1.15, qin: 1.35, cai: 1, zhi: 1.05 };

// ---- 声量：比例积分控制 -------------------------------------------------------------------
/**
 * 每司的声量 = 看重程度 × (1 + Kp·此刻的亏欠 + Ki·攒下的亏欠)。
 * 未知按中性 0.4 计；积分项夹在 [0, 1.5]，免得久不照看之后一次把一周全抢走（抗饱和）。
 */
export const KP = 1.4;
export const KI = 0.5;
export function voices({ states, weights, arrears = {} }) {
  return Object.fromEntries(states.map(state => {
    const deficit = state.score === null ? 0.4 : 1 - state.score;
    const integral = clamp(Number(arrears[state.id]) || 0, 0, 1.5);
    const base = weights[state.id] ?? 2;
    return [state.id, { base, deficit, integral, value: base * (1 + KP * deficit + KI * integral) }];
  }));
}
/** 每周结算一次亏欠：旧账打七折，加上这周的亏欠。 */
export const settleArrears = (arrears, states) => Object.fromEntries(states.map(state => [state.id, Math.round(clamp(0.7 * (Number(arrears?.[state.id]) || 0) + (state.score === null ? 0 : Math.max(0, 0.6 - state.score)), 0, 1.5) * 1000) / 1000]));

// ---- 时段 ------------------------------------------------------------------------------
/** 把真实空闲（[{start,end}] 毫秒）切进 7×4 的时段格，留白线之上的部分不上桌。 */
export function slotsFromFree(free, { from, to, reserve = 0.4, now = from }) {
  const slots = [];
  for (let day = dayStart(from); day < to; day += DAY) {
    for (const period of PERIODS) {
      const start = Math.max(day + period.from * HOUR, now);
      const end = Math.min(day + period.to * HOUR, to);
      const pieces = [];
      for (const span of free) {
        const s = Math.max(span.start, start); const e = Math.min(span.end, end);
        if (e - s >= 20 * MINUTE) pieces.push({ start: s, end: e });
      }
      const minutes = pieces.reduce((sum, piece) => sum + Math.floor((piece.end - piece.start) / MINUTE), 0);
      if (minutes >= 20) slots.push({ id: `${day}:${period.key}`, day, period: period.key, pieces, minutes, capacity: Math.round(minutes * (1 - reserve)) });
    }
  }
  return slots.filter(slot => slot.capacity >= 10);
}
export function fitness(slot, office, curve, { weather = null } = {}) {
  const period = PERIODS.find(item => item.key === slot.period);
  const weekend = [0, 6].includes(new Date(slot.day + 8 * HOUR).getUTCDay());
  let value = AFFINITY[office][slot.period] * (weekend ? WEEKEND[office] : 1);
  if (COGNITIVE.has(office) && curve) value *= 0.35 + 0.85 * slotEnergy(curve, Math.max(period.from, curve.wake + 0.5), Math.min(period.to, 23));
  if (office === 'shen' && weather?.[slot.day]?.wet) value *= 0.6; // 下雨天不适合出门跑步
  return clamp(value, 0.03, 1.5);
}

// ---- 均衡 ------------------------------------------------------------------------------
/** 固定声量下的比例响应。slots: [{capacity}]，bidders: [{id, budget, fit:[]}]。 */
export function equilibrium(slots, bidders, { maxRounds = 4000, tolerance = 1e-4, record = 0 } = {}) {
  const n = bidders.length; const m = slots.length;
  const total = bidders.reduce((sum, bidder) => sum + bidder.budget, 0);
  if (!n || !m || !(total > 0)) return { x: bidders.map(() => slots.map(() => 0)), prices: slots.map(() => 0), utility: bidders.map(() => 0), gap: 0, rounds: 0, history: [] };
  const c = slots.map(slot => slot.capacity);
  // 起手：各司把声量按容量摊开，谁也不预设偏好
  const capacity = c.reduce((a, b) => a + b, 0);
  let bids = bidders.map(bidder => c.map(cj => bidder.budget * (cj / capacity)));
  let prices; let x; let utility; let gap = Infinity; let round = 0;
  const history = [];
  for (; round < maxRounds; round += 1) {
    prices = c.map((cj, j) => bids.reduce((sum, row) => sum + row[j], 0) / cj);
    x = bids.map(row => row.map((bid, j) => (prices[j] > 0 ? bid / prices[j] : 0)));
    utility = bidders.map((bidder, i) => x[i].reduce((sum, value, j) => sum + bidder.fit[j] * value, 0));
    gap = dualityGap(bidders, prices, utility);
    if (record && (round < record || gap <= tolerance)) history.push({ round: round + 1, gap, share: x.map(row => row.reduce((a, b) => a + b, 0)), prices: [...prices] });
    if (gap <= tolerance) { round += 1; break; }
    bids = bidders.map((bidder, i) => x[i].map((value, j) => (utility[i] > 0 ? bidder.budget * (bidder.fit[j] * value) / utility[i] : 0)));
  }
  return { x, prices, utility, gap, rounds: round, history };
}
/** 最优性证书，只用结果就能算：0 即最优。 */
export function dualityGap(bidders, prices, utility) {
  const total = bidders.reduce((sum, bidder) => sum + bidder.budget, 0);
  let gap = 0;
  bidders.forEach((bidder, i) => {
    let bang = 0;
    bidder.fit.forEach((f, j) => { if (prices[j] > 0) bang = Math.max(bang, f / prices[j]); });
    if (bidder.budget > 0 && utility[i] > 0) gap += bidder.budget * Math.log((bang * bidder.budget) / utility[i]);
  });
  return total > 0 ? Math.max(0, gap / total) : 0;
}

/**
 * 有“够了就好”的议序：某司分到的超过它需要的，就按比例收低它的声量再议一轮，让出的时间归别人。
 * 最终结果是“调整后声量”下的精确均衡，证书对它成立；谁让了多少也一并返回。
 */
export function convene({ slots, offices, record = 24 }) {
  const bidders = offices.filter(office => office.need > 0 && office.budget > 0).map(office => ({ id: office.id, budget: office.budget, need: office.need, fit: slots.map(slot => office.fit(slot)) }));
  if (!bidders.length || !slots.length) return { slots, offices: [], prices: slots.map(() => 0), gap: 0, rounds: 0, history: [], yielded: {}, idle: slots.reduce((sum, slot) => sum + slot.capacity, 0) };
  const spoken = Object.fromEntries(bidders.map(bidder => [bidder.id, bidder.budget]));
  const capacity = slots.reduce((sum, slot) => sum + slot.capacity, 0);
  const demand = bidders.reduce((sum, bidder) => sum + bidder.need, 0);
  // 大家要的加起来还不满桌：剩下的归「留白」，它也坐下来出价，但什么都不抢
  const idle = Math.max(0, capacity - demand);
  const table = idle > 0 ? [...bidders, { id: 'blank', budget: 1, need: Infinity, fit: slots.map(() => 1), filler: true }] : bidders;
  let result; let rounds = 0; let history = [];
  for (let pass = 0; pass < 80; pass += 1) {
    result = equilibrium(slots, table, { record: pass === 0 ? record : 0, tolerance: 1e-4 });
    if (pass === 0) history = result.history;
    rounds += result.rounds;
    let moved = 0;
    table.forEach((bidder, i) => {
      const got = result.x[i].reduce((a, b) => a + b, 0);
      if (got > bidder.need * 1.01) { const next = bidder.budget * clamp(bidder.need / got, 0.2, 1); moved = Math.max(moved, Math.abs(next - bidder.budget) / bidder.budget); bidder.budget = next; }
    });
    if (moved < 0.005) break;
  }
  const rows = table.map((bidder, i) => ({ id: bidder.id, minutes: result.x[i].reduce((a, b) => a + b, 0), bySlot: result.x[i], fit: bidder.fit, budget: bidder.budget, need: bidder.need, utility: result.utility[i] })).filter(row => row.id !== 'blank');
  return { slots, offices: rows, prices: result.prices, gap: result.gap, rounds, history: history.map(step => ({ ...step, share: step.share.slice(0, bidders.length) })), yielded: Object.fromEntries(rows.map(row => [row.id, spoken[row.id] - row.budget])), idle: table === bidders ? 0 : result.x[table.length - 1].reduce((a, b) => a + b, 0), order: bidders.map(bidder => bidder.id) };
}

// ---- 各司的议案：这周具体想做什么 --------------------------------------------------------------
export function motionsOf({ states, xieyi = null, now }) {
  const by = Object.fromEntries(states.map(state => [state.id, state]));
  const out = Object.fromEntries(OFFICE_IDS.map(id => [id, []]));
  const xue = by.xue;
  for (const task of [...(xue.late || []), ...(xue.blank || [])].slice(0, 5)) out.xue.push({ title: `推进：${task.title}`, minutes: 60, taskId: task.id, why: xue.late?.includes(task) ? '已过截止' : '有截止却没填用时，日历排不了它' });
  const shen = by.shen;
  if (shen.known || shen.moved === 0) for (let left = Math.max(0, (shen.target ?? 150) - (shen.moved || 0)), i = 0; left > 15 && i < 4; left -= 40, i += 1) out.shen.push({ title: shen.favourite ? shen.favourite : '出门走一走', minutes: Math.min(40, Math.max(25, left)), why: `这七天动了 ${shen.moved || 0} 分钟` });
  const xin = by.xin;
  const restLeft = Math.max(0, (xin.target ?? 120) - (xin.rest || 0));
  for (let left = restLeft, i = 0; left >= 25 && i < 3; left -= 40, i += 1) out.xin.push({ title: xin.low ? '什么都不做，歇一会儿' : '留一段给自己', minutes: 40, why: xin.low ? '连着几次心情都低' : `本周休歇 ${xin.rest || 0} 分钟` });
  const qin = by.qin;
  for (const person of (qin.soon || []).slice(0, 1)) out.qin.push({ title: `给${person.name}备生日`, minutes: 40, why: person.birthdayIn ? `${person.birthdayIn} 天后生日` : '今天生日' });
  for (const person of (qin.overdue || []).slice(0, 3)) out.qin.push({ title: `联系${person.name}`, minutes: 30, why: `${person.days} 天没联系` });
  const cai = by.cai;
  if (cai.known && !cai.reconciled) out.cai.push({ title: '对一对这周的账', minutes: 20, why: cai.book?.left < 0 ? '这个月超支了' : '每周一次就够' });
  const zhi = by.zhi;
  const aspire = Math.max(0, (zhi.target ?? 240) - (zhi.minutes || 0));
  const goals = zhi.goals || [];
  for (let left = aspire, i = 0; left >= 25 && i < 5 && goals.length; left -= 60, i += 1) out.zhi.push({ title: `志：${goals[i % goals.length].title}`, minutes: 60, goalId: goals[i % goals.length].id, why: zhi.days === null || zhi.days === undefined ? '立了还没动身' : `上次是 ${zhi.days} 天前` });
  void xieyi; void now;
  return out;
}

/**
 * 把均衡里的“多少分钟”落成具体的段：按各司在各时段分到的多少依次入座，段与段之间留 10 分钟，
 * 每个时段最多两段，每天每司最多一段，绝不超过议定的分钟数太多，也绝不碰留白线。
 *
 * 市场只管“谁拿多少”，对隔不隔得开没有意见：线性效用会把跑步都堆在周末。所以同一司的下一段若与上一段
 * 挨着天，就试着挪到隔开的一天——只许挪进谁也没要的那部分时间，合适程度也不能差太多，别司的份额分文不动。
 */
export function draft({ result, motions, now }) {
  const room = new Map(result.slots.map(slot => [slot.id, { left: slot.capacity, pieces: slot.pieces.map(piece => ({ ...piece })), count: 0 }]));
  const queue = [];
  for (const row of result.offices) row.bySlot.forEach((minutes, j) => { if (minutes >= 8) queue.push({ office: row.id, slot: result.slots[j], minutes }); });
  const granted = Object.fromEntries(result.offices.map(row => [row.id, row.minutes]));
  const used = Object.fromEntries(result.offices.map(row => [row.id, 0]));
  const pending = Object.fromEntries(Object.entries(motions).map(([id, list]) => [id, [...list]]));
  const daily = new Set();
  const blocks = [];
  const idle = new Map(result.slots.map((slot, j) => [slot.id, slot.capacity - result.offices.reduce((sum, row) => sum + row.bySlot[j], 0)]));
  const fits = Object.fromEntries(result.offices.map(row => [row.id, row.fit]));
  const apart = (office, day) => blocks.filter(block => block.office === office).reduce((least, block) => Math.min(least, Math.abs(dayStart(block.start) - day) / DAY), Infinity);
  const fitOf = (office, slot) => fits[office][result.slots.indexOf(slot)];
  /** 谁也没要的时间里，这一司还能坐哪儿：先挑隔得开的，再挑合适的，最后挑早的。 */
  const elsewhere = (office, minutes, { gap = 1, least = 0 } = {}) => result.slots
    .filter(slot => !daily.has(`${office}:${slot.day}`) && apart(office, slot.day) >= gap && idle.get(slot.id) >= minutes && room.get(slot.id).count < 2 && fitOf(office, slot) >= least)
    .sort((a, b) => Number(apart(office, b.day) >= 2) - Number(apart(office, a.day) >= 2) || fitOf(office, b) - fitOf(office, a) || a.day - b.day);
  const spread = (seat, minutes) => (apart(seat.office, seat.slot.day) >= 2 ? seat.slot : elsewhere(seat.office, minutes, { gap: 2, least: 0.7 * fitOf(seat.office, seat.slot) })[0] || seat.slot);
  const settle = (office, slot, motion, allowed) => {
    const space = room.get(slot.id);
    const minutes = Math.floor(Math.min(motion.minutes, space.left, allowed) / 5) * 5;
    if (minutes < Math.min(20, motion.minutes)) return false;
    const place = seatIn(space.pieces, minutes, now);
    if (!place) return false;
    pending[office].shift();
    blocks.push({ id: `${office}-${place.start}`, office, title: motion.title, why: motion.why, start: place.start, end: place.end, minutes, taskId: motion.taskId || null, goalId: motion.goalId || null });
    space.left -= minutes; space.count += 1; used[office] += minutes;
    daily.add(`${office}:${slot.day}`);
    return minutes;
  };
  // 分得最多的格子先坐；同样多时先来的日子先坐
  queue.sort((a, b) => b.minutes - a.minutes || a.slot.day - b.slot.day);
  for (const seat of queue) {
    const list = pending[seat.office];
    if (!list?.length) continue;
    const motion = list[0];
    const slot = spread(seat, motion.minutes);
    const space = room.get(slot.id);
    if (space.count >= 2 || daily.has(`${seat.office}:${slot.day}`)) continue;
    const minutes = settle(seat.office, slot, motion, granted[seat.office] - used[seat.office] + 15);
    if (minutes && slot !== seat.slot) idle.set(slot.id, idle.get(slot.id) - minutes);
  }
  // 议得了却还没坐下的（份额都堆在一两天，而每天只坐一段）：安进谁也没要的时间，仍以议得的分钟数为限
  for (const row of [...result.offices].sort((a, b) => b.budget - a.budget)) {
    while (pending[row.id]?.length && granted[row.id] - used[row.id] >= 20) {
      const motion = pending[row.id][0];
      const wanted = Math.min(motion.minutes, granted[row.id] - used[row.id]);
      const seated = elsewhere(row.id, wanted, { least: 0.3 }).some(slot => { const minutes = settle(row.id, slot, motion, granted[row.id] - used[row.id]); if (minutes) idle.set(slot.id, idle.get(slot.id) - minutes); return minutes; });
      if (!seated) break;
    }
  }
  return blocks.sort((a, b) => a.start - b.start);
}
const HALF = 30 * MINUTE;
const GAP = 10 * MINUTE;
function seatIn(pieces, minutes, now) {
  const need = minutes * MINUTE;
  for (let i = 0; i < pieces.length; i += 1) {
    const piece = pieces[i];
    // 尽量从整点或半点开始；放不下再贴着空闲的开头
    for (const start of [Math.ceil((piece.start + GAP) / HALF) * HALF, Math.ceil(piece.start / (5 * MINUTE)) * 5 * MINUTE]) {
      if (start < now + 10 * MINUTE || start < piece.start || start + need > piece.end) continue;
      const rest = [];
      if (start - GAP - piece.start >= 20 * MINUTE) rest.push({ start: piece.start, end: start - GAP });
      if (piece.end - (start + need + GAP) >= 20 * MINUTE) rest.push({ start: start + need + GAP, end: piece.end });
      pieces.splice(i, 1, ...rest);
      return { start, end: start + need };
    }
  }
  return null;
}
/** 独立校验，不复用上面的任何中间量：在空闲里、不重叠、不早于现在、不碰留白线。 */
export function auditDraft(blocks, { free, now, reserve, from, to }) {
  const problems = [];
  const sorted = [...blocks].sort((a, b) => a.start - b.start);
  sorted.forEach((block, i) => {
    if (block.start < now) problems.push(`${block.title}早于现在`);
    if (!free.some(span => span.start <= block.start && block.end <= span.end)) problems.push(`${block.title}不在空闲里`);
    if (i && sorted[i - 1].end > block.start) problems.push(`${sorted[i - 1].title}与${block.title}重叠`);
    if (block.end - block.start !== block.minutes * MINUTE) problems.push(`${block.title}时长不符`);
  });
  const open = free.reduce((sum, span) => sum + Math.max(0, Math.min(span.end, to) - Math.max(span.start, from, now)), 0) / MINUTE;
  const taken = blocks.reduce((sum, block) => sum + block.minutes, 0);
  if (taken > open * (1 - reserve) + 1) problems.push('动用了留白');
  return problems;
}

/** 一次完整的议序：从六司的状态到一份可以逐条采用的草案。 */
export function holdCouncil({ states, settings, free, curve = null, arrears = {}, weather = null, now = Date.now(), days = 7, favourite = '', reconciled = false }) {
  const from = now; const to = dayStart(now) + days * DAY;
  const enriched = states.map(state => ({ ...state,
    ...(state.id === 'shen' ? { target: settings.moveTarget, favourite } : {}), ...(state.id === 'xin' ? { target: settings.restTarget } : {}),
    ...(state.id === 'zhi' ? { target: settings.aspireTarget } : {}), ...(state.id === 'cai' ? { reconciled } : {}) }));
  const motions = motionsOf({ states: enriched, now });
  const slots = slotsFromFree(free, { from, to, reserve: settings.reserve, now });
  const loud = voices({ states: enriched, weights: settings.weights, arrears });
  const offices = OFFICE_IDS.map(id => ({ id, budget: loud[id].value, need: motions[id].reduce((sum, motion) => sum + motion.minutes, 0), fit: slot => fitness(slot, id, curve, { weather }) }));
  const result = convene({ slots, offices });
  const blocks = draft({ result, motions, now });
  const problems = auditDraft(blocks, { free, now, reserve: settings.reserve, from, to });
  return { ...result, voices: loud, motions, blocks: problems.length ? [] : blocks, problems, from, to, open: slots.reduce((sum, slot) => sum + slot.minutes, 0), table: slots.reduce((sum, slot) => sum + slot.capacity, 0) };
}

// ---- 应不应：答应一件事之前，先看它真正的代价 -------------------------------------------------------
/**
 * 把这件事占掉的时间从桌上拿走，重议一次，对比每一司少了多少。
 * 指定了时间就从那段空闲里扣；没指定就按各时段的容量等比例扣。
 */
export function weighOffer({ states, settings, free, curve = null, arrears = {}, weather = null, now = Date.now(), offer, book = null, favourite = '', reconciled = false }) {
  const before = holdCouncil({ states, settings, free, curve, arrears, weather, now, favourite, reconciled });
  const minutes = Math.max(0, Math.round(offer.minutes || 0));
  const span = offer.start && offer.end ? { start: offer.start, end: offer.end } : null;
  let clash = 0;
  let after;
  if (span) {
    const inside = free.reduce((sum, item) => sum + Math.max(0, Math.min(item.end, span.end) - Math.max(item.start, span.start)), 0) / MINUTE;
    clash = Math.max(0, Math.round((span.end - span.start) / MINUTE - inside));
    const cut = free.flatMap(item => [{ start: item.start, end: Math.min(item.end, span.start) }, { start: Math.max(item.start, span.end), end: item.end }].filter(piece => piece.end - piece.start >= MINUTE));
    after = holdCouncil({ states, settings, free: cut, curve, arrears, weather, now, favourite, reconciled });
  } else {
    // 从每天剩余最多的空闲里依次扣
    const pieces = free.filter(item => item.end > now && item.start < before.to).map(item => ({ start: Math.max(item.start, now), end: Math.min(item.end, before.to) })).sort((a, b) => (b.end - b.start) - (a.end - a.start));
    let left = minutes * MINUTE;
    const cut = pieces.map(piece => { const take = Math.min(left, (piece.end - piece.start) * 0.8); left -= take; return { start: piece.start, end: piece.end - take }; });
    clash = Math.round(left / MINUTE);
    after = holdCouncil({ states, settings, free: cut, curve, arrears, weather, now, favourite, reconciled });
  }
  const minutesOf = (council, id) => Math.round(council.offices.find(row => row.id === id)?.minutes || 0);
  const squeezed = OFFICE_IDS.map(id => ({ id, before: minutesOf(before, id), after: minutesOf(after, id), lost: minutesOf(before, id) - minutesOf(after, id) })).filter(row => row.lost >= 5).sort((a, b) => b.lost - a.lost);
  const lostBlocks = before.blocks.filter(block => !after.blocks.some(other => other.title === block.title && other.office === block.office)).slice(0, 4);
  const displaced = span ? before.blocks.filter(block => block.start < span.end && block.end > span.start) : [];
  const cost = Number(offer.cost) || 0;
  const wallet = book?.budget ? { cost, left: book.left - cost, perDay: (book.left - cost) / Math.max(1, book.daysLeft), was: book.perDay } : cost ? { cost, left: null, perDay: null, was: null } : null;
  const asked = span ? Math.round((span.end - span.start) / MINUTE) : minutes;
  // 六司都没少，不等于没有代价：先被吃掉的往往是留白。
  const blankOf = council => Math.max(0, Math.round(council.open - council.offices.reduce((sum, row) => sum + row.minutes, 0)));
  const blank = { before: blankOf(before), after: blankOf(after) };
  return { minutes: asked, clash, open: before.open, share: before.open ? Math.min(1, (asked - clash) / before.open) : null, blank, squeezed, lostBlocks, displaced, wallet, before, after };
}

/** 时段有多抢手：最贵与最便宜的比值，以及每个时段的浓淡（0 冷清，1 最抢手）。时价都一样就谁也不浓。 */
export function scarcity({ prices, idle = 0 }) {
  const live = prices.filter(price => price > 0);
  if (!live.length) return { ratio: 1, tone: prices.map(() => 0) };
  const low = Math.min(...live); const high = Math.max(...live); const ratio = high / low;
  const depth = clamp((ratio - 1) / 0.6);
  const base = idle > 30 ? 0 : 0.35;
  return { ratio, tone: prices.map(price => (price > 0 ? base + (1 - base) * depth * (ratio > 1.0001 ? (price - low) / (high - low) : 0) : 0)) };
}
/** 用一句人话说清这次议序：谁最响、谁让了、最贵的时段是哪个。 */
export function minutesOfCouncil(council, nameOf) {
  if (!council.slots.length) return { lead: '这几天没有能上桌的空闲。', lines: [] };
  const loud = [...council.offices].sort((a, b) => council.voices[b.id].value - council.voices[a.id].value)[0];
  const dearest = council.prices.reduce((best, price, j) => (price > (council.prices[best] ?? -1) ? j : best), 0);
  const slot = council.slots[dearest];
  const period = PERIODS.find(item => item.key === slot.period);
  const lines = [];
  if (loud) {
    // 说得响的原因按实际的数归因：看重、眼下的亏欠、攒下的旧账，哪一样真的高过别司才说哪一样
    const voice = council.voices[loud.id]; const others = council.offices.filter(row => row.id !== loud.id).map(row => council.voices[row.id]);
    const tops = key => others.every(other => voice[key] > other[key] + 1e-6);
    const reason = !others.length ? '只有它开了口' : tops('base') ? '你把它看得最重' : tops('deficit') ? '眼下它亏欠得最多' : tops('integral') ? '它的旧账攒得最久' : '看重和亏欠加起来，它最高';
    lines.push(`${nameOf(loud.id)}这周说话最响：${reason}，议得 ${minutesText(loud.minutes)}。`);
  }
  const contest = scarcity(council);
  if (contest.ratio >= 1.15) lines.push(`最抢手的是${weekdayOf(slot.day)}${period.name}，时价是最冷清时段的 ${contest.ratio.toFixed(1)} 倍。`);
  if (council.idle >= 30) lines.push(`${contest.ratio < 1.15 ? '这周时间宽裕，哪一段都不用抢；' : ''}各司要的都给足了，还多出 ${minutesText(council.idle)}，归你自己。`);
  return { lead: `上桌 ${minutesText(council.table)}，留白 ${minutesText(council.open - council.table)}谁也没动。`, lines };
}
export const weekdayOf = ms => `周${'日一二三四五六'[new Date(ms + 8 * HOUR).getUTCDay()]}`;
export const blockTime = (block, now = null) => `${now !== null && dayStart(block.start) === dayStart(now) ? '今天' : now !== null && dayStart(block.start) === dayStart(now) + DAY ? '明天' : weekdayOf(block.start)} ${beijingClock(block.start)}–${beijingClock(block.end)}`;
export const periodAt = ms => PERIODS.find(item => beijingHour(ms) >= item.from && beijingHour(ms) < item.to) || null;
export const councilWeek = now => weekStartOf(now);
