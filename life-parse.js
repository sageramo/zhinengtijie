/**
 * 六司 · 一句话入库（v4）。
 *
 * 「午饭23，和室友吃的，昨晚一点睡八点起，跑了5公里」→ 四条记录，分归各司。
 * 只认“已经发生”的事；带有打算、提醒、明天之类的句子一律原样交还给研墨去排日程，绝不当成流水记下。
 * 全在本机算，不联网、不调用模型。认不准就不认：宁可让用户再说一遍，也不凭空记账。
 */
import { DAY, HOUR, MINUTE, OFFSET, EXPENSE_KINDS, beijingDay, dayStart, recordsOf } from './life-core.js';

const CN = '零一二三四五六七八九';
/** 23、二十三、两百五、一千二、3.5 → 数字；认不出返回 null。 */
export function readNumber(raw) {
  const value = String(raw ?? '').trim();
  if (/^\d+(?:\.\d+)?$/.test(value)) return Number(value);
  if (!/^[零〇一二两三四五六七八九十百千万半]+$/.test(value)) return null;
  if (value === '半') return 0.5;
  const digit = char => CN.indexOf(char === '两' ? '二' : char === '〇' ? '零' : char);
  const section = part => {
    let total = 0; let current = 0; let unit = 0; let sawZero = false;
    for (const char of part) {
      const step = { 十: 10, 百: 100, 千: 1000 }[char];
      if (step) { total += (current || (step === 10 && !total ? 1 : 0)) * step; if (!current && !(step === 10 && total)) return null; current = 0; unit = step; sawZero = false; continue; }
      const d = digit(char);
      if (d < 0) return null;
      if (d === 0) { sawZero = true; continue; }
      current = d;
    }
    // 两百五 = 250，一千二 = 1200；一百零五 = 105
    return total + (current && unit > 10 && !sawZero ? current * (unit / 10) : current);
  };
  const [high, low] = value.includes('万') ? value.split('万') : [null, value];
  if (high !== null) { const h = section(high); if (h === null) return null; const l = low ? section(low) : 0; if (l === null) return null; return h * 10000 + (low && low.length === 1 ? l * 1000 : l); }
  return section(low);
}

const NUM = '(?:\\d+(?:\\.\\d+)?|[零〇一二两三四五六七八九十百千万]+)';
const SENTENCE = /[。；;！!\n]+/;
const CLAUSE = /[，,、]+/;

// 打算、嘱咐、疑问：这句话说的是还没发生的事，不进流水。
const INTENT = /明[天早晚日]|后天|大后天|下(?:个)?(?:周|星期|礼拜|月)|待会|等会|等下|一会儿|晚点|回头|打算|计划|准备|记得|别忘|提醒|安排|得去|要去|想去|想要|要交|需要|应该|必须|约[在好了]?.{0,6}(?:点|见)|截止|之前|以前交|报名|要不要|能不能|可不可以|怎么|多少|几个|吗[？?]?$|[？?]/;
const WILL = /(?:^|[今我天晚])(?:要|得|想|准备)(?!求|紧|是)/;
const DONE = /了|过(?![节年程])|完|已经?|刚|花掉|到账|打卡/;
const NOTICE = /通知|各位同学|请各班|【|附件|公示|截止时间/;

/** 这句话整体是不是“已经发生的生活流水”的样子；长通知直接放行给研墨。 */
export function looksLikeNotice(text) { return text.length > 160 || NOTICE.test(text) || (text.match(/\n/g) || []).length > 6; }

function dateIn(text, now) {
  const today = dayStart(now);
  const weekday = text.match(/(上)?(?:周|星期|礼拜)([一二三四五六日天])/);
  if (/大前天/.test(text)) return today - 3 * DAY;
  if (/前天|前晚/.test(text)) return today - 2 * DAY;
  if (/昨[天日晚夜早]/.test(text)) return today - DAY;
  const md = text.match(/(\d{1,2})月(\d{1,2})[日号]/);
  if (md) {
    const year = new Date(now + OFFSET).getUTCFullYear();
    let at = Date.parse(`${year}-${md[1].padStart(2, '0')}-${md[2].padStart(2, '0')}T00:00:00+08:00`);
    if (Number.isFinite(at) && at > today) at = Date.parse(`${year - 1}-${md[1].padStart(2, '0')}-${md[2].padStart(2, '0')}T00:00:00+08:00`);
    return Number.isFinite(at) ? at : null;
  }
  if (weekday) {
    const target = '一二三四五六日'.indexOf(weekday[2] === '天' ? '日' : weekday[2]);
    const index = (new Date(today + OFFSET).getUTCDay() + 6) % 7;
    let back = weekday[1] ? index + 7 - target : index - target;
    if (back < 0 && DONE.test(text)) back += 7; // 周二说「周日花了200」，是刚过去的那个周日
    return back >= 0 ? today - back * DAY : null;
  }
  return today;
}
const PART_HOUR = [[/凌晨/, 2], [/今早|早上|早晨|清晨|早饭|早餐|昨早/, 8], [/上午/, 10], [/中午|午饭|午餐/, 12.5], [/下午|下午茶/, 15.5], [/傍晚|晚饭|晚餐/, 18.5], [/晚上|今晚|昨晚|夜宵|宵夜|夜里/, 21]];
/** 句子给出的发生时刻；没说就用此刻（补记过去的日子落在当天正午）。 */
function momentIn(text, day, now) {
  const part = PART_HOUR.find(([pattern]) => pattern.test(text));
  const at = part ? day + part[1] * HOUR : day === dayStart(now) ? now : day + 12 * HOUR;
  return Math.min(at, now);
}

// ---- 司财 --------------------------------------------------------------------------------
const CATEGORY = [
  ['餐饮', /早饭|早餐|午饭|午餐|晚饭|晚餐|夜宵|宵夜|吃饭|吃了|食堂|外卖|奶茶|咖啡|水果|零食|火锅|烧烤|饮料|面包|饭|餐|茶|喝|吃/],
  ['交通', /打车|滴滴|出租|地铁|公交|高铁|火车|机票|车票|骑车|单车|加油|停车|车费|路费/],
  ['学习', /买书|书费|教材|打印|复印|报名费|考试费|资料|课程|文具|学费|论文|订阅|会员|云服务|服务器|显卡|开发板|传感器|舵机/],
  ['医药', /买药|药|看病|医院|挂号|牙|体检/],
  ['通讯', /话费|流量|网费|宽带/],
  ['住宿', /房租|酒店|住宿|宿舍费|电费|水费|燃气/],
  ['衣饰', /衣服|裤|鞋|外套|帽|包包|理发|剪头|化妆|护肤/],
  ['娱乐', /电影|游戏|演出|门票|展览|KTV|唱歌|剧本杀|音乐会|演唱会/i],
  ['人情', /红包|礼物|请客|随礼|份子|生日礼/],
  ['日用', /超市|日用|纸巾|洗衣|洗发|牙膏|快递|淘宝|京东|拼多多|便利店/],
];
const MONEY_NOUN = CATEGORY.map(([, pattern]) => pattern.source).join('|');
const UNIT = '(?:块钱|块|元|圆|rmb|RMB)';
const NOT_MONEY = /^\s*(?:点|分钟?(?!钱)|小时|个|公里|千米|km|米|步|页|章|节|次|人|岁|号|月|日|天|周|楼|室|班|级|%|:|：|斤|kg|组|道|题|词|遍|篇|集|本|条|张|封|份|件|趟|h|min)/i;

function amountIn(clause) {
  let match = clause.match(new RegExp(`[¥￥]\\s*(${NUM})`)) || clause.match(new RegExp(`(${NUM})\\s*${UNIT}\\s*(${NUM}|半)?(?!\\s*(?:分钟|小时))`));
  if (match) {
    const main = readNumber(match[1]);
    if (main === null) return null;
    const tail = match[2] && /^(?:[1-9一二三四五六七八九半])$/.test(match[2]) ? (match[2] === '半' ? 0.5 : readNumber(match[2]) / 10) : 0; // 12块5、三块半
    return { amount: Math.round((main + tail) * 100) / 100, index: match.index, length: match[0].length };
  }
  match = clause.match(new RegExp(`(?:花了|花掉|付了|用了|交了|充了|转了|退了|赚了|到账|收到|报销了?|花|付)\\s*(?:大概|差不多)?\\s*(${NUM})`));
  if (match && !NOT_MONEY.test(clause.slice(match.index + match[0].length))) {
    const amount = readNumber(match[1]);
    return amount === null ? null : { amount, index: match.index, length: match[0].length };
  }
  // 「午饭 23」：认得的花销名目后面直接跟数字，且数字后面没有别的量词
  match = clause.match(new RegExp(`(?:${MONEY_NOUN})[^\\d]{0,6}?\\s*(\\d+(?:\\.\\d+)?)`, 'i'));
  if (match && !NOT_MONEY.test(clause.slice(match.index + match[0].length)) && !/[.:：\d]/.test(clause[match.index + match[0].length] || '')) {
    return { amount: Number(match[1]), index: match.index, length: match[0].length };
  }
  return null;
}
const INCOME = /生活费|工资|奖学金|助学金|兼职.{0,6}(?:到账|发了|收)|稿费|报销|到账|收到|转给我|给我转|退款|进账|收入/;

function money(clause, at) {
  const found = amountIn(clause);
  if (!found || !(found.amount > 0)) return null;
  const note = clause.replace(new RegExp(`(?:一共|总共|大概|差不多)?(?:花了|花掉|付了|用了|交了|充了|花|付)?\\s*(?:大概|差不多)?\\s*[¥￥]?\\s*${NUM}\\s*(?:${UNIT}\\s*(?:[1-9半](?!\\d))?|(?=\\D|$))`), ' ')
    .replace(/^(?:今天|昨天|前天|大前天|昨晚|今早|(?:上个?)?(?:周|星期|礼拜)[一二三四五六日天]|刚刚?|我|\s)+/, '').replace(/^[的了去]+|[的了]$/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (INCOME.test(clause) && !/花|付|买/.test(clause)) return { kind: 'income', at, data: { amount: found.amount, note: note || '收入' } };
  const category = CATEGORY.find(([, pattern]) => pattern.test(clause))?.[0] || '其他';
  return { kind: 'expense', at, data: { amount: found.amount, category: EXPENSE_KINDS.includes(category) ? category : '其他', note } };
}

// ---- 司身 --------------------------------------------------------------------------------
const CLOCK = `(${NUM})\\s*(?:点钟?|[:：])\\s*(半|一刻|三刻|${NUM})?\\s*分?`;
function clockHour(hourText, minuteText) {
  const hour = readNumber(hourText);
  if (hour === null || hour > 24) return null;
  const minute = !minuteText ? 0 : minuteText === '半' ? 30 : minuteText === '一刻' ? 15 : minuteText === '三刻' ? 45 : readNumber(minuteText);
  return minute === null || minute >= 60 ? null : hour + minute / 60;
}
function durationIn(clause) {
  const hm = clause.match(new RegExp(`(${NUM})\\s*(?:个)?\\s*(半)?\\s*(?:小时|钟头|h(?![a-z]))\\s*(?:(半)|(${NUM})\\s*分)?`, 'i'));
  if (hm) { const h = readNumber(hm[1]); if (h !== null) return Math.round(h * 60 + (hm[2] || hm[3] ? 30 : 0) + (hm[4] ? readNumber(hm[4]) || 0 : 0)); }
  if (/半(?:个)?\s*(?:小时|钟头)/.test(clause)) return 30;
  const quarter = clause.match(/([一三])刻钟/);
  if (quarter) return quarter[1] === '一' ? 15 : 45;
  const m = clause.match(new RegExp(`(${NUM})\\s*(?:分钟|min)`, 'i'));
  if (m) { const value = readNumber(m[1]); if (value !== null) return Math.round(value); }
  return null;
}
/** 整句解析：睡和起常常被逗号隔开（昨晚一点睡，八点起）。 */
function sleepIn(sentence, now) {
  if (!/睡|起床|起来|(?:点|分|半)起(?!来?点)/.test(sentence) || /睡前|没睡醒|想睡|困/.test(sentence)) return null;
  if (/平时|一般|通常|往常|习惯|每天|每晚|以后|作息/.test(sentence)) return null; // 说的是作息，不是昨夜这一觉：交给研墨去改起居
  const today = dayStart(now);
  const slept = sentence.match(new RegExp(`${CLOCK}\\s*(?:多|左右)?\\s*(?:才|就|去)?(?:睡|躺)`));
  const woke = sentence.match(new RegExp(`${CLOCK}\\s*(?:多|左右)?\\s*(?:才|就)?(?:起|醒)`));
  const total = /睡了?\s*(?:大概|差不多|足足|整整|才|只)?/.test(sentence) ? durationIn(sentence.slice(sentence.indexOf('睡'))) ?? durationIn(sentence) : null;
  // 「昨天睡了…」和「昨晚睡了…」都算今早醒来的那一觉；「前天」再往前一天。
  const wakeDay = /前[天晚]/.test(sentence) ? today - DAY : today;
  if (slept && woke) {
    let from = clockHour(slept[1], slept[2]);
    const to = clockHour(woke[1], woke[2]);
    if (from === null || to === null) return null;
    const saidLate = /凌晨|半夜/.test(sentence.slice(0, slept.index + slept[0].length));
    if (!saidLate && from >= 6 && from <= 12 && !/中午|午觉|午睡/.test(sentence)) from += 12; // 十一点睡 = 23:00，十二点睡 = 24:00
    const start = from >= 18 ? wakeDay - DAY + from * HOUR : wakeDay + from * HOUR;
    let end = wakeDay + to * HOUR;
    if (end <= start) end += 12 * HOUR;
    const minutes = Math.round((end - start) / MINUTE);
    return minutes >= 20 && minutes <= 1000 && end <= now + 30 * MINUTE ? { kind: 'sleep', at: end, data: { minutes, from: start, to: end } } : null;
  }
  if (total && total >= 20 && total <= 1000) {
    const nap = /午觉|午睡|小憩|眯/.test(sentence);
    return { kind: 'sleep', at: Math.min(now, nap ? now : wakeDay + 8 * HOUR), data: { minutes: total, from: null, to: null } };
  }
  return null;
}

const MOVES = [['跑步', /跑步|晨跑|夜跑|慢跑|跑了|跑完/, 6.5], ['骑行', /骑行|骑车|骑了/, 4], ['游泳', /游泳|游了/, 25], ['球类', /打球|篮球|羽毛球|足球|网球|乒乓|排球|台球/, null], ['力量', /健身|撸铁|力量|举铁|卧推|深蹲/, null], ['瑜伽', /瑜伽|拉伸|普拉提|八段锦|太极/, null], ['走路', /散步|走路|走了|徒步|爬山|散了/, 12]];
function moveIn(clause, at) {
  const hit = MOVES.find(([, pattern]) => pattern.test(clause));
  const stepText = clause.match(new RegExp(`(${NUM})\\s*步(?!骤)`));
  const steps = stepText ? readNumber(stepText[1]) : null;
  if (!hit && !steps) return null;
  const kmText = clause.match(new RegExp(`(${NUM})\\s*(?:公里|千米|km)`, 'i'));
  const km = kmText ? readNumber(kmText[1]) : null;
  const spoken = durationIn(clause);
  if (!spoken && km === null && steps === null) return null;
  // 只说了距离或步数时按常见配速折算分钟，并标明是估的。
  const pace = hit?.[2];
  const guess = km && pace ? Math.round(km * pace) : steps ? Math.round(steps / 100) : null;
  return { kind: 'move', at, data: { activity: hit ? hit[0] : '走路', minutes: spoken ?? guess, km, steps, estimated: !spoken && guess !== null } };
}
function energyIn(clause, at) {
  const scored = clause.match(new RegExp(`(?:精神|精力|状态)[^\\d一二两三四五]{0,4}(${NUM})\\s*分?`));
  if (scored) { const score = readNumber(scored[1]); if (score >= 1 && score <= 5) return { kind: 'energy', at, data: { score } }; }
  if (/精神(?:很好|不错|饱满)|精力充沛|很清醒|神清气爽/.test(clause)) return { kind: 'energy', at, data: { score: 5 } };
  if (/好困|很困|犯困|没精神|困死|累死|很累|好累|太累|疲惫|精疲力/.test(clause)) return { kind: 'energy', at, data: { score: /死|太|精疲/.test(clause) ? 1 : 2 } };
  return null;
}

// ---- 司心 --------------------------------------------------------------------------------
const MOODS = [[5, /超开心|特别开心|太开心|很开心|高兴坏|幸福|兴奋/], [4, /开心|高兴|心情不错|心情好|心情很好|愉快|轻松|踏实|满足|平静/], [3, /心情一般|还行|还可以|一般般|平平/], [2, /焦虑|烦|难过|低落|郁闷|心情不好|不开心|孤单|失落|压力大|紧张|委屈|emo/i], [1, /崩溃|绝望|特别难过|撑不住|心情很差|心情极差/]];
function moodIn(clause, at) {
  const scored = clause.match(new RegExp(`心情[^\\d一二两三四五]{0,4}(${NUM})\\s*分`));
  if (scored) { const score = readNumber(scored[1]); if (score >= 1 && score <= 5) return { kind: 'mood', at, data: { score, word: '' } }; }
  for (const level of [MOODS[0], MOODS[4], MOODS[3], MOODS[1], MOODS[2]]) {
    const hit = clause.match(level[1]);
    if (hit) {
      if (/不$|没$|没有$|不太$|不怎么$/.test(clause.slice(0, hit.index)) && level[0] >= 4) return { kind: 'mood', at, data: { score: 2, word: `不${hit[0]}` } };
      if (/不$|没$|没有$|不太$/.test(clause.slice(0, hit.index)) && level[0] <= 2) return { kind: 'mood', at, data: { score: 4, word: `不${hit[0]}` } };
      return { kind: 'mood', at, data: { score: level[0], word: hit[0].slice(0, 12) } };
    }
  }
  return null;
}

// ---- 司亲 --------------------------------------------------------------------------------
const KIN = '妈妈?|老妈|母亲|爸爸?|老爸|父亲|爸妈|父母|爷爷|奶奶|外公|外婆|姥姥|姥爷|哥哥?|姐姐?|弟弟?|妹妹?|女朋友|男朋友|对象|室友|舍友|导师|老师|师兄|师姐|师弟|师妹|同学|发小|闺蜜|朋友';
const canonical = name => ({ 妈: '妈妈', 老妈: '妈妈', 母亲: '妈妈', 爸: '爸爸', 老爸: '爸爸', 父亲: '爸爸', 父母: '爸妈', 哥: '哥哥', 姐: '姐姐', 弟: '弟弟', 妹: '妹妹', 舍友: '室友' }[name] || name);
function contactIn(clause, at, people) {
  const known = people.map(person => person.data.name).filter(Boolean).sort((a, b) => b.length - a.length).map(name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const names = [...known, KIN].join('|');
  const patterns = [`(?:和|跟|同|与|陪|见了?|约了?|找)\\s*(${names})`, `(?:给|跟|和)\\s*(${names}).{0,6}(?:打|发|视频|通|聊)`, `(${names}).{0,4}(?:来看我|来了|打来|给我打)`];
  if (!/见|聊|吃|打|电话|视频|微信|消息|逛|玩|看|陪|来|约|喝/.test(clause)) return null;
  for (const pattern of patterns) {
    const hit = clause.match(new RegExp(pattern));
    if (!hit) continue;
    const way = /视频/.test(clause) ? '视频' : /电话|打了?个?(?:电|了)/.test(clause) ? '电话' : /微信|消息|聊天/.test(clause) && !/见/.test(clause) ? '消息' : /吃|喝|饭|火锅/.test(clause) ? '吃饭' : '见面';
    return { kind: 'contact', at, data: { person: canonical(hit[1]), way, note: '' } };
  }
  return null;
}

// ---- 司志 / 学 --------------------------------------------------------------------------
const SPAN = `(?:${NUM})\\s*(?:个)?\\s*半?\\s*(?:小时|钟头|分钟|h|min)(?:\\s*(?:半|${NUM}\\s*分钟?))?|半(?:个)?(?:小时|钟头)`;
const ONLY_SPAN = new RegExp(`^(?:大概|大约|前后|一共|总共|共|花了|用了|约)*\\s*(?:${SPAN})\\s*(?:左右|多)?$`, 'i');
const withoutSpan = clause => clause.replace(new RegExp(`(?:花了|用了|大概|大约|约)*\\s*(?:${SPAN})\\s*(?:左右|多)?`, 'gi'), ' ').replace(/\s{2,}/g, ' ').trim();
function readIn(clause, at) {
  const hit = withoutSpan(clause).match(/(?:读|看)(?:了|完了?|过)\s*(?:一|1|两|几)?\s*(?:篇|本)?\s*(?:论文|文献|paper|书)?\s*[《「“"]?\s*([^》」”"]{2,120}?)\s*[》」”"]?\s*(?:的?论文|这篇|这本)?$/i);
  if (!hit || !/论文|文献|paper|survey|综述|文章|书|小说|教材|《|「|“|"/i.test(clause)) return null;
  const title = hit[1].replace(/^(?:论文|文献|书)\s*/, '').trim();
  return title.length >= 2 && !/^\d+\s*页/.test(title) ? { kind: 'read', at, data: { title, minutes: durationIn(clause), verdict: 'read' } } : null;
}
function studyIn(clause, at) {
  if (!/学了|学习了|复习了|自习了|写了|练了|刷了|背了|敲了|做了/.test(clause)) return null;
  const minutes = durationIn(clause);
  if (!minutes || minutes < 5) return null;
  const subject = withoutSpan(clause).replace(/^(?:今天|昨天|前天|上午|下午|晚上|刚刚?|我)+/, '').replace(/^(?:学习|复习|自习|学|写|练|刷|背|敲|做)了?/, '').replace(/^的/, '').trim();
  return { kind: 'study', at, data: { minutes, title: (subject || '自习').slice(0, 40), verb: clause.match(/复习|自习|学习|学|写|练|刷|背|敲|做/)?.[0] || '学' } };
}
function habitIn(clause, at, routines) {
  for (const routine of [...routines].sort((a, b) => b.data.name.length - a.data.name.length)) {
    if (clause.includes(routine.data.name)) return { kind: 'habit', at, data: { routine: routine.id, amount: null } };
  }
  return null;
}

/**
 * 读一段话。返回 { entries, rest }：entries 是可以直接入库的流水（study 由调用方记进砚耕），
 * rest 是没认出来、或说的是将来的部分，保持原文交给研墨。
 */
export function parseLife(textValue, { now = Date.now(), life = null } = {}) {
  const input = String(textValue ?? '').trim();
  if (!input || looksLikeNotice(input)) return { entries: [], rest: input };
  const people = life ? recordsOf(life, 'person') : [];
  const routines = life ? recordsOf(life, 'routine') : [];
  const entries = [];
  const rest = [];
  for (const sentence of input.split(SENTENCE).map(part => part.trim()).filter(Boolean)) {
    const sleep = !INTENT.test(sentence.replace(/多少/g, '')) && !WILL.test(sentence) ? sleepIn(sentence, now) : null;
    if (sleep) entries.push(sleep);
    let context = '';
    const kept = [];
    // 「看了一篇综述，四十分钟」：单独的一段时长归前一节
    const clauses = sentence.split(CLAUSE).map(part => part.trim()).filter(Boolean).reduce((list, part) => { if (list.length && ONLY_SPAN.test(part)) list[list.length - 1] += ` ${part}`; else list.push(part); return list; }, []);
    for (const clause of clauses) {
      // 说睡和起的那几节已经并成一条了
      if (sleep && /睡|起床?|醒/.test(clause)) { context = ''; continue; }
      if (INTENT.test(clause) || (WILL.test(clause) && !DONE.test(clause))) { kept.push(clause); context = ''; continue; }
      const dated = /[昨前]|月|周|星期|礼拜/.test(clause) ? clause : `${/昨|前天|上?周[一二三四五六日天]/.test(context) ? context : ''}${clause}`;
      const day = dateIn(dated, now);
      if (day === null) { kept.push(clause); continue; }
      const at = momentIn(clause, day, now);
      const found = [
        habitIn(clause, at, routines),
        money(clause, at),
        moveIn(clause, at),
        contactIn(clause, at, people),
        readIn(clause, at),
      ].filter(Boolean);
      if (!found.length) { const study = studyIn(clause, at); if (study) found.push(study); }
      const energy = energyIn(clause, at);
      if (energy) found.push(energy);
      const mood = moodIn(clause, at);
      if (mood) found.push(mood);
      if (found.length) { entries.push(...found); context = clause; } else kept.push(clause);
    }
    if (kept.length) rest.push(kept.join('，'));
  }
  return { entries, rest: rest.join('。') };
}

/** 给人看的一行：支出 · 餐饮 ¥23。 */
export function entryText(entry, { nameOf = id => id } = {}) {
  const d = entry.data;
  switch (entry.kind) {
    case 'expense': return `${d.category}${d.note && d.note !== d.category ? ` · ${d.note}` : ''} −¥${d.amount}`;
    case 'income': return `${d.note || '收入'} +¥${d.amount}`;
    case 'sleep': return `睡了 ${Math.floor(d.minutes / 60)} 小时${d.minutes % 60 ? ` ${d.minutes % 60} 分` : ''}`;
    case 'move': return `${d.activity}${d.km ? ` ${d.km} 公里` : ''}${d.steps ? ` ${d.steps} 步` : ''}${d.minutes ? `${d.km || d.steps ? '，' : ' '}${d.estimated ? '约 ' : ''}${d.minutes} 分钟` : ''}`;
    case 'energy': return `精神 ${d.score}/5`;
    case 'mood': return `心情 ${d.score}/5${d.word ? ` · ${d.word}` : ''}`;
    case 'diary': return d.line;
    case 'contact': return `${d.way} · ${d.person}`;
    case 'read': return `读 · ${d.title}${d.minutes ? `，${d.minutes} 分钟` : ''}`;
    case 'habit': return `打卡 · ${nameOf(d.routine)}`;
    case 'study': return `砚耕 · ${d.title} ${d.minutes} 分钟`;
    default: return '';
  }
}
export const entryDay = entry => beijingDay(entry.at);
