/**
 * 本周山水: the week drawn as an ink landscape, from the same items as the 日历 (opened there with 赏画).
 * Each day is a peak whose height is how many hours are already taken (底色, 落笔, 突发, 约定);
 * 留白 rises as cloud between the peaks; 突发 are ink dots on the ridge at their hour, 截止 are gold
 * stars, 叠墨 bleeds 胭脂 into the ridge on its day, and a moon hangs over today. Pure markup:
 * deterministic for the same week, no randomness, so a re-render paints the same mountains.
 */
const DAY = 86400000;
const HOUR = 3600000;
const OFFSET = 8 * HOUR;
const W = 1000;
const H = 420;
const FAR = [1.5, 2.4, 1.2, 2.8, 1.8, 2.2, 1.4];
const DISTANT = [2.4, 1.8, 3, 2, 3.2, 1.8, 2.5];
const BASE = 318; // ridge height for an empty day
const PEAK = 272; // extra height for a full day
const FULL = 12; // a 12-hour day is a full peak; a lighter week is scaled to its own busiest day (at least 6 h)
const LEFT = 70;
const STEP = (W - 2 * LEFT) / 6;
const NAMES = ['一', '二', '三', '四', '五', '六', '日'];
const BUSY = new Set(['routine', 'work', 'temporary', 'appointment']);
// 日子落在哪一段：纯代码画时七天铺满整幅；铺在画上（.125）时让出左边松下的亭子，七天落在右侧江面上。
let G = { left: LEFT, step: STEP };
const PAINTED = { left: 340, step: (W - 40 - 340) / 6 };
const smooth = t => t * t * (3 - 2 * t);
const fixed = value => Number(value.toFixed(1));

function dayTotals(items, start, types) {
  return NAMES.map((_, index) => {
    const from = start + index * DAY;
    const to = from + DAY;
    return items.filter(item => types.has(item.type))
      .reduce((sum, item) => sum + Math.max(0, Math.min(item.end, to) - Math.max(item.start, from)), 0) / HOUR;
  });
}

/** The ridge as y(x): peaks at day centres, valleys between, eased so the line reads as a brush stroke. */
function ridge(hours, lift = 1, offset = 0) {
  const full = Math.min(FULL, Math.max(6, ...hours) * 1.08);
  const peaks = hours.map((h, index) => ({ x: G.left + index * G.step + offset, y: BASE - (0.12 + 0.88 * Math.min(h, full) / full) * PEAK * lift }));
  const points = [{ x: -40, y: BASE + 40 }];
  peaks.forEach((peak, index) => {
    points.push(peak);
    const next = peaks[index + 1];
    if (next) points.push({ x: (peak.x + next.x) / 2, y: Math.max(peak.y, next.y) + 26 + 18 * lift });
  });
  points.push({ x: W + 40, y: BASE + 40 });
  return x => {
    const index = Math.max(0, points.findIndex((point, i) => points[i + 1] && x >= point.x && x <= points[i + 1].x));
    const a = points[index];
    const b = points[index + 1] || a;
    const t = b.x === a.x ? 0 : smooth((x - a.x) / (b.x - a.x));
    return a.y + (b.y - a.y) * t;
  };
}

function range(y, close = true) {
  let path = '';
  for (let x = -20; x <= W + 20; x += 10) path += `${path ? 'L' : 'M'}${x} ${fixed(y(x))}`;
  return close ? `${path}L${W + 20} ${H}L-20 ${H}Z` : path;
}

/** The near ridge only over the river: right of the pavilion, where a mask lets it come out of the mist. */
function rangeFrom(y, x0, close = true) {
  const pts = [];
  for (let x = x0; x <= W + 20; x += 10) pts.push(`${fixed(x)} ${fixed(y(x))}`);
  return close ? `M${pts.join('L')}L${W + 20} ${H}L${fixed(x0)} ${H}Z` : `M${pts.join('L')}`;
}

/** x of a moment in the week: its day column, nudged by the hour (08:00 left of centre, 20:00 right). */
const xAt = (time, start) => {
  const day = Math.min(6, Math.max(0, Math.floor((time - start) / DAY)));
  const hour = (time - start - day * DAY) / HOUR;
  return G.left + day * G.step + (hour - 14) / 14 * G.step * 0.45;
};

/**
 * 精力 in the painting, from the same self-reported intervals as the 专注时段 in the week: a day with
 * focus time has warm light on its peak (the longer, the wider the glow); a day said to be low on energy
 * has a grey haze over it; a rest is a pale clearing at the mountain's foot. Intervals, not a curve.
 */
function energyMarks(energy, start, near) {
  const per = NAMES.map(() => ({ focus: 0, low: 0, rest: 0 }));
  for (const segment of energy) {
    const day = Math.floor((segment.start - start) / DAY);
    if (day < 0 || day > 6) continue;
    const hours = Math.max(0, segment.end - segment.start) / HOUR;
    const kind = segment.kind === 'high' ? 'focus' : segment.kind;
    if (per[day][kind] !== undefined) per[day][kind] += hours;
  }
  return per.map((day, index) => {
    const x = G.left + index * G.step;
    const ridge = near(x);
    let out = '';
    if (day.focus > 0) out += `<ellipse class="ss-glow" cx="${fixed(x)}" cy="${fixed(ridge - 22)}" rx="${fixed(54 + Math.min(day.focus, 6) * 10)}" ry="${fixed(36 + Math.min(day.focus, 6) * 5)}"/>`;
    if (day.low > 0) out += `<ellipse class="ss-haze" cx="${fixed(x)}" cy="${fixed(ridge + 6)}" rx="${fixed(64 + Math.min(day.low, 6) * 8)}" ry="38"/>`;
    if (day.rest > 0) out += `<ellipse class="ss-rest" cx="${fixed(x)}" cy="${fixed(Math.min(H - 70, ridge + 70))}" rx="${fixed(40 + Math.min(day.rest, 4) * 10)}" ry="14"/>`;
    return out;
  }).join('');
}

export function shanshuiMarkup({ items, start, now, conflicts = [], energy = [], id = 'ss', painted = true }) {
  G = painted ? PAINTED : { left: LEFT, step: STEP };
  const busy = dayTotals(items, start, BUSY);
  const free = dayTotals(items, start, new Set(['free']));
  const near = ridge(busy);
  // The far ranges are scenery only, the same every week: just the near ridge carries the week's hours
  // (they used to echo the week's hours, which read as a second chart nobody could explain).
  const far = ridge(FAR, 0.78, STEP * 0.32);
  const distant = ridge(DISTANT, 1.05, -STEP * 0.4);
  const today = now >= start && now < start + 7 * DAY ? Math.floor((now - start) / DAY) : -1;
  const clouds = free.map((hours, index) => {
    if (hours < 0.5) return '';
    const x = G.left + index * G.step;
    const width = (painted ? 36 : 60) + Math.min(hours, 15) * (painted ? 7 : 11);
    const y = fixed(near(x) + 34);
    return `<ellipse class="ss-cloud" style="--d:${index}" cx="${fixed(x)}" cy="${y}" rx="${fixed(width)}" ry="${fixed(10 + Math.min(hours, 15))}"/>`;
  }).join('');
  const dots = items.filter(item => item.type === 'temporary' && item.start >= start && item.start < start + 7 * DAY).map(item => {
    const x = xAt(item.start, start);
    return `<circle class="ss-dot" cx="${fixed(x)}" cy="${fixed(near(x) - 10)}" r="7"/>`;
  }).join('');
  const stars = items.filter(item => item.type === 'deadline' && item.start >= start && item.start < start + 7 * DAY).map(item => {
    const x = fixed(xAt(item.start, start));
    const y = fixed(near(x) - 34);
    return `<path class="ss-star" transform="translate(${x} ${y}) scale(.9)" d="M0 -11Q1.1 -1.1 11 0Q1.1 1.1 0 11Q-1.1 1.1 -11 0Q-1.1 -1.1 0 -11Z"/>`;
  }).join('');
  const bleeds = conflicts.filter(conflict => conflict.start).map(conflict => {
    const x = fixed(xAt(Date.parse(conflict.start), start));
    return `<ellipse class="ss-bleed" cx="${x}" cy="${fixed(near(x) + 6)}" rx="34" ry="26" filter="url(#${id}-bleed)"/>`;
  }).join('');
  const x0 = G.left - G.step * 0.7; // 画上的山从亭子右边起
  const moon = today >= 0 ? `<g class="ss-moon"><circle cx="${fixed(G.left + today * G.step)}" cy="${painted ? 46 : 72}" r="${painted ? 20 : 26}" class="ss-moon-glow"/><circle cx="${fixed(G.left + today * G.step)}" cy="${painted ? 46 : 72}" r="${painted ? 10 : 13}" class="ss-moon-disc"/></g>` : '';
  const marks = energy.length ? energyMarks(energy, start, near) : '';
  const glows = marks.replace(/<ellipse class="ss-(?:haze|rest)"[^>]*>/g, '').replace(/class="ss-glow"/g, `class="ss-glow" fill="url(#${id}-sun)"`);
  const veils = marks.replace(/<ellipse class="ss-glow"[^>]*>/g, '').replace(/class="ss-haze"/g, `class="ss-haze" fill="url(#${id}-grey)"`);
  const labels = NAMES.map((name, index) => `<text x="${fixed(G.left + index * G.step)}" y="${H - 14}" class="ss-day${index === today ? ' is-today' : ''}">${name}</text>`).join('');
  const busiest = busy.indexOf(Math.max(...busy));
  const summary = `本周山水：${busy.map((h, index) => `周${NAMES[index]}${Number(h.toFixed(1))}小时`).join('，')}${busy[busiest] >= 1 ? `；最高的峰是周${NAMES[busiest]}` : ''}。`;
  return `<svg class="shanshui" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" role="img" aria-label="${summary}">
    <defs>
      <linearGradient id="${id}-near" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0f2135"/><stop offset=".3" stop-color="#1e3953" stop-opacity=".96"/><stop offset=".56" stop-color="#46637f" stop-opacity=".62"/><stop offset=".8" stop-color="#f3eee6" stop-opacity="0"/></linearGradient>
      <linearGradient id="${id}-far" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#36506b" stop-opacity=".88"/><stop offset=".45" stop-color="#6c859d" stop-opacity=".45"/><stop offset=".72" stop-color="#f3eee6" stop-opacity="0"/></linearGradient>
      <linearGradient id="${id}-distant" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fa2b4" stop-opacity=".66"/><stop offset=".4" stop-color="#bac5cf" stop-opacity=".24"/><stop offset=".6" stop-color="#f3eee6" stop-opacity="0"/></linearGradient>
      <linearGradient id="${id}-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f5f1ea"/><stop offset="1" stop-color="#eee8dd"/></linearGradient>
      <linearGradient id="${id}-foot" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f1ece3" stop-opacity="0"/><stop offset=".45" stop-color="#f1ece3" stop-opacity=".85"/><stop offset="1" stop-color="#efe9df"/></linearGradient>
      <filter id="${id}-paper" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".8" numOctaves="2" seed="4"/><feColorMatrix values="0 0 0 0 .42  0 0 0 0 .38  0 0 0 0 .32  0 0 0 .05 0"/></filter>
      <filter id="${id}-brush" x="-5%" y="-10%" width="110%" height="130%"><feTurbulence type="fractalNoise" baseFrequency=".018 .06" numOctaves="3" seed="7"/><feDisplacementMap in="SourceGraphic" scale="9"/></filter>
      <filter id="${id}-haze" x="-5%" y="-10%" width="110%" height="130%"><feTurbulence type="fractalNoise" baseFrequency=".014 .05" numOctaves="2" seed="5"/><feDisplacementMap in="SourceGraphic" scale="12"/><feGaussianBlur stdDeviation="1.6"/></filter>
      <radialGradient id="${id}-sun"><stop offset="0" stop-color="#f5c66c" stop-opacity=".92"/><stop offset=".5" stop-color="#f2c46d" stop-opacity=".5"/><stop offset="1" stop-color="#f3d699" stop-opacity="0"/></radialGradient>
      <radialGradient id="${id}-grey"><stop offset="0" stop-color="#607182" stop-opacity=".75"/><stop offset=".6" stop-color="#7c8b99" stop-opacity=".4"/><stop offset="1" stop-color="#8e969c" stop-opacity="0"/></radialGradient>
      <filter id="${id}-mist" x="-30%" y="-80%" width="160%" height="260%"><feGaussianBlur stdDeviation="9"/></filter>
      <filter id="${id}-bleed" x="-60%" y="-60%" width="220%" height="220%"><feTurbulence type="fractalNoise" baseFrequency=".06" numOctaves="2" seed="3"/><feDisplacementMap in="SourceGraphic" scale="18"/><feGaussianBlur stdDeviation="2.5"/></filter>
    </defs>
    ${painted ? `<linearGradient id="${id}-wash" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3d5a70" stop-opacity=".62"/><stop offset=".35" stop-color="#7d93a3" stop-opacity=".32"/><stop offset=".7" stop-color="#f3ecdd" stop-opacity="0"/></linearGradient>
    <linearGradient id="${id}-edge" gradientUnits="userSpaceOnUse" x1="${fixed(x0)}" x2="${fixed(G.left - G.step * 0.1)}" y1="0" y2="0"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/></linearGradient>
    <mask id="${id}-in" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="url(#${id}-edge)"/></mask>
    <clipPath id="${id}-under"><path d="${rangeFrom(near, x0)}"/></clipPath>
    <filter id="${id}-pool" x="-10%" y="-60%" width="120%" height="260%"><feGaussianBlur stdDeviation="22"/></filter>
    <image class="ss-art" href="./assets/shanshui-scene.webp" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice"/>` : `<rect class="ss-sky" width="${W}" height="${H}" fill="url(#${id}-sky)"/>
    <rect class="ss-paper" width="${W}" height="${H}" filter="url(#${id}-paper)"/>`}
    ${moon}
    <g class="ss-energy-light">${glows}</g>
    ${painted ? '' : `<path class="ss-distant" d="${range(y => distant(y) - 40)}" fill="url(#${id}-distant)" filter="url(#${id}-haze)"/>
    <path class="ss-far" d="${range(far)}" fill="url(#${id}-far)" filter="url(#${id}-haze)"/>`}
    ${painted ? `<g mask="url(#${id}-in)">
      <path class="ss-far is-painted" d="${rangeFrom(far, x0)}" fill="url(#${id}-wash)" filter="url(#${id}-haze)"/>
      <g filter="url(#${id}-brush)">
        <path class="ss-near is-painted" d="${rangeFrom(near, x0)}" fill="url(#${id}-wash)"/>
        <g clip-path="url(#${id}-under)"><path class="ss-pool" d="${rangeFrom(near, x0, false)}" stroke-width="150" filter="url(#${id}-pool)"/><path class="ss-pool is-near" d="${rangeFrom(near, x0, false)}" stroke-width="34" filter="url(#${id}-mist)"/></g>
        <path class="ss-line is-painted" d="${rangeFrom(near, x0, false)}"/>
      </g>
    </g>` : `<path class="ss-near" d="${range(near)}" fill="url(#${id}-near)" filter="url(#${id}-brush)"/>
    <path class="ss-line" d="${range(near, false)}" filter="url(#${id}-brush)"/>`}
    ${bleeds}
    <g class="ss-energy-veil" filter="url(#${id}-mist)">${veils}</g>
    <rect class="ss-foot${painted ? ' is-painted' : ''}" x="${painted ? fixed(x0) : 0}" y="${H - 150}" width="${W}" height="150" fill="url(#${id}-foot)"${painted ? ` mask="url(#${id}-in)"` : ''}/>
    <g class="ss-clouds" filter="url(#${id}-mist)">${clouds}</g>
    ${dots}${stars}
    ${painted ? '' : `<path class="ss-water" d="M40 ${H - 46}Q260 ${H - 54} 500 ${H - 46}T960 ${H - 46}M140 ${H - 34}Q360 ${H - 40} 560 ${H - 34}T880 ${H - 34}"/>`}
    <g class="ss-seal" transform="translate(${W - 58} 26)"><rect width="30" height="44" rx="3"/><text x="15" y="19">山</text><text x="15" y="37">水</text></g>
    ${labels}
  </svg>`;
}

