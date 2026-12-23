// 墨鱼入砚 (v3): entering the workbench from the landing.
// The scroll painting comes up over everything. An ink koi unspools out of a ripple on the lake and swims an S
// towards the 研墨 pool that is really on the page: 今日's writing line when it is in sight, the round pool in the
// corner otherwise. Half way there the painting is eaten away by a wet blot that opens from that pool, so you see
// where it is going before it arrives; then the pool swallows it nose first, rings run out, and the line writes itself.
// Everything (painting, blot, fish, rings) is one 2D canvas, drawn from one clock. A click or a key skips to the end;
// reduced motion and browsers without the Web Animations API switch at once.
(() => {
  const root = document.documentElement;
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  const supported = () => !calm.matches && typeof Element.prototype.animate === 'function' && typeof window.requestAnimationFrame === 'function' && typeof Path2D === 'function';
  const PAINTING = './assets/hero-scroll.webp';
  const SWIM = 2100; const OPEN_AT = 0.3; const OPEN_FOR = 1250; const AFTER = 950;
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const ease = t => t * t * (3 - 2 * t);
  const mix = (a, b, t) => a + (b - a) * t;

  /** A ragged, feathered blot: what the painting is cut away with. Fixed seed, drawn once. */
  let blotCanvas = null;
  function blot() {
    if (blotCanvas) return blotCanvas;
    const size = 512; const canvas = document.createElement('canvas'); canvas.width = canvas.height = size;
    const context = canvas.getContext('2d'); const image = context.createImageData(size, size);
    let state = 41; const random = () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 4294967296; };
    const waves = [...[2, 3, 5, 7].map(k => [k, 0.012 + random() * 0.016]), ...[11, 13, 17, 23].map(k => [k, 0.008 + random() * 0.01]), ...[37, 53, 71].map(k => [k, 0.003 + random() * 0.003])].map(([k, amp]) => [k, amp, random() * 6.283]);
    const edgeAt = new Float32Array(1024);
    for (let i = 0; i < 1024; i += 1) { const angle = (i / 1024) * 6.2832; let edge = 0.74; for (const [k, amp, phase] of waves) edge += amp * Math.sin(k * angle + phase); edgeAt[i] = edge; }
    for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) {
      const dx = (x / size) * 2 - 1; const dy = (y / size) * 2 - 1; const r = Math.hypot(dx, dy);
      const t = clamp((edgeAt[Math.floor(((Math.atan2(dy, dx) / 6.2832 + 1) % 1) * 1024) & 1023] - r) / 0.2);
      const at = (y * size + x) * 4; image.data[at] = 24; image.data[at + 1] = 40; image.data[at + 2] = 56; image.data[at + 3] = Math.round(255 * t ** 1.5);
    }
    context.putImageData(image, 0, 0); blotCanvas = canvas; return canvas;
  }

  /** Where it is going: an entrance that can be seen, not merely one that has a box. */
  function pool() {
    const seen = node => { const box = node.getBoundingClientRect(); const style = window.getComputedStyle(node); return box.width > 0 && box.top >= 0 && box.bottom <= window.innerHeight && style.visibility !== 'hidden' && !node.closest('[hidden]') ? node : null; };
    const said = document.querySelector('html[data-current="today"] .td-say-pool');
    return (said && seen(said)) || [...document.querySelectorAll('[data-ink-open]')].filter(node => node !== said).find(seen) || null;
  }

  /** A smooth S through four points, as a table by arc length. */
  function course(from, to) {
    const dx = to[0] - from[0]; const dy = to[1] - from[1]; const far = Math.hypot(dx, dy); const nx = -dy / far; const ny = dx / far; const bend = Math.min(far * 0.2, window.innerHeight * 0.17) * (dx < 0 ? 1 : -1);
    const at = (t, side) => [from[0] + dx * t + nx * bend * side, from[1] + dy * t + ny * bend * side];
    const knots = [at(-0.3, -0.9), from, at(0.33, 0.95), at(0.7, -0.72), to, at(1.3, 0.4)];
    const points = []; let length = 0;
    for (let k = 1; k < knots.length - 2; k += 1) for (let i = 0; i < 70; i += 1) {
      const t = i / 70; const [a, b, c, d] = [knots[k - 1], knots[k], knots[k + 1], knots[k + 2]];
      const p = [0, 1].map(j => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3));
      if (points.length) length += Math.hypot(p[0] - points.at(-1)[0], p[1] - points.at(-1)[1]);
      points.push([p[0], p[1], length]);
    }
    const where = s => {
      let lo = 0; let hi = points.length - 1; const want = clamp(s, 0, length);
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (points[mid][2] < want) lo = mid; else hi = mid; }
      const a = points[lo]; const b = points[hi]; const t = (want - a[2]) / Math.max(1e-6, b[2] - a[2]); const run = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [mix(a[0], b[0], t), mix(a[1], b[1], t), (b[0] - a[0]) / run, (b[1] - a[1]) / run];
    };
    return { length, where };
  }

  // ---- The koi, from above: a spine laid along the course, a body around it, a veil tail behind ----
  const GIRTH = [[0, 0.16], [0.02, 0.42], [0.06, 0.66], [0.12, 0.85], [0.22, 1], [0.34, 0.97], [0.48, 0.78], [0.62, 0.5], [0.74, 0.29], [0.82, 0.2]];
  const girth = u => { for (let i = 1; i < GIRTH.length; i += 1) if (u <= GIRTH[i][0]) { const [a, x] = GIRTH[i - 1]; const [b, y] = GIRTH[i]; return mix(x, y, ease((u - a) / (b - a))); } return GIRTH.at(-1)[1]; };
  const ink = (light, alpha) => `rgba(${Math.round(mix(13, 92, light))}, ${Math.round(mix(21, 116, light))}, ${Math.round(mix(30, 140, light))}, ${alpha})`;
  function smooth(path, points, start = true) {
    if (points.length < 2) return; if (start) path.moveTo(points[0][0], points[0][1]); else path.lineTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length - 1; i += 1) path.quadraticCurveTo(points[i][0], points[i][1], (points[i][0] + points[i + 1][0]) / 2, (points[i][1] + points[i + 1][1]) / 2);
    path.lineTo(points.at(-1)[0], points.at(-1)[1]);
  }
  function drawKoi(g, way, head, size, t) {
    const wide = size * 0.112; const alive = s => s >= 0 && s <= way.length;
    // u: 0 at the nose, .82 where the tail fin begins, 1.36 at the tips of the veil
    const spine = u => { const s = head - u * size; const [x, y, dx, dy] = way.where(s); const sway = (0.012 + 0.1 * Math.max(0, u - 0.12) ** 1.35) * size * Math.sin(t * 8.6 - u * 5.4); const lean = 0.42 * Math.max(0, u - 0.12) ** 0.7 * Math.cos(t * 8.6 - u * 5.4); return { s, x: x - dy * sway, y: y + dx * sway, nx: -dy + dx * lean * 0.4, ny: dx + dy * lean * 0.4, dx, dy }; };
    const spots = []; for (let u = 0; u <= 0.8201; u += 0.041) { const p = spine(u); if (alive(p.s)) spots.push({ ...p, u, w: wide * girth(u) }); }
    // veil tail: two lobes of translucent strands that lag behind the body
    for (const side of [-1, 1]) for (let layer = 0; layer < 3; layer += 1) {
      const outer = []; const inner = [];
      for (let v = 0; v <= 1.001; v += 0.125) {
        const p = spine(0.78 + v * (0.56 - layer * 0.07)); if (!alive(p.s)) continue;
        const lag = Math.sin(t * 8.6 - 7.6 - v * 2.4 + layer * 0.5) * size * 0.022 * v; const reach = size * (0.026 + (0.17 - layer * 0.035) * v ** 1.25);
        outer.push([p.x + p.nx * (side * reach + lag), p.y + p.ny * (side * reach + lag)]); const core = size * 0.055 * v ** 2.1 * (1 + layer * 0.5); inner.push([p.x + p.nx * (side * core + lag), p.y + p.ny * (side * core + lag)]);
      }
      if (outer.length < 2) continue;
      const lobe = new Path2D(); smooth(lobe, outer); smooth(lobe, inner.reverse(), false); lobe.closePath();
      const [ax, ay] = outer[0]; const [bx, by] = outer.at(-1); const wash = g.createLinearGradient(ax, ay, bx, by); wash.addColorStop(0, ink(0.25, 0.5)); wash.addColorStop(0.55, ink(0.6, 0.26)); wash.addColorStop(1, ink(1, 0.03)); g.fillStyle = wash; g.fill(lobe);
      if (layer === 0) { const line = new Path2D(); smooth(line, outer); g.strokeStyle = ink(0.3, 0.22); g.lineWidth = size * 0.005; g.stroke(line); }
    }
    if (spots.length < 2) return;
    // paired fins: fans that open and close, out of step with each other
    for (const [u, long, open, beat] of [[0.2, 0.24, 1.02, 0], [0.47, 0.13, 0.78, 1.7]]) for (const side of [-1, 1]) {
      const p = spine(u); if (!alive(p.s)) continue; const edge = wide * girth(u) * 0.8; const x = p.x + p.nx * side * edge; const y = p.y + p.ny * side * edge; const back = Math.atan2(-p.dy, -p.dx); const swing = open + 0.24 * Math.sin(t * 6.4 + beat + (side > 0 ? 0.6 : 0)); const turn = back - side * swing;
      const fan = new Path2D(); const tip = (angle, r) => [x + Math.cos(angle) * r * size * long, y + Math.sin(angle) * r * size * long];
      fan.moveTo(x, y); const a = tip(turn - side * 0.34, 0.72); const b = tip(turn, 1); const c = tip(turn + side * 0.52, 0.86); const d = tip(turn + side * 0.86, 0.46);
      fan.quadraticCurveTo(a[0], a[1], b[0], b[1]); fan.quadraticCurveTo(c[0], c[1], d[0], d[1]); fan.closePath();
      const wash = g.createRadialGradient(x, y, 0, x, y, size * long); wash.addColorStop(0, ink(0.15, 0.74)); wash.addColorStop(0.6, ink(0.55, 0.36)); wash.addColorStop(1, ink(1, 0.06)); g.fillStyle = wash; g.fill(fan);
      g.strokeStyle = ink(0.1, 0.16); g.lineWidth = size * 0.004; for (const spread of [0.08, 0.34, 0.6]) { const q = tip(turn + side * spread, 0.84 - spread * 0.4); g.beginPath(); g.moveTo(x, y); g.lineTo(q[0], q[1]); g.stroke(); }
    }
    // body, with the wet edge ink leaves in paper
    const left = spots.map(p => [p.x + p.nx * p.w, p.y + p.ny * p.w]); const right = spots.map(p => [p.x - p.nx * p.w, p.y - p.ny * p.w]).reverse();
    const body = new Path2D(); smooth(body, left); smooth(body, right, false); body.closePath();
    const first = spots[0]; const last = spots.at(-1); const wash = g.createLinearGradient(first.x, first.y, last.x, last.y); wash.addColorStop(0, ink(0.1, 0.97)); wash.addColorStop(0.35, ink(0, 0.96)); wash.addColorStop(0.75, ink(0.3, 0.86)); wash.addColorStop(1, ink(0.55, 0.6));
    g.save(); g.shadowColor = 'rgba(20, 34, 48, .5)'; g.shadowBlur = size * 0.09; g.shadowOffsetY = size * 0.035; g.fillStyle = wash; g.fill(body); g.restore();
    g.save(); g.clip(body);
    // pale flanks and a few scales where the wash ran thin
    for (const side of [-1, 1]) { const flank = new Path2D(); smooth(flank, spots.map(p => [p.x + p.nx * side * p.w * 0.94, p.y + p.ny * side * p.w * 0.94])); g.strokeStyle = 'rgba(214, 226, 232, .2)'; g.lineWidth = size * 0.022; g.stroke(flank); }
    g.strokeStyle = 'rgba(214, 226, 232, .17)'; g.lineWidth = size * 0.0045; for (let row = 0; row < 12; row += 1) for (const lane of row % 2 ? [-0.62, 0, 0.62] : [-0.34, 0.34]) { const u = 0.24 + row * 0.04; const p = spine(u); if (!alive(p.s)) continue; const w = wide * girth(u); const back = Math.atan2(-p.dy, -p.dx); g.beginPath(); g.arc(p.x + p.nx * w * lane, p.y + p.ny * w * lane, w * 0.3, back - 1.05, back + 1.05); g.stroke(); }
    const ridge = new Path2D(); smooth(ridge, spots.filter(p => p.u > 0.2 && p.u < 0.66).map(p => [p.x, p.y])); g.strokeStyle = 'rgba(6, 11, 17, .55)'; g.lineWidth = size * 0.012; g.stroke(ridge);
    // the one spot of cinnabar, on the crown
    const crown = spine(0.105); if (alive(crown.s)) { const r = wide * 0.52; const red = g.createRadialGradient(crown.x, crown.y, 0, crown.x, crown.y, r); red.addColorStop(0, 'rgba(190, 62, 46, .96)'); red.addColorStop(0.72, 'rgba(172, 52, 40, .9)'); red.addColorStop(1, 'rgba(160, 46, 36, 0)'); g.fillStyle = red; g.beginPath(); g.arc(crown.x, crown.y, r, 0, 6.2832); g.fill(); }
    g.restore();
    for (const side of [-1, 1]) { const eye = spine(0.062); if (!alive(eye.s)) continue; const w = wide * girth(0.062) * 0.78; g.fillStyle = 'rgba(240, 235, 222, .92)'; g.beginPath(); g.arc(eye.x + eye.nx * side * w, eye.y + eye.ny * side * w, size * 0.0095, 0, 6.2832); g.fill(); }
    g.lineCap = 'round'; g.strokeStyle = ink(0.2, 0.6); g.lineWidth = size * 0.006; for (const side of [-1, 1]) { const nose = spine(0.01); if (!alive(nose.s)) continue; g.beginPath(); g.moveTo(nose.x + nose.nx * side * wide * 0.2, nose.y + nose.ny * side * wide * 0.2); g.quadraticCurveTo(nose.x + nose.dx * size * 0.03 + nose.nx * side * wide * 0.5, nose.y + nose.dy * size * 0.03 + nose.ny * side * wide * 0.5, nose.x + nose.dx * size * 0.012 + nose.nx * side * wide * 0.86, nose.y + nose.dy * size * 0.012 + nose.ny * side * wide * 0.86); g.stroke(); }
  }

  let current = null;
  function cross(show, landed = () => {}) {
    const vw = window.innerWidth; const vh = window.innerHeight; const scale = Math.min(window.devicePixelRatio || 1, 1.75);
    const canvas = document.createElement('canvas'); canvas.className = 'koi-layer'; canvas.setAttribute('aria-hidden', 'true'); canvas.width = Math.round(vw * scale); canvas.height = Math.round(vh * scale);
    const g = canvas.getContext('2d'); const hold = document.createElement('canvas'); hold.width = canvas.width; hold.height = canvas.height; const sheet = hold.getContext('2d');
    const painting = new Image(); painting.src = PAINTING;
    const size = clamp(Math.min(vw * 0.2, vh * 0.3), 118, 230);
    const start = Date.now(); let way = null; let end = null; let set = 0; let hit = 0; let frame = 0; let switched = false; let done = false; let dabs = []; let spent = 0; const timers = [];
    document.body.append(canvas); root.classList.add('koi-run');

    const switchIn = () => { if (switched) return; switched = true; root.classList.add('koi-arriving'); show(); };
    const finish = () => {
      if (done) return; done = true; window.cancelAnimationFrame(frame); timers.forEach(window.clearTimeout);
      window.removeEventListener('pointerdown', skip, true); window.removeEventListener('keydown', skip, true);
      root.classList.remove('koi-run', 'koi-arriving', 'koi-landed'); canvas.remove(); current = null; landed();
    };
    const skip = () => { switchIn(); root.classList.add('koi-landed'); canvas.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: 'forwards' }); timers.push(window.setTimeout(finish, 230)); };
    window.addEventListener('pointerdown', skip, true); window.addEventListener('keydown', skip, true); current = { skip };
    // Whatever happens to the drawing (a hidden tab stops it), the page is never left waiting behind it.
    timers.push(window.setTimeout(switchIn, 700), window.setTimeout(finish, 280 + SWIM + AFTER + 1600));

    function aim() {
      window.scrollTo(0, 0); const node = pool(); const box = node?.getBoundingClientRect();
      const stain = node?.querySelector('.ink-pool')?.getBoundingClientRect(); const aimed = stain?.width ? stain : box;
      end = aimed ? [aimed.left + aimed.width / 2, aimed.top + aimed.height / 2, Math.max(aimed.width, 30) / 2] : [vw / 2, vh * 0.6, 20];
      way = course([end[0] < vw / 2 ? vw * (vw < 760 ? 0.78 : 0.7) : vw * 0.26, vh * (end[1] > vh * 0.72 ? 0.42 : 0.4)], end); set = Date.now();
    }
    const ring = (x, y, r, flat, alpha, width) => { g.strokeStyle = `rgba(22, 40, 56, ${alpha})`; g.lineWidth = width; g.beginPath(); g.ellipse(x, y, r, r * flat, 0, 0, 6.2832); g.stroke(); };
    function draw() {
      const since = Date.now() - start; const t = since / 1000; g.setTransform(scale, 0, 0, scale, 0, 0); g.clearRect(0, 0, vw, vh);
      const swim = way ? Date.now() - set : 0; const k = clamp(swim / SWIM); const open = way ? clamp((swim - SWIM * OPEN_AT) / OPEN_FOR) : 0;
      // the painting, drifting towards the lake, eaten away from the pool outwards
      if (open < 1) {
        sheet.setTransform(scale, 0, 0, scale, 0, 0); sheet.globalCompositeOperation = 'source-over'; sheet.globalAlpha = 1; sheet.clearRect(0, 0, vw, vh);
        const zoom = 1.02 + 0.1 * ease(clamp(since / 3000));
        if (painting.complete && painting.naturalWidth) { const cover = Math.max(vw / painting.naturalWidth, vh / painting.naturalHeight) * zoom; const w = painting.naturalWidth * cover; const h = painting.naturalHeight * cover; sheet.drawImage(painting, (vw - w) / 2, (vh - h) * 0.6, w, h); } else { sheet.fillStyle = '#efe6d4'; sheet.fillRect(0, 0, vw, vh); }
        if (open > 0) {
          const reach = Math.hypot(Math.max(end[0], vw - end[0]), Math.max(end[1], vh - end[1])) / 0.5; const r = mix(end[2], reach, ease(open) ** 1.35); const stamp = blot();
          sheet.save(); sheet.translate(end[0], end[1]); sheet.rotate(0.35 * open);
          sheet.globalCompositeOperation = 'source-atop'; sheet.globalAlpha = 0.5 * (1 - open * 0.7); const wet = r * 1.05 + 34; sheet.drawImage(stamp, -wet, -wet, wet * 2, wet * 2); // the wet rim
          sheet.globalCompositeOperation = 'destination-out'; sheet.globalAlpha = 1; sheet.drawImage(stamp, -r, -r, r * 2, r * 2); sheet.restore();
        }
        g.globalAlpha = clamp(since / 260); g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(hold, 0, 0); g.setTransform(scale, 0, 0, scale, 0, 0); g.globalAlpha = 1;
      }
      if (way) {
        const from = way.where(0); for (let i = 0; i < 3; i += 1) { const a = clamp((swim - i * 190) / 1300); if (a > 0 && a < 1) ring(from[0], from[1], 14 + 128 * (1 - (1 - a) ** 2), 0.34, 0.42 * (1 - a), 1.8 * (1 - a) + 0.4); }
        const travel = way.length + size * 1.36; const pace = t2 => (t2 < 0.5 ? 1.7 * t2 * t2 + 0.15 * t2 : 0) || (0.5 + (t2 - 0.5) * 1.0); const head = travel * clamp(pace(k));
        // ink it leaves in the water
        if (head - spent > 11 && head < way.length + size * 0.5) { spent = head; const at = way.where(Math.max(0, head - size * 0.95)); dabs.push({ x: at[0] + (Math.random() - 0.5) * size * 0.1, y: at[1] + (Math.random() - 0.5) * size * 0.1, at: swim, r: size * (0.05 + Math.random() * 0.05) }); }
        dabs = dabs.filter(dab => swim - dab.at < 1000); for (const dab of dabs) { const a = (swim - dab.at) / 1000; const r = dab.r * (1 + 2.4 * a); g.globalAlpha = 0.15 * (1 - a); g.drawImage(blot(), dab.x - r, dab.y - r, r * 2, r * 2); } g.globalAlpha = 1;
        if (k < 1) drawKoi(g, way, head, size, t);
        if (!hit && head >= way.length - size * 0.04) { hit = Date.now(); root.classList.add('koi-landed'); }
        if (hit) {
          const after = Date.now() - hit;
          for (let i = 0; i < 4; i += 1) { const a = clamp((after - i * 130) / 900); if (a > 0 && a < 1) ring(end[0], end[1], end[2] * (1 + 3.4 * (1 - (1 - a) ** 2.2)), 1, 0.5 * (1 - a), 2.2 * (1 - a) + 0.3); }
          for (let i = 0; i < 9; i += 1) { const a = clamp((after - 40) / 620); if (a <= 0 || a >= 1) continue; const angle = -2.9 + i * 0.33; const v = 46 + 34 * ((i * 7) % 5) / 4; g.fillStyle = `rgba(18, 30, 42, ${0.85 * (1 - a)})`; g.beginPath(); g.arc(end[0] + Math.cos(angle) * v * a * 1.5, end[1] + Math.sin(angle) * v * a * 1.6 + 120 * a * a, 1.4 + ((i * 3) % 4) * 0.7, 0, 6.2832); g.fill(); }
          if (k >= 1 && after > AFTER) { finish(); return; }
        }
      }
      frame = window.requestAnimationFrame(draw);
    }
    // The painting first, then the page is switched in and laid out behind it, then the fish knows where to go.
    const begin = () => { if (done) return; frame = window.requestAnimationFrame(draw); timers.push(window.setTimeout(() => { switchIn(); window.requestAnimationFrame(() => window.requestAnimationFrame(() => { if (!done) aim(); })); }, 280)); };
    begin();
  }

  window.SixuKoi = {
    supported,
    /** Plays the crossing; show() switches the route (called once, under the painting). */
    cross: (show, landed) => { current?.skip(); cross(show, landed); },
  };
})();
