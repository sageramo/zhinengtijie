/**
 * 伴读的里子（v4.2）：一坐怎么走、到点怎么算、她说什么、送哪一张笺。全是纯函数，不碰页面；画面在 study-mate.js，声音在 study-sound.js。
 *
 * 计时认的是钟，不是滴答：标签页放在后台时浏览器会把定时器压到一分钟一次，按次数累加会越走越慢，
 * 所以只存「到几点」，任何时候醒来都能算出真实的剩余。
 */
import { DAY, HOUR, MINUTE } from './life-core.js';

export const SEATS = [
  { id: 'light', name: '轻坐', focus: 25, rest: 5, loops: 2 },
  { id: 'even', name: '常坐', focus: 45, rest: 10, loops: 2 },
  { id: 'long', name: '长坐', focus: 60, rest: 15, loops: 2 },
];
const within = (value, lo, hi, fallback) => { const n = Math.round(Number(value)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fallback; };
export const cleanPlan = plan => ({ focus: within(plan?.focus, 5, 120, 45), rest: within(plan?.rest, 1, 45, 10), loops: within(plan?.loops, 1, 8, 2) });

/** phase：idle 还没坐下 / focus 专注 / rest 歇 / done 一坐完了。until 只在走着的时候有；停着的时候剩多少记在 left。 */
export const emptySitting = plan => ({ phase: 'idle', running: false, plan: cleanPlan(plan), round: 1, until: null, left: cleanPlan(plan).focus * MINUTE, begun: null, credited: 0 });
export const phaseLength = sitting => (sitting.phase === 'rest' ? sitting.plan.rest : sitting.plan.focus) * MINUTE;
export const leftOf = (sitting, now) => Math.max(0, sitting.running ? sitting.until - now : sitting.left);
export const spentOf = (sitting, now) => (sitting.phase === 'idle' || sitting.phase === 'done' ? 0 : Math.max(0, phaseLength(sitting) - leftOf(sitting, now)));
export const progressOf = (sitting, now) => (sitting.phase === 'done' ? 1 : Math.min(1, spentOf(sitting, now) / phaseLength(sitting)));

export function begin(sitting, now, phase = 'focus') {
  const next = { ...sitting, phase, running: true, begun: now };
  return { ...next, until: now + phaseLength(next), left: phaseLength(next) };
}
export const pause = (sitting, now) => (sitting.running ? { ...sitting, running: false, left: leftOf(sitting, now), until: null } : sitting);
export const resume = (sitting, now) => (sitting.running || !['focus', 'rest'].includes(sitting.phase) ? sitting : { ...sitting, running: true, until: now + sitting.left });
/** 这一段收了之后往哪走：专注之后歇，歇完接下一轮；坐满了就是 done。 */
export function follow(sitting, now, { flow = true } = {}) {
  if (sitting.phase === 'focus') {
    if (sitting.round >= sitting.plan.loops) return { ...sitting, phase: 'done', running: false, until: null, left: 0 };
    const next = begin(sitting, now, 'rest');
    return flow ? next : pause(next, now);
  }
  const next = begin({ ...sitting, round: sitting.phase === 'rest' ? sitting.round + 1 : 1 }, now, 'focus');
  return flow ? next : pause(next, now);
}

/** 存着的一坐拿回来：不成样子的不要；离开太久（到点后超过六小时）的也不再追问。 */
export function reviveSitting(raw, now) {
  let held; try { held = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return null; }
  if (!held || !['focus', 'rest'].includes(held.phase)) return null;
  const sitting = { ...emptySitting(held.plan), phase: held.phase, running: Boolean(held.running), round: within(held.round, held.phase === 'rest' ? 0 : 1, 8, 1), begun: Number(held.begun) || null };
  if (sitting.running) {
    const until = Number(held.until);
    if (!Number.isFinite(until) || until - now > phaseLength(sitting) || now - until > 6 * HOUR) return null;
    return { ...sitting, until, left: Math.max(0, until - now) };
  }
  const left = Number(held.left);
  if (!Number.isFinite(left) || left <= 0 || left > phaseLength(sitting)) return null;
  return { ...sitting, left, until: null };
}

// ---- 一起坐过的日子 ------------------------------------------------------------------------
/** 从学休账里数：只认伴读记下的专注。连着几天算到今天；今天还没坐，就算到昨天。 */
export function together(logs, today) {
  const mine = (logs || []).filter(log => log.kind === 'study' && log.source === 'focus');
  const days = new Set(mine.map(log => log.date));
  const back = ymd => new Date(Date.parse(`${ymd}T00:00:00Z`) - DAY).toISOString().slice(0, 10);
  let streak = 0;
  for (let day = days.has(today) ? today : back(today); days.has(day); day = back(day)) streak += 1;
  return { minutes: mine.reduce((sum, log) => sum + log.minutes, 0), today: mine.filter(log => log.date === today).reduce((sum, log) => sum + log.minutes, 0), sittings: mine.length, days: days.size, streak };
}

// ---- 笺：每收一炷，她抄一句给你。都是公版旧句 --------------------------------------------------
export const SLIPS = [
  ['纸上得来终觉浅，绝知此事要躬行。', '陆游《冬夜读书示子聿》'],
  ['问渠那得清如许？为有源头活水来。', '朱熹《观书有感》'],
  ['不积跬步，无以至千里。', '《荀子·劝学》'],
  ['行到水穷处，坐看云起时。', '王维《终南别业》'],
  ['路漫漫其修远兮，吾将上下而求索。', '屈原《离骚》'],
  ['山重水复疑无路，柳暗花明又一村。', '陆游《游山西村》'],
  ['旧书不厌百回读，熟读深思子自知。', '苏轼《送安惇秀才失解西归》'],
  ['操千曲而后晓声，观千剑而后识器。', '刘勰《文心雕龙》'],
  ['会当凌绝顶，一览众山小。', '杜甫《望岳》'],
  ['千淘万漉虽辛苦，吹尽狂沙始到金。', '刘禹锡《浪淘沙》'],
  ['学而不思则罔，思而不学则殆。', '《论语·为政》'],
  ['两句三年得，一吟双泪流。', '贾岛《题诗后》'],
  ['竹杖芒鞋轻胜马，谁怕？一蓑烟雨任平生。', '苏轼《定风波》'],
  ['长风破浪会有时，直挂云帆济沧海。', '李白《行路难》'],
  ['读书破万卷，下笔如有神。', '杜甫《奉赠韦左丞丈二十二韵》'],
  ['知之者不如好之者，好之者不如乐之者。', '《论语·雍也》'],
  ['向来枉费推移力，此日中流自在行。', '朱熹《观书有感》'],
  ['锲而不舍，金石可镂。', '《荀子·劝学》'],
  ['采菊东篱下，悠然见南山。', '陶渊明《饮酒》'],
  ['咬定青山不放松，立根原在破岩中。', '郑燮《竹石》'],
  ['博学之，审问之，慎思之，明辨之，笃行之。', '《礼记·中庸》'],
  ['欲穷千里目，更上一层楼。', '王之涣《登鹳雀楼》'],
  ['小楼一夜听春雨，深巷明朝卖杏花。', '陆游《临安春雨初霁》'],
  ['海上生明月，天涯共此时。', '张九龄《望月怀远》'],
];
export const slipAt = index => { const [line, from] = SLIPS[((index % SLIPS.length) + SLIPS.length) % SLIPS.length]; return { no: index + 1, line, from }; };
/** 收过的笺：第几炷就是第几张，翻过一遍之后从头再抄。 */
export const slipsFor = sittings => Array.from({ length: Math.min(sittings, SLIPS.length) }, (_, i) => slipAt(i));

// ---- 她说的话 -----------------------------------------------------------------------------
const pick = (list, seed) => list[Math.abs(Math.floor(seed)) % list.length];
const spoken = minutes => (minutes >= 60 ? `${Math.floor(minutes / 60)} 小时${minutes % 60 ? ` ${minutes % 60} 分` : ''}` : `${minutes} 分钟`);
export { spoken };
/**
 * 只说手上真有的事：正在做的那件、今天坐了多久、下一件几点开始、现在几点。不评价人，不催。
 * cue：hello 刚打开 / start 落座 / half 过半 / tap 点了她 / sip 歇着的时候点了她 / pause 停下 / leave 起身 / away 到点时人不在 / resume 接着 / rest 该歇了 / back 歇完了 / done 坐满了 / tick 划掉一件 / jot 记下一念
 */
export function lineFor(cue, { title = '', hour = 12, today = 0, next = null, minutes = 0, left = 0, seed = 0, rain = false } = {}) {
  const it = title ? `「${title}」` : '';
  const late = hour >= 23 || hour < 5;
  const nextLine = next ? `${next.clock} 有「${next.title}」，到点前我会叫你。` : '';
  const lines = {
    hello: [
      late ? '这么晚还来，那就只坐一小会儿。' : hour < 9 ? '早。茶刚沏上，你先坐。' : hour < 12 ? '来了？桌子给你留着一半。' : hour < 18 ? '下午好。我正抄到一半，一起吧。' : '灯点上了。今晚想先做哪件？',
      today ? `今天已经一起坐了 ${spoken(today)}，接着来？` : '猫刚睡着，我们轻一点。',
      nextLine || (rain ? '外面下着雨，正好哪儿也不用去。' : '想好做哪件，就叫我一声。'),
    ],
    start: [it ? `那就先做${it}，别的先放桌角。` : '好，我也继续写。', it ? `${it}，挑最容易的那一小步先动手。` : '不急，先把纸铺平。', next ? nextLine : `${minutes} 分钟，说长不长，慢慢来。`],
    half: ['过半了。', `还有 ${spoken(Math.max(1, left))}，正是顺的时候。`, '我这页也快写满了。'],
    tap: [
      it ? `嗯？${it}卡住了吗，先把卡在哪儿写下来。` : '嗯？我在。',
      '猫刚翻了个身，没醒。', `还剩 ${spoken(Math.max(1, left))}。`, '刚才想到别的事了？丢进下面那个格子里，等会儿再看。',
      nextLine || '茶还温着，等会儿歇的时候喝。', late ? '困了就停，纸不会跑。' : '你那边做到哪儿了？',
    ],
    sip: ['茶刚好不烫，你也去倒一杯。', '猫刚翻了个身，没醒。', `还能歇 ${spoken(Math.max(1, left))}，看看远处。`, nextLine || '不急，这一页墨还没干。', late ? '困了就停，纸不会跑。' : '起来走两步也好，桌子我看着。'],
    pause: ['停一下也好，我等你。', '去吧，这一炷给你留着。'],
    away: ['回来了？那一炷自己烧完了。', '你走开的时候，香烧到头了。'],
    leave: ['好，桌子给你留着。', '去忙吧，我把这页写完。'],
    resume: ['接着刚才那里。', '回来了？墨还没干。'],
    rest: [it ? `${it}先搁一搁，起来走走。` : '到了，把笔放下吧。', `坐了 ${spoken(minutes)}，眼睛看看远处。`, '茶正好，喝一口再说。'],
    back: ['歇够了？那我磨墨了。', it ? `接着${it}？` : '下一段，慢慢来。'],
    done: [`今天这一坐圆满了，一共 ${spoken(today)}。`, '收笔吧。抄了一句给你，压在砚台下面。', late ? '很晚了，早点睡，桌子我来收。' : '够了，去吃点东西。'],
    tick: [it ? `${it}放下了，真好。` : '又少一件。', '划掉的声音最好听。'],
    jot: ['替你记在拾遗了，先别管它。', '收好了，等会儿再看。'],
  };
  return pick(lines[cue] || lines.tap, seed);
}
