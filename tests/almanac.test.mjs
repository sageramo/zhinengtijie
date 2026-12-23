import test from 'node:test';
import assert from 'node:assert/strict';
import { beijingClock } from '../life-core.js';
import { festivalName, lightAt, lunarDate, moonPhase, nines, publicHoliday, solarTerm, sunAltitude, sunTimes, weatherOf } from '../almanac.js';
const at = text => Date.parse(`${text}+08:00`);

test('solar terms land on the published Beijing dates', () => {
  // 日期取自紫金山天文台历表的公开日期
  for (const [day, name] of [['2026-12-22', '冬至'], ['2026-02-04', '立春'], ['2026-03-20', '春分'], ['2026-06-21', '夏至'], ['2026-09-23', '秋分'], ['2025-12-21', '冬至'], ['2024-02-04', '立春'], ['2026-04-05', '清明']]) {
    const term = solarTerm(at(`${day}T09:00:00`));
    assert.deepEqual([term.name, term.isToday], [name, true], day);
    assert.equal(solarTerm(at(`${day}T00:10:00`) - 3600000).isToday, false, `${day} eve`);
  }
  const mid = solarTerm(at('2026-12-15T12:00:00'));
  assert.deepEqual([mid.name, mid.since, mid.next], ['大雪', 8, '冬至']);
});

test('the nine nines start at 冬至 and end after 81 days', () => {
  assert.equal(nines(at('2026-12-22T08:00:00')), '一九第一天');
  assert.equal(nines(at('2026-12-31T08:00:00')), '二九第一天');
  assert.equal(nines(at('2027-03-12T08:00:00')), '九九第九天');
  assert.equal(nines(at('2027-03-13T08:00:00')), '');
  assert.equal(nines(at('2026-10-01T08:00:00')), '');
});

test('sunrise, sunset and altitude match Beijing on known days', () => {
  const winter = sunTimes(at('2026-12-22T12:00:00'));
  assert.ok(Math.abs(winter.rise - at('2026-12-22T07:33:00')) < 5 * 60000, beijingClock(winter.rise));
  assert.ok(Math.abs(winter.set - at('2026-12-22T16:53:00')) < 5 * 60000, beijingClock(winter.set));
  const summer = sunTimes(at('2026-06-21T12:00:00'));
  assert.ok(Math.abs(summer.rise - at('2026-06-21T04:46:00')) < 5 * 60000, beijingClock(summer.rise));
  assert.ok(Math.abs(sunAltitude(at('2026-06-21T12:16:00')) - 73.5) < 0.6);
  assert.ok(sunAltitude(at('2026-12-22T00:00:00')) < -60);
});

test('the moon is new and full on known dates, and lunar dates read naturally', () => {
  assert.ok(moonPhase(at('2026-02-17T20:01:00')).lit < 0.01); // 丙午年正月初一，朔
  assert.ok(moonPhase(at('2026-03-03T19:38:00')).lit > 0.995); // 月全食
  assert.equal(lunarDate(at('2026-02-17T12:00:00')), '正月初一');
  assert.equal(lunarDate(at('2026-09-25T12:00:00')), '八月十五');
});

test('light darkens with the sun and greys under cloud', () => {
  const sum = color => color.reduce((a, b) => a + b, 0);
  assert.ok(sum(lightAt(-20).tint) < sum(lightAt(0).tint) && sum(lightAt(0).tint) < sum(lightAt(40).tint));
  assert.equal(lightAt(30).night, 0);
  assert.equal(lightAt(-20).night, 1);
  const spread = color => Math.max(...color) - Math.min(...color);
  assert.ok(spread(lightAt(-1, 1).low) < spread(lightAt(-1, 0).low));
  assert.equal(weatherOf(null), null);
  assert.ok(weatherOf(65).rain > weatherOf(61).rain && weatherOf(73).snow > 0 && weatherOf(0).word === '晴');
});

test('放假与调休按国务院办公厅的通知标；没有通知的年份不标', () => {
  const at = day => Date.parse(`${day}T12:00:00+08:00`); const off = day => publicHoliday(at(day))?.off || '';
  const days = (year, kind) => Array.from({ length: 366 }, (_, i) => new Date(Date.UTC(year, 0, 1 + i)).toISOString().slice(0, 10)).filter(day => day.startsWith(String(year)) && off(day) === kind);
  // 两份通知写明的天数：3+9+3+5+3+3+7 与 3+9+3+5+1+1+7
  assert.deepEqual([2026, 2027, 2028].map(year => days(year, 'rest').length), [33, 29, 0]);
  assert.deepEqual(days(2026, 'work'), ['2026-01-04', '2026-02-14', '2026-02-28', '2026-05-09', '2026-09-20', '2026-10-10']);
  assert.deepEqual(days(2027, 'work'), ['2027-01-31', '2027-02-14', '2027-05-08', '2027-09-26', '2027-10-09']);
  for (const day of [...days(2026, 'work'), ...days(2027, 'work')]) assert.ok([0, 6].includes(new Date(day).getUTCDay()), `${day} 调休上班的都是周末`);
  assert.equal(publicHoliday(at('2027-02-05')).about, '春节放假第 1 天，共 9 天'); assert.equal(publicHoliday(at('2027-06-09')).about, '端午放假'); assert.equal(publicHoliday(at('2027-01-31')).about, '春节调休，这天上班');
  // 浏览器自带的中国历把这两个春节报错了一天，照历书改过；前后的月份仍接得上
  assert.deepEqual(['2027-02-05', '2027-02-06', '2027-02-20', '2027-03-07', '2027-03-08', '2030-02-02', '2030-02-03', '2030-03-03', '2030-03-04'].map(day => lunarDate(at(day))), ['腊月廿九', '正月初一', '正月十五', '正月三十', '二月初一', '腊月三十', '正月初一', '正月廿九', '二月初一']);
  // 历书算出的正日子，与通知里的假期对得上
  assert.deepEqual(['2027-01-01', '2027-02-05', '2027-02-06', '2027-05-01', '2027-06-09', '2027-09-15', '2027-10-01', '2026-12-23'].map(day => festivalName(at(day))), ['元旦', '除夕', '春节', '劳动节', '端午', '中秋', '国庆', '']);
});
