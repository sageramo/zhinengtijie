/**
 * 观澜的水面（v4.1）：七天是七处波源，专注越久圈越阔；挨着的两天真的会叠出干涉，不是画上去的。
 * 每处是一列带包络的同心波 h = Σ Aᵢ(r)·cos(kr − ωt)，逐像素解析求和、解析求坡度，倒影与亮纹都由坡度来。
 * 锻炼是水上一盏河灯。指针划过也会起澜。没有 WebGL 时留下页面里的静态圈线。
 * 岸上是一幅青绿山水（assets/lake-peaks.webp，2048×512，透明底）：画没到之前只有一层淡远山，到了再从雾里浮现；取不到画，才用算出来的山顶上。水里的倒影照的也是它。
 */
const PEAKS = { src: `./assets/lake-peaks.webp${new URL(import.meta.url).search}`, shore: 0.888, gap: 0.57, aspect: 7.2 }; // 画里水岸、山口各在几成处；宽是高的几倍
const FRAGMENT = `
precision highp float;
uniform vec2 uRes; uniform float uScale, uTime, uShore, uLine, uGrow;
uniform vec4 uDay[7]; uniform vec4 uDrop[6]; uniform sampler2D uPeaks; uniform vec4 uArt; uniform float uShown; uniform float uHills; uniform float uSun;
const float TILT = .32; const float K = .40;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { float s = 0., a = .5; for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + 17.1; a *= .5; } return s; }
float crest(float x, float seed) { float s = 0., a = .56; x += seed * 31.7; for (int i = 0; i < 4; i++) { float n = noise(vec2(x, seed)); s += a * (1. - abs(n * 2. - 1.)); x = x * 2.07 + 9.3; a *= .44; } return s; }
/* uArt：画的左缘、宽、高、画里水岸的位置。两头都隐在雾里。 */
vec4 peaks(vec2 p) {
  vec2 at = vec2((p.x - uArt.x) / uArt.y, uArt.w + (p.y - uShore) / uArt.z);
  if (at.x < 0. || at.x > 1. || at.y < 0. || at.y > 1.) return vec4(0.);
  return texture2D(uPeaks, at) * uShown * smoothstep(0., .02, at.y) * smoothstep(1., .97, at.y);
}
vec3 land(vec2 p) {
  float up = clamp(1. - p.y / uShore, 0., 1.);
  vec3 low = vec3(.968, .914, .824), sky = mix(low, mix(vec3(.925, .937, .882), vec3(.735, .835, .835), smoothstep(.3, 1., up)), smoothstep(0., .42, up));
  sky += .035 * (fbm(vec2(p.x * .004 - uTime * .006, p.y * .016)) - .5);
  vec2 sun = vec2(uRes.x / uScale * .57, uSun); float d = length(p - sun);
  sky = mix(sky, vec3(.80, .33, .24), .86 * smoothstep(uShore * .078, uShore * .07, d)); sky += vec3(.16, .07, .02) * exp(-d / (uShore * .22));
  vec3 c = sky;
  for (int i = 0; i < 3; i++) {
    float n = float(i), h = (crest(p.x * (.0021 + n * .0011), n + 1.4) - .30) * (.86 - n * .20) * smoothstep(-.1, .5, abs(p.x / (uRes.x / uScale) - .52) + .12 + n * .05);
    float edge = h - up; float inside = smoothstep(-.004, .004, edge) * (i == 0 ? .48 + .52 * uHills : uHills);
    vec3 rock = i == 0 ? vec3(.62, .755, .755) : i == 1 ? vec3(.36, .575, .60) : vec3(.165, .375, .43);
    float grain = fbm(vec2(p.x * .045 + edge * 9., p.y * .02 + n * 7.));
    rock *= .86 + .30 * grain; rock = mix(rock, rock * .74, smoothstep(.03, .0, edge) * .8);
    float haze = smoothstep(h * .92, 0., up) * (.58 + .5 * fbm(vec2(p.x * .006 + uTime * .012, p.y * .02 + n * 3.)));
    c = mix(c, mix(rock, low, clamp(haze, 0., .96)), inside);
  }
  vec4 art = peaks(p);
  art.rgb = mix(art.rgb, low * art.a, .30 * exp(-up * 9.) + .10); // 山脚一层薄雾，颜色也往天色里靠一点
  c = c * (1. - art.a) + art.rgb;
  return c;
}
vec3 wave(vec2 q, vec2 e, float r, float amp, float phase) { return vec3(cos(phase), -K * sin(phase) * e / max(r, 1.)) * amp; }
void main() {
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uScale; float wide = uRes.x / uScale, tall = uRes.y / uScale;
  if (p.y < uShore) { gl_FragColor = vec4(land(p), 1.); return; }
  float t = clamp((p.y - uShore) / (tall - uShore), 0., 1.);
  vec2 q = vec2(p.x, (p.y - uLine) / TILT); vec3 s = vec3(0.); float red = 0.; vec3 lamp = vec3(0.);
  for (int i = 0; i < 7; i++) {
    vec4 day = uDay[i]; vec2 e = q - vec2(day.x, 0.); float r = length(e), R = day.y * uGrow;
    if (R > 1.) {
      float body = (1. - smoothstep(R * .86, R * 1.06, r)) * (.42 + .58 * exp(-r / (R * .6))) + .16 * exp(-max(r - R, 0.) / (R * .6 + 20.)) * step(R * .9, r);
      s += wave(q, e, r, body * smoothstep(0., 5., r), K * r - uTime * 2.1);
      red += day.w * (1. - smoothstep(R * .8, R * 1.02, r));
    }
  }
  for (int i = 0; i < 6; i++) { vec4 drop = uDrop[i]; if (drop.w > 0.) { vec2 e = q - vec2(drop.x, (drop.y - uLine) / TILT); float r = length(e), a = drop.z, front = a * 120.; s += wave(q, e, r, drop.w * exp(-abs(r - front) / (16. + a * 26.)) * exp(-a * 1.1), K * .8 * r - a * 22.); } }
  float far = mix(.25, 1., t);
  float w1 = noise(vec2(q.x * .035 + uTime * .22, q.y * .05 - uTime * .16)) - .5, w2 = noise(vec2(q.x * .09 - uTime * .3, q.y * .11 + 4.)) - .5;
  vec2 g = s.yz + vec2(w1 + w2 * .6, w2 + w1 * .5) * .10 * far;
  vec2 m = vec2(p.x + g.x * 74., uShore - (p.y - uShore) * .84 + g.y * 58. - 2.); m.y = clamp(m.y, 0., uShore - .5);
  vec3 deep = mix(vec3(.60, .765, .745), vec3(.115, .345, .40), pow(t, .62));
  vec3 c = mix(deep, land(m), mix(.80, .24, smoothstep(0., .85, t)));
  float lit = dot(g, normalize(vec2(-.35, -.94)));
  c += vec3(1., .985, .93) * smoothstep(.05, .46, lit) * .62; c = mix(c, vec3(.05, .20, .26), smoothstep(.04, .5, -lit) * .5);
  c = mix(c, vec3(.72, .24, .18), red * smoothstep(.10, .40, abs(lit)) * .58);
  for (int i = 0; i < 7; i++) {
    float v = uDay[i].z * uGrow; if (v <= 0.) continue;
    vec2 e = p + g * vec2(16., 11.) - vec2(uDay[i].x, uLine); float flick = .93 + .07 * sin(uTime * 3.1 + float(i) * 2.);
    float reach = 18. + 40. * v;
    lamp += vec3(1., .57, .21) * flick * (.62 * exp(-dot(e / vec2(reach * 1.25, reach * .52), e / vec2(reach * 1.25, reach * .52))) + .8 * exp(-abs(e.x) / 5.5) * exp(-max(e.y, 0.) / (reach * .62)) * step(0., e.y));
    vec2 b = p - vec2(uDay[i].x, uLine - 6. - .8 * sin(uTime * 1.3 + float(i))); float shell = smoothstep(1.08, .82, max(abs(b.x) / (6.2 - b.y * .22), abs(b.y) / 6.5));
    lamp += shell * mix(vec3(1.0, .52, .20), vec3(1., .90, .60), exp(-dot(b, b) / 16.)) * 1.1;
  }
  c = mix(c, vec3(1., .80, .48), clamp(dot(lamp, vec3(.34)), 0., .5)); c += lamp * .52;
  c = mix(c, vec3(.955, .93, .85), exp(-t * 34.) * mix(.7, .42, uShown));
  vec4 rocks = peaks(p); c = c * (1. - rocks.a) + rocks.rgb; // 伸进水里的坡脚和礁石
  gl_FragColor = vec4(c + (hash(gl_FragCoord.xy) - .5) * .012, 1.);
}`;
const SHORE = 0.5;
const VERTEX = 'attribute vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }';

export function createLake({ calm = false } = {}) {
  const canvas = document.createElement('canvas'); canvas.className = 'gw-canvas'; canvas.setAttribute('aria-hidden', 'true');
  let gl = null; let at = {}; let host = null; let days = []; let drops = []; let frame = 0; let last = 0; let grow = calm ? 1 : 0; let seen = false; let quality = 1; let slow = 0; let spot = null; let art = null; let shown = 0; let hills = 0;
  function build() {
    const make = (type, source) => { const shader = gl.createShader(type); gl.shaderSource(shader, source); gl.compileShader(shader); if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader)); return shader; };
    const program = gl.createProgram(); gl.attachShader(program, make(gl.VERTEX_SHADER, VERTEX)); gl.attachShader(program, make(gl.FRAGMENT_SHADER, FRAGMENT)); gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const slot = gl.getAttribLocation(program, 'p'); gl.enableVertexAttribArray(slot); gl.vertexAttribPointer(slot, 2, gl.FLOAT, false, 0, 0);
    at = Object.fromEntries(['uRes', 'uScale', 'uTime', 'uShore', 'uLine', 'uGrow', 'uDay', 'uDrop', 'uPeaks', 'uArt', 'uShown', 'uHills', 'uSun'].map(name => [name, gl.getUniformLocation(program, name)]));
  }
  /** 把画送进显卡；显卡丢过一次上下文也从这里重来。 */
  function hang() {
    if (!art?.naturalWidth) return;
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, art);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    if (calm) shown = 1;
    if (host?.isConnected) draw(performance.now());
    wake();
  }
  function start() {
    try { gl = canvas.getContext('webgl', { antialias: false, powerPreference: 'low-power' }); if (gl) build(); } catch (error) { console.warn('观澜：水面没有画成，改用静态圈线', error?.message || error); gl = null; }
    if (!gl) return false;
    art = new window.Image(); art.decoding = 'async'; art.onload = hang; art.onerror = () => { hills = 1; if (host?.isConnected) draw(performance.now()); wake(); }; art.src = PEAKS.src;
    canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); host?.classList.remove('is-live'); });
    canvas.addEventListener('webglcontextrestored', () => { build(); hang(); host?.classList.add('is-live'); wake(); });
    if (window.IntersectionObserver) new window.IntersectionObserver(entries => { seen = entries.at(-1).isIntersecting; if (seen) draw(performance.now()); wake(); }).observe(canvas); else seen = true;
    document.addEventListener('visibilitychange', wake); window.addEventListener('resize', wake);
    return true;
  }
  function draw(ms) {
    const box = canvas.getBoundingClientRect(); if (!box.width || !gl) return;
    const scale = Math.min(window.devicePixelRatio || 1, 1.6) * quality; const w = Math.round(box.width * scale); const h = Math.round(box.height * scale);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h); gl.uniform2f(at.uRes, w, h); gl.uniform1f(at.uScale, scale); gl.uniform1f(at.uTime, calm ? 9 : (ms / 1000) % 3600);
    gl.uniform1f(at.uShore, box.height * SHORE); gl.uniform1f(at.uLine, box.height * 0.69); gl.uniform1f(at.uGrow, 1 - (1 - grow) ** 3);
    // 山最高到标题下面为止；山口对着太阳。
    const head = host.parentElement?.querySelector('.gw-head')?.getBoundingClientRect(); const top = head && head.bottom < box.top + box.height * SHORE && head.top >= box.top - 1 ? head.bottom - box.top : box.height * 0.1;
    const rise = Math.min(box.height * SHORE - top - 6, box.width * 0.28); const tall = Math.max(40, rise) / PEAKS.shore; const broad = tall * PEAKS.aspect;
    gl.uniform4f(at.uArt, box.width * 0.57 - broad * PEAKS.gap, broad, tall, PEAKS.shore); gl.uniform1f(at.uShown, shown * shown * (3 - 2 * shown)); gl.uniform1f(at.uHills, hills); gl.uniform1f(at.uSun, Math.min(box.height * SHORE * 0.62, Math.max(box.height * SHORE * 0.43, top + (box.width < 720 ? 30 : 0)))); // 窄屏上标题会折行，太阳让到字的下面
    gl.uniform1i(at.uPeaks, 0);
    const cells = [...host.querySelectorAll('[data-lake-day]')].map(node => node.getBoundingClientRect());
    gl.uniform4fv(at.uDay, new Float32Array(Array.from({ length: 7 }, (_, i) => { const cell = cells[i]; const day = days[i]; return cell && day ? [cell.left + cell.width / 2 - box.left, day.ring * cell.width, day.lamp, day.today ? 1 : 0] : [0, 0, 0, 0]; }).flat()));
    drops = drops.filter(drop => ms - drop.at < 3600);
    gl.uniform4fv(at.uDrop, new Float32Array(Array.from({ length: 6 }, (_, i) => { const drop = drops[i]; return drop ? [drop.x, drop.y, (ms - drop.at) / 1000, drop.force] : [0, 0, 0, 0]; }).flat()));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function loop(ms) {
    frame = 0; if (!seen || document.hidden || !canvas.isConnected) { last = 0; return; }
    if (!calm) frame = requestAnimationFrame(loop);
    const gap = last ? ms - last : 33; if (gap < 30) return; last = ms;
    if (grow < 1) grow = Math.min(1, grow + gap / 1900);
    if (art?.naturalWidth && shown < 1) shown = Math.min(1, shown + gap / 900);
    draw(ms);
    if (gap > 58 && gap < 400) { slow += 1; if (slow > 20 && quality > 0.45) { quality *= 0.8; slow = 0; } } else slow = Math.max(0, slow - 0.25); // 跟不上就降分辨率，不降帧
  }
  function wake() { if (!frame && gl) frame = requestAnimationFrame(loop); }
  function touch(event, force) { const box = canvas.getBoundingClientRect(); const x = event.clientX - box.left; const y = event.clientY - box.top; if (y < box.height * SHORE || calm) return; if (force < 0.8 && spot && Math.hypot(x - spot.x, y - spot.y) < 34) return; spot = { x, y }; drops = [{ x, y, at: performance.now(), force }, ...drops].slice(0, 6); }
  return {
    /** 页面每次重画都换了节点：同一块画布挪过去，不重建。 */
    mount(node, list) {
      if (!node || (gl === null && at === null)) return false;
      host = node; days = list;
      if (!gl) { if (!start()) { at = null; return false; } }
      node.prepend(canvas); node.classList.add('is-live');
      node.onpointermove = event => touch(event, 0.42); node.onpointerdown = event => touch(event, 1);
      draw(performance.now()); wake(); return true; // 挪过节点的画布先补一帧，免得空着等
    },
  };
}
