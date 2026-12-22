import test from 'node:test';
import assert from 'node:assert/strict';
import { beijingClock } from '../life-core.js';
import { lightAt, lunarDate, moonPhase, nines, solarTerm, sunAltitude, sunTimes, weatherOf } from '../almanac.js';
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
