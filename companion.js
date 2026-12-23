/**
 * 伴读与观澜、小程序共用的几个纯函数：钟面、天光、依隙定香。不碰页面。
 * 网页的伴读在 study-mate.js（画面与控制）、study-core.js（一坐怎么走）、study-sound.js（声音）。
 */
const HOUR = 3600000;
const MINUTE = 60000;
const OFFSET = 8 * HOUR;

const localDateObj = ms => new Date(ms + OFFSET);
const clockText = ms => localDateObj(ms).toISOString().slice(11, 16);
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

/**
 * 依隙定香：结合当前时刻与日历四层排程，为使用者推算最合适的一炷时长与转场余量。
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
