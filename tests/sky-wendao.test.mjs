import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyLife, putRecord } from '../life-core.js';
import { createSky, readForecast, skyLine, wetDays } from '../sky.js';
import { choose, gist, rank, taste, wants } from '../wendao.js';
const NOW = Date.parse('2026-12-22T14:20:00+08:00');
const raw = ({ code = 3, later = 61, wet = 80 } = {}) => ({ current: { temperature_2m: 1.2, apparent_temperature: -2, weather_code: code },
  hourly: { time: Array.from({ length: 24 }, (_, h) => `2026-12-22T${String(h).padStart(2, '0')}:00`), temperature_2m: Array(24).fill(1), precipitation_probability: Array.from({ length: 24 }, (_, h) => (h >= 18 ? wet : 0)), weather_code: Array.from({ length: 24 }, (_, h) => (h >= 18 ? later : code)) },
  daily: { time: ['2026-12-22', '2026-12-23'], weather_code: [later, 0], temperature_2m_max: [4, 6], temperature_2m_min: [-3, -2], precipitation_probability_max: [wet, 0] } });

test('the forecast is reduced to what is used, and the line says the next useful thing', () => {
  const sky = readForecast(raw(), NOW);
  assert.match(skyLine(sky, NOW), /18:00 前后有雨/);
  assert.match(skyLine(readForecast(raw({ later: 3, wet: 0 }), NOW), NOW), /-3° 到 4°/);
  assert.match(skyLine(readForecast(raw({ code: 71, later: 3, wet: 0 }), NOW), NOW), /18:00 停/);
  assert.equal(readForecast({}, NOW), null); assert.equal(skyLine(null, NOW), '');
  assert.deepEqual(Object.values(wetDays(sky)).map(day => day.wet), [true, false]);
});
test('weather is asked for by rounded city coordinates only, cached for an hour, and never invented', async () => {
  const calls = []; let ok = true; const map = new Map(); let now = NOW;
  const sky = createSky({ storage: { getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) }, clock: () => now, fetcher: async (url, options) => { calls.push([url, options]); return ok ? { ok, json: async () => raw() } : { ok, status: 503 }; } });
  const city = { name: '北京', lat: 39.9042, lon: 116.4074 };
  assert.equal(await sky.refresh(null), null); assert.equal(calls.length, 0); assert.equal(sky.peek(city), null);
  await sky.refresh(city); await sky.refresh(city); assert.equal(calls.length, 1);
  const url = new URL(calls[0][0]); assert.equal(url.host, 'api.open-meteo.com'); assert.equal(url.searchParams.get('latitude'), '39.9'); assert.equal(calls[0][1].referrerPolicy, 'no-referrer');
  now += 2 * 3600000; ok = false; await assert.rejects(sky.refresh(city)); assert.ok(sky.peek(city)); now += 5 * 3600000; assert.equal(sky.peek(city), null);
});
const paper = (id, title, summary = '', days = 0) => ({ id, title, summary, published: new Date(NOW - days * 86400000).toISOString() });
const POOL = [paper('1', 'OpenPolicy: A Vision-Language-Action Model for Dexterous Manipulation'), paper('2', 'A Vision-Language-Action Model for Dexterous Manipulation in Kitchens'), paper('3', 'Gaussian Splatting for Robot Pose Estimation', 'We study 3D reconstruction.'), paper('4', 'Tax Policy and Regional Growth'), paper('5', 'Embodied agents at home', '', 60)];
test('papers match the chosen fields, say why, and do not repeat each other', () => {
  const life = emptyLife('t'); const topics = ['embodied', 'vision3d'];
  assert.deepEqual(wants(topics).cats, ['cs.RO', 'cs.CV']);
  const list = rank(POOL, { life, topics, now: NOW }); assert.equal(list.at(-1).id === '4' || list.at(-2).id === '4', true); assert.ok(list.find(item => item.id === '1').why.includes('vision-language-action'));
  const three = choose(POOL, { life, topics, now: NOW }).map(item => item.id); assert.equal(three.length, 3); assert.ok(three.includes('3'), three.join());
  assert.deepEqual(wants(['quadruped']).cats.length, 4); assert.deepEqual(wants([]).cats, []);
});
test('feedback moves the ranking, seen papers disappear, and one click does not dominate', () => {
  let life = emptyLife('t'); [life] = putRecord(life, { kind: 'read', data: { title: POOL[0].title, ref: '1', verdict: 'skip' } }, NOW);
  const once = rank(POOL, { life, topics: ['embodied'], now: NOW }); assert.ok(!once.some(item => item.id === '1')); assert.equal(once[0].id, '2');
  for (let i = 0; i < 8; i += 1) [life] = putRecord(life, { kind: 'read', data: { title: `Dexterous manipulation kitchens study ${i}`, ref: `x${i}`, verdict: 'skip' } }, NOW + i);
  assert.ok(taste(life).get('dexterous') < taste(life).get('model') || !taste(life).has('model'));
  const after = rank(POOL, { life, topics: ['embodied'], now: NOW }); assert.ok(after.find(item => item.id === '2').score < once.find(item => item.id === '2').score);
});
test('the gist keeps whole sentences', () => { assert.equal(gist('One thing. Two things. Three things.'), 'One thing. Two things.'); assert.ok(gist('x '.repeat(400)).endsWith('…')); });
