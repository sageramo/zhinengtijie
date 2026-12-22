/**
 * 天气（v4）：浏览器直接问 Open-Meteo（免费、无需密钥），只发城市的坐标，不经过司序的服务器，也不用定位权限。
 * 城市由用户自己从列表里选；没选就没有天气，画面按晴天、北京的日出日落来画。
 */
import { DAY, HOUR, beijingClock, dayStart } from './life-core.js';
import { weatherOf } from './almanac.js';

export const CITIES = [
  ['北京', 39.9, 116.4], ['上海', 31.2, 121.5], ['天津', 39.1, 117.2], ['重庆', 29.6, 106.5], ['广州', 23.1, 113.3], ['深圳', 22.5, 114.1], ['杭州', 30.3, 120.2], ['南京', 32.1, 118.8], ['苏州', 31.3, 120.6], ['武汉', 30.6, 114.3], ['成都', 30.7, 104.1], ['西安', 34.3, 108.9],
  ['长沙', 28.2, 113.0], ['郑州', 34.7, 113.6], ['合肥', 31.8, 117.2], ['济南', 36.7, 117.0], ['青岛', 36.1, 120.4], ['沈阳', 41.8, 123.4], ['大连', 38.9, 121.6], ['长春', 43.9, 125.3], ['哈尔滨', 45.8, 126.6], ['石家庄', 38.0, 114.5], ['太原', 37.9, 112.6], ['呼和浩特', 40.8, 111.7],
  ['南昌', 28.7, 115.9], ['福州', 26.1, 119.3], ['厦门', 24.5, 118.1], ['南宁', 22.8, 108.3], ['海口', 20.0, 110.3], ['贵阳', 26.6, 106.7], ['昆明', 25.0, 102.7], ['拉萨', 29.7, 91.1], ['兰州', 36.1, 103.8], ['西宁', 36.6, 101.8], ['银川', 38.5, 106.2], ['乌鲁木齐', 43.8, 87.6],
  ['香港', 22.3, 114.2], ['澳门', 22.2, 113.5], ['台北', 25.0, 121.6],
].map(([name, lat, lon]) => ({ name, lat, lon }));

const KEY = 'sixu.sky.v1';
const FRESH = HOUR;
const num = value => (Number.isFinite(value) ? value : null);
/** 只留用得到的字段；形状不对就当没有，不猜。 */
export function readForecast(raw, now) {
  const hours = (raw?.hourly?.time || []).map((time, i) => ({ at: Date.parse(`${time}:00+08:00`), temp: num(raw.hourly.temperature_2m?.[i]), code: num(raw.hourly.weather_code?.[i]), wet: num(raw.hourly.precipitation_probability?.[i]) })).filter(hour => Number.isFinite(hour.at));
  const days = (raw?.daily?.time || []).map((time, i) => ({ day: Date.parse(`${time}T00:00:00+08:00`), code: num(raw.daily.weather_code?.[i]), high: num(raw.daily.temperature_2m_max?.[i]), low: num(raw.daily.temperature_2m_min?.[i]), wet: num(raw.daily.precipitation_probability_max?.[i]) })).filter(day => Number.isFinite(day.day));
  if (!raw?.current || num(raw.current.weather_code) === null || !days.length) return null;
  return { at: now, now: { temp: num(raw.current.temperature_2m), feels: num(raw.current.apparent_temperature), code: raw.current.weather_code }, hours, days };
}
export function createSky({ storage, fetcher = (...args) => fetch(...args), clock = Date.now }) {
  let held = null;
  try { held = JSON.parse(storage?.getItem(KEY) || 'null'); } catch { held = null; }
  let busy = null; let busyFor = '';
  const same = city => held?.city === city?.name;
  return {
    /** 手上最新的一份，超过 6 小时就不再拿来说“现在”。 */
    peek: city => (city && same(city) && held.sky && clock() - held.sky.at < 6 * HOUR ? held.sky : null),
    async refresh(city) {
      if (!city) return null;
      if (same(city) && held.sky && clock() - held.sky.at < FRESH) return held.sky;
      if (busy && busyFor === city.name) return busy; // 换了城市就另问，不拿上一座城的答案
      busyFor = city.name;
      const query = new URLSearchParams({ latitude: city.lat.toFixed(1), longitude: city.lon.toFixed(1), timezone: 'Asia/Shanghai', forecast_days: '7', current: 'temperature_2m,apparent_temperature,weather_code', hourly: 'temperature_2m,precipitation_probability,weather_code', daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max' });
      const asked = (async () => {
        const response = await fetcher(`https://api.open-meteo.com/v1/forecast?${query}`, { referrerPolicy: 'no-referrer', credentials: 'omit', signal: AbortSignal.timeout?.(9000) });
        if (!response.ok) throw new Error(`天气服务返回 ${response.status}`);
        const sky = readForecast(await response.json(), clock());
        if (!sky) throw new Error('天气数据看不懂');
        if (busyFor !== city.name) return sky; // 问的路上又换了城市，这份不留
        held = { city: city.name, sky };
        try { storage?.setItem(KEY, JSON.stringify(held)); } catch { /* 存不下就下次再问 */ }
        return sky;
      })().finally(() => { if (busy === asked) busy = null; });
      busy = asked;
      return asked;
    },
  };
}
/** 今天剩下的时间里值得说的一句：先说雨雪，再说冷热。 */
export function skyLine(sky, now) {
  if (!sky) return '';
  const today = sky.days.find(day => day.day === dayStart(now));
  const ahead = sky.hours.filter(hour => hour.at > now - HOUR && hour.at < dayStart(now) + DAY);
  const wet = ahead.find(hour => hour.wet >= 50 && (weatherOf(hour.code)?.rain || weatherOf(hour.code)?.snow));
  const falling = weatherOf(sky.now.code);
  if (wet && !falling.rain && !falling.snow) return `${beijingClock(wet.at)} 前后有${weatherOf(wet.code).snow ? '雪' : '雨'}，出门带伞`;
  if (falling.rain || falling.snow) { const stop = ahead.find(hour => hour.at > now && !weatherOf(hour.code)?.rain && !weatherOf(hour.code)?.snow); return stop ? `约 ${beijingClock(stop.at)} 停` : '今天不会停，路上当心'; }
  if (today && today.high !== null && today.low !== null) return today.low <= -5 ? `最低 ${Math.round(today.low)}°，多穿一层` : today.high >= 33 ? `最高 ${Math.round(today.high)}°，避开正午` : `${Math.round(today.low)}° 到 ${Math.round(today.high)}°`;
  return '';
}
/** 给议序用：哪几天不适合出门运动。 */
export const wetDays = sky => (sky ? Object.fromEntries(sky.days.map(day => [day.day, { wet: day.wet >= 60 }])) : null);
