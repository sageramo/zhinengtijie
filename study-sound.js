/**
 * 书斋里的声音（v4.2）：全部当场合成，没有一个音频文件，也就没有版权和流量的事。
 *
 * 琴：拨弦模型（Karplus–Strong）先算好五声音阶里的每一根弦，再由一个小作曲器随手弹：两三个音一句，句间留白，
 *     每四句换一次主音，所以听一下午也不会循环。
 * 拍：很轻的鼓、底噪和垫着的和弦，跟琴用同一个调、同一个速度。
 * 雨 / 风 / 火 / 虫：滤过的噪声加随机的滴、噼啪和虫鸣。
 */
export const VOICES = [
  { id: 'qin', name: '琴', level: 0.55 },
  { id: 'beat', name: '慢拍', level: 0 },
  { id: 'rain', name: '檐雨', level: 0 },
  { id: 'wind', name: '松风', level: 0 },
  { id: 'fire', name: '炉火', level: 0 },
  { id: 'crickets', name: '夜虫', level: 0 },
];
export const defaultLevels = () => Object.fromEntries(VOICES.map(voice => [voice.id, voice.level]));
export const cleanLevels = raw => Object.fromEntries(VOICES.map(voice => { const n = Number(raw?.[voice.id]); return [voice.id, Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : voice.level]; }));

const BEAT = 60 / 66; // 每分钟 66 拍
const MODES = [0, -5, -3, 2]; // 主音在 D 宫上下挪，几个调共用大半的音，换过去不突兀
const PENTA = [0, 2, 4, 7, 9];
const hz = semis => 146.83 * 2 ** (semis / 12); // D3 为 0

/** 一根弦：噪声进环，环长定音高，每圈磨掉一点高频。返回 [-1,1] 的采样。 */
export function pluck(freq, rate, seconds = 3.4, random = Math.random) {
  const size = Math.floor(rate * seconds); const out = new Float32Array(size);
  const period = rate / freq; const n = Math.max(2, Math.floor(period)); const ring = new Float32Array(n + 1);
  let low = 0; for (let i = 0; i <= n; i += 1) { low += 0.42 * ((random() * 2 - 1) - low); ring[i] = low; } // 指肉拨的，不要指甲
  const keep = 0.9965 - Math.min(0.004, freq / 260000); let at = 0; let peak = 0.0001;
  for (let i = 0; i < size; i += 1) {
    const next = (at + 1) % n; const value = ring[at];
    ring[at] = keep * (0.5 * value + 0.5 * ring[next]);
    out[i] = value; peak = Math.max(peak, Math.abs(value)); at = next;
  }
  for (let i = 0; i < size; i += 1) { const tail = Math.min(1, (size - i) / (rate * 0.4)); const head = Math.min(1, i / (rate * 0.003)); out[i] = (out[i] / peak) * tail * head; }
  return out;
}

/** 弹一句：在五声里走两到五步，偶尔跳八度；落在主音或徵音上。返回 [{ step, at, soft }]，step 是五声音阶上的级数。 */
export function phrase(random = Math.random, from = 5) {
  const count = 2 + Math.floor(random() * 4); const notes = []; let step = from; let at = 0;
  for (let i = 0; i < count; i += 1) {
    if (i) step += [-2, -1, -1, 1, 1, 2, 5, -5][Math.floor(random() * (i > 1 ? 8 : 6))];
    if (i === count - 1) step = Math.round(step / 5) * 5 + (random() < 0.35 ? 3 : 0);
    step = Math.max(0, Math.min(13, step));
    notes.push({ step, at, soft: 0.55 + random() * 0.45 });
    if (random() < 0.22) notes.push({ step: Math.max(0, step - 5), at: at + 0.06, soft: 0.4 }); // 带一根低八度的散音
    at += [0.5, 1, 1, 1.5, 2][Math.floor(random() * 5)];
  }
  return { notes, beats: Math.ceil(at) + 2 + Math.floor(random() * 4) };
}

export function createStudySound(win = globalThis.window, { Context = win?.AudioContext || win?.webkitAudioContext || null } = {}) {
  let ac = null; let master = null; let room = null; let noise = null; let timer = 0; let resting = 0;
  const levels = defaultLevels(); const rails = new Map(); const strings = new Map();
  let nextNote = 0; let nextBar = 0; let bar = 0; let key = 0; let phrases = 0; let step = 5; let nextDrop = 0; let nextCrack = 0; let nextChirp = 0;

  function wake() {
    if (!Context) return null;
    if (!ac) {
      ac = new Context(); const rate = ac.sampleRate;
      master = ac.createGain(); master.gain.value = 0.9;
      const press = ac.createDynamicsCompressor(); press.threshold.value = -16; press.ratio.value = 3; const lid = ac.createDynamicsCompressor(); lid.threshold.value = -4; lid.knee.value = 0; lid.ratio.value = 20; lid.attack.value = 0.002; lid.release.value = 0.12; const trim = ac.createGain(); trim.gain.value = 0.72; master.connect(press).connect(lid).connect(trim).connect(ac.destination); // 六样全开也不破音
      noise = ac.createBuffer(1, rate * 4, rate); const data = noise.getChannelData(0);
      let a = 0; let b = 0; let c = 0;
      for (let i = 0; i < data.length; i += 1) { const w = Math.random() * 2 - 1; a = 0.99765 * a + w * 0.099; b = 0.963 * b + w * 0.2965; c = 0.57 * c + w * 1.0527; data[i] = (a + b + c + w * 0.1848) * 0.13; }
      const echo = ac.createBuffer(2, Math.floor(rate * 2.4), rate); // 屋子的回声
      for (let ch = 0; ch < 2; ch += 1) { const wave = echo.getChannelData(ch); let soft = 0; for (let i = 0; i < wave.length; i += 1) { soft += 0.35 * ((Math.random() * 2 - 1) - soft); wave[i] = soft * (1 - i / wave.length) ** 2.6; } }
      room = ac.createConvolver(); room.buffer = echo; const wet = ac.createGain(); wet.gain.value = 0.55; room.connect(wet).connect(master);
    }
    if (ac.state === 'suspended') ac.resume?.().catch?.(() => {});
    return ac;
  }
  const loop = () => { const source = ac.createBufferSource(); source.buffer = noise; source.loop = true; source.loopStart = Math.random(); source.start(0, Math.random() * 3); return source; };
  const filter = (type, frequency, q = 0.7) => { const node = ac.createBiquadFilter(); node.type = type; node.frequency.value = frequency; node.Q.value = q; return node; };
  function rail(name) {
    if (rails.has(name)) return rails.get(name);
    const gain = ac.createGain(); gain.gain.value = 0; gain.connect(master);
    if (name === 'qin' || name === 'beat') { const send = ac.createGain(); send.gain.value = name === 'qin' ? 0.8 : 0.25; gain.connect(send).connect(room); }
    if (name === 'rain') { loop().connect(filter('bandpass', 1400, 0.5)).connect(gain); const patter = ac.createGain(); patter.gain.value = 0.5; loop().connect(filter('highpass', 4200, 0.4)).connect(patter).connect(gain); }
    if (name === 'wind') { const tone = filter('lowpass', 420, 1.1); const sway = ac.createOscillator(); const depth = ac.createGain(); sway.frequency.value = 0.11; depth.gain.value = 190; sway.connect(depth).connect(tone.frequency); sway.start(); loop().connect(tone).connect(gain); }
    if (name === 'fire') loop().connect(filter('lowpass', 190)).connect(gain);
    if (name === 'beat') { const hiss = ac.createGain(); hiss.gain.value = 0.05; loop().connect(filter('highpass', 2600, 0.3)).connect(hiss).connect(gain); }
    rails.set(name, gain); return gain;
  }
  function tone(name, { type = 'sine', from, to = from, at, length, peak, attack = 0.005, through = null }) {
    const wave = ac.createOscillator(); const gain = ac.createGain(); wave.type = type; wave.frequency.setValueAtTime(from, at); if (to !== from) wave.frequency.exponentialRampToValueAtTime(to, at + length * 0.6);
    gain.gain.setValueAtTime(0.0001, at); gain.gain.exponentialRampToValueAtTime(peak, at + attack); gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    (through ? wave.connect(through) : wave).connect(gain).connect(rail(name)); wave.start(at); wave.stop(at + length + 0.05);
  }
  function hit(name, { at, length, peak, type, frequency, q }) {
    const source = ac.createBufferSource(); source.buffer = noise; const gain = ac.createGain();
    gain.gain.setValueAtTime(peak, at); gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    source.connect(filter(type, frequency, q)).connect(gain).connect(rail(name)); source.start(at, Math.random() * 3); source.stop(at + length + 0.02);
  }
  const semis = level => key + PENTA[level % 5] + 12 * Math.floor(level / 5);
  function string(level, at, soft) {
    const pitch = semis(level); let buffer = strings.get(pitch);
    if (!buffer) { const wave = pluck(hz(pitch), ac.sampleRate); buffer = ac.createBuffer(1, wave.length, ac.sampleRate); buffer.getChannelData(0).set(wave); strings.set(pitch, buffer); }
    const source = ac.createBufferSource(); source.buffer = buffer; const gain = ac.createGain(); gain.gain.value = soft * 0.5;
    source.connect(filter('lowpass', 1500 + soft * 1400)).connect(gain).connect(rail('qin')); source.start(at);
  }

  /** 每 250 毫秒看一眼，把接下来一秒半的声音排好；标签页在后台时定时器会变慢，所以多排一点。 */
  function schedule() {
    const now = ac.currentTime; const ahead = now + (win.document?.hidden ? 4 : 1.5);
    if (levels.qin > 0) {
      if (nextNote < now) nextNote = now + 0.2;
      while (nextNote < ahead) {
        const line = phrase(Math.random, step); for (const note of line.notes) string(note.step, nextNote + note.at * BEAT + Math.random() * 0.018, note.soft);
        step = line.notes.at(-1).step; nextNote += line.beats * BEAT; phrases += 1;
        if (phrases % 4 === 0 && !(levels.beat > 0)) key = MODES[Math.floor(Math.random() * MODES.length)];
      }
    }
    if (levels.beat > 0) {
      if (nextBar < now) nextBar = now + 0.2;
      while (nextBar < ahead) {
        const t = nextBar; const swing = BEAT * 0.09;
        for (const [beat, peak] of [[0, 0.5], [2.5, 0.3]]) tone('beat', { from: 96, to: 44, at: t + beat * BEAT, length: 0.34, peak });
        for (const beat of [1, 3]) hit('beat', { at: t + beat * BEAT, length: 0.13, peak: 0.32, type: 'bandpass', frequency: 1500, q: 0.6 });
        for (let i = 0; i < 8; i += 1) if (Math.random() < 0.86) hit('beat', { at: t + i * BEAT / 2 + (i % 2 ? swing : 0), length: 0.04, peak: i % 2 ? 0.1 : 0.16, type: 'highpass', frequency: 7000, q: 0.5 });
        const chord = [[0, 7, 11, 16], [-3, 4, 7, 12], [-7, 0, 4, 9], [-5, 2, 5, 11]][bar % 4];
        for (const pitch of chord) tone('beat', { type: 'triangle', from: hz(key + pitch), at: t, length: BEAT * 4.1, peak: 0.045, attack: 0.5 });
        nextBar += BEAT * 4; bar += 1;
      }
    }
    if (levels.rain > 0) { if (nextDrop < now) nextDrop = now; while (nextDrop < ahead) { const f = 900 + Math.random() * 1600; tone('rain', { from: f, to: f * 1.5, at: nextDrop, length: 0.05, peak: 0.02 + Math.random() * 0.07 }); nextDrop += 0.05 + Math.random() * 0.4; } }
    if (levels.fire > 0) { if (nextCrack < now) nextCrack = now; while (nextCrack < ahead) { hit('fire', { at: nextCrack, length: 0.012 + Math.random() * 0.05, peak: 0.3 + Math.random() * 0.9, type: 'bandpass', frequency: 1200 + Math.random() * 3200, q: 1.4 }); nextCrack += Math.random() < 0.25 ? 0.03 + Math.random() * 0.08 : 0.25 + Math.random() * 1.3; } }
    if (levels.crickets > 0) { if (nextChirp < now) nextChirp = now; while (nextChirp < ahead) { const f = 4100 + Math.random() * 500; for (let i = 0; i < 3; i += 1) tone('crickets', { from: f, at: nextChirp + i * 0.055, length: 0.045, peak: 0.05 }); nextChirp += 0.55 + Math.random() * 1.1; } }
  }
  const SCALE = { qin: 2, beat: 1.4, rain: 0.7, wind: 0.5, fire: 0.55, crickets: 3.4 }; // 离线渲染量过：同一格音量听着差不多响
  function apply() {
    if (!ac) return;
    for (const { id } of VOICES) { if (!levels[id] && !rails.has(id)) continue; rail(id).gain.setTargetAtTime(levels[id] ** 1.6 * SCALE[id], ac.currentTime, 0.25); }
    const wanted = Object.values(levels).some(Boolean);
    if (wanted && !timer) { schedule(); timer = win.setInterval(schedule, 250); }
    if (!wanted && timer) { win.clearInterval(timer); timer = 0; }
  }
  return {
    supported: () => Boolean(Context),
    levels: () => ({ ...levels }),
    set(name, value) { if (!(name in levels)) return; levels[name] = Math.max(0, Math.min(1, Number(value) || 0)); if (timer || rails.size) apply(); },
    play(next = levels) { Object.assign(levels, cleanLevels(next)); win.clearTimeout(resting); if (!wake()) return; master.gain.setTargetAtTime(0.9, ac.currentTime, 0.3); apply(); },
    /** 静下来：声音先淡出，再停掉排程，别留着一个空转的定时器。 */
    hush() { if (!ac) return; master.gain.setTargetAtTime(0, ac.currentTime, 0.25); resting = win.setTimeout(() => { if (timer) { win.clearInterval(timer); timer = 0; } ac.suspend?.().catch?.(() => {}); }, 1200); },
    /** 一声磬：到点、坐满都用它，坐满多敲一下。 */
    chime(times = 1) {
      win.clearTimeout(resting); if (!wake()) return; const muted = master.gain.value < 0.05; if (muted) master.gain.setTargetAtTime(0.9, ac.currentTime, 0.02);
      const at = ac.currentTime + 0.05; for (let n = 0; n < times; n += 1) for (const [f, peak, length] of [[523.3, 0.16, 3.6], [1254, 0.07, 2.4], [2210, 0.03, 1.4]]) {
        const wave = ac.createOscillator(); const gain = ac.createGain(); const t = at + n * 1.3; wave.frequency.value = f * (1 + n * 0.0015);
        gain.gain.setValueAtTime(0.0001, t); gain.gain.exponentialRampToValueAtTime(peak, t + 0.012); gain.gain.exponentialRampToValueAtTime(0.0001, t + length); wave.connect(gain); gain.connect(master); gain.connect(room); wave.start(t); wave.stop(t + length + 0.05);
      }
    },
    close() { win.clearTimeout(resting); if (timer) win.clearInterval(timer); timer = 0; ac?.close?.().catch?.(() => {}); ac = null; rails.clear(); strings.clear(); },
  };
}
