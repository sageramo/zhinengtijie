/**
 * 案头伴读 · 焚香专注台（依隙定香 + 书房声景 Web Audio 合成 + 晴昼/夜雨双境伴读界面）。
 * 纯状态与界面渲染脱离 DOM 依赖，可独立单测；音频能力在不支持 Web Audio 的环境中安全降级。
 */
const HOUR = 3600000;
const MINUTE = 60000;
const OFFSET = 8 * HOUR;

export const COMPANION_PRESETS = {
  study: [15, 25, 45, 60],
  leisure: [10, 20, 30, 45],
};

const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const localDateObj = ms => new Date(ms + OFFSET);
const clockText = ms => localDateObj(ms).toISOString().slice(11, 16);
const shortDayLabel = task => {
  const iso = task?.earliest_start_at || task?.deadline_at;
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return '';
  const ms = Date.parse(iso);
  const ymd = Number.isFinite(ms) ? localDateObj(ms).toISOString().slice(0, 10) : iso.slice(0, 10);
  const [, m, d] = ymd.split('-').map(Number);
  return (m && d) ? `（${m}月${d}日）` : '';
};
const clampStep5 = (mins, lo = 10, hi = 90) => Math.max(lo, Math.min(hi, Math.floor(mins / 5) * 5));

export function formatClock(totalSeconds) {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function resolveScene(preference = 'auto', nowMs = Date.now()) {
  if (preference === 'day' || preference === 'dusk' || preference === 'night') return preference;
  const d = localDateObj(nowMs);
  const hour = d.getUTCHours() + d.getUTCMinutes() / 60;
  if (hour >= 16 && hour < 18.75) return 'dusk';
  if (hour < 5.75 || hour >= 18.75) return 'night';
  return 'day';
}

export function companionWhisper({ mode = 'study', progress = 0, running = false, finished = false } = {}) {
  if (finished) {
    return mode === 'study'
      ? '这一炷香已尽，笔落纸静；记得饮水舒肩，已为你自动记入今日砚耕。'
      : '这一段听雨休歇刚好收尾，神思清明些了，可回到画卷看看下一件。';
  }
  if (!running && progress <= 0.001) {
    return mode === 'study'
      ? '竹影临窗，案头已为你备好纸墨。择一件事或一炷时长，按下便开香。'
      : '忙里偷闲不是虚度，坦荡歇一会，到点微磬轻响再回正轨。';
  }
  if (!running) {
    return '暂歇片刻也无妨，案前灯火与这一炷余香都还留在这里。';
  }
  if (mode === 'leisure') {
    if (progress < 0.5) return '檐雨敲竹，安心小憩或听曲，这段留白只归你自己。';
    if (progress < 0.85) return '半盏茶凉，微风刚好；再歇一会儿便轻身收心。';
    return '余香将尽，待清磬一声后，从容接回下一段日程。';
  }
  if (progress < 0.25) return '初香乍起，先写清最前头的两行，心自然就静下来了。';
  if (progress < 0.6) return '窗外山静竹微摇，我在案旁陪着你，一页一页慢慢推进。';
  if (progress < 0.9) return '香已燃过半，渐入佳境时最忌分神，一口气把这一块啃下来。';
  return '香将及末，正好收住当前这一个小节，不必匆忙赶工。';
}

/**
 * 依隙定香：结合当前时刻与画卷四层排程，为使用者推算最合适的一炷时长与转场余量。
 */
export function suggestGapSession(calendarResult, nowMs = Date.now(), rhythm = null) {
  const curHm = clockText(nowMs);
  const curWd = ((localDateObj(nowMs).getUTCDay() + 6) % 7) + 1;
  const inWin = list => (list || []).find(w => (!w.weekdays || w.weekdays.includes(curWd)) && curHm >= w.start && curHm < w.end);
  const hitFocus = inWin(rhythm?.focusWindows);
  const hitLow = !hitFocus ? inWin(rhythm?.lowWindows) : null;
  const rhythmNote = hitFocus
    ? `（正值你记住的专注时段 ${hitFocus.start}–${hitFocus.end}）`
    : hitLow
      ? `（眼下是你常易疲惫的 ${hitLow.start}–${hitLow.end}，节奏宜缓）`
      : '';
  if (calendarResult?.layers) {
    for (const block of calendarResult.layers.work || []) {
      const s = Date.parse(block.start);
      const e = Date.parse(block.end);
      if (Number.isFinite(s) && Number.isFinite(e) && s <= nowMs && nowMs < e) {
        const left = Math.floor((e - nowMs) / MINUTE);
        if (left >= 10) {
          const rec = clampStep5(left, 10, 90);
          return {
            kind: 'active_work',
            minutes: rec,
            gapMinutes: left,
            cushion: left - rec,
            taskId: block.task_id || null,
            taskTitle: block.title || '落笔事项',
            nextTitle: block.title || '落笔事项',
            nextClock: clockText(e),
            reason: `当前正处「${block.title || '落笔'}」排期窗口内（至 ${clockText(e)} 尚余 ${left} 分钟）${rhythmNote}，建议直接燃一炷 ${rec} 分钟专注香。`,
          };
        }
      }
    }
    const fixedUpcoming = [];
    for (const layer of ['routine', 'temporary', 'appointment']) {
      for (const item of calendarResult.layers[layer] || []) {
        const s = Date.parse(item.start);
        if (Number.isFinite(s) && s > nowMs && s <= nowMs + 6 * HOUR) {
          fixedUpcoming.push({ start: s, title: item.title || '既定事项' });
        }
      }
    }
    fixedUpcoming.sort((a, b) => a.start - b.start);
    if (fixedUpcoming.length) {
      const next = fixedUpcoming[0];
      const gap = Math.floor((next.start - nowMs) / MINUTE);
      if (gap >= 15 && gap <= 120) {
        const cushion = gap < 25 ? 5 : 8;
        const rec = clampStep5(gap - cushion, 10, 90);
        return {
          kind: 'before_fixed',
          minutes: rec,
          gapMinutes: gap,
          cushion: gap - rec,
          taskId: null,
          taskTitle: null,
          nextTitle: next.title,
          nextClock: clockText(next.start),
          reason: `距「${next.title}」（${clockText(next.start)}）尚余 ${gap} 分钟${rhythmNote}，宜燃一炷 ${rec} 分钟专注香，预留 ${gap - rec} 分钟收书转场。`,
        };
      }
    }
  }
  const baseMins = hitLow ? 25 : 45;
  return {
    kind: 'open',
    minutes: baseMins,
    gapMinutes: null,
    cushion: 0,
    taskId: null,
    taskTitle: null,
    nextTitle: null,
    nextClock: null,
    reason: hitLow
      ? `眼下正值你记住的易倦时段（${hitLow.start}–${hitLow.end}），宜先开一炷 25 分钟轻香或听雨小憩。`
      : `此刻留白充裕${rhythmNote}，可择一炷 45 分钟专注香，或按心境自选时长与待做事项。`,
  };
}

/**
 * 零外部音频文件的 Web Audio 书房声景合成器：檐雨、松风、炉火三路混音 + 结束清磬。
 */
export function createSoundscape(win = globalThis.window) {
  let ctx = null;
  let noiseBuf = null;
  const channels = new Map();
  const levels = { rain: 0, wind: 0, hearth: 0 };

  const AudioCtor = win?.AudioContext || win?.webkitAudioContext || null;

  function ensureContext() {
    if (!AudioCtor) return null;
    if (!ctx) {
      ctx = new AudioCtor();
      const sampleRate = ctx.sampleRate || 44100;
      const len = sampleRate * 2;
      noiseBuf = ctx.createBuffer(1, len, sampleRate);
      const data = noiseBuf.getChannelData(0);
      let b0 = 0; let b1 = 0; let b2 = 0;
      for (let i = 0; i < len; i += 1) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + white * 0.0990460;
        b1 = 0.96300 * b1 + white * 0.2965164;
        b2 = 0.57000 * b2 + white * 1.0526913;
        data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.1848) * 0.14));
      }
    }
    if (ctx.state === 'suspended') ctx.resume?.().catch(() => {});
    return ctx;
  }

  function ensureChannel(name) {
    if (channels.has(name)) return channels.get(name);
    const ac = ensureContext();
    if (!ac || !noiseBuf) return null;
    const src = ac.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;

    const filter = ac.createBiquadFilter();
    const gain = ac.createGain();
    gain.gain.value = 0;

    if (name === 'rain') {
      filter.type = 'bandpass';
      filter.frequency.value = 1150;
      filter.Q.value = 0.65;
    } else if (name === 'wind') {
      filter.type = 'lowpass';
      filter.frequency.value = 420;
      const lfo = ac.createOscillator();
      const lfoGain = ac.createGain();
      lfo.frequency.value = 0.16;
      lfoGain.gain.value = 170;
      lfo.connect(lfoGain).connect(filter.frequency);
      lfo.start();
    } else {
      filter.type = 'lowpass';
      filter.frequency.value = 210;
    }

    src.connect(filter).connect(gain).connect(ac.destination);
    src.start();
    const entry = { src, gain, ac };
    channels.set(name, entry);
    return entry;
  }

  return {
    isSupported: () => Boolean(AudioCtor),
    setChannel(name, value01) {
      if (!(name in levels)) return;
      const clamped = Math.max(0, Math.min(1, Number(value01) || 0));
      levels[name] = clamped;
      if (clamped === 0 && !channels.has(name)) return;
      const ch = ensureChannel(name);
      if (!ch) return;
      const scale = name === 'hearth' ? 0.36 : name === 'wind' ? 0.3 : 0.28;
      ch.gain.gain.setTargetAtTime(clamped * scale, ch.ac.currentTime, 0.08);
    },
    stopAll() {
      for (const name of Object.keys(levels)) levels[name] = 0;
      for (const ch of channels.values()) {
        try { ch.gain.gain.setTargetAtTime(0, ch.ac.currentTime, 0.04); } catch { /* ignore */ }
      }
    },
    playChime() {
      const ac = ensureContext();
      if (!ac) return;
      const now = ac.currentTime;
      for (const [freq, amp] of [[528, 0.11], [792, 0.055], [1056, 0.028]]) {
        const osc = ac.createOscillator();
        const g = ac.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.exponentialRampToValueAtTime(amp, now + 0.04);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 2.4);
        osc.connect(g).connect(ac.destination);
        osc.start(now);
        osc.stop(now + 2.45);
      }
    },
  };
}

/**
 * 随天时的连续昼夜混合：返回 dusk（暮色叠层 0..1）与 night（夜雨叠层 0..1），
 * 让西湖书房实景按北京时间从白昼缓缓溶入黄昏、夜晚与黎明。
 */
export function sceneMix(preference = 'auto', nowMs = Date.now()) {
  if (preference === 'day') return { night: 0, dusk: 0 };
  if (preference === 'dusk') return { night: 0, dusk: 1 };
  if (preference === 'night') return { night: 1, dusk: 0 };
  const d = localDateObj(nowMs);
  const h = d.getUTCHours() + d.getUTCMinutes() / 60;
  const ramp = (x, a, b) => Math.max(0, Math.min(1, (x - a) / (b - a)));
  // 白昼 07:00-16:00 -> 黄昏 16:00-17:45 渐浓 -> 入夜 17:45-19:30 -> 黎明 04:45-06:15 -> 清晨 06:15-07:00
  let dusk = 0;
  let night = 0;
  if (h >= 16 && h < 17.75) {
    dusk = ramp(h, 16, 17.75);
  } else if (h >= 17.75 && h < 19.5) {
    dusk = 1;
    night = ramp(h, 17.75, 19.5);
  } else if (h >= 19.5 || h < 4.75) {
    night = 1;
  } else if (h >= 4.75 && h < 6.25) {
    dusk = 1;
    night = 1 - ramp(h, 4.75, 6.25);
  } else if (h >= 6.25 && h < 7) {
    dusk = 1 - ramp(h, 6.25, 7);
  }
  return { night: Number(night.toFixed(3)), dusk: Number(dusk.toFixed(3)) };
}

/**
 * 渲染极简动态「案头伴读」：三时西湖实景随天时流转，左下角只留一枚细字计时与一道香线，
 * 其余设置收进可折叠的小抽屉，专注时界面自动隐去，只剩画面与时间。
 */
export function companionMarkup({
  mode = 'study',
  scenePref = 'auto',
  resolvedScene = 'day',
  mix = null,
  durationMinutes = 45,
  remainingSeconds = 2700,
  running = false,
  finished = false,
  elapsedSeconds = 0,
  round = 1,
  selectedTaskId = '',
  customTitle = '',
  suggestion = null,
  activeTasks = [],
  dianmoTasks = [],
  memoTasks = [],
  todayNotes = [],
  todayStats = { study: 0, leisure: 0 },
  audioLevels = { rain: 0, wind: 0, hearth: 0 },
  chimeOn = true,
  soundSupported = true,
  settlement = null,
  ledgerOpen = false,
  ledgerHtml = '',
  settingsOpen = false,
} = {}) {
  const totalSec = Math.max(60, durationMinutes * 60);
  const progress = finished ? 1 : Math.max(0, Math.min(1, 1 - remainingSeconds / totalSec));
  const remainPct = Math.max(0, Math.min(100, (1 - progress) * 100));
  const m = mix || (resolvedScene === 'night' ? { night: 1, dusk: 0 } : resolvedScene === 'dusk' ? { night: 0, dusk: 1 } : { night: 0, dusk: 0 });
  const sceneClass = resolvedScene === 'night' ? ' is-night' : resolvedScene === 'dusk' ? ' is-dusk' : ' is-day';
  const whisper = companionWhisper({ mode, progress, running, finished });
  const presets = COMPANION_PRESETS[mode] || COMPANION_PRESETS.study;
  const raining = (audioLevels.rain || 0) > 0.02 || m.night > 0.6;
  const phaseLabel = mode === 'study' ? `专注 · 第 ${round} 炷` : '休歇 · 听雨';
  const startLabel = running ? '暂歇' : (elapsedSeconds > 0 && !finished ? '继续' : '开始');

  const seenIds = new Set([...activeTasks, ...dianmoTasks, ...memoTasks].map(t => t?.id).filter(Boolean));
  const taskOptions = [
    '<option value="">自由陪伴（不绑定事项）</option>',
    ...activeTasks.map(t => `<option value="task:${escapeHTML(t.id)}"${selectedTaskId === `task:${t.id}` ? ' selected' : ''}>落笔 · ${escapeHTML(t.title)}${t.estimate_minutes ? `（${t.estimate_minutes}分）` : ''}</option>`),
    ...dianmoTasks.map(t => `<option value="task:${escapeHTML(t.id)}"${selectedTaskId === `task:${t.id}` ? ' selected' : ''}>点墨 · ${escapeHTML(t.title)}${shortDayLabel(t)}</option>`),
    ...memoTasks.map(t => `<option value="task:${escapeHTML(t.id)}"${selectedTaskId === `task:${t.id}` ? ' selected' : ''}>拾遗 · ${escapeHTML(t.title)}</option>`),
    ...todayNotes.filter(n => !seenIds.has(n?.id)).map(n => `<option value="note:${escapeHTML(n.id)}"${selectedTaskId === `note:${n.id}` ? ' selected' : ''}>点墨 · ${escapeHTML(n.title)}</option>`),
  ].join('');

  const gapLine = suggestion
    ? `<p class="cmp-gap" role="status"><span class="cmp-gap-badge">依隙定香</span><span>${escapeHTML(suggestion.reason)}</span>${suggestion.minutes !== durationMinutes ? `<button type="button" class="cmp-link" data-cmp-adopt-gap="${suggestion.minutes}">改用 ${suggestion.minutes} 分</button>` : ''}</p>`
    : '';

  const settlementBox = settlement
    ? `<div class="cmp-settlement" role="status">
        <strong>已收入学休账卷</strong><span>${escapeHTML(settlement.summary)}</span>
        <span class="cmp-settle-actions">
          ${settlement.mode === 'study'
            ? '<button type="button" class="cmp-link" data-cmp-switch-rest="10">歇 10 分钟</button>'
            : '<button type="button" class="cmp-link" data-cmp-switch-study="45">回到专注</button>'}
          <button type="button" class="cmp-link" data-cmp-again>再来一轮</button>
          ${settlement.canNote ? '<button type="button" class="cmp-link" data-cmp-note>记下这次收获</button>' : ''}
        </span>
      </div>`
    : '';

  const soundMixer = soundSupported
    ? `<div class="cmp-sliders" aria-label="书房声景">
        <label><span>檐雨</span><input type="range" min="0" max="100" value="${Math.round((audioLevels.rain || 0) * 100)}" data-cmp-sound="rain" aria-label="檐雨音量"></label>
        <label><span>松风</span><input type="range" min="0" max="100" value="${Math.round((audioLevels.wind || 0) * 100)}" data-cmp-sound="wind" aria-label="松风音量"></label>
        <label><span>炉火</span><input type="range" min="0" max="100" value="${Math.round((audioLevels.hearth || 0) * 100)}" data-cmp-sound="hearth" aria-label="炉火音量"></label>
      </div>
      <label class="cmp-chime-opt"><input type="checkbox" data-cmp-chime${chimeOn ? ' checked' : ''}><i aria-hidden="true"></i><span>结束时一声清磬</span></label>`
    : '<p class="cmp-muted">当前浏览器不支持声景合成，计时与记账照常。</p>';

  return `<div class="cmp-card${sceneClass}${running ? ' is-running' : ''}${raining ? ' is-raining' : ''}" data-active-mode="${mode}" style="--night:${m.night};--dusk:${m.dusk}">
    <div class="cmp-backdrop" aria-hidden="true">
      <div class="cmp-scene">
        <img class="cmp-art cmp-art-day" src="./assets/study-desk-day.webp?v=2026.12.12.158" alt="" width="1024" height="576">
        <img class="cmp-art cmp-art-dusk" src="./assets/study-desk-dusk.webp?v=2026.12.12.158" alt="" width="1024" height="576">
        <img class="cmp-art cmp-art-night" src="./assets/study-desk-night.webp?v=2026.12.12.158" alt="" width="1024" height="576">
        <div class="cmp-live-slot" data-cmp-live></div>
      </div>
      <div class="cmp-light"></div>
      <div class="cmp-vignette"></div>
    </div>

    <header class="cmp-top">
      <div class="cmp-seg" role="group" aria-label="伴读状态">
        <button type="button" data-cmp-mode="study" aria-pressed="${mode === 'study'}">专注</button>
        <button type="button" data-cmp-mode="leisure" aria-pressed="${mode === 'leisure'}">休歇</button>
      </div>
      <div class="cmp-top-right">
        <div class="cmp-seg is-quiet" role="group" aria-label="景致">
          <button type="button" data-cmp-scene="auto" aria-pressed="${scenePref === 'auto'}">随天时</button>
          <button type="button" data-cmp-scene="day" aria-pressed="${scenePref === 'day'}">昼</button>
          <button type="button" data-cmp-scene="dusk" aria-pressed="${scenePref === 'dusk'}">暮</button>
          <button type="button" data-cmp-scene="night" aria-pressed="${scenePref === 'night'}">夜</button>
        </div>
        <button type="button" class="cmp-icon" data-cmp-settings aria-expanded="${settingsOpen}" title="事项与声景">设置</button>
        <button type="button" class="cmp-icon" data-cmp-fullscreen title="全屏沉浸">全屏</button>
        <button type="button" class="cmp-icon" data-cmp-close aria-label="关闭焚香">收起</button>
      </div>
    </header>

    <aside class="cmp-drawer${settingsOpen ? ' is-open' : ''}" aria-label="事项与声景">
      ${gapLine}
      <div class="cmp-bind">
        <select id="cmpTaskSelect" aria-label="关联当前事项">${taskOptions}</select>
        <input id="cmpTitleInput" type="text" maxlength="80" value="${escapeHTML(customTitle)}" placeholder="${mode === 'study' ? '此刻专注之事（可选）' : '休歇做什么（可选）'}">
      </div>
      ${soundMixer}
    </aside>

    <section class="cmp-hud">
      <p class="cmp-phase">${phaseLabel}</p>
      <div class="cmp-clock" id="cmpClock" aria-live="off">${formatClock(remainingSeconds)}</div>
      <div class="cmp-incense" aria-label="一炷香进度"><div class="cmp-incense-track"><i id="cmpIncenseFill" style="width:${remainPct.toFixed(2)}%"></i></div></div>
      <p class="cmp-whisper" id="cmpWhisper">${escapeHTML(whisper)}</p>
      <div class="cmp-controls">
        <button type="button" class="cmp-primary" data-cmp-toggle>${startLabel}</button>
        <button type="button" class="cmp-link" data-cmp-finish${!finished && elapsedSeconds >= 60 ? '' : ' disabled'} title="${finished ? '本炷已记账，点开始或重来开启新一轮' : '专注或休歇满 1 分钟后可记账'}">${mode === 'study' ? '收香记账' : '结束记账'}</button>
        <button type="button" class="cmp-link" data-cmp-reset>重来</button>
        <span class="cmp-presets" role="group" aria-label="时长">${presets.map(min => `<button type="button" data-cmp-minutes="${min}" aria-pressed="${durationMinutes === min}">${min}</button>`).join('')}<em>分</em></span>
      </div>
      ${settlementBox}
    </section>

    <footer class="cmp-foot">
      <span>今日砚耕 <b>${todayStats.study}</b> 分 · 今日闲暇 <b>${todayStats.leisure}</b> 分</span>
      <button type="button" class="cmp-link cmp-ledger-toggle" data-cmp-ledger-toggle aria-expanded="${ledgerOpen}">${ledgerOpen ? '收起账卷' : '本周学休账卷'}</button>
    </footer>
    ${ledgerOpen && ledgerHtml ? `<div class="cmp-ledger-drawer">${ledgerHtml}</div>` : ''}
  </div>`;
}

// ==== 案头活景（.99）=================================================================================
// 静图之上的一层活气：香炉青烟袅袅上升、台灯微微跳动、湖上薄雾缓移、水面碎光与灯下浮尘。
// 三幅西湖书房图构图一致，位置按原图比例（1024×576）标定；画面 object-fit: cover，按同样方式换算。
// 若 assets/ 下放了 study-desk-{day,dusk,night}.mp4（可用即梦 Seedance 以原图为首帧生成循环），
// 就改放视频，程序动效只留灯下浮尘。减弱动态偏好下整层不动。
const ART = { w: 1024, h: 576 };
const SPOTS = {
  censer: [0.881, 0.652],
  bulb: [0.917, 0.505],
  pool: [0.905, 0.75],
  lake: [0.605, 0.505, 0.93, 0.7],
  window: [0.598, 0.05, 0.945, 0.69],
};

export function createLiveScene(win = globalThis.window) {
  const doc = win?.document;
  if (!doc) return null;
  const root = doc.createElement('div');
  root.className = 'cmp-live';
  root.setAttribute('aria-hidden', 'true');
  const canvas = doc.createElement('canvas');
  root.append(canvas);
  const ctx = canvas.getContext?.('2d') || null;
  const calm = win.matchMedia?.('(prefers-reduced-motion: reduce)');
  let mix = { night: 0, dusk: 0 };
  let video = null;
  let videoScene = '';
  let raf = 0;
  let last = 0;
  let dpr = 1;
  let box = { w: 0, h: 0, ox: 0, oy: 0, iw: 0, ih: 0 };
  const probe = {};
  let seed = 17;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const smoke = [];
  const motes = Array.from({ length: 26 }, () => ({ u: 0.78 + rand() * 0.2, v: 0.5 + rand() * 0.32, r: 0.6 + rand() * 1.4, p: rand() * 6.28, s: 0.15 + rand() * 0.35 }));
  const glints = Array.from({ length: 34 }, () => ({ u: SPOTS.lake[0] + rand() * (SPOTS.lake[2] - SPOTS.lake[0]), v: SPOTS.lake[1] + 0.03 + rand() * (SPOTS.lake[3] - SPOTS.lake[1] - 0.04), w: 4 + rand() * 14, p: rand() * 6.28, s: 0.4 + rand() * 1.1 }));
  const mists = Array.from({ length: 4 }, (_, i) => ({ u: 0.55 + i * 0.12 + rand() * 0.05, v: 0.33 + rand() * 0.14, r: 0.11 + rand() * 0.07, s: 0.0018 + rand() * 0.0016 }));

  const at = (u, v) => [box.ox + u * box.iw, box.oy + v * box.ih];
  function measure() {
    const rect = root.getBoundingClientRect();
    dpr = Math.min(2, win.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(rect.width * dpr));
    canvas.height = Math.max(1, Math.round(rect.height * dpr));
    const scale = Math.max(rect.width / ART.w, rect.height / ART.h);
    const iw = ART.w * scale;
    const ih = ART.h * scale;
    const art = root.parentElement?.querySelector('.cmp-art');
    const pos = art ? String(win.getComputedStyle(art).objectPosition || '').split(/\s+/).map(v => (v.endsWith('%') ? Number.parseFloat(v) / 100 : 0.5)) : [0.5, 0.5];
    box = { w: rect.width, h: rect.height, iw, ih, ox: (rect.width - iw) * (pos[0] ?? 0.5), oy: (rect.height - ih) * (pos[1] ?? 0.5) };
  }

  function drawGlow(t, warmth) {
    const flicker = 0.86 + 0.08 * Math.sin(t * 7.3) + 0.05 * Math.sin(t * 13.1 + 1.3) + 0.03 * Math.sin(t * 29.7);
    const [bx, by] = at(...SPOTS.bulb);
    const r = box.iw * (0.1 + 0.05 * warmth);
    const g = ctx.createRadialGradient(bx, by, 0, bx, by, r);
    g.addColorStop(0, `rgba(255, 214, 150, ${(0.16 + 0.34 * warmth) * flicker})`);
    g.addColorStop(1, 'rgba(255, 190, 120, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(bx - r, by - r, r * 2, r * 2);
    const [px, py] = at(...SPOTS.pool);
    const pr = box.iw * 0.16;
    const pg = ctx.createRadialGradient(px, py, 0, px, py, pr);
    pg.addColorStop(0, `rgba(255, 196, 128, ${(0.05 + 0.16 * warmth) * flicker})`);
    pg.addColorStop(1, 'rgba(255, 196, 128, 0)');
    ctx.fillStyle = pg;
    ctx.fillRect(px - pr, py - pr, pr * 2, pr * 2);
  }

  function drawSmoke(dt, t, warmth) {
    const [cx, cy] = at(...SPOTS.censer);
    if (smoke.length < 46 && rand() < dt * 9) smoke.push({ x: cx + (rand() - 0.5) * 3, y: cy, age: 0, life: 4 + rand() * 3, drift: rand() * 6.28, r: 1.2 + rand() * 1.2 });
    const unit = box.ih / 576;
    for (let i = smoke.length - 1; i >= 0; i -= 1) {
      const p = smoke[i];
      p.age += dt;
      if (p.age > p.life) { smoke.splice(i, 1); continue; }
      const k = p.age / p.life;
      p.y -= dt * 22 * unit * (1 - k * 0.4);
      p.x += Math.sin(t * 0.9 + p.drift + k * 4) * dt * 7 * unit;
      const r = (p.r + k * 9) * unit;
      const a = Math.sin(Math.PI * Math.min(1, k * 1.4)) * (0.16 - 0.06 * warmth);
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
      const tint = warmth > 0.5 ? '232, 222, 210' : '236, 238, 240';
      g.addColorStop(0, `rgba(${tint}, ${a})`);
      g.addColorStop(1, `rgba(${tint}, 0)`);
      ctx.fillStyle = g;
      ctx.fillRect(p.x - r, p.y - r, r * 2, r * 2);
    }
  }

  function clipWindow() {
    const [x0, y0] = at(SPOTS.window[0], SPOTS.window[1]);
    const [x1, y1] = at(SPOTS.window[2], SPOTS.window[3]);
    ctx.beginPath();
    ctx.rect(x0, y0, x1 - x0, y1 - y0);
    ctx.clip();
  }

  function drawMist(dt) {
    ctx.save();
    clipWindow();
    for (const m of mists) {
      m.u += m.s * dt;
      if (m.u > 1.08) m.u = 0.5;
      const [x, y] = at(m.u, m.v);
      const r = box.iw * m.r;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      const alpha = 0.12 - 0.05 * mix.night;
      g.addColorStop(0, `rgba(240, 242, 240, ${alpha})`);
      g.addColorStop(1, 'rgba(240, 242, 240, 0)');
      ctx.fillStyle = g;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(1, 0.32);
      ctx.translate(-x, -y);
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
      ctx.restore();
    }
    ctx.restore();
  }

  function drawGlints(t, warmth) {
    ctx.save();
    clipWindow();
    const unit = box.ih / 576;
    for (const g of glints) {
      const a = Math.max(0, Math.sin(t * g.s + g.p)) ** 3 * (0.22 + 0.3 * warmth);
      if (a < 0.01) continue;
      const [x, y] = at(g.u + Math.sin(t * 0.15 + g.p) * 0.004, g.v);
      ctx.strokeStyle = warmth > 0.4 ? `rgba(255, 210, 150, ${a})` : `rgba(250, 252, 255, ${a})`;
      ctx.lineWidth = Math.max(0.6, unit * 1.1);
      ctx.beginPath();
      ctx.moveTo(x - g.w * unit / 2, y);
      ctx.lineTo(x + g.w * unit / 2, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawMotes(t, warmth) {
    if (warmth < 0.2) return;
    const unit = box.ih / 576;
    for (const m of motes) {
      const [x, y] = at(m.u + Math.sin(t * m.s + m.p) * 0.01, m.v + Math.cos(t * m.s * 0.7 + m.p) * 0.012);
      const a = (0.25 + 0.35 * Math.sin(t * 1.3 + m.p) ** 2) * warmth;
      ctx.fillStyle = `rgba(255, 226, 170, ${a})`;
      ctx.beginPath();
      ctx.arc(x, y, m.r * unit, 0, 6.283);
      ctx.fill();
    }
  }

  function frame(now) {
    raf = 0;
    if (!root.isConnected || !ctx) return;
    if (doc.hidden) { raf = win.requestAnimationFrame(frame); return; }
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
    last = now;
    const t = now / 1000;
    const warmth = Math.min(1, mix.night + mix.dusk * 0.7);
    if (canvas.width !== Math.round(root.clientWidth * dpr)) measure();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, box.w, box.h);
    if (!video) {
      drawMist(dt);
      drawGlints(t, warmth);
      drawSmoke(dt, t, warmth);
      drawGlow(t, warmth);
    }
    drawMotes(t, warmth);
    raf = win.requestAnimationFrame(frame);
  }

  async function useVideo(scene) {
    if (videoScene === scene) return;
    videoScene = scene;
    const src = `./assets/study-desk-${scene}.mp4`;
    if (!(scene in probe)) {
      probe[scene] = (async () => {
        try { const res = await win.fetch(src, { method: 'HEAD' }); return res.ok && /video/.test(res.headers.get('content-type') || 'video'); } catch { return false; }
      })();
    }
    const ok = await probe[scene];
    if (videoScene !== scene) return;
    video?.remove();
    video = null;
    root.classList.toggle('has-video', Boolean(ok));
    if (!ok) return;
    const v = doc.createElement('video');
    Object.assign(v, { muted: true, loop: true, playsInline: true, autoplay: true, src });
    v.setAttribute('muted', '');
    v.className = 'cmp-live-video';
    root.prepend(v);
    video = v;
    v.play?.()?.catch?.(() => {});
  }

  return {
    element: root,
    start() {
      if (!ctx || calm?.matches || raf) return;
      measure();
      raf = win.requestAnimationFrame(frame);
    },
    setScene(scene, nextMix) {
      mix = nextMix || mix;
      if (!calm?.matches) useVideo(scene);
    },
    stop() {
      if (raf) win.cancelAnimationFrame(raf);
      raf = 0;
      last = 0;
      video?.pause?.();
    },
  };
}
