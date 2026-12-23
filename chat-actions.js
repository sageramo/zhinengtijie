/**
 * 研墨里一句话就能做的事（不必去诸事、起居里找）：
 * - 起步卡："帮我开个头：交实验报告"（另起一行可贴材料原文）
 * - 常用专注时段："我工作日晚上7点到9点最专注" / "周末上午9到11点效率最高"
 * - 任务标记："实验报告需要专注" / "报名表碎片时间做就行"
 * - 点名完成与估时："实验报告做完了" / "报名表要20分钟"
 * Pure parsing and markup; agent.js runs the action and writes the list.
 */
import { parseCountdown } from './days.js';
const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const DAY = 86400000;
const CN = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 十一: 11, 十二: 12 };
const num = text => (/^\d+$/.test(text) ? Number(text) : CN[text] ?? NaN);
const pad = value => String(value).padStart(2, '0');

/**
 * The active task a sentence names: a title inside it, or a title it is inside (soonest deadline wins),
 * else the one task sharing two characters with it. { task, byName } — byName false means it fell back to
 * the task just talked about.
 */
export function findTask(snapshot, phrase, lastTaskId = null) {
  const active = snapshot.tasks.filter(task => task.status === 'active');
  const clean = String(phrase || '').replace(/[「」“”"'\s，。！？,.!?]/g, '').replace(/^(?:给|帮|把|我的?|那个|这个)/, '');
  const byDeadline = list => list.slice().sort((a, b) => Date.parse(a.deadline_at || '9999') - Date.parse(b.deadline_at || '9999'));
  if (clean.length >= 2) {
    const hits = active.filter(task => { const title = task.title.replace(/\s/g, ''); return clean.includes(title) || title.includes(clean); });
    if (hits.length) return { task: byDeadline(hits)[0], byName: true };
    const loose = active.filter(task => [...new Set(clean)].filter(c => task.title.includes(c)).length >= 2);
    if (loose.length === 1) return { task: loose[0], byName: true };
  }
  const last = active.find(task => task.id === lastTaskId);
  return { task: last || null, byName: false };
}
// Reminders, notices and questions are never sentence actions.
const NOT_ACTION = /^(?:提醒我|帮我记|记得|别忘了|待办)|【|通知|各位同学|[？?]$|吗$/;

const STARTER = /^(?:请|帮我|给我|替我)?(?:给)?(?:(.{1,30}?)(?:的)?)?(?:开个头|起个头|开头|五分钟起步|起步卡|起步|怎么开始|从哪(?:里|儿)?(?:开始|下手)|不知道(?:怎么|从哪)(?:开始|下手))(?:吧|呢|吗)?[：:，,]?\s*(.*)$/s;
/** "帮我开个头：交实验报告\n<材料>" → { kind: 'starter', phrase, material } */
export function parseStarter(text) {
  const raw = String(text || '').trim();
  const [first, ...rest] = raw.split('\n');
  const line = first.replace(/[。！!？?]+$/, '');
  if (line.length > 40 || /^(?:提醒我|帮我记|记得|别忘了|待办)|【|通知/.test(line)) return null;
  const match = line.match(STARTER);
  if (!match) return null;
  const phrase = [match[1], match[2]].filter(Boolean).join(' ').replace(/^(?:给|帮)?/, '').replace(/^(?:五分钟|5\s*分钟)$/, '').trim();
  const material = rest.join('\n').replace(/^(?:材料|要求|原文)[：:]\s*/, '').trim();
  return { kind: 'starter', phrase, material: material.slice(0, 6000) };
}

const HOUR = String.raw`(\d{1,2}|[一二两三四五六七八九十]{1,3})(?:点|:00)?(半)?`;
// 常 alone, but not inside 非常 / 异常 / 正常 / 日常 / 平常 / 反常 / 通常 (通常 is listed on its own).
const RECURRING = /(平时|每天|工作日|周一到周五|周末|一般|通常|往往|每周|常常|经常|习惯|总是|(?<![非异正日平反通])常)/;
const FOCUS_WORD = /(最专注|专注|效率最高|效率高|最清醒|脑子最好使|状态最好|最能静下心)/;
// Without an explicit X点到Y点, a part of the day stands for a default span (adjustable on 起居).
const PERIODS = [
  [/全天|整天|一整天/, '全天', '09:00', '22:00'],
  [/早上|上午|清早|早晨/, '上午', '08:00', '12:00'],
  [/下午/, '下午', '14:00', '18:00'],
  [/晚上|傍晚|夜里|晚间/, '晚上', '19:00', '22:00'],
];
/** Which days a sentence speaks of: { weekday, weekend } (neither named → null). */
function focusDays(line) {
  if (/每天|每周/.test(line)) return { weekday: true, weekend: true };
  if (/周末/.test(line) && !/工作日|平时/.test(line)) return { weekday: false, weekend: true };
  if (/工作日|平时|周一到周五/.test(line)) return { weekday: true, weekend: false };
  return null;
}
/**
 * "我工作日晚上7点到9点最专注" → { kind: 'focus-window', weekday?: {start,end}, weekend?: {...} }.
 * Without a clock range a part of the day maps to its default span ({ guessed: '下午 14:00–18:00' }).
 * Nothing to go on → { missing: true, days }, so the follow-up can be read against it.
 * afterAsk: the {weekday, weekend} of a focus question just asked; the reply then needs no 平时/经常 word and
 * may leave the days out ("常在下午专注" after "我需要在周末的全天专注" is about the weekend).
 */
export function parseFocusWindow(text, { afterAsk = null } = {}) {
  const line = String(text || '').trim();
  if (/累|困|休息|歇/.test(line) || !FOCUS_WORD.test(line)) return null;
  if (!RECURRING.test(line) && !afterAsk) return null;
  const said = focusDays(line);
  const days = said || afterAsk || { weekday: true, weekend: false };
  // byContext: only the question just asked makes this a focus answer; agent.js still lets a task name win.
  const byContext = !RECURRING.test(line);
  const out = span => ({ kind: 'focus-window', weekday: days.weekday ? span : null, weekend: days.weekend ? span : null, ...(byContext ? { byContext } : {}) });
  const missing = { kind: 'focus-window', missing: true, days, ...(byContext ? { byContext } : {}) };
  const range = line.match(new RegExp(`${HOUR}\\s*(?:到|至|-|—|~)\\s*${HOUR}`));
  if (!range) {
    const hits = PERIODS.filter(([pattern]) => pattern.test(line));
    if (!hits.length) return missing;
    const all = hits.find(([, name]) => name === '全天');
    const chosen = all ? [all] : hits;
    const start = chosen.map(item => item[2]).sort()[0];
    const end = chosen.map(item => item[3]).sort().at(-1);
    return { ...out({ start, end }), guessed: `${chosen.map(item => item[1]).join('、')} ${start}–${end}` };
  }
  const period = (line.match(/上午|早上|下午|晚上|傍晚/) || [''])[0];
  const toHour = (h, half) => { let hour = num(h); if (Number.isNaN(hour)) return null; if (/下午|晚上|傍晚/.test(period) && hour < 12) hour += 12; else if (!period && hour <= 6) hour += 12; return `${pad(hour)}:${half ? '30' : '00'}`; };
  const start = toHour(range[1], range[2]);
  let end = toHour(range[3], range[4]);
  if (!start || !end) return missing;
  if (end <= start && Number(end.slice(0, 2)) < 12) end = `${pad(Number(end.slice(0, 2)) + 12)}:${end.slice(3)}`;
  if (end <= start) return missing;
  return out({ start, end });
}

/** "实验报告需要专注" / "报名表碎片时间做就行" → { kind: 'mark', phrase, mark } */
export function parseMark(text) {
  const line = String(text || '').trim().replace(/[。！!]+$/, '');
  if (NOT_ACTION.test(line)) return null;
  const focus = line.match(/^(.{2,30}?)(?:需要|得|要)(?:专注|专心|整块时间|静下心)(?:做|写|来做)?(?:吧|才行)?$/);
  if (focus) return { kind: 'mark', phrase: focus[1], mark: 'focus' };
  const fragment = line.match(/^(.{2,30}?)(?:适合)?(?:用)?(?:碎片(?:时间)?|零碎时间)(?:做|弄|写)?(?:就行|就好|即可|就可以)?$/);
  if (fragment) return { kind: 'mark', phrase: fragment[1], mark: 'fragment' };
  return null;
}

const DURATION = String.raw`(半\s*(?:个\s*)?小时|(?:\d+(?:\.\d+)?|[半一二两三四五六七八九十]+)\s*(?:个)?\s*(小时|钟头|分钟|min|h)(半)?)`;
/** "实验报告做完了" / "报名表要20分钟" → named complete / estimate (agenda.js handles the unnamed "做完了"). */
export function parseNamedUpdate(text) {
  const line = String(text || '').trim().replace(/[。！!]+$/, '');
  if (NOT_ACTION.test(line) || /[，,]/.test(line)) return null;
  const done = line.match(/^(?:我)?(?:把)?(.{2,30}?)(?:已经|刚刚)?(?:做完了|完成了|搞定了|交了|交上去了|写完了)$/);
  if (done && !/^(?:我|刚刚|已经|都)$/.test(done[1])) return { kind: 'complete', phrase: done[1] };
  const est = line.match(new RegExp(`^(.{2,30}?)(?:大概|大约|预计|要|需要|得)\\s*(\\d+(?:\\.\\d+)?|[半一二两三四五六七八九十]+)\\s*(?:个)?\\s*(小时|钟头|分钟|min|h)(半)?(?:左右|吧)?$`, 'i'));
  if (est) {
    const n = num(est[2]) || (est[2] === '半' ? 0.5 : Number(est[2]));
    const minutes = Math.round((/小时|钟头|h/i.test(est[3]) ? n * 60 : n) + (est[4] ? 30 : 0));
    if (minutes > 0 && minutes <= 20160) return { kind: 'estimate', phrase: est[1], minutes };
  }
  return null;
}

const ROUGH_WD = '一二三四五六日天';
const SLOT_TOKEN_MAP = [
  [/^(?:今早|明早|早上|早晨|清晨|上午|早间|晨)$/, 'chen'],
  [/^(?:中午|正午|午间|午饭后|午)$/, 'wu'],
  [/^(?:下午|午后|晡)$/, 'bu'],
  [/^(?:今晚|明晚|晚上|晚间|夜间|夜里|睡前|傍晚|暮)$/, 'mu'],
];
function resolveRoughDay(dateWord, fallbackYmd, nowMs) {
  const OFFSET = 8 * 3600000;
  const todayStart = Math.floor((nowMs + OFFSET) / DAY) * DAY - OFFSET;
  const ymdAt = ms => new Date(ms + OFFSET).toISOString().slice(0, 10);
  const word = String(dateWord || '').trim();
  if (!word) return fallbackYmd || ymdAt(todayStart);
  if (/^(?:今天|今日|今早|今晚)$/.test(word)) return ymdAt(todayStart);
  if (/^(?:明天|明日|明早|明晚)$/.test(word)) return ymdAt(todayStart + DAY);
  if (/^后天$/.test(word)) return ymdAt(todayStart + 2 * DAY);
  const wdMatch = word.match(/^(本|这|下)?(?:周|星期|礼拜)([一二三四五六日天])$/);
  if (wdMatch) {
    const todayIdx = (new Date(todayStart + OFFSET).getUTCDay() + 6) % 7;
    const mondayStart = todayStart - todayIdx * DAY;
    let targetIdx = ROUGH_WD.indexOf(wdMatch[2]);
    if (targetIdx === 7) targetIdx = 6;
    const nextWeek = wdMatch[1] === '下' || (!wdMatch[1] && targetIdx < todayIdx);
    return ymdAt(mondayStart + (nextWeek ? 7 : 0) * DAY + targetIdx * DAY);
  }
  return fallbackYmd || ymdAt(todayStart);
}
function matchSlotKey(token) {
  for (const [re, key] of SLOT_TOKEN_MAP) if (re.test(token)) return key;
  return null;
}
function extractOptionalMinutes(seg) {
  const durRe = /(?:（|\()?\s*(?:大概|大约|预计|用时|约)?\s*(?:半\s*(?:个\s*)?小时|(\d+(?:\.\d+)?|[半一二两三四五六七八九十]+)\s*(?:个)?\s*(小时|钟头|分钟|min|h)(半)?)\s*(?:左右)?(?:）|\))?/i;
  const m = seg.match(durRe);
  if (!m) return { clean: seg, minutes: null };
  let minutes = null;
  if (!m[1] && !m[2]) {
    minutes = 30;
  } else {
    const rawNum = m[1] === '半' ? 0.5 : num(m[1]);
    const val = Number.isNaN(rawNum) ? Number(m[1]) : rawNum;
    const computed = Math.round((/小时|钟头|h/i.test(m[2]) ? val * 60 : val) + (m[3] ? 30 : 0));
    if (Number.isFinite(computed) && computed >= 1 && computed <= 720) minutes = computed;
  }
  const clean = (seg.slice(0, m.index) + ' ' + seg.slice(m.index + m[0].length)).trim();
  return { clean, minutes };
}

/**
 * Parse natural-language rough daily scheduling in 研墨 into slotted 手札卷 items:
 * e.g. "请帮我在待办中安排明天上午学英语，下午写实验报告45分钟，晚上跑步".
 */
export function parseRoughSchedule(text, nowMs = Date.now()) {
  const raw = String(text || '').trim();
  if (!raw || raw.includes('\n') || /[【]|通知|各位同学/.test(raw)) return null;
  if (/[？?]\s*$|吗\s*$|呢\s*$/.test(raw)) return null;
  if (/(?:还有.*(?:空|时间|留白)|有没有空|有空(?:吗|没)|够不够|排得开|排不开|试算)/.test(raw)) return null;
  if (/(?:最专注|效率最高|最清醒|脑子最好使|状态最好|最能静下心)/.test(raw)) return null;
  if (/\d{1,2}[:：]\d{2}|(?:\d{1,2}|[一二两三四五六七八九十]{1,2})点(?:半|\d{1,2}分)?/.test(raw)) return null;
  if (/(?:截止|提交|交(?=.{0,10}(?:作业|报告|材料|表|论文|PPT|ppt))|报名|考试|答辩|面试|讲座|开会|集合|路演|约会|聚餐|火锅|电影)/.test(raw)) return null;

  const explicitRoughIntent = /(?:(?:在|进|放进?|加到|写进?)\s*(?:待办|待办卷|手札|手札卷|四时|手账|日笺|日课)(?:里|中|上|内)?)|(?:(?:待办|待办卷|手札|手札卷|四时|手账|日笺|日课)(?:里|中|上|内)\s*(?:帮我)?(?:安排|记|加|排|写))/.test(raw);
  const ANCHOR_RE = /(?:(今天|今日|明天|明日|后天|(?:本|这|下)?(?:周|星期|礼拜)[一二三四五六日天])\s*(?:的)?\s*)?(今早|明早|早上|早晨|清晨|上午|早间|中午|正午|午间|午饭后|下午|午后|今晚|明晚|晚上|晚间|夜间|夜里|睡前|傍晚|(?<![电清早])晨|(?<![上下正])午|(?<![日])晡|(?<![朝岁])暮)/g;
  const matches = [...raw.matchAll(ANCHOR_RE)];
  if (!matches.length) return null;
  const singleRough = matches.length === 1 && !/^(?:提醒我|通知|各位)/.test(raw) && raw.length <= 40;
  if (!explicitRoughIntent && matches.length < 2 && !singleRough) return null;

  const OFFSET = 8 * 3600000;
  const todayYmd = new Date(Math.floor((nowMs + OFFSET) / DAY) * DAY).toISOString().slice(0, 10);
  const lead = raw.slice(0, matches[0].index);
  if (!explicitRoughIntent && matches.length === 1 && /^(?:正常|通常|平时|一般)$/.test(lead.trim())) return null;
  const leadDateMatch = lead.match(/(今天|今日|明天|明日|后天|(?:本|这|下)?(?:周|星期|礼拜)[一二三四五六日天])/);
  let activeDay = resolveRoughDay(leadDateMatch?.[1], todayYmd, nowMs);
  const items = [];

  for (let i = 0; i < matches.length; i += 1) {
    const match = matches[i];
    const dateWord = match[1] || (/^(?:明早|明晚)$/.test(match[2]) ? '明天' : /^(?:今早|今晚)$/.test(match[2]) ? '今天' : '');
    if (dateWord) activeDay = resolveRoughDay(dateWord, activeDay, nowMs);
    const slotKey = matchSlotKey(match[2]);
    if (!slotKey) continue;
    const segStart = match.index + match[0].length;
    const segEnd = i + 1 < matches.length ? matches[i + 1].index : raw.length;
    let seg = raw.slice(segStart, segEnd)
      .replace(/^[，,、；;。！!：:\s的]+/, '')
      .replace(/^(?:帮我|给我|替我)?(?:安排|记一下|记下|加上|写下|添加|去做|去|要)?\s*/, '')
      .replace(/[，,、；;。！!\s]+$/, '')
      .replace(/(?:然后|接着|以及|还有|和|并|再)$/, '')
      .replace(/[，,、；;。！!\s]+$/, '');
    const { clean, minutes } = extractOptionalMinutes(seg);
    const title = clean
      .replace(/^[，,、；;：:\s]+/, '')
      .replace(/[，,、；;。！!\s]+$/, '')
      .trim()
      .slice(0, 120);
    if (!title) continue;
    if (!explicitRoughIntent && matches.length === 1 && /^(?:专注|最专注|静下心|效率高|状态好|清醒|休息|状态)$/.test(title)) continue;
    items.push({ date: activeDay, slot: slotKey, title, minutes });
  }

  if (!items.length || (!explicitRoughIntent && items.length < 2 && !singleRough)) return null;
  return { kind: 'rough-schedule', items };
}

// ---- 点墨（.118）：研墨默认模式也要认得「目标」和「待办」，否则它们会被当成没截止的截止之事掉进落笔 ----------
// 有具体日子或钟点（周五、3号、下午三点……）的是落笔，交给后面的抽取；这里只接「不定时」的两类。
const DATED = /(\d{1,2}\s*[点時:：]|\d{1,2}\s*[号日](?!志)|周[一二三四五六日天](?!志)|星期[一二三四五六日天]|礼拜[一二三四五六日天]|今天|明天|后天|今晚|明早|明晚|大后天|上午|中午|下午|晚上|早上|凌晨)/;
const HORIZON_WORDS = [
  [/(?:这|本)(?:个)?学期|学期内|这学期|期末前/, 'term'],
  [/(?:这|本)(?:个)?月|月底前|这个月/, 'month'],
  [/(?:这|本)周|这个星期|周末前/, 'week'],
];
const GOAL_CUE = /目标|立志|志向|争取|力争|计划|打算|(?:(?:想|要)(?:把|将)?|(?:^|[，,\s]|(?:这|本)(?:个)?(?:学期|月|周)|学期内|月底前|期末前|周末前)(?:把|将))[^，。,]{0,24}?(?:过|拿到|拿下|读完|学完|写完|做完|完成|达到|考到|刷完|背完|练完|搞定|上岸)/;

/** 「这学期要把六级过了」「本月目标：读完三篇论文」→ 一条志向（周志 / 月志 / 学期志）。 */
export function parseGoalIntent(text) {
  const raw = String(text || '').trim();
  if (!raw || raw.length > 80 || /[\n\r]/.test(raw) || DATED.test(raw)) return null;
  const hit = HORIZON_WORDS.find(([pattern]) => pattern.test(raw));
  const goalWord = /目标|立志|志向/.test(raw);
  if (!GOAL_CUE.test(raw) || (!hit && !goalWord)) return null;
  const horizon = hit ? hit[1] : 'term'; // 只说「目标是…」没说多久，按学期志立，可在青云里挪
  const title = raw
    .replace(/^(?:我|我的)?/, '')
    .replace(/(?:这|本)(?:个)?(?:学期|月|周)|学期内|月底前|期末前|周末前|这个星期/g, '')
    .replace(/^[的\s]*(?:目标|志向|立志|立个志|计划|打算)(?:是|为)?[:：，,\s]*/, '')
    .replace(/^(?:要|想|争取|力争|计划|打算)?(?:把|将)?/, '')
    .replace(/[。.!！]+$/, '')
    .replace(/^(.{2,12}?)过了?$/, '过$1')
    .trim();
  if (title.length < 2) return null;
  return { kind: 'goal', horizon, title: title.slice(0, 80) };
}

/** 「记一下：买牙膏」「待办 洗校服」→ 一件不定时的待办（落进当日事的「待定」）。 */
export function parseTodoIntent(text) {
  const raw = String(text || '').trim();
  const m = raw.match(/^(?:帮我)?(?:记一下|记个|记一笔|待办|备忘|todo)[:：，,\s]*(.+)$/i);
  if (!m || DATED.test(m[1]) || m[1].length > 60) return null;
  const items = m[1].split(/[、；;，,]|\s+和\s*/).map(part => part.replace(/[。.!！]+$/, '').trim()).filter(part => part.length >= 2);
  return items.length ? { kind: 'todo', items: items.slice(0, 8) } : null;
}

/** 「我每天下午1点半到2点半容易困」→ 记住每日易倦时段（写入 focusSettings.lowWindows，不当作一次性今日打断）。 */
export function parseLowEnergyWindow(text) {
  const line = String(text || '').trim();
  if (!RECURRING.test(line) || /累|休息|歇/.test(line) === false && !/(易倦|精力偏低|犯困|没精神|脑子昏|效率低)/.test(line)) {
    if (!RECURRING.test(line) || !/(犯困|困|乏|累|易倦|精力(?:偏)?低|没精神|脑子昏|效率(?:偏)?低)/.test(line)) return null;
  }
  const range = line.match(new RegExp(`${HOUR}\\s*(?:到|至|-|—|~)\\s*${HOUR}`));
  if (!range) {
    if (/午后|中午后|饭后|下午刚起/.test(line)) return { kind: 'low-window', span: { start: '13:30', end: '14:30', label: '午后易倦' }, guessed: true };
    return null;
  }
  const period = (line.match(/上午|早上|下午|晚上|傍晚|午后/) || [''])[0];
  const toHour = (h, half) => { let hour = num(h); if (Number.isNaN(hour)) return null; if (/下午|晚上|傍晚|午后/.test(period) && hour < 12) hour += 12; else if (!period && hour <= 6) hour += 12; return `${pad(hour)}:${half ? '30' : '00'}`; };
  const start = toHour(range[1], range[2]);
  let end = toHour(range[3], range[4]);
  if (!start || !end) return null;
  if (end <= start && Number(end.slice(0, 2)) < 12) end = `${pad(Number(end.slice(0, 2)) + 12)}:${end.slice(3)}`;
  if (end <= start) return null;
  return { kind: 'low-window', span: { start, end, label: '常易疲惫时段' } };
}

/** 「我平时23点半睡，早上8点起」 / 「我一般8点半起床」→ 记住作息起居与日常可安排边界。 */
export function parseSleepHabit(text) {
  const line = String(text || '').trim();
  if (!RECURRING.test(line) && !/(?:一般|通常|平时|习惯|作息|每天)/.test(line)) return null;
  if (!/(?:睡|早睡|熬夜|起床|醒|起)/.test(line)) return null;
  if (/明天|今天|今晚|待会/.test(line) && !/(?:平时|每天|一般|通常|习惯)/.test(line)) return null;
  const wakeMatch = line.match(/(?:早上|上午|清晨)?\s*(\d{1,2}|[五六七八九十]{1,2})(?:点|:00)?(半)?\s*(?:左右|前|钟)?\s*(?:起床|醒|起(?=$|[，。,.\s]))/);
  // 「睡觉前背单词」说的是睡前做事，不是几点睡（.145）
  const sleepMatch = line.match(/(?:晚上|夜里|凌晨)?\s*(\d{1,2}|[零一二九十十一十二]{1,3})(?:点|:00)?(半)?\s*(?:左右|前|钟)?\s*(?:睡觉|睡|熄灯|就寝)(?!觉?前|.{0,2}(?:背|看|读|写|做|学|练))/);
  if (!wakeMatch && !sleepMatch) return null;
  const toClock = (m, evening) => {
    if (!m) return null;
    let h = num(m[1]);
    if (Number.isNaN(h) || h > 24) return null;
    // 睡：12 点 / 24 点 / 凌晨一到四点都是过了午夜——一天的作息只到当天 23:59（.145：从前把「12点睡」读成中午）
    if (evening && (h === 12 || h === 24 || h === 0 || h <= 4)) return '23:59';
    if (evening && h >= 7 && h < 12) h += 12;
    return `${pad(Math.min(23, h))}:${m[2] ? '30' : '00'}`;
  };
  const wake = toClock(wakeMatch, false);
  const sleep = toClock(sleepMatch, true);
  return { kind: 'sleep-habit', wake, sleep, text: line.slice(0, 80) };
}

/** First match of all the sentence actions above, in a fixed order. */
export function parseChatAction(text, { afterAsk = null, now = Date.now() } = {}) {
  return parseCountdown(text, now) || parseStarter(text) || parseLowEnergyWindow(text) || parseSleepHabit(text) || parseFocusWindow(text, { afterAsk }) || parseMark(text) || parseNamedUpdate(text) || parseRoughSchedule(text, now)
    || parseGoalIntent(text) || parseTodoIntent(text);
}

// ---- Markup in the 研墨 thread ------------------------------------------------------
/** The 起步卡 as a reply: one first step, the material lines it came from, start and copy. */
export function starterReply(task, card, { degraded = false } = {}) {
  const excerpts = card.material_brief?.excerpts || [];
  const head = card.resting ? '现在正休息' : '先做这一步';
  const draft = [task.title, ...(excerpts.length ? ['', '材料原文', ...excerpts.map(line => `- ${line}`)] : []), '', card.resting ? '休息结束后' : '第一步', card.action].join('\n');
  return `<div class="turn-card starter-card${card.resting ? ' is-resting' : ''}">
    <p class="turn-card-eyebrow">五分钟起步 · 「${escape(task.title)}」</p>
    <p class="starter-step"><strong>${head}</strong><span>${escape(card.action)}</span></p>
    ${excerpts.length ? `<div class="starter-source"><p>从你给的材料里摘出</p><ul>${excerpts.map(line => `<li>${escape(line)}</li>`).join('')}</ul></div>` : ''}
    ${degraded ? '<p class="field-help">当前计算服务还不能读材料，先按任务名给出第一步。</p>' : ''}
    <div class="turn-card-actions"><button type="button" class="primary-button" data-turn-timer>开始 5 分钟</button><button type="button" class="text-button" data-turn-copy>复制草稿</button><textarea class="sr-only" data-turn-draft readonly>${escape(draft)}</textarea></div>
  </div>`;
}
/** "下一步可以说" chips: each sends its sentence as if typed. */
export function nextChips(says) {
  const list = says.filter(Boolean);
  if (!list.length) return '';
  return `<div class="turn-next" role="group" aria-label="下一步可以直接说"><span>下一步可以说</span>${list.map(say => `<button type="button" class="turn-chip" data-say="${escape(say)}">${escape(say)}</button>`).join('')}</div>`;
}

// ---- 试算卡：/api/v3/capacity/plan 与 /api/v3/chat 的 capacity（capacity_plan_v1） ----------------------
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const span = minutes => { const h = Math.floor(minutes / 60); const m = Math.round(minutes % 60); return h && m ? `${h} 小时 ${m} 分` : h ? `${h} 小时` : `${m} 分钟`; };
/**
 * One card for both results: a verdict, where each activity goes (or what it still lacks), what is left,
 * and, when it does not fit, the backend's 2–3 verified trade-offs. id keys the card's "记进日历".
 */
export function planCardMarkup(plan, id = '') {
  if (!plan || typeof plan !== 'object') return '';
  const multi = plan.tool === 'plan_activities';
  const ok = multi ? plan.feasible : plan.available_minutes > 0;
  const scope = plan.scope?.label || '这段时间';
  const verdict = multi ? (ok ? `${scope}排得开` : `${scope}排不开`) : `${scope}还剩 ${span(plan.available_minutes || 0)}`;
  const rows = multi ? (plan.placements || []).map(item => {
    const blocks = (item.blocks || []).map(block => esc(block.label)).join('、');
    const state = item.status === 'placed' ? blocks : item.status === 'partial' ? `${blocks}（还差 ${span(item.shortfall_minutes || 0)}）` : `放不下，还差 ${span(item.shortfall_minutes || 0)}`;
    return `<li class="pc-row is-${esc(item.status)}"><b>${esc(item.title)}</b><span>${state}</span></li>`;
  }).join('') : (plan.free_slots || []).slice(0, 4).map(slot => `<li class="pc-row is-free"><b>空档</b><span>${esc(slot.label)}</span></li>`).join('');
  const left = `<p class="pc-left">排完还剩 <b>${span(plan.leftover_minutes ?? plan.available_minutes ?? 0)}</b> 留白 · 最长连续 ${span(plan.longest_free_minutes || 0)}${plan.reserve_rest_minutes ? ` · 已预留休息 ${span(plan.reserve_rest_minutes)}` : ''}</p>`;
  const trade = !ok && plan.tradeoffs?.length ? `<div class="pc-trades"><p>可以这样取舍：</p><ol>${plan.tradeoffs.map(option => `<li><b>${esc(option.title)}</b><span>${esc(option.consequence || '')}</span></li>`).join('')}</ol></div>` : '';
  const warn = plan.warnings?.length ? `<p class="pc-warn">${plan.warnings.map(esc).join(' ')}</p>` : '';
  const adopt = multi && ok && id ? `<div class="pc-actions"><button type="button" class="primary-button" data-plan-adopt="${esc(id)}">照这样记进日历</button><a href="#/calendar" data-agenda-calendar>看日历</a></div>` : '<p class="inline-links"><a href="#/calendar" data-agenda-calendar>看日历</a></p>';
  return `<section class="plan-card ${ok ? 'is-ok' : 'is-short'}" aria-label="${esc(verdict)}"><header><i aria-hidden="true"></i><strong>${esc(verdict)}</strong></header><ul>${rows}</ul>${left}${trade}${warn}${adopt}</section>`;
}

// ---- 语义草案确认卡：/api/v3/chat 的 proposal（agenda_chat_proposals_v1） -----------------------------
const PROPOSAL_FIELD = { start_at: '开始', end_at: '结束', deadline_at: '截止', earliest_start_at: '最早开始', location: '地点', estimate_minutes: '预计用时', status: '状态', title: '标题' };
function fmtBeijing(iso) {
  if (!iso) return '时间待书';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return String(iso);
  const d = new Date(ms + 8 * 3600000);
  const pad2 = n => String(n).padStart(2, '0');
  return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日 ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}
function fmtFieldVal(field, value) {
  if (value === null || value === undefined || value === '') return '未填';
  if (field === 'status') return value === 'cancelled' ? '取消' : value === 'completed' ? '完成' : '照常';
  if (field === 'estimate_minutes') return span(Number(value));
  if (field.endsWith('_at')) return fmtBeijing(value);
  return String(value);
}
function impactLine(impact) {
  if (!impact || typeof impact !== 'object') return '';
  const parts = [`叠墨 ${impact.conflicts_before ?? 0} → ${impact.conflicts_after ?? 0} 处`];
  if (impact.free_delta_minutes) parts.push(`本周留白 ${impact.free_delta_minutes > 0 ? '+' : '−'}${span(Math.abs(impact.free_delta_minutes))}`);
  return `<p class="pc-left">确定性校验预览：${parts.join(' · ')}</p>`;
}
const PROPOSAL_KINDS = [
  ['temporary', '突发', '外部安排，到点必须到场'],
  ['appointment', '约定', '自己或和朋友定的固定时段'],
  ['deadline', '截止', '有明确交付节点的任务'],
  ['personal', '个人任务', '给自己定了哪天做的事'],
  ['disruption', '临时打断', '突发插入，按此重算这一周'],
  ['todo', '当日事', '记在那一天（晨/午/晡/暮），不占钟点'],
  ['goal', '目标', '一周、一月或一学期的志向，立在青云'],
];
const GOAL_HORIZON = { week: '周志', month: '月志', term: '学期志' };
const SLOT_SHORT = { chen: '晨 · 上午', wu: '午 · 中午', bu: '晡 · 下午', mu: '暮 · 晚间' };
export const PROPOSAL_KIND_LABEL = Object.fromEntries(PROPOSAL_KINDS.map(([key, label]) => [key, label]));
export function proposalCardMarkup(proposal, id = '') {
  if (!proposal || typeof proposal !== 'object' || !id) return '';
  if (proposal.kind === 'add_items') {
    const items = proposal.items || [];
    const title = `待确认记入清单（${items.length} 项）`;
    const rows = items.map((item, index) => {
      const layer = item.layer || (item.kind === 'event' ? 'appointment' : 'deadline');
      const badge = PROPOSAL_KIND_LABEL[layer] || (item.kind === 'event' ? '约定' : '截止');
      const todoDay = item.date ? `${Number(item.date.slice(5, 7))}月${Number(item.date.slice(8, 10))}日` : '今天';
      const when = layer === 'goal' ? `${GOAL_HORIZON[item.horizon] || '月志'} · 立在青云`
        : layer === 'todo' ? `${todoDay} · ${SLOT_SHORT[item.slot] || '当日'} · 记进当日事`
        : item.kind === 'event'
        ? (item.start_at ? `${fmtBeijing(item.start_at)}${item.end_at ? `–${fmtBeijing(item.end_at).split(' ')[1]}` : ''}` : '时间待书')
        : (item.deadline_at ? `${fmtBeijing(item.deadline_at)} 前` : '时间待书');
      const extra = [item.estimate_minutes ? `约 ${span(item.estimate_minutes)}` : '', item.location || ''].filter(Boolean).join(' · ');
      const canDisrupt = Boolean(item.start_at || item.deadline_at);
      const pills = PROPOSAL_KINDS
        .filter(([key]) => key !== 'disruption' || canDisrupt)
        .map(([key, label, tip]) => `<button type="button" class="pc-pill${layer === key ? ' is-on' : ''}" data-prop-kind="${esc(id)}:${index}:${key}" aria-pressed="${layer === key}" title="${esc(tip)}">${label}</button>`)
        .join('');
      return `<li class="pc-row is-placed is-switchable" data-prop-item="${index}"><div class="pc-row-main"><b data-prop-title>${badge} · ${esc(item.title)}</b><span>${esc(when)}${extra ? `（${esc(extra)}）` : ''}</span></div><div class="pc-kind-pills" role="group" aria-label="切换归类">${pills}</div></li>`;
    }).join('');
    return `<section class="plan-card is-ok" aria-label="${esc(title)}"><header><i aria-hidden="true"></i><strong>${esc(title)}</strong></header><ul>${rows}</ul><p class="pc-hint">归类不准可直接点每项下方标签切换：突发、约定、截止、个人任务排进日历的时间轴；当日事记在那一天的顶上；目标立在青云。</p>${impactLine(proposal.impact)}<div class="pc-actions"><button type="button" class="primary-button" data-proposal-adopt="${esc(id)}">确认记入清单</button><a href="#/calendar" data-agenda-calendar>看日历</a></div></section>`;
  }
  if (proposal.kind === 'update_item') {
    const verb = proposal.action === 'cancel' ? '取消' : proposal.action === 'complete' ? '标记完成' : '改动';
    const title = `待确认${verb}「${proposal.target_title || ''}」`;
    const rows = Object.entries(proposal.changes || {}).map(([field, diff]) => `<li class="pc-row is-placed"><b>${esc(PROPOSAL_FIELD[field] || field)}</b><span>${esc(fmtFieldVal(field, diff.from))} → ${esc(fmtFieldVal(field, diff.to))}</span></li>`).join('');
    return `<section class="plan-card is-ok" aria-label="${esc(title)}"><header><i aria-hidden="true"></i><strong>${esc(title)}</strong></header><ul>${rows}</ul>${impactLine(proposal.impact)}<div class="pc-actions"><button type="button" class="primary-button" data-proposal-adopt="${esc(id)}">采用这项改动</button><a href="#/calendar" data-agenda-calendar>看日历</a></div></section>`;
  }
  if (proposal.kind === 'focus_window') {
    const title = '待确认常用专注时段';
    const rows = [
      proposal.weekday ? `<li class="pc-row is-placed"><b>工作日</b><span>${esc(proposal.weekday.start)}–${esc(proposal.weekday.end)}</span></li>` : '',
      proposal.weekend ? `<li class="pc-row is-placed"><b>周末</b><span>${esc(proposal.weekend.start)}–${esc(proposal.weekend.end)}</span></li>` : '',
    ].filter(Boolean).join('');
    return `<section class="plan-card is-ok" aria-label="${esc(title)}"><header><i aria-hidden="true"></i><strong>${esc(title)}</strong></header><ul>${rows}</ul><div class="pc-actions"><button type="button" class="primary-button" data-proposal-adopt="${esc(id)}">保存为常用专注时段</button><a href="#/time">去起居看</a></div></section>`;
  }
  if (proposal.kind === 'replan_draft') {
    const title = `按「${proposal.label || '当前状态'}」重排本周`;
    const rows = `<li class="pc-row is-placed"><b>${esc(proposal.label || '状态')}</b><span>${esc(fmtBeijing(proposal.start_at))} – ${esc(fmtBeijing(proposal.end_at))}</span></li>`;
    return `<section class="plan-card is-ok" aria-label="${esc(title)}"><header><i aria-hidden="true"></i><strong>${esc(title)}</strong></header><ul>${rows}</ul><div class="pc-actions"><button type="button" class="primary-button" data-proposal-adopt="${esc(id)}">按此重算这一周</button><a href="#/calendar" data-agenda-calendar>看日历</a></div></section>`;
  }
  return '';
}
