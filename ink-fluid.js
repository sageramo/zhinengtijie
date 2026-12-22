/**
 * 落墨成山（v4.1）：登录页的水墨。一滴墨落在空白宣纸上，墨晕到哪里，山水就显到哪里。
 *   水：二维不可压流（Stam 稳定流体），指针就是笔，划过会带起涡。
 *   墨：三种颜料各存浓度，出色时按吸光相加（Beer–Lambert），所以两色相遇是变深，不是变灰。
 *   纸：每个像素到落墨点的「纤维阻力距离」由邻格松弛求出，显影半径按 √t 推进（Washburn 渗吸），边缘因此是毛的。
 * 需要 WebGL2 与可渲染的半浮点纹理；没有就返回 null，页面留一幅静止的画。
 */
const VERT = `#version 300 es
in vec2 p; out vec2 uv; void main() { uv = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }`;
const HEAD = `#version 300 es
precision highp float; precision highp sampler2D; in vec2 uv; out vec4 o; uniform vec2 uTexel; uniform float uAspect;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { float s = 0., a = .5; for (int i = 0; i < 4; i++) { s += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 11.3; a *= .5; } return s; }
`;
const PASSES = {
  advect: `uniform sampler2D uVel, uSrc; uniform float uDt, uDecay, uSoak;
void main() { vec2 at = uv - uDt * texture(uVel, uv).xy / vec2(uAspect, 1.); vec4 c = texture(uSrc, at);
  vec4 around = texture(uSrc, at + vec2(uTexel.x, 0.)) + texture(uSrc, at - vec2(uTexel.x, 0.)) + texture(uSrc, at + vec2(0., uTexel.y)) + texture(uSrc, at - vec2(0., uTexel.y));
  vec2 rim = smoothstep(vec2(0.), vec2(.02), uv) * smoothstep(vec2(0.), vec2(.02), 1. - uv); o = mix(c, around * .25, uSoak) / (1. + uDecay * uDt) * rim.x * rim.y; }`,
  splat: `uniform sampler2D uSrc; uniform vec4 uAt[12], uPut[12]; uniform float uKind;
void main() { vec4 c = texture(uSrc, uv);
  for (int i = 0; i < 12; i++) { vec4 s = uAt[i]; if (s.z <= 0.) continue; vec2 d = (uv - s.xy) * vec2(uAspect, 1.); float a = atan(d.y, d.x), r = length(d);
    if (uKind < .5) { float g = exp(-r * r / (s.z * s.z)); float lobe = sin(a * 5. + s.w) + .7 * sin(a * 9. - s.w * 1.7) + .5 * sin(a * 14. + s.w * 2.3); c.xy += (uPut[i].xy + normalize(d + 1e-5) * uPut[i].z * (.55 + lobe)) * g; }
    else { float edge = s.z * (.82 + .36 * noise(vec2(a * 1.9 + s.w, s.w)) ); c += uPut[i] * exp(-pow(r / edge, 2.6)); } }
  o = c; }`,
  swirl: `uniform sampler2D uVel; uniform float uDt;
float curl(vec2 q) { return .5 * (texture(uVel, q + vec2(uTexel.x, 0.)).y - texture(uVel, q - vec2(uTexel.x, 0.)).y - texture(uVel, q + vec2(0., uTexel.y)).x + texture(uVel, q - vec2(0., uTexel.y)).x); }
void main() { float c = curl(uv); vec2 f = vec2(abs(curl(uv + vec2(0., uTexel.y))) - abs(curl(uv - vec2(0., uTexel.y))), abs(curl(uv - vec2(uTexel.x, 0.))) - abs(curl(uv + vec2(uTexel.x, 0.))));
  f = f / (length(f) + 1e-4) * c; o = vec4(texture(uVel, uv).xy + f * uDt * 9., 0., 1.); }`,
  diverge: `uniform sampler2D uVel;
void main() { float l = texture(uVel, uv - vec2(uTexel.x, 0.)).x, r = texture(uVel, uv + vec2(uTexel.x, 0.)).x, b = texture(uVel, uv - vec2(0., uTexel.y)).y, t = texture(uVel, uv + vec2(0., uTexel.y)).y; vec2 c = texture(uVel, uv).xy;
  if (uv.x < uTexel.x) l = -c.x; if (uv.x > 1. - uTexel.x) r = -c.x; if (uv.y < uTexel.y) b = -c.y; if (uv.y > 1. - uTexel.y) t = -c.y;
  o = vec4(.5 * (r - l + t - b), 0., 0., 1.); }`,
  press: `uniform sampler2D uSrc, uDiv;
void main() { o = vec4((texture(uSrc, uv - vec2(uTexel.x, 0.)).x + texture(uSrc, uv + vec2(uTexel.x, 0.)).x + texture(uSrc, uv - vec2(0., uTexel.y)).x + texture(uSrc, uv + vec2(0., uTexel.y)).x - texture(uDiv, uv).x) * .25, 0., 0., 1.); }`,
  settle: `uniform sampler2D uVel, uSrc;
void main() { o = vec4(texture(uVel, uv).xy - .5 * vec2(texture(uSrc, uv + vec2(uTexel.x, 0.)).x - texture(uSrc, uv - vec2(uTexel.x, 0.)).x, texture(uSrc, uv + vec2(0., uTexel.y)).x - texture(uSrc, uv - vec2(0., uTexel.y)).x), 0., 1.); }`,
  wick: `uniform sampler2D uSrc; uniform vec4 uAt[12]; uniform float uFresh;
void main() { float w = uFresh > .5 ? -4. : texture(uSrc, uv).x; vec2 q = uv * vec2(uAspect, 1.);
  float broad = fbm(q * 3.1 + 2.7), fibre = fbm(mat2(.8, .6, -.6, .8) * q * vec2(17., 8.) + 7.); float cost = uTexel.y * .8 * (.26 + 3.4 * pow(broad, 2.) + 3.2 * pow(fibre, 2.6));
  if (uFresh < .5) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { if (x == 0 && y == 0) continue; vec2 e = vec2(x, y); w = max(w, texture(uSrc, uv + e * uTexel).x - cost * length(e)); }
  for (int i = 0; i < 12; i++) if (uAt[i].z > 0. && length((uv - uAt[i].xy) * vec2(uAspect, 1.)) < uAt[i].z) w = max(w, uAt[i].w);
  o = vec4(w, 0., 0., 1.); }`,
  show: `uniform sampler2D uDye, uVel, uWick, uArt; uniform float uTime, uLevel, uRim, uArtAspect, uFocus, uGather, uNight; uniform vec2 uLook, uSeal; uniform vec3 uPaper, uSun, uDrop;
const vec3 INK = vec3(2.5, 2.22, 1.92), BLUE = vec3(2.9, 1.34, .74), OCHRE = vec3(.55, 1.05, 1.62);
void main() { vec2 wide = vec2(uAspect, 1.), here = uv, d = (uv - uSeal) * wide; float far = length(d), gone = 1.;
  if (uGather > 0.) { float g = uGather, turn = g * g * 5. * exp(-far * 1.3); d = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * d / pow(max(1. - g, .02), 1.35); here = uSeal + d / wide; float reach = (1. - g) * 2.3; gone = 1. - smoothstep(reach * .55, reach, far * (1. + .5 * fbm(uv * 7.))); }
  vec2 grainAt = gl_FragCoord.xy; float tooth = fbm(mat2(.88, .47, -.47, .88) * grainAt * vec2(.05, .16)) * .5 + fbm(mat2(.6, -.8, .8, .6) * grainAt * vec2(.06, .19) + 40.) * .5; float speck = noise(grainAt * .9);
  vec3 c = uPaper * (.985 + .035 * tooth) * (1. - .10 * dot(uv - .5, uv - .5));
  vec2 flow = texture(uVel, here).xy;
  float front = texture(uWick, here).x - uLevel + (tooth - .5) * .085; float wet = smoothstep(0., .085, front) * gone;
  float slope = .13; vec2 s = uAspect > uArtAspect ? vec2(1., uArtAspect / uAspect) : vec2(uAspect / uArtAspect, 1.);
  vec2 at = vec2(uFocus + (here.x - .5) * s.x, .5 + (here.y - .5) * s.y + slope); at = (at - vec2(uFocus, .5)) * .965 + vec2(uFocus, .5);
  at += uLook * .010 * (1.15 - here.y) - flow * .010;
  float lake = smoothstep(.70, .60, at.y) * smoothstep(.06, .20, at.y); at.x += lake * .0016 * sin(at.y * 210. + uTime * 1.1 + 3. * noise(vec2(at.x * 9., uTime * .3))); at.y += lake * .0011 * sin(at.x * 46. + uTime * .9);
  vec3 art = texture(uArt, clamp(at, .002, .998)).rgb / vec3(.872, .824, .768); art = clamp(art, 0., 1.05); art = mix(art, vec3(1.), smoothstep(.90, .985, at.y));
  float air = dot(art, vec3(.333));
  vec2 disc = (here - uSun.xy) * wide; float sun = smoothstep(uSun.z, uSun.z * .955, length(disc)), glow = exp(-length(disc) / (uSun.z * 2.4));
  vec3 lamp = mix(vec3(.80, .245, .165), vec3(1.05, 1.02, .93), uNight); vec3 sky = mix(vec3(1.), mix(vec3(1.), mix(vec3(1.05, .90, .78), vec3(1.10, 1.09, 1.03), uNight), glow), 1.);
  vec3 scene = art * sky; scene = mix(scene, lamp * mix(1., air, .9), sun * smoothstep(.70, .93, air) * (.86 + .14 * tooth));
  float mist = smoothstep(.56, .70, at.y) * smoothstep(.93, .74, at.y) * fbm(vec2(here.x * 3.4 - uTime * .018, here.y * 9.)) ; scene = mix(scene, vec3(1.01), clamp(mist * .62 - .10, 0., .5));
  c *= mix(vec3(1.), scene, wet);
  vec3 dye = max(texture(uDye, here).rgb, 0.); vec2 e = vec2(1. / 460. / uAspect, 1. / 460.); float all = dot(dye, vec3(1.)), rise = length(vec2(dot(texture(uDye, here + vec2(e.x, 0.)).rgb, vec3(1.)) - all, dot(texture(uDye, here + vec2(0., e.y)).rgb, vec3(1.)) - all));
  dye *= gone * (.80 + .42 * tooth) * (1. + 1.1 * smoothstep(0., .12, rise)); vec3 absorb = dye.r * INK + dye.g * BLUE + dye.b * OCHRE;
  float rim = exp(-pow((front - .020) / .021, 2.)) * uRim * gone, damp = exp(-max(front, 0.) * 7.) * step(0., front) * uRim * gone; absorb += (BLUE * .6 + INK * .4) * (rim * .15 + damp * .05) * (.6 + .8 * speck);
  if (uDrop.z > 0.) { vec2 q = (uv - uDrop.xy) * wide; q.y *= q.y > 0. ? .46 : 1.; absorb += INK * 2.4 * smoothstep(uDrop.z, uDrop.z * .72, length(q)); }
  c *= exp(-absorb); o = vec4(c + (hash(grainAt) - .5) * .010, 1.); }`,
};

/** 纸与天光随钟点换：清早冷一点，黄昏暖一点，夜里换成月亮。 */
export function hourLight(hour) {
  if (hour >= 20 || hour < 5) return { paper: [0.865, 0.885, 0.872], night: 1 };
  if (hour < 8) return { paper: [0.945, 0.93, 0.89], night: 0 };
  if (hour < 16) return { paper: [0.965, 0.938, 0.876], night: 0 };
  return { paper: [0.968, 0.905, 0.815], night: 0 };
}

export async function createInk(canvas, { art, calm = false, hour = new Date().getHours() } = {}) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
  if (!gl || !(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))) return null;
  const image = new Image(); image.src = art; await image.decode();
  const light = hourLight(hour); const phone = Math.min(window.innerWidth, window.innerHeight) < 600;
  const compile = (type, source) => { const shader = gl.createShader(type); gl.shaderSource(shader, source); gl.compileShader(shader); if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader)); return shader; };
  const vertex = compile(gl.VERTEX_SHADER, VERT);
  const programs = Object.fromEntries(Object.entries(PASSES).map(([name, body]) => {
    const program = gl.createProgram(); gl.attachShader(program, vertex); gl.attachShader(program, compile(gl.FRAGMENT_SHADER, HEAD + body)); gl.bindAttribLocation(program, 0, 'p'); gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    const at = {}; for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i += 1) { const name = gl.getActiveUniform(program, i).name.replace('[0]', ''); at[name] = gl.getUniformLocation(program, name); }
    return [name, { program, at }];
  }));
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const picture = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, picture); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, key, value);

  const target = (w, h) => {
    const texture = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, texture); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, key, value);
    const frame = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, frame); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0); gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    return { texture, frame, w, h };
  };
  const pair = (w, h) => { let a = target(w, h); let b = target(w, h); return { w, h, get read() { return a; }, get write() { return b; }, swap() { [a, b] = [b, a]; }, free() { for (const x of [a, b]) { gl.deleteTexture(x.texture); gl.deleteFramebuffer(x.frame); } } }; };
  let aspect = 1; let grids = null; let quality = 1; let alive = true; let frame = 0; let last = 0; let clock = 0; let slow = 0;
  let queue = []; let seeds = []; let born = -1; let gather = -1; let seal = [0.5, 0.5]; let look = [0, 0]; let aim = [0, 0]; let falling = null; let plans = [];

  function run(name, out, uniforms, w = out?.w, h = out?.h) {
    const { program, at } = programs[name]; gl.useProgram(program); gl.bindFramebuffer(gl.FRAMEBUFFER, out ? out.frame : null); gl.viewport(0, 0, w, h);
    let unit = 0;
    for (const [key, value] of Object.entries({ uAspect: aspect, ...uniforms })) {
      if (at[key] === undefined) continue;
      if (value?.texture) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, value.texture); gl.uniform1i(at[key], unit); unit += 1; }
      else if (value instanceof Float32Array) gl.uniform4fv(at[key], value);
      else if (Array.isArray(value)) gl[`uniform${value.length}f`](at[key], ...value);
      else gl.uniform1f(at[key], value);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  const texel = grid => [1 / grid.w, 1 / grid.h];
  const flat = list => { const out = new Float32Array(48); list.slice(0, 12).forEach((value, i) => out.set(value, i * 4)); return out; };
  function fit() {
    const box = canvas.getBoundingClientRect(); if (!box.width || !box.height) return false;
    const scale = Math.min(window.devicePixelRatio || 1, 1.5) * quality; const w = Math.round(box.width * scale); const h = Math.round(box.height * scale);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const next = box.width / box.height;
    if (!grids || Math.abs(next - aspect) > 0.12) {
      aspect = next; Object.values(grids || {}).forEach(grid => grid.free());
      const size = high => [Math.round(high * Math.max(aspect, 0.5)), high];
      grids = { vel: pair(...size(phone ? 112 : 144)), pre: pair(...size(phone ? 112 : 144)), div: pair(...size(phone ? 112 : 144)), dye: pair(...size(phone ? 420 : 560)), wick: pair(...size(phone ? 220 : 180)) };
      run('wick', grids.wick.write, { uFresh: 1, uTexel: texel(grids.wick), uSrc: grids.wick.read, uAt: flat([]) }); grids.wick.swap();
      if (born >= 0) seeds.push([0.5, 0.5, 9, 1]); // 窗口换了比例：已经显出来的画不再重渗一遍
    }
    aspect = next; return true;
  }
  const reach = () => (born < 0 ? 0 : 0.62 * (Math.sqrt(clock - born + 0.1) - 0.316) + 0.03 * (clock - born)); // Washburn：半径随 √t
  function step(dt) {
    const { vel, pre, div, dye, wick } = grids;
    while (plans.length && plans[0].at <= clock) plans.shift().run();
    const put = queue.splice(0, 12); const flows = put.filter(item => item.flow); const inks = put.filter(item => item.ink);
    if (flows.length) { run('splat', vel.write, { uTexel: texel(vel), uSrc: vel.read, uKind: 0, uAt: flat(flows.map(item => [item.x, item.y, item.r * (item.wide || 1), item.seed])), uPut: flat(flows.map(item => item.flow)) }); vel.swap(); }
    if (inks.length) { run('splat', dye.write, { uTexel: texel(dye), uSrc: dye.read, uKind: 1, uAt: flat(inks.map(item => [item.x, item.y, item.r, item.seed])), uPut: flat(inks.map(item => item.ink)) }); dye.swap(); }
    run('swirl', vel.write, { uTexel: texel(vel), uVel: vel.read, uDt: dt }); vel.swap();
    run('diverge', div.write, { uTexel: texel(vel), uVel: vel.read });
    for (let i = 0; i < (phone ? 12 : 18); i += 1) { run('press', pre.write, { uTexel: texel(vel), uSrc: pre.read, uDiv: div.write }); pre.swap(); }
    run('settle', vel.write, { uTexel: texel(vel), uVel: vel.read, uSrc: pre.read }); vel.swap();
    run('advect', vel.write, { uTexel: texel(vel), uVel: vel.read, uSrc: vel.read, uDt: dt, uDecay: 0.8, uSoak: 0.02 }); vel.swap();
    run('advect', dye.write, { uTexel: texel(dye), uVel: vel.read, uSrc: dye.read, uDt: dt, uDecay: 0.74, uSoak: 0.075 }); dye.swap();
    if (born >= 0 && clock - born < 12) for (let i = 0; i < Math.ceil(dt * wick.h * 1.7); i += 1) { run('wick', wick.write, { uTexel: texel(wick), uSrc: wick.read, uFresh: 0, uAt: flat(seeds) }); wick.swap(); seeds = []; }
  }
  function paint() {
    look = look.map((value, i) => value + (aim[i] - value) * 0.05);
    const drawn = calm ? 9 : reach(); const age = born < 0 ? 0 : clock - born; const portrait = aspect < 0.8;
    run('show', null, {
      uDye: grids.dye.read, uVel: grids.vel.read, uWick: grids.wick.read, uArt: { texture: picture }, uTime: calm ? 8 : clock, uLevel: calm ? -6 : born < 0 ? 3 : 1 - drawn, uRim: calm ? 0 : Math.max(0, 1 - age / 6.5),
      uArtAspect: image.naturalWidth / image.naturalHeight, uFocus: portrait ? 0.72 : 0.5, uGather: gather < 0 ? 0 : Math.min(1, (clock - gather) / 1.15) ** 1.4, uNight: light.night, uLook: look, uSeal: seal, uPaper: light.paper,
      uSun: portrait ? [0.7, 0.885, 0.03] : [0.545, 0.872, 0.043], uDrop: falling ? [falling.x, falling.now, falling.r] : [0, 0, 0],
    }, canvas.width, canvas.height);
  }
  function loop(ms) {
    frame = 0; if (!alive || document.hidden) { last = 0; return; }
    frame = requestAnimationFrame(loop);
    const gap = last ? ms - last : 16; if (gap < 14) return; last = ms;
    const dt = Math.min(gap / 1000, 1 / 28); clock += dt;
    if (falling) { const t = (clock - falling.from) / falling.time; falling.now = 1.06 - (1.06 - falling.y) * t * t; if (t >= 1) { const { land } = falling; falling = null; land(); } }
    if (!fit()) return; step(dt); paint();
    if (gap > 40 && gap < 400) { slow += 1; if (slow > 24 && quality > 0.5) { quality *= 0.8; slow = 0; } } else slow = Math.max(0, slow - 0.2);
  }
  const wake = () => { if (!frame && alive && !calm) frame = requestAnimationFrame(loop); };
  const still = () => { if (calm && alive && fit()) paint(); };
  const resize = () => (calm ? still() : wake());
  document.addEventListener('visibilitychange', wake); window.addEventListener('resize', resize);
  canvas.addEventListener('webglcontextlost', () => { alive = false; canvas.classList.remove('is-live'); });

  const COLOURS = { mo: [1, 0.12, 0, 0], qing: [0.1, 1, 0, 0], zhe: [0.04, 0, 1, 0] };
  /** 一滴墨在 (x, y) 化开；size 是墨量。坐标 0–1，y 向上。 */
  function bloom(x, y, size = 1, colour = 'mo') {
    const seed = Math.random() * 40; const ink = COLOURS[colour].map(value => value * 0.15);
    queue.push({ x, y, r: 0.05 * size, wide: 2, seed, flow: [0, 0, 1.1 * Math.sqrt(size), 0] });
    // 水不可压，墨不会自己变多：头三分之一秒里一圈圈往外添，才像一滴墨在纸上摊开
    for (let i = 0; i < 16; i += 1) plans.push({ at: clock + i * 0.02, run: () => { const turn = seed + i * 2.4; const off = 0.0042 * i * size; queue.push({ x: x + Math.cos(turn) * off / aspect, y: y + Math.sin(turn) * off, r: (0.018 + 0.0052 * i) * size, seed: seed + i * 0.4, ink: ink.map(value => value * (1 - i / 22)), flow: [0, 0, 0.2 * Math.sqrt(size), 0] }); } });
    plans.sort((a, b) => a.at - b.at);
  }
  function drop(x, y, size = 1, colour = 'mo') {
    falling = { x, y, r: 0.011 * size, from: clock, time: 0.46, now: 1.06, land() { bloom(x, y, size, colour); if (born < 0) born = clock; seeds.push([x, y, 0.024 * size, 1 - reach()]); } };
  }
  const soak = (x, y, size, colour) => { bloom(x, y, size, colour); seeds.push([x, y, 0.02 * size, 1 - reach()]); };
  if (fit()) { canvas.classList.add('is-live'); if (calm) paint(); else wake(); }
  let from = null;
  return {
    /** 开场：先落一滴浓墨，再点两笔青与赭。 */
    open() {
      if (calm) return still();
      const portrait = aspect < 0.8; const first = portrait ? [0.6, 0.74] : [0.63, 0.7];
      plans.push({ at: clock + 0.18, run: () => drop(...first, 1.5, 'mo') });
      plans.push({ at: clock + 1.0, run: () => soak(portrait ? 0.86 : 0.88, 0.5, 1.05, 'qing') }, { at: clock + 1.36, run: () => soak(0.2, 0.76, 0.85, 'qing') }, { at: clock + 1.75, run: () => soak(portrait ? 0.4 : 0.74, 0.2, 0.75, 'mo') });
      plans.sort((a, b) => a.at - b.at); return wake();
    },
    stir(x, y) {
      aim = [x - 0.5, y - 0.5]; const now = performance.now();
      if (from && now - from.t < 120) { const dx = (x - from.x) * aspect; const dy = y - from.y; const pace = Math.min(1, Math.hypot(dx, dy) / 0.05); if (pace > 0.03) queue.push({ x, y, r: 0.034, wide: 1.5, seed: now % 40, flow: [dx * 15, dy * 15, 0, 0], ink: [0.006 * pace, 0.036 * pace, 0, 0] }); }
      from = { x, y, t: now }; wake();
    },
    drop(x, y, size, colour) { if (!calm) { bloom(x, y, size, colour); wake(); } },
    /** 收墨：整幅画旋进 (x, y) 一点，留下白纸。 */
    gather(x, y) { seal = [x, y]; if (calm) return; gather = clock; wake(); },
    get live() { return alive; },
    destroy() { alive = false; cancelAnimationFrame(frame); document.removeEventListener('visibilitychange', wake); window.removeEventListener('resize', resize); gl.getExtension('WEBGL_lose_context')?.loseContext(); },
  };
}
