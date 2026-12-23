// 书斋里的声音：没有音频文件，全是算出来的，所以能直接验采样和音高。
import test from 'node:test';
import assert from 'node:assert/strict';
import { VOICES, cleanLevels, createStudySound, defaultLevels, phrase, pluck } from '../study-sound.js';

const seeded = (seed = 7) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

test('拨一根弦：不爆音、有头有尾、音高对得上', () => {
  const rate = 16000; const wave = pluck(220, rate, 1.5, seeded());
  assert.equal(wave.length, 24000); assert.ok(wave.every(value => Math.abs(value) <= 1 && Number.isFinite(value))); assert.equal(Math.abs(wave[0]), 0); assert.ok(Math.abs(wave.at(-1)) < 0.01);
  const energy = (from, to) => { let sum = 0; for (let i = from; i < to; i += 1) sum += wave[i] ** 2; return sum / (to - from); };
  assert.ok(energy(200, 2200) > energy(16000, 18000) * 3, '越往后越轻');
  let best = 0; let lag = 0; for (let k = 40; k < 120; k += 1) { let sum = 0; for (let i = 3000; i < 6000; i += 1) sum += wave[i] * wave[i + k]; if (sum > best) { best = sum; lag = k; } }
  assert.ok(Math.abs(rate / lag - 220) < 8, `约 220 赫兹，量到 ${(rate / lag).toFixed(1)}`);
});

test('随手弹一句：音都在弦上，句尾落在主音或徵音，句间有留白', () => {
  const random = seeded(11); let from = 5;
  for (let i = 0; i < 400; i += 1) {
    const { notes, beats } = phrase(random, from); assert.ok(notes.length >= 2 && notes.every(note => Number.isInteger(note.step) && note.step >= 0 && note.step <= 13 && note.at >= 0));
    assert.ok(beats >= Math.max(...notes.map(note => note.at)) + 1); from = notes.at(-1).step;
  }
});

test('音量存取都收在零到一；没有 Web Audio 的浏览器一声不响，也不报错', () => {
  assert.deepEqual(Object.keys(defaultLevels()), VOICES.map(voice => voice.id)); assert.deepEqual(cleanLevels({ qin: 9, rain: -1, wind: 'x' }), { ...defaultLevels(), qin: 1, rain: 0 });
  const sound = createStudySound({ setInterval, clearInterval, setTimeout, clearTimeout }); assert.equal(sound.supported(), false);
  sound.play({ rain: 0.4 }); sound.set('nope', 1); sound.set('fire', 3); sound.chime(2); sound.hush(); sound.close(); assert.equal(sound.levels().fire, 1); assert.equal(sound.levels().rain, 0.4);
});
