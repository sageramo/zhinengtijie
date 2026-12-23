/**
 * 历法与天光（v4）：节气、数九、农历、日出日落、太阳高度、月相。
 *
 * 全部在本机用低精度天文公式算出（Meeus, Astronomical Algorithms 第 25、47 章的主项），不联网。
 * 太阳黄经误差约 0.01°，节气交节时刻误差在十几分钟内，足够用来定“今天是不是冬至”和给画面上色。
 */
import { DAY, HOUR, MINUTE, OFFSET, beijingDay, clamp, dayStart } from './life-core.js';

const RAD = Math.PI / 180;
const wrap = degrees => ((degrees % 360) + 360) % 360;
const centuries = ms => (ms / DAY + 2440587.5 - 2451545) / 36525;

/** 太阳视黄经（度）。 */
export function sunLongitude(ms) {
  const T = centuries(ms);
  const L0 = 280.46646 + 36000.76983 * T + 0.0003032 * T * T;
  const M = (357.52911 + 35999.05029 * T - 0.0001537 * T * T) * RAD;
  const C = (1.914602 - 0.004817 * T) * Math.sin(M) + (0.019993 - 0.000101 * T) * Math.sin(2 * M) + 0.000289 * Math.sin(3 * M);
  const omega = (125.04 - 1934.136 * T) * RAD;
  return wrap(L0 + C - 0.00569 - 0.00478 * Math.sin(omega));
}

export const TERMS = ['春分', '清明', '谷雨', '立夏', '小满', '芒种', '夏至', '小暑', '大暑', '立秋', '处暑', '白露', '秋分', '寒露', '霜降', '立冬', '小雪', '大雪', '冬至', '小寒', '大寒', '立春', '雨水', '惊蛰'];
const TERM_LINES = {
  立春: '东风解冻，宜起一件新事。', 雨水: '草木萌动，慢慢来。', 惊蛰: '春雷响，该动一动了。', 春分: '昼夜各半，忙闲也各半。', 清明: '气清景明，出门走走。', 谷雨: '雨生百谷，种下的都在长。',
  立夏: '万物至此皆长大。', 小满: '小得盈满，不必求全。', 芒种: '忙着收，也忙着种。', 夏至: '白昼最长的一天。', 小暑: '暑气上来了，午后别硬撑。', 大暑: '一年最热，早晚做事。',
  立秋: '云天收夏色。', 处暑: '暑气到此为止。', 白露: '早晚添衣。', 秋分: '又是昼夜平分。', 寒露: '露气寒冷，早点睡。', 霜降: '秋天最后一个节气。',
  立冬: '冬藏，先把觉补回来。', 小雪: '天地闭藏，少应一件事。', 大雪: '夜读的好时候。', 冬至: '白昼从今天起一天比一天长。', 小寒: '最冷的时候，动一动。', 大寒: '一年将尽，回头看看。',
};
/** 今天所在的节气；isToday 表示交节就在今天（北京时间）。 */
export function solarTerm(ms) {
  const today = dayStart(ms);
  const index = Math.floor(sunLongitude(today + DAY - 1) / 15);
  let start = today;
  while (Math.floor(sunLongitude(start) / 15) === index && today - start < 20 * DAY) start -= DAY;
  const name = TERMS[index];
  return { name, line: TERM_LINES[name], since: Math.round((today - start) / DAY), isToday: start === today, next: TERMS[(index + 1) % 24] };
}
/** 冬至起九九八十一天。 */
export function nines(ms) {
  const today = dayStart(ms);
  for (let back = 0; back <= 81; back += 1) {
    const term = solarTerm(today - back * DAY);
    if (term.name === '冬至' && term.isToday) return back < 81 ? `${'一二三四五六七八九'[Math.floor(back / 9)]}九第${'一二三四五六七八九'[back % 9]}天` : '';
    if (!['冬至', '小寒', '大寒', '立春', '雨水', '惊蛰'].includes(term.name)) return '';
  }
  return '';
}

const LUNAR_DAY = ['初一', '初二', '初三', '初四', '初五', '初六', '初七', '初八', '初九', '初十', '十一', '十二', '十三', '十四', '十五', '十六', '十七', '十八', '十九', '二十', '廿一', '廿二', '廿三', '廿四', '廿五', '廿六', '廿七', '廿八', '廿九', '三十'];
const LUNAR_MONTH = { 1: '正月', 2: '二月', 3: '三月', 4: '四月', 5: '五月', 6: '六月', 7: '七月', 8: '八月', 9: '九月', 10: '十月', 11: '冬月', 12: '腊月' };
/** 这两个正月的朔日离半夜只差几分钟（2027-02-06 23:56，2030-02-03 00:07），浏览器自带的中国历差了一天，
 * 连春节都报错。按天文算法核过 2025 到 2036 年，只有这两处；照历书写死：正月初一、这个月几天、除夕。 */
const NEW_YEARS = [['2027-02-06', 30, '廿九'], ['2030-02-03', 29, '三十']];
/** 农历；浏览器不支持中国历时返回空串，不硬凑。 */
export function lunarDate(ms) {
  for (const [first, length, eve] of NEW_YEARS) {
    const nth = Math.round((dayStart(ms) - Date.parse(`${first}T00:00:00+08:00`)) / DAY);
    if (nth === -1) return `腊月${eve}`;
    if (nth >= 0 && nth < length) return `正月${LUNAR_DAY[nth]}`;
  }
  try {
    const parts = new Intl.DateTimeFormat('en-u-ca-chinese', { timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric' }).formatToParts(ms);
    const month = parts.find(part => part.type === 'month')?.value || '';
    const day = Number(parts.find(part => part.type === 'day')?.value);
    const number = parseInt(month, 10);
    if (!LUNAR_MONTH[number] || !LUNAR_DAY[day - 1]) return '';
    return `${/bis|闰/.test(month) ? '闰' : ''}${LUNAR_MONTH[number]}${LUNAR_DAY[day - 1]}`;
  } catch { return ''; }
}

/**
 * 放假与调休，抄自国务院办公厅每年 11 月初发的通知：〔2025〕7 号、〔2026〕10 号。
 * 每行：节名，放假首日，末日，调休上班的日子。没有通知的年份什么都不标，不推算。
 */
const HOLIDAYS = [
  ['元旦', '2026-01-01', '2026-01-03', '2026-01-04'],
  ['春节', '2026-02-15', '2026-02-23', '2026-02-14', '2026-02-28'],
  ['清明', '2026-04-04', '2026-04-06'],
  ['劳动节', '2026-05-01', '2026-05-05', '2026-05-09'],
  ['端午', '2026-06-19', '2026-06-21'],
  ['中秋', '2026-09-25', '2026-09-27'],
  ['国庆', '2026-10-01', '2026-10-07', '2026-09-20', '2026-10-10'],
  ['元旦', '2027-01-01', '2027-01-03'],
  ['春节', '2027-02-05', '2027-02-13', '2027-01-31', '2027-02-14'],
  ['清明', '2027-04-03', '2027-04-05'],
  ['劳动节', '2027-05-01', '2027-05-05', '2027-05-08'],
  ['端午', '2027-06-09', '2027-06-09'],
  ['中秋', '2027-09-15', '2027-09-15'],
  ['国庆', '2027-10-01', '2027-10-07', '2027-09-26', '2027-10-09'],
];
/** 这天放不放假：off 是 rest（休）或 work（调休上班）；平常日子返回 null。 */
export function publicHoliday(ms) {
  const day = beijingDay(ms);
  for (const [name, from, to, ...work] of HOLIDAYS) {
    if (work.includes(day)) return { name, off: 'work', about: `${name}调休，这天上班` };
    if (day < from || day > to) continue;
    const nth = Math.round((Date.parse(day) - Date.parse(from)) / DAY) + 1; const all = Math.round((Date.parse(to) - Date.parse(from)) / DAY) + 1;
    return { name, off: 'rest', about: all > 1 ? `${name}放假第 ${nth} 天，共 ${all} 天` : `${name}放假` };
  }
  return null;
}
const FEASTS = { '01-01': '元旦', '05-01': '劳动节', '10-01': '国庆', 正月初一: '春节', 正月十五: '元宵', 五月初五: '端午', 七月初七: '七夕', 八月十五: '中秋', 九月初九: '重阳' };
/** 节日正日子的名字；不放假的传统节日也报。 */
export const festivalName = ms => FEASTS[beijingDay(ms).slice(5)] || FEASTS[lunarDate(ms)] || (lunarDate(ms + DAY) === '正月初一' ? '除夕' : '');

/** 太阳高度角（度）。没有选城市时按北京算，只用来给画面上色。 */
export const BEIJING = { lat: 39.9, lon: 116.4 };
export function sunAltitude(ms, { lat, lon } = BEIJING) {
  const T = centuries(ms);
  const lambda = sunLongitude(ms) * RAD;
  const epsilon = (23.4393 - 0.013 * T) * RAD;
  const declination = Math.asin(Math.sin(epsilon) * Math.sin(lambda));
  const ascension = Math.atan2(Math.cos(epsilon) * Math.sin(lambda), Math.cos(lambda));
  const sidereal = wrap(280.46061837 + 360.98564736629 * (ms / DAY + 2440587.5 - 2451545) + lon) * RAD;
  const angle = sidereal - ascension;
  return Math.asin(Math.sin(lat * RAD) * Math.sin(declination) + Math.cos(lat * RAD) * Math.cos(declination) * Math.cos(angle)) / RAD;
}
/** 当天的日出日落（毫秒）；极昼极夜时为 null。 */
export function sunTimes(ms, place = BEIJING) {
  const start = dayStart(ms); const step = 10 * MINUTE;
  let rise = null; let set = null; let before = sunAltitude(start, place) + 0.833;
  for (let at = start + step; at <= start + DAY; at += step) {
    const now = sunAltitude(at, place) + 0.833;
    if (before < 0 && now >= 0 && rise === null) rise = at - step * (now / (now - before));
    if (before >= 0 && now < 0) set = at - step * (now / (now - before));
    before = now;
  }
  return { rise, set };
}
/** 月相：phase 0 新月、0.5 满月；lit 是被照亮的比例。 */
export function moonPhase(ms) {
  const T = centuries(ms);
  const D = wrap(297.8501921 + 445267.1114034 * T);
  const M = wrap(357.5291092 + 35999.0502909 * T) * RAD;
  const Mm = wrap(134.9633964 + 477198.8675055 * T) * RAD;
  const elongation = wrap(D + 6.289 * Math.sin(Mm) - 2.1 * Math.sin(M) + 1.274 * Math.sin(2 * D * RAD - Mm) + 0.658 * Math.sin(2 * D * RAD) + 0.214 * Math.sin(2 * Mm));
  const phase = elongation / 360;
  const lit = (1 - Math.cos(elongation * RAD)) / 2;
  const name = lit < 0.02 ? '新月' : lit > 0.98 ? '满月' : phase < 0.24 ? '娥眉' : phase < 0.27 ? '上弦' : phase < 0.5 ? '盈凸' : phase < 0.73 ? '亏凸' : phase < 0.77 ? '下弦' : '残月';
  return { phase, lit, name };
}

// ---- 天光：太阳高度 → 画面的颜色 ----------------------------------------------------------------
const hex = value => [1, 3, 5].map(i => parseInt(value.slice(i, i + 2), 16) / 255);
const LIGHT = [
  { alt: -16, top: '#1d2a3b', low: '#3a4b60', tint: '#6d7f99', fog: '#4b5d74' },
  { alt: -7, top: '#3b4a61', low: '#a08d8c', tint: '#93a0b0', fog: '#8c8a92' },
  { alt: -1, top: '#a9b4b8', low: '#f0c39a', tint: '#e2cfbf', fog: '#efcfb1' },
  { alt: 7, top: '#d3ddda', low: '#f6e2c4', tint: '#f3e9d8', fog: '#f7ead4' },
  { alt: 22, top: '#dbe5e1', low: '#f5eddc', tint: '#f6efe1', fog: '#f8f1e3' },
];
export function lightAt(altitude, cloud = 0) {
  const last = LIGHT.length - 1;
  let i = 0; while (i < last - 1 && altitude > LIGHT[i + 1].alt) i += 1;
  const k = clamp((altitude - LIGHT[i].alt) / (LIGHT[i + 1].alt - LIGHT[i].alt));
  const mix = key => { const a = hex(LIGHT[i][key]); const b = hex(LIGHT[i + 1][key]); return a.map((v, j) => v + (b[j] - v) * k); };
  const out = { top: mix('top'), low: mix('low'), tint: mix('tint'), fog: mix('fog') };
  // 阴天：往当时亮度的灰里走
  for (const key of ['top', 'low', 'fog']) { const grey = out[key].reduce((a, b) => a + b, 0) / 3 * 0.94; out[key] = out[key].map(v => v + (grey - v) * 0.6 * cloud); }
  return { ...out, night: clamp((-2 - altitude) / 10), altitude };
}

// ---- 天气：Open-Meteo 的 WMO 代码 → 画面与一句话 ---------------------------------------------------------
export function weatherOf(code) {
  if (code === null || code === undefined) return null;
  if (code === 0) return { word: '晴', cloud: 0, rain: 0, snow: 0, mist: 0.1 };
  if (code <= 2) return { word: '晴间多云', cloud: 0.3, rain: 0, snow: 0, mist: 0.15 };
  if (code === 3) return { word: '阴', cloud: 0.85, rain: 0, snow: 0, mist: 0.3 };
  if (code === 45 || code === 48) return { word: '雾', cloud: 0.7, rain: 0, snow: 0, mist: 1 };
  if (code >= 51 && code <= 57) return { word: '毛毛雨', cloud: 0.8, rain: 0.3, snow: 0, mist: 0.6 };
  if (code >= 61 && code <= 67) return { word: code >= 65 ? '大雨' : code >= 63 ? '中雨' : '小雨', cloud: 0.9, rain: code >= 65 ? 1 : code >= 63 ? 0.7 : 0.45, snow: 0, mist: 0.5 };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { word: code === 75 || code === 86 ? '大雪' : '雪', cloud: 0.7, rain: 0, snow: code === 75 || code === 86 ? 1 : 0.6, mist: 0.4 };
  if (code >= 80 && code <= 82) return { word: '阵雨', cloud: 0.7, rain: code === 82 ? 1 : 0.6, snow: 0, mist: 0.35 };
  if (code >= 95) return { word: '雷雨', cloud: 1, rain: 1, snow: 0, mist: 0.4 };
  return { word: '多云', cloud: 0.5, rain: 0, snow: 0, mist: 0.2 };
}
export const almanacDay = beijingDay;
export { HOUR, OFFSET };
