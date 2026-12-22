/**
 * 六司 · 数据底座（v4）。
 *
 * 生活里的一切——一顿饭、一夜觉、一通电话、一个目标——都是同一种东西：带编号、带逻辑时钟的「记录」。
 * 整个库是一个 LWW-Map（last-writer-wins，按编号取逻辑时钟最大的一版），因此合并满足交换律、结合律、幂等律：
 * 两台设备无论以什么顺序、合并多少次，结果都一样，不需要“冲突”这个概念。删除是一条墓碑，旧编辑不会让它复活。
 *
 * 逻辑时钟是 HLC（hybrid logical clock）：平时等于物理时间，设备时钟倒退或落后时仍保证“后写的更大”。
 * 纯函数，不碰 DOM、网络与存储之外的任何东西。
 */
export const LIFE_KEY_PREFIX = 'sixu.life.v1:';
export const LIFE_SCHEMA = 1;
export const OFFSET = 8 * 3600000;
export const DAY = 86400000;
export const MINUTE = 60000;
export const HOUR = 3600000;

/** 六司：每一司只对自己那一摊负责，彼此只通过「时价」协商（见 council.js）。 */
export const OFFICES = [
  { id: 'xue', char: '学', name: '司学', gloss: '课业与作业', color: '#3f5f86', art: 'xue' },
  { id: 'shen', char: '身', name: '司身', gloss: '睡眠、运动与起居', color: '#4f7a6a', art: 'shen' },
  { id: 'xin', char: '心', name: '司心', gloss: '情绪与休息', color: '#7a6a9a', art: 'xin' },
  { id: 'qin', char: '亲', name: '司亲', gloss: '家人与朋友', color: '#b0563f', art: 'qin' },
  { id: 'cai', char: '财', name: '司财', gloss: '收支与预算', color: '#a07a35', art: 'cai' },
  { id: 'zhi', char: '志', name: '司志', gloss: '长远的方向', color: '#2f4a5f', art: 'zhi' },
];
export const OFFICE_IDS = OFFICES.map(office => office.id);
export const officeOf = id => OFFICES.find(office => office.id === id) || null;

/** 记录的种类。entry 是流水（有发生时刻），card 是会被反复修改的卡片（人、习惯、账单、设置）。 */
export const KINDS = {
  expense: { office: 'cai', group: 'entry', label: '支出' },
  income: { office: 'cai', group: 'entry', label: '收入' },
  sleep: { office: 'shen', group: 'entry', label: '睡眠' },
  move: { office: 'shen', group: 'entry', label: '运动' },
  energy: { office: 'shen', group: 'entry', label: '精神' },
  mood: { office: 'xin', group: 'entry', label: '心情' },
  diary: { office: 'xin', group: 'entry', label: '一句话' },
  contact: { office: 'qin', group: 'entry', label: '来往' },
  read: { office: 'zhi', group: 'entry', label: '阅读' },
  habit: { office: null, group: 'entry', label: '打卡' },
  person: { office: 'qin', group: 'card', label: '亲友' },
  routine: { office: null, group: 'card', label: '习惯' },
  bill: { office: 'cai', group: 'card', label: '固定开支' },
  setting: { office: null, group: 'card', label: '设置' },
};

export const DEFAULT_SETTINGS = {
  sleepNeed: 480, // 分钟
  moveTarget: 150, // 每周分钟，世卫组织成人中等强度下限
  monthBudget: null, // 未填就是未知，不当作 0
  aspireTarget: 240, // 每周给志向的分钟
  restTarget: 120, // 每周专门留给休息的分钟
  reserve: 0.4, // 议序时谁也不许动的留白比例
  weights: { xue: 3, shen: 3, xin: 2, qin: 2, cai: 1, zhi: 3 }, // 这阵子看重什么，1–5
  city: null, // { name, lat, lon }
  topics: [], // 问道的关键词
  seal: false, // 是否已开启加密同步
};

const pad = value => String(value).padStart(2, '0');
export const beijingDay = ms => new Date(ms + OFFSET).toISOString().slice(0, 10);
export const beijingClock = ms => new Date(ms + OFFSET).toISOString().slice(11, 16);
export const beijingHour = ms => ((ms + OFFSET) % DAY) / HOUR;
export const dayStart = value => (typeof value === 'number' ? Math.floor((value + OFFSET) / DAY) * DAY - OFFSET : Date.parse(`${value}T00:00:00+08:00`));
export const isoBeijing = ms => `${new Date(Math.round(ms / 1000) * 1000 + OFFSET).toISOString().slice(0, 19)}+08:00`;
export const weekStartOf = ms => { const d = dayStart(ms); return d - ((new Date(d + OFFSET).getUTCDay() + 6) % 7) * DAY; };
export const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));
export const minutesText = total => {
  const value = Math.max(0, Math.round(Number(total) || 0));
  const h = Math.floor(value / 60);
  const m = value % 60;
  return !h ? `${m} 分钟` : m ? `${h} 小时 ${m} 分` : `${h} 小时`;
};
export const moneyText = value => {
  const n = Math.round((Number(value) || 0) * 100) / 100;
  return `¥${Number.isInteger(n) ? n : n.toFixed(2)}`;
};

// ---- 逻辑时钟 ---------------------------------------------------------------------------
const encodeHlc = (ms, counter, device) => `${Math.max(0, Math.floor(ms)).toString(36).padStart(9, '0')}-${counter.toString(36).padStart(4, '0')}-${device}`;
const decodeHlc = value => {
  const match = /^([0-9a-z]{9})-([0-9a-z]{4})-([0-9a-z]{1,12})$/.exec(value || '');
  return match ? { ms: parseInt(match[1], 36), counter: parseInt(match[2], 36), device: match[3] } : null;
};
export const isHlc = value => Boolean(decodeHlc(value));
/** 下一个时刻：不小于物理时间，且一定大于见过的任何时刻。 */
export function nextHlc(last, now, device) {
  const seen = decodeHlc(last);
  if (!seen || Math.floor(now) > seen.ms) return encodeHlc(now, 0, device);
  return seen.counter >= 1679615 ? encodeHlc(seen.ms + 1, 0, device) : encodeHlc(seen.ms, seen.counter + 1, device);
}

const random = length => {
  const bytes = globalThis.crypto?.getRandomValues?.(new Uint8Array(length));
  return Array.from({ length }, (_, i) => ((bytes ? bytes[i] : Math.floor(Math.random() * 256)) % 36).toString(36)).join('');
};
export const newRecordId = () => `lr-${random(14)}`;
export const newDevice = () => random(6);

// ---- 记录 -------------------------------------------------------------------------------
const text = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const number = (value, low, high) => { const n = Number(value); return Number.isFinite(n) && n >= low && n <= high ? n : null; };
const oneOf = (value, list, fallback) => (list.includes(value) ? value : fallback);

export const EXPENSE_KINDS = ['餐饮', '交通', '学习', '日用', '衣饰', '娱乐', '医药', '通讯', '住宿', '人情', '其他'];
export const MOVE_KINDS = ['跑步', '走路', '骑行', '游泳', '球类', '力量', '瑜伽', '其他'];
export const CONTACT_WAYS = ['见面', '电话', '视频', '消息', '吃饭'];

/** 每种记录只留认识的字段；缺少关键值时返回 null（整条拒收，不存半条）。 */
const SHAPES = {
  expense: d => { const amount = number(d.amount, 0.01, 1e7); return amount === null ? null : { amount: Math.round(amount * 100) / 100, category: oneOf(d.category, EXPENSE_KINDS, '其他'), note: text(d.note, 60) }; },
  income: d => { const amount = number(d.amount, 0.01, 1e7); return amount === null ? null : { amount: Math.round(amount * 100) / 100, note: text(d.note, 60) }; },
  sleep: d => { const minutes = number(d.minutes, 20, 1200); return minutes === null ? null : { minutes: Math.round(minutes), from: Number.isFinite(d.from) ? d.from : null, to: Number.isFinite(d.to) ? d.to : null }; },
  move: d => { const minutes = number(d.minutes, 1, 900); const km = number(d.km, 0.05, 500); const steps = number(d.steps, 1, 200000); if (minutes === null && km === null && steps === null) return null; return { activity: oneOf(d.activity, MOVE_KINDS, '其他'), minutes: minutes === null ? null : Math.round(minutes), km, steps, estimated: Boolean(d.estimated) }; },
  energy: d => { const score = number(d.score, 1, 5); return score === null ? null : { score }; },
  mood: d => { const score = number(d.score, 1, 5); return score === null ? null : { score, word: text(d.word, 12) }; },
  diary: d => { const line = text(d.line, 400); return line ? { line } : null; },
  contact: d => { const person = text(d.person, 20); return person ? { person, way: oneOf(d.way, CONTACT_WAYS, '见面'), note: text(d.note, 60) } : null; },
  read: d => { const title = text(d.title, 200); return title ? { title, url: /^https:\/\/[^\s"'<>]{4,300}$/.test(d.url || '') ? d.url : '', minutes: number(d.minutes, 1, 900), ref: text(d.ref, 60), verdict: oneOf(d.verdict, ['read', 'later', 'skip'], 'read') } : null; },
  habit: d => { const routine = text(d.routine, 40); return routine ? { routine, amount: number(d.amount, 0, 1e6) } : null; },
  person: d => { const name = text(d.name, 20); return name ? { name, relation: text(d.relation, 20), cadence: Math.round(number(d.cadence, 1, 365) ?? 14), birthday: /^\d{2}-\d{2}$/.test(d.birthday || '') ? d.birthday : '', lastSeen: /^\d{4}-\d{2}-\d{2}$/.test(d.lastSeen || '') ? d.lastSeen : '' } : null; },
  routine: d => { const name = text(d.name, 24); return name ? { name, office: oneOf(d.office, OFFICE_IDS, 'shen'), perWeek: Math.round(number(d.perWeek, 1, 7) ?? 5) } : null; },
  bill: d => { const name = text(d.name, 24); const amount = number(d.amount, 0.01, 1e6); return name && amount !== null ? { name, amount, day: Math.round(number(d.day, 1, 31) ?? 1) } : null; },
  setting: d => { const key = text(d.key, 24); return Object.hasOwn(DEFAULT_SETTINGS, key) ? { key, value: d.value ?? null } : null; },
};

export function cleanRecord(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !/^[a-z]{2}-[a-zA-Z0-9:_-]{1,60}$/.test(raw.id) || !isHlc(raw.hlc)) return null;
  if (raw.del === true) return { id: raw.id, hlc: raw.hlc, del: true };
  const shape = Object.hasOwn(SHAPES, raw.kind) ? SHAPES[raw.kind] : null;
  const data = shape && raw.data && typeof raw.data === 'object' ? shape(raw.data) : null;
  if (!data || !Number.isFinite(raw.at)) return null;
  return { id: raw.id, hlc: raw.hlc, kind: raw.kind, at: Math.floor(raw.at), data, ...(raw.src ? { src: text(raw.src, 200) } : {}) };
}

/** 逻辑时钟大的赢；完全相同时按内容比较，保证任何合并顺序都得到同一个结果。 */
const wins = (a, b) => (a.hlc !== b.hlc ? a.hlc > b.hlc : JSON.stringify(a) > JSON.stringify(b));

export function emptyLife(device = newDevice()) { return { schema: LIFE_SCHEMA, device, clock: encodeHlc(0, 0, device), records: {} }; }

export function mergeRecords(base, incoming) {
  const out = { ...base };
  let changed = 0;
  for (const raw of Array.isArray(incoming) ? incoming : Object.values(incoming || {})) {
    const record = cleanRecord(raw);
    if (!record) continue;
    const held = out[record.id];
    if (!held || wins(record, held)) { if (!held || JSON.stringify(held) !== JSON.stringify(record)) changed += 1; out[record.id] = record; }
  }
  return { records: out, changed };
}

export function absorb(life, incoming) {
  const { records, changed } = mergeRecords(life.records, incoming);
  if (!changed) return life;
  const clock = Object.values(records).reduce((max, record) => (record.hlc > max ? record.hlc : max), life.clock);
  return { ...life, records, clock: nextClockAfter(clock, life) };
}
// 见过别人的时刻之后，自己的时钟也跟上，设备号仍是自己的。
const nextClockAfter = (clock, life) => { const seen = decodeHlc(clock); return seen ? encodeHlc(seen.ms, seen.counter, life.device) : life.clock; };

/** 写一条：不给 id 就是新建；给了就是修改（同一编号的新一版）。返回 [新状态, 写下的记录]。 */
export function putRecord(life, { id = newRecordId(), kind, at, data, src = '' }, now = Date.now()) {
  const hlc = nextHlc(life.clock, now, life.device);
  const record = cleanRecord({ id, hlc, kind, at: at ?? now, data, src });
  if (!record) throw new Error('这一条缺少必要的内容，没有记下');
  return [{ ...life, clock: hlc, records: { ...life.records, [id]: record } }, record];
}
export function dropRecord(life, id, now = Date.now()) {
  if (!life.records[id]) return life;
  const hlc = nextHlc(life.clock, now, life.device);
  return { ...life, clock: hlc, records: { ...life.records, [id]: { id, hlc, del: true } } };
}
/** 撤回：把某条恢复成当时的样子（新一版），或在它本来不存在时删掉。 */
export function restoreRecord(life, id, before, now = Date.now()) {
  if (!before || before.del) return dropRecord(life, id, now);
  return putRecord(life, { id, kind: before.kind, at: before.at, data: before.data, src: before.src }, now)[0];
}

export const recordsOf = (life, kind) => Object.values(life.records).filter(record => !record.del && record.kind === kind).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
export const entriesOf = life => Object.values(life.records).filter(record => !record.del && KINDS[record.kind].group === 'entry').sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1));
export const countEntries = life => Object.values(life.records).reduce((sum, record) => sum + (!record.del && KINDS[record.kind].group === 'entry' ? 1 : 0), 0);

// ---- 设置：每个键一张卡片，编号固定，所以两台设备改不同的键互不影响 -------------------------------
const settingId = key => `st-${key}`;
const SETTING_CHECK = {
  sleepNeed: v => number(v, 300, 660), moveTarget: v => number(v, 0, 1200), monthBudget: v => (v === null ? null : number(v, 1, 1e7)), aspireTarget: v => number(v, 0, 2400), restTarget: v => number(v, 0, 1200),
  reserve: v => number(v, 0.1, 0.9),
  weights: v => (v && typeof v === 'object' ? Object.fromEntries(OFFICE_IDS.map(id => [id, Math.round(number(v[id], 1, 5) ?? DEFAULT_SETTINGS.weights[id])])) : null),
  city: v => (v && typeof v === 'object' && number(v.lat, -90, 90) !== null && number(v.lon, -180, 180) !== null ? { name: text(v.name, 20), lat: Number(v.lat), lon: Number(v.lon) } : null),
  topics: v => (Array.isArray(v) ? [...new Set(v.map(item => text(item, 40)).filter(Boolean))].slice(0, 16) : null),
  seal: v => Boolean(v),
};
export function settingsOf(life) {
  const out = { ...DEFAULT_SETTINGS, weights: { ...DEFAULT_SETTINGS.weights } };
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    const card = life.records[settingId(key)];
    if (!card || card.del) continue;
    const value = SETTING_CHECK[key](card.data.value);
    if (value !== null || key === 'monthBudget' || key === 'city') out[key] = value;
  }
  return out;
}
export function setSetting(life, key, value, now = Date.now()) {
  if (!Object.hasOwn(SETTING_CHECK, key)) throw new Error('没有这一项设置');
  const checked = SETTING_CHECK[key](value);
  if (checked === null && value !== null) throw new Error('这个数值超出了合理范围');
  return putRecord(life, { id: settingId(key), kind: 'setting', data: { key, value: checked } }, now)[0];
}

// ---- 存取 -------------------------------------------------------------------------------
const TOMBSTONE_KEEP = 200 * DAY;
/** 墓碑留够 200 天再清：比任何一台离线设备合理的离线时间都长。 */
export function compact(life, now = Date.now()) {
  const records = {};
  for (const [id, record] of Object.entries(life.records)) {
    if (record.del && now - decodeHlc(record.hlc).ms > TOMBSTONE_KEEP) continue;
    records[id] = record;
  }
  return Object.keys(records).length === Object.keys(life.records).length ? life : { ...life, records };
}
export function serializeLife(life) { return JSON.stringify({ schema: LIFE_SCHEMA, device: life.device, clock: life.clock, records: Object.values(life.records) }); }
export function parseLife(raw) {
  const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!data || data.schema !== LIFE_SCHEMA || !Array.isArray(data.records)) throw new Error('不是六司的数据');
  const device = /^[0-9a-z]{1,12}$/.test(data.device || '') ? data.device : newDevice();
  const life = { schema: LIFE_SCHEMA, device, clock: isHlc(data.clock) ? data.clock : encodeHlc(0, 0, device), records: {} };
  return absorb(life, data.records);
}
export function createLifeStore({ storage, scope }) {
  const key = LIFE_KEY_PREFIX + scope;
  let unreadable = false;
  return {
    key, scope,
    read() {
      let raw = null;
      try { raw = storage?.getItem(key) ?? null; } catch { return emptyLife(); }
      if (raw === null) return emptyLife();
      try { return compact(parseLife(raw)); } catch { unreadable = true; return emptyLife(); }
    },
    /** 读不懂的旧数据绝不覆盖：先挪到旁边的键里留着。 */
    write(life) {
      try {
        if (unreadable) { storage.setItem(`${key}:unreadable`, storage.getItem(key)); unreadable = false; }
        storage.setItem(key, serializeLife(life));
        return { ok: true };
      } catch (error) { return { ok: false, error: error?.message || '浏览器存储写不进去' }; }
    },
  };
}

export const lifeScope = session => (session?.user?.id ? `user:${session.user.id}` : 'guest');
export const pretty = { pad };
