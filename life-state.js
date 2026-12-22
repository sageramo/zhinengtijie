/**
 * 六司 · 状态估计（v4）。
 *
 * 每一司回答同一个问题：「这一摊现在照看得怎么样？」给出 0–1 的从容度、依据和把握。
 * 没有记录就是“未知”（score = null），绝不当作 0 或满分——这和司序对待时间的老规矩一致。
 *
 * 精神曲线用的是睡眠研究里的双过程模型（Borbély, 1982）：睡眠压力 S 醒着时上升、睡着时消退；
 * 昼夜节律 C 按钟点起伏；两者之差就是清醒程度。用户随手报的「精神 4 分」作为观测，用标量卡尔曼滤波
 * 修正个人偏差。它是用来排事的粗略估计，不是医学判断，界面上也这样写。
 */
import { DAY, HOUR, MINUTE, OFFICES, beijingDay, beijingHour, clamp, dayStart, minutesText, moneyText, recordsOf, settingsOf, weekStartOf } from './life-core.js';
import { isPersonal, isRoughPersonalBounds } from './time-state.js';

const TAU_RISE = 18.2; // 小时，清醒时睡眠压力上升的时间常数
const TAU_FALL = 4.2; // 小时，睡着时消退的时间常数

// ---- 睡眠 --------------------------------------------------------------------------------
/** 按“醒来的那天”归夜。同一天的几段（含午睡）相加。 */
export function nights(life, now, count = 14) {
  const today = dayStart(now);
  const byDay = new Map();
  for (const record of recordsOf(life, 'sleep')) {
    const day = dayStart(record.at);
    if (day > today || day <= today - count * DAY) continue;
    const held = byDay.get(day) || { day, minutes: 0, wake: null };
    held.minutes += record.data.minutes;
    if (record.data.to && record.data.minutes >= 180) held.wake = record.data.to;
    byDay.set(day, held);
  }
  return [...byDay.values()].sort((a, b) => a.day - b.day);
}

/** 睡眠债：每晚的欠账按 0.75 衰减累加，旧账会被时间冲淡；没记的夜晚不猜，只把旧账衰减一天。 */
export function sleepDebt(list, need, now) {
  if (!list.length) return null;
  let debt = 0;
  const known = new Map(list.map(night => [night.day, night.minutes]));
  for (let day = list[0].day; day <= dayStart(now); day += DAY) {
    debt *= 0.75;
    if (known.has(day)) debt = Math.max(0, debt + need - known.get(day));
  }
  return Math.round(debt);
}

/** 今天的精神曲线：每 15 分钟一个点，mean 为估计，band 为一个标准差。 */
export function energyCurve(life, now, { wakeClock = null } = {}) {
  const settings = settingsOf(life);
  const list = nights(life, now, 7);
  const today = dayStart(now);
  const last = list.find(night => night.day === today) || null;
  const wakes = list.filter(night => night.wake).map(night => beijingHour(night.wake));
  const typical = wakes.length ? wakes.reduce((a, b) => a + b, 0) / wakes.length : wakeClock ?? 8;
  const wake = last?.wake ? beijingHour(last.wake) : typical;
  const slept = last ? last.minutes : settings.sleepNeed;
  // 睡眠压力：从稳态出发，把已知的几夜走一遍，得到今早醒来时还剩多少
  const awake = 24 - settings.sleepNeed / 60;
  const rise = (s, hours) => 1 - (1 - s) * Math.exp(-hours / TAU_RISE);
  const fall = (s, hours) => s * Math.exp(-hours / TAU_FALL);
  let pressure = 0.2;
  for (let i = 0; i < 30; i += 1) pressure = fall(rise(pressure, awake), settings.sleepNeed / 60);
  const rested = pressure;
  for (const night of list.filter(item => item.day < today)) pressure = fall(rise(pressure, 24 - night.minutes / 60), night.minutes / 60);
  pressure = fall(rise(list.length ? pressure : rested, 24 - slept / 60), slept / 60);
  // 昼夜节律：一个日周期加一个半日谐波。参数按形状标定：与睡眠压力相加后，醒后约 2 小时最清醒，约 7 小时是午后低谷，约 11 小时有一次傍晚回升
  const circadian = hour => 0.24 * Math.cos((2 * Math.PI * (hour - (wake + 9))) / 24) + 0.12 * Math.cos((4 * Math.PI * (hour - (wake + 1))) / 24);
  const inertia = since => (since < 0 ? 0 : -0.18 * Math.exp(-since / 0.6)); // 刚醒的迷糊
  const raw = hour => { const since = hour - wake; return since < 0 ? 0.05 : clamp(1.02 - 1.0 * rise(pressure, since) + circadian(hour) + inertia(since)); };
  // 观测修正：近 7 天报过的精神分，与模型在那个钟点的预测之差，逐条做标量卡尔曼更新
  let bias = 0; let variance = 0.03; let observations = 0;
  for (const record of recordsOf(life, 'energy')) {
    const age = (now - record.at) / DAY;
    if (age < 0 || age > 7) continue;
    const measured = (record.data.score - 1) / 4;
    const noise = 0.04 * (1 + age); // 越旧的观测越不可信
    const gain = variance / (variance + noise);
    bias += gain * (measured - raw(beijingHour(record.at)) - bias);
    variance *= 1 - gain;
    observations += 1;
  }
  const points = Array.from({ length: 97 }, (_, i) => { const hour = i / 4; const value = raw(hour); return { hour, mean: hour < wake ? 0.05 : clamp(value + bias, 0.04, 1) }; });
  const band = Math.sqrt(variance + (last ? 0 : 0.02) + (list.length ? 0 : 0.015));
  const at = hour => points[Math.round(clamp(hour, 0, 24) * 4)].mean;
  const wakingPoints = points.filter(point => point.hour >= wake + 0.5 && point.hour <= 23);
  const peak = wakingPoints.reduce((best, point) => (point.mean > best.mean ? point : best), wakingPoints[0] || points[40]);
  const afternoon = points.filter(point => point.hour >= 12 && point.hour <= 17 && point.hour > wake + 1);
  const dip = afternoon.length ? afternoon.reduce((low, point) => (point.mean < low.mean ? point : low), afternoon[0]) : null;
  return { points, band, wake, at, peak, dip, observations, measured: Boolean(last), basis: last ? '按昨夜的睡眠估计' : list.length ? '昨夜没记，按近几天估计' : '还没有睡眠记录，按默认作息估计' };
}
export const slotEnergy = (curve, from, to) => { const list = curve.points.filter(point => point.hour >= from && point.hour <= to); return list.reduce((sum, point) => sum + point.mean, 0) / Math.max(1, list.length); };

// ---- 六司各自的估计 -------------------------------------------------------------------------
const known = (score, rest) => ({ score: clamp(score), known: true, ...rest });
const unknown = rest => ({ score: null, known: false, ...rest });

function shen(life, settings, now) {
  const list = nights(life, now);
  const debt = sleepDebt(list, settings.sleepNeed, now);
  const recent = list.filter(night => night.day > dayStart(now) - 7 * DAY);
  const average = recent.length ? Math.round(recent.reduce((sum, night) => sum + night.minutes, 0) / recent.length) : null;
  const moves = recordsOf(life, 'move').filter(record => record.at > now - 7 * DAY && record.at <= now);
  const moved = moves.reduce((sum, record) => sum + (record.data.minutes || 0), 0);
  const hasMove = recordsOf(life, 'move').some(record => record.at > now - 30 * DAY);
  const facts = [];
  if (average !== null) facts.push({ label: `近 ${recent.length} 夜平均`, value: minutesText(average) });
  if (debt !== null) facts.push({ label: '睡眠欠账', value: debt < 20 ? '还清了' : minutesText(debt) });
  if (hasMove) facts.push({ label: '近 7 天活动', value: `${moved} / ${settings.moveTarget} 分钟` });
  if (debt === null && !hasMove) return unknown({ headline: '还没记过睡眠和运动', facts, ask: '昨晚几点睡、今早几点起？', confidence: 0, debt, moved });
  const sleepScore = debt === null ? null : 1 - debt / (settings.sleepNeed * 0.8);
  const moveScore = hasMove && settings.moveTarget ? moved / settings.moveTarget : null;
  const score = sleepScore === null ? moveScore : moveScore === null ? sleepScore : clamp(sleepScore) * 0.65 + clamp(moveScore) * 0.35;
  const headline = debt !== null && debt >= 90 ? `欠了 ${minutesText(debt)}的觉` : debt !== null && debt >= 20 ? '睡得略少，今晚补一点就好' : moveScore !== null && moveScore < 0.5 ? '睡得不错，动得少了些' : '身子骨稳当';
  return known(score, { headline, facts, confidence: clamp(recent.length / 5), debt, moved });
}

function xin(life, settings, now, logs) {
  const moods = recordsOf(life, 'mood').filter(record => record.at <= now && record.at > now - 14 * DAY);
  const rest = logs.filter(log => log.kind === 'leisure' && dayStart(log.date) >= weekStartOf(now)).reduce((sum, log) => sum + log.minutes, 0);
  const facts = [];
  if (moods.length) facts.push({ label: `近 ${moods.length} 次心情`, value: moods.slice(-7).map(record => record.data.score).join(' · ') });
  if (rest) facts.push({ label: '本周留白休歇', value: minutesText(rest) });
  if (!moods.length) return unknown({ headline: '还不知道你这几天心情如何', facts, ask: '现在心情几分？', confidence: 0, rest });
  // 指数加权，半衰期三天：昨天的低落比上周的开心更要紧
  let weight = 0; let sum = 0;
  for (const record of moods) { const w = 2 ** (-(now - record.at) / (3 * DAY)); weight += w; sum += w * record.data.score; }
  const level = sum / weight;
  const lows = moods.slice(-3).filter(record => record.data.score <= 2).length;
  const headline = lows >= 3 ? '连着几次都低落，先别给自己加事' : level >= 3.8 ? '这几天心里敞亮' : level >= 2.8 ? '平平稳稳' : '有些沉，留点空给自己';
  return known((level - 1) / 4, { headline, facts, confidence: clamp(weight / 2), rest, low: lows >= 3 });
}

/** 亲疏：上次来往之后按“希望多久见一次”指数冷却，正好到期时是 0.5。 */
export function kinship(life, now) {
  const contacts = recordsOf(life, 'contact');
  return recordsOf(life, 'person').map(person => {
    const times = contacts.filter(contact => contact.data.person === person.data.name && contact.at <= now).map(contact => contact.at);
    if (person.data.lastSeen) times.push(Math.min(now, dayStart(person.data.lastSeen) + 12 * HOUR));
    const last = times.length ? Math.max(...times) : null;
    const days = last === null ? null : Math.max(0, Math.floor((dayStart(now) - dayStart(last)) / DAY));
    const warmth = days === null ? null : 2 ** (-days / person.data.cadence);
    let birthdayIn = null;
    if (person.data.birthday) {
      const year = Number(beijingDay(now).slice(0, 4));
      const [thisYear, nextYear] = [year, year + 1].map(y => Date.parse(`${y}-${person.data.birthday}T00:00:00+08:00`));
      const next = thisYear >= dayStart(now) ? thisYear : nextYear;
      if (Number.isFinite(next)) birthdayIn = Math.round((next - dayStart(now)) / DAY);
    }
    return { id: person.id, ...person.data, last, days, warmth, overdue: days !== null && days >= person.data.cadence, birthdayIn };
  }).sort((a, b) => (a.warmth ?? 0.5) - (b.warmth ?? 0.5));
}
function qin(life, now) {
  const people = kinship(life, now);
  const rated = people.filter(person => person.warmth !== null);
  const soon = people.filter(person => person.birthdayIn !== null && person.birthdayIn <= 14).sort((a, b) => a.birthdayIn - b.birthdayIn);
  const overdue = people.filter(person => person.overdue);
  const facts = people.slice(0, 4).map(person => ({ label: person.name, value: person.days === null ? '还没记过' : person.days === 0 ? '今天' : `${person.days} 天前` }));
  if (!rated.length) return unknown({ headline: people.length ? '记一次来往，就开始替你惦记' : '把想常联系的人写下来', facts, ask: '最近想联系谁？', confidence: 0, people, overdue, soon });
  const birthday = soon[0] ? `${soon[0].name}${soon[0].birthdayIn ? ` ${soon[0].birthdayIn} 天后` : '今天'}生日` : '';
  const headline = birthday || (overdue.length ? `${overdue[0].name}有 ${overdue[0].days} 天没联系了` : '该惦记的都惦记着');
  return known(rated.reduce((sum, person) => sum + person.warmth, 0) / rated.length, { headline, facts, confidence: clamp(rated.length / Math.max(1, people.length)), people, overdue, soon });
}

export function ledger(life, now) {
  const settings = settingsOf(life);
  const day = beijingDay(now);
  const month = day.slice(0, 7);
  const total = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  const date = Number(day.slice(8, 10));
  const inMonth = kind => recordsOf(life, kind).filter(record => beijingDay(record.at).startsWith(month));
  const expenses = inMonth('expense');
  const spent = expenses.reduce((sum, record) => sum + record.data.amount, 0);
  const income = inMonth('income').reduce((sum, record) => sum + record.data.amount, 0);
  const today = expenses.filter(record => beijingDay(record.at) === day).reduce((sum, record) => sum + record.data.amount, 0);
  const bills = recordsOf(life, 'bill').map(bill => ({ id: bill.id, ...bill.data, due: Math.min(bill.data.day, total) }));
  // 固定开支：名字已经出现在本月流水里的算付过了，其余从余额里先扣出来
  const pending = bills.filter(bill => bill.due >= date && !expenses.some(record => record.data.note.includes(bill.name)));
  const reserved = pending.reduce((sum, bill) => sum + bill.amount, 0);
  const categories = Object.entries(expenses.reduce((map, record) => { map[record.data.category] = (map[record.data.category] || 0) + record.data.amount; return map; }, {})).sort((a, b) => b[1] - a[1]);
  const left = settings.monthBudget === null ? null : settings.monthBudget - spent - reserved;
  const daysLeft = total - date + 1;
  // 今天还能花多少：把“今天之前剩下的钱”平均到剩余天数，再减去今天已花的
  const perDay = left === null ? null : (left + today) / daysLeft;
  const allowance = perDay === null ? null : perDay - today;
  const pace = settings.monthBudget === null ? null : spent / (settings.monthBudget * (date / total));
  return { month, spent, income, today, bills, pending, reserved, categories, budget: settings.monthBudget, left, daysLeft, perDay, allowance, pace, count: expenses.length };
}
function cai(life, now) {
  const book = ledger(life, now);
  const facts = [{ label: '本月已花', value: moneyText(book.spent) }];
  if (book.budget !== null) facts.push({ label: '本月还剩', value: moneyText(book.left) }, { label: '平均每天可用', value: moneyText(Math.max(0, book.perDay)) });
  if (book.pending.length) facts.push({ label: '待付固定开支', value: moneyText(book.reserved) });
  if (book.budget === null) return unknown({ headline: book.count ? `本月记了 ${moneyText(book.spent)}` : '还没记过账', facts, ask: '一个月打算花多少？', confidence: 0, book });
  const even = book.left / (book.budget * (book.daysLeft / (book.daysLeft + Number(beijingDay(now).slice(8, 10)) - 1)));
  const headline = book.left < 0 ? `这个月超了 ${moneyText(-book.left)}` : book.allowance < 0 ? `今天花多了，明天起每天 ${moneyText(Math.max(0, book.left / Math.max(1, book.daysLeft - 1)))}` : `今天还可以花 ${moneyText(Math.floor(book.allowance))}`;
  return known(even, { headline, facts, confidence: clamp(book.count / 8), book });
}

function xue(snapshot, freeMinutes, focusMinutes, now) {
  const active = (snapshot?.tasks || []).filter(task => task.status === 'active');
  const due = active.filter(task => { const at = Date.parse(task.deadline_at || ''); return Number.isFinite(at) && at > now && at <= now + 7 * DAY && !isRoughPersonalBounds(task); });
  const late = active.filter(task => { const at = Date.parse(task.deadline_at || ''); return Number.isFinite(at) && at <= now && !(isPersonal(task) && isRoughPersonalBounds(task)); });
  const need = due.reduce((sum, task) => sum + (task.estimate_minutes || 0), 0);
  const blank = due.filter(task => !task.estimate_minutes);
  const next = [...due].sort((a, b) => Date.parse(a.deadline_at) - Date.parse(b.deadline_at))[0] || null;
  const facts = [{ label: '七天内截止', value: `${due.length} 件` }];
  if (need) facts.push({ label: '还需工时', value: minutesText(need) });
  if (focusMinutes) facts.push({ label: '本周砚耕', value: minutesText(focusMinutes) });
  if (blank.length) facts.push({ label: '没填用时', value: `${blank.length} 件` });
  const base = { facts, due, late, need, blank, next, focus: focusMinutes };
  if (!active.length && !focusMinutes) return unknown({ ...base, headline: '手头没有记下的课业', ask: '最近有什么要交的？', confidence: 0 });
  if (late.length) return known(Math.max(0.05, 0.45 - 0.12 * late.length), { ...base, headline: `${late.length} 件已过截止`, confidence: 1 });
  const load = freeMinutes ? need / freeMinutes : null;
  const headline = !due.length ? '近七天没有截止' : load !== null && load > 0.8 ? '七天内的活几乎占满空闲' : next ? `最近截止：${next.title}` : '';
  return known(1 - (load ?? due.length * 0.12) - 0.06 * blank.length, { ...base, headline, load, confidence: due.length ? 1 - blank.length / due.length : 0.7 });
}

function zhi(life, settings, xieyi, now) {
  const goals = (xieyi?.goals || []).filter(goal => !goal.done);
  const reads = recordsOf(life, 'read').filter(record => record.data.verdict === 'read');
  const week = weekStartOf(now);
  const linked = (xieyi?.logs || []).filter(log => log.kind === 'study' && goals.some(goal => related(goal.title, log.title)));
  const minutes = linked.filter(log => dayStart(log.date) >= week).reduce((sum, log) => sum + log.minutes, 0) + reads.filter(record => record.at >= week).reduce((sum, record) => sum + (record.data.minutes || 25), 0);
  const last = Math.max(-Infinity, ...linked.map(log => dayStart(log.date)), ...reads.map(record => dayStart(record.at)));
  const days = Number.isFinite(last) ? Math.max(0, Math.round((dayStart(now) - last) / DAY)) : null;
  const facts = [];
  if (goals.length) facts.push({ label: '在走的志向', value: `${goals.length} 个` });
  if (reads.length) facts.push({ label: '读过', value: `${reads.length} 篇` });
  facts.push({ label: '本周投入', value: `${minutes} / ${settings.aspireTarget} 分钟` });
  if (!goals.length && !reads.length) return unknown({ headline: '写下一个想走到的地方', facts, ask: '这学期最想做成什么？', confidence: 0, goals, minutes });
  const freshness = days === null ? 0.35 : 2 ** (-days / 5);
  const progress = settings.aspireTarget ? minutes / settings.aspireTarget : 1;
  const headline = days === null ? '志向立了，还没动身' : days >= 6 ? `有 ${days} 天没往前走了` : minutes >= settings.aspireTarget ? '这周走得扎实' : '在路上';
  return known(0.5 * freshness + 0.5 * clamp(progress), { headline, facts, confidence: 0.8, goals, minutes, days });
}
/** 两段标题说的是不是一件事：连着两个字相同即可（中文没有空格可分词）。 */
export function related(a, b) {
  const clean = value => String(value || '').toLowerCase().replace(/[\s，。、；：！？,.!?()（）「」【】\-]+/g, '');
  const [x, y] = [clean(a), clean(b)];
  if (!x || !y) return false;
  for (let i = 0; i < x.length - 1; i += 1) if (y.includes(x.slice(i, i + 2))) return true;
  return false;
}

/** 六司此刻的样子。所有输入都可以缺，缺了就如实说未知。 */
export function estimateLife({ life, snapshot = null, xieyi = null, freeMinutes = null, now = Date.now() }) {
  const settings = settingsOf(life);
  const logs = xieyi?.logs || [];
  const week = weekStartOf(now);
  const focus = logs.filter(log => log.kind === 'study' && dayStart(log.date) >= week).reduce((sum, log) => sum + log.minutes, 0);
  const states = { xue: xue(snapshot, freeMinutes, focus, now), shen: shen(life, settings, now), xin: xin(life, settings, now, logs), qin: qin(life, now), cai: cai(life, now), zhi: zhi(life, settings, xieyi, now) };
  return OFFICES.map(office => ({ ...office, ...states[office.id] }));
}

// ---- 习惯 --------------------------------------------------------------------------------
/** 习惯强度：每天指数平滑，做到了往 1 靠，没做到按期望频率缓慢回落；断一天不会归零。 */
export function habits(life, now) {
  const checks = recordsOf(life, 'habit');
  const today = dayStart(now);
  return recordsOf(life, 'routine').map(routine => {
    const days = new Set(checks.filter(check => check.data.routine === routine.id).map(check => dayStart(check.at)));
    const target = routine.data.perWeek / 7;
    const first = days.size ? Math.min(...days) : today;
    let strength = 0;
    for (let day = Math.max(first, today - 90 * DAY); day <= today; day += DAY) {
      if (days.has(day)) strength += (1 - strength) * (0.09 / Math.max(target, 0.2));
      else if (day < today) strength *= 1 - 0.06 * target;
      strength = clamp(strength);
    }
    const week = weekStartOf(now);
    const thisWeek = [...days].filter(day => day >= week).length;
    const recent = Array.from({ length: 14 }, (_, i) => days.has(today - (13 - i) * DAY));
    return { id: routine.id, ...routine.data, strength, done: days.has(today), thisWeek, recent };
  });
}
export const TIMES = { MINUTE, HOUR, DAY };
