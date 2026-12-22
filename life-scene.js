/**
 * 今日长卷的画面（v4）：一张活的山水，横向是今天的时刻，而且每一处都有来历——
 *   近处那道青山的山脊 = 你今天的精神曲线（峰是精神最好的钟点，谷是午后犯困）；
 *   山脊上的薄雾宽度 = 这条估计的把握（记录越多雾越薄）；
 *   天色与日月 = 此刻真实的太阳高度与月相；雨雪云雾 = 所选城市此刻的天气；
 *   鹤 = 今天做完的事，一件一只；船 = 现在。
 * WebGL 单趟着色，30 帧封顶，离开视野、切页、隐藏标签页都停；减少动态时只画一帧；不支持 WebGL 时退回静态叠图。
 */
import { clamp } from './life-core.js';

export const FROM = 5; // 长卷从清晨五点展开
export const TO = 24;
export const hourToX = hour => clamp((hour - FROM) / (TO - FROM));
/**
 * 山高是相对的：今天醒着时最低点落在三成高、最高点到顶。跨度不足 0.3 时按 0.3 算，免得把一点起伏画成险峰。
 */
export function relief(points, wake = 7) {
  const awake = points.filter(point => point.hour >= wake + 0.75 && point.hour <= 23).map(point => point.mean);
  if (!awake.length) return [0, 1];
  const low = Math.min(...awake); const high = Math.max(...awake); const span = Math.max(0.3, high - low);
  return [high - span * 1.36, high];
}
export const lift = (value, [low, high]) => clamp((value - low) / (high - low));
export const WATER = 0.31; // 水线高度（占画面）

const VERTEX = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
const FRAGMENT = `
precision highp float;
uniform vec2 uRes; uniform float uTime,uPan,uWorld,uNow,uCloud,uRain,uSnow,uMist,uNight,uBand,uWake,uMoonPhase,uReveal;
uniform vec3 uTop,uLow,uTint,uFog; uniform vec4 uSun,uMoon;
uniform sampler2D uFar,uMid,uNear,uCurve;
const float W=${WATER};
float sq(float v){return v*v;}
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<4;i++){v+=a*noise(p);p=p*2.03+vec2(17.1,9.2);a*=.5;}return v;}
// 一层画：x、y 以画面高度为单位；k 是视差，越远越小
vec4 plate(sampler2D t,vec2 q,float k,float aspect,float base,float lift,float grow){
  float view=uRes.x/uRes.y; float world=view*uWorld; float w=(view+(world-view)*k)*grow; float h=w/aspect;
  float u=(q.x+uPan*(world-view)*k+(w-view-(world-view)*k)*.5)/w; float v=(q.y-base)/h+lift;
  if(u<0.||u>1.||v<0.||v>1.) return vec4(0.);
  return texture2D(t,vec2(u,v));
}
void lay(inout vec3 c,vec4 l,vec3 tint,float amount){c=mix(c,l.rgb*tint,l.a*amount);}
vec3 land(vec2 q,float view){
  float world=view*uWorld; float x=(q.x+uPan*(world-view))/world; // x: 今天的 0–1
  vec3 c=mix(uLow,uTop,smoothstep(W-.02,1.02,q.y));
  float cloud=fbm(vec2(q.x*1.3-uTime*.006,q.y*3.4+3.));
  c=mix(c,uFog*(1.-.08*uCloud),smoothstep(.62-.34*uCloud,.95,cloud)*(.35+.5*uCloud)*smoothstep(.45,.75,q.y));
  // 星
  if(uNight>.01){vec2 g=floor(q*vec2(46.));vec2 s=fract(q*vec2(46.))-.5;float r=hash(g);if(r>.93){float tw=.6+.4*sin(uTime*.8+r*90.);c+=uNight*tw*(1.-uCloud)*smoothstep(.09,.0,length(s-(vec2(hash(g+3.),hash(g+7.))-.5)*.6))*vec3(.8,.85,.95)*smoothstep(.45,.7,q.y)*.8;}}
  // 日：朱砂一轮；月：按真实月相
  if(uSun.w>.01){vec2 d=q-uSun.xy;float r=length(d);float disc=smoothstep(uSun.z,uSun.z-.006,r);float grain=.86+.14*noise(d*90.);vec3 red=mix(vec3(.80,.27,.20),vec3(.93,.62,.42),clamp((uSun.y-.55)*2.2,0.,1.));
    c=mix(c,mix(c,red,.88*grain),disc*uSun.w*(1.-.75*uCloud));c+=vec3(.20,.09,.04)*exp(-r*7.)*uSun.w*(1.-uCloud);}
  if(uMoon.w>.01){vec2 d=(q-uMoon.xy)/uMoon.z;float r=length(d);if(r<1.){float e=cos(uMoonPhase*6.2831853)*sqrt(max(0.,1.-d.y*d.y));float lit=uMoonPhase<.5?smoothstep(e-.06,e+.06,d.x):smoothstep(-e+.06,-e-.06,d.x);
    c=mix(c,vec3(.95,.93,.86),smoothstep(1.,.93,r)*uMoon.w*(.10+.86*lit)*(1.-.82*uCloud));}c+=vec3(.10,.11,.12)*exp(-r*.9)*uMoon.w*(1.-uCloud);}
  // 远山
  lay(c,plate(uFar,q,.5,5.835,W+.06,0.,1.15),uTint,.62*(1.-.45*uMist));
  float drift=fbm(vec2(q.x*2.1+uTime*.012,q.y*7.-uTime*.004));
  c=mix(c,uFog,clamp(exp(-sq((q.y-W-.13)/.075))*(.42+.5*uMist)*smoothstep(.2,.75,drift),0.,1.));
  // 精神山：山脊就是曲线
  vec4 e4=texture2D(uCurve,vec2(clamp(x,.002,.998),.5)); float e=e4.r;
  float awake=smoothstep(uWake-.02,uWake+.13,x)*uReveal;
  float past=smoothstep(uNow+.010,uNow-.010,x);
  float top=W+.03+e*.40*awake;
  // 山脊上的薄雾：这条估计的把握
  c=mix(c,mix(uFog,vec3(.36,.52,.56)*uTint,.35),smoothstep(top+uBand*.36+.02,top,q.y)*step(top-.03,q.y)*.42*awake);
  // 峰峦由远及近四叠：最后面一叠的脊线就是曲线，前面几叠是它的山脚
  for(int i=0;i<4;i++){
    float f=float(i); float seed=f*7.31;
    float peaks=1.-abs(2.*noise(vec2(x*(11.+f*3.)+seed,seed))-1.);
    float fine=fbm(vec2(x*(46.+f*11.)+seed,2.+f))-.47;
    float high=(top-W)*(1.-.115*f);
    float ridge=W-.012*f+high*(1.-(f<.5?.12:.34)*(1.-peaks))+fine*(.030+.03*e)*(f<.5?.7:1.);
    float depth=ridge-q.y; if(depth<=0.||q.y<W+.075||high<.004) continue;
    float foot=smoothstep(W+.075,W+.165,q.y);
    float slope=noise(vec2(x*(30.+f*9.)+seed,3.))-.5;
    float cun=fbm(vec2(x*150.+depth*(70.*slope)+seed,depth*22.+seed)); // 披麻皴：顺着坡势往下拖
    float fold=smoothstep(.44,.60,fbm(vec2(x*58.+depth*46.*slope+seed,depth*13.)));
    float fade=exp(-depth*(7.+f*1.2));
    vec3 blue=vec3(.18,.42,.54),green=vec3(.40,.62,.52),ochre=vec3(.80,.62,.42);
    vec3 dye=mix(ochre,mix(green,blue,smoothstep(.10,.62,fade*(.72+.5*cun))),smoothstep(.02,.34,fade));
    vec3 inked=mix(vec3(.93,.91,.86),vec3(.50,.57,.60),fade*(.35+.65*cun));
    vec3 body=mix(inked,mix(dye,vec3(.93,.90,.82),.28-.20*fade),past*.92);
    body*=1.-fold*fade*.36; body*=1.-.30*smoothstep(.35,.7,cun)*fade;
    body=mix(uFog,body*mix(vec3(1.),uTint,.8),clamp(.20+fade*1.25,0.,1.));
    float edge=smoothstep(0.,.0026,depth);
    c=mix(c,body,edge*foot*(.95-.22*uMist));
    float line=smoothstep(.0052,.0008,depth)*edge*(.55+.45*noise(vec2(x*260.,f)));
    c=mix(c,vec3(.13,.21,.27)*mix(vec3(1.),uTint,.5),foot*line*mix(.42,.80,past));
    // 点苔
    float dots=smoothstep(.74,.80,noise(vec2(x*420.,depth*300.+seed)))*smoothstep(.022,.004,depth)*step(.52,noise(vec2(x*36.+seed,9.)));
    c=mix(c,vec3(.10,.17,.20)*mix(vec3(1.),uTint,.5),foot*dots*.75*mix(.5,1.,past));
  }
  c=mix(c,uFog,clamp(exp(-sq((q.y-W-.035)/.036))*(.55+.4*uMist)*smoothstep(.18,.7,fbm(vec2(q.x*2.7-uTime*.017,q.y*9.+2.))),0.,1.));
  // 水岸
  lay(c,plate(uMid,q,1.,6.85,W-.052,0.,1.),uTint,.97-.25*uMist);
  return c;
}
void main(){
  vec2 uv=gl_FragCoord.xy/uRes; float view=uRes.x/uRes.y; vec2 q=vec2(uv.x*view,uv.y);
  float line=W-.028; vec3 c;
  if(q.y>line) c=land(q,view);
  else{
    float d=line-q.y; float far=1.-d/line;
    float wave=(noise(vec2(q.x*7.+uTime*.10,q.y*mix(60.,150.,far)-uTime*.55))-.5)*mix(.030,.005,far)+(noise(vec2(q.x*24.,q.y*230.+uTime*.9))-.5)*.006;
    vec3 m=land(vec2(q.x+wave,line+d*1.55+.012+abs(wave)*.6),view);
    vec3 water=mix(uLow,uTop,.45)*mix(vec3(1.),uTint,.35);
    c=mix(m,water,.36+.34*smoothstep(0.,line,d));
    float lines=smoothstep(.70,.94,noise(vec2(q.x*3.2+uTime*.05,q.y*mix(46.,170.,far)+sin(uTime*.18+q.x*2.)*.6)));
    c=mix(c,mix(c,uNight>.5?vec3(.72,.78,.86):vec3(1.),.7),lines*.20*(1.-.4*far));
    float shore=exp(-d*70.);c=mix(c,uFog,shore*.55);
    if(uSun.w>.01){float g=exp(-sq((q.x-uSun.x)/(.035+d*.30)));c=mix(c,vec3(.95,.58,.42),g*uSun.w*(1.-uCloud)*.34*smoothstep(.45,.9,noise(vec2(q.x*30.,q.y*150.-uTime*.8))));}
    if(uMoon.w>.01){float g=exp(-sq((q.x-uMoon.x)/(.03+d*.26)));c+=vec3(.55,.58,.58)*g*uMoon.w*(1.-uCloud)*.42*smoothstep(.5,.92,noise(vec2(q.x*30.,q.y*150.-uTime*.7)));}
    if(uRain>.01){vec2 g=floor(q*vec2(26.,46.));vec2 f=fract(q*vec2(26.,46.))-.5;float s=hash(g);float t=fract(uTime*.7+s*7.);float r=length(f*vec2(1.,1.9));c+=step(.55,s)*uRain*.16*smoothstep(.05,.0,abs(r-t*.45))*(1.-t);}
  }
  // 近景：左石芦，右垂柳；柳条随风
  {vec2 n=q;float sway=smoothstep(.12,.62,q.y)*(sin(uTime*.75+q.x*5.+q.y*4.)*.0040+sin(uTime*1.63+q.x*11.)*.0018)*(1.+1.6*uRain);n.x+=sway;
   float k=1.12;vec4 l=plate(uNear,n,k,3.757,-.045,0.,1.);lay(c,l,uTint*.98,.98);}
  if(uRain>.01){for(int i=0;i<3;i++){float f=float(i);vec2 r=q*vec2(34.+f*16.,2.4+f*.7);r.x+=q.y*(2.6+f)+f*7.3;r.y+=uTime*(3.0+f*.9);vec2 g=floor(r);float s=hash(g+f*19.);vec2 p=fract(r)-.5;c=mix(c,uNight>.5?vec3(.7,.76,.84):vec3(.42,.49,.54),step(1.-.42*uRain,s)*smoothstep(.055,.0,abs(p.x))*smoothstep(.5,.1,abs(p.y))*.30);}}
  if(uSnow>.01){for(int i=0;i<4;i++){float f=float(i);float z=6.+f*5.;vec2 r=q*z;r.y+=uTime*(.34+.10*f);r.x+=sin(uTime*.35+f*2.+r.y*.6)*.35;vec2 g=floor(r);float s=hash(g+f*31.);vec2 p=fract(r)-.5-(vec2(hash(g+5.),hash(g+9.))-.5)*.6;c=mix(c,vec3(.99,.985,.97),step(1.-.5*uSnow,s)*smoothstep(.10,.03,length(p))*(.95-.13*f));}
    c=mix(c,vec3(.97,.97,.965)*mix(vec3(1.),uTint,.5),uSnow*.10);}
  c*=.975+.03*noise(gl_FragCoord.xy*.9)+.012*noise(vec2(gl_FragCoord.x*.06,gl_FragCoord.y*1.7));
  float edge=smoothstep(0.,.10,uv.y)*.06+.94; c*=edge;
  gl_FragColor=vec4(c,1.);
}`;

function compile(gl, type, source) {
  const shader = gl.createShader(type); gl.shaderSource(shader, source); gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) { const log = gl.getShaderInfoLog(shader); gl.deleteShader(shader); throw new Error(log || 'shader'); }
  return shader;
}

/**
 * 在 canvas 上起一幅画。update(state) 随时可换状态；play(true/false) 控制动与静；返回 null 表示这台设备画不了。
 * state: { points, band, wake, now, light, sun, moon, weather, pan, world }
 */
export function createScene(canvas, { art = './assets/life/', calm = false, onReady = () => {}, onFail = () => {} } = {}) {
  let gl;
  try { gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power', preserveDrawingBuffer: false }); } catch { gl = null; }
  if (!gl) return null;
  let program; const at = {}; let textures = {}; let ready = false; let dead = false;
  let state = null; let playing = false; let frame = 0; let last = 0; let quality = 1; let slow = 0; let started = 0; let range = [0, 1]; let reveal = calm ? 1 : 0;
  const NAMES = ['uRes', 'uTime', 'uPan', 'uWorld', 'uNow', 'uCloud', 'uRain', 'uSnow', 'uMist', 'uNight', 'uBand', 'uWake', 'uMoonPhase', 'uReveal', 'uTop', 'uLow', 'uTint', 'uFog', 'uSun', 'uMoon', 'uFar', 'uMid', 'uNear', 'uCurve'];
  function build() {
    program = gl.createProgram();
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX)); gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || 'link');
    gl.useProgram(program);
    const buffer = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const slot = gl.getAttribLocation(program, 'p'); gl.enableVertexAttribArray(slot); gl.vertexAttribPointer(slot, 2, gl.FLOAT, false, 0, 0);
    for (const name of NAMES) at[name] = gl.getUniformLocation(program, name);
  }
  const texture = unit => {
    const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [key, value] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, key, value);
    return t;
  };
  const images = {};
  async function load() {
    await Promise.all(['far', 'middle', 'near'].map(async name => {
      const image = new Image(); image.decoding = 'async'; image.src = `${art}scene-${name}.webp`;
      await image.decode(); images[name] = image;
    }));
  }
  function upload() {
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    ['far', 'middle', 'near'].forEach((name, unit) => {
      textures[name] = texture(unit);
      // 手机上不必传整张 2048
      const limit = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), 2048);
      let source = images[name];
      if (source.naturalWidth > limit) { const c = document.createElement('canvas'); c.width = limit; c.height = Math.round(source.naturalHeight * limit / source.naturalWidth); c.getContext('2d').drawImage(source, 0, 0, c.width, c.height); source = c; }
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    });
    textures.curve = texture(3);
    gl.uniform1i(at.uFar, 0); gl.uniform1i(at.uMid, 1); gl.uniform1i(at.uNear, 2); gl.uniform1i(at.uCurve, 3);
    if (state) curve();
  }
  // 曲线作一张 256×1 的纹理：线性插值由显卡做
  function curve() {
    range = relief(state.points, FROM + (TO - FROM) * (state.wake || 0));
    const data = new Uint8Array(256 * 4);
    for (let i = 0; i < 256; i += 1) {
      const hour = FROM + (TO - FROM) * (i + 0.5) / 256; const p = hour * 4; const a = Math.min(95, Math.floor(p)); const k = p - a;
      const value = Math.round(255 * lift(state.points[a].mean * (1 - k) + state.points[a + 1].mean * k, range));
      data.set([value, value, value, 255], i * 4);
    }
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, textures.curve);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  }
  function size() {
    const box = canvas.getBoundingClientRect(); const dpr = Math.min(window.devicePixelRatio || 1, 1.6) * quality;
    const w = Math.max(2, Math.round(box.width * dpr)); const h = Math.max(2, Math.round(box.height * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    return [w, h];
  }
  function draw(ms) {
    if (dead || !ready || !state) return;
    const [w, h] = size(); const view = w / h; const world = Math.max(1, state.world || 1);
    gl.viewport(0, 0, w, h); gl.useProgram(program);
    const set = (name, ...v) => gl[`uniform${v.length}f`](at[name], ...v);
    const toX = x => x * view * world - state.pan * (view * world - view);
    set('uRes', w, h); set('uTime', calm ? 12 : (ms / 1000) % 3600); set('uPan', state.pan || 0); set('uWorld', world); set('uNow', state.now ?? -1);
    const sky = state.weather || { cloud: 0.12, rain: 0, snow: 0, mist: 0.2 };
    set('uCloud', sky.cloud); set('uRain', sky.rain); set('uSnow', sky.snow); set('uMist', sky.mist);
    set('uNight', state.light.night); set('uBand', state.band / (range[1] - range[0])); set('uWake', state.wake); set('uReveal', reveal);
    for (const [name, key] of [['uTop', 'top'], ['uLow', 'low'], ['uTint', 'tint'], ['uFog', 'fog']]) set(name, ...state.light[key]);
    const sun = state.sun || { x: 0, y: 0, a: 0 }; const moon = state.moon || { x: 0, y: 0, a: 0, phase: 0.5 };
    set('uSun', toX(sun.x), sun.y, 0.052, sun.a); set('uMoon', toX(moon.x), moon.y, 0.045, moon.a); set('uMoonPhase', moon.phase);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function loop(ms) {
    frame = 0;
    if (!playing || dead) return;
    frame = requestAnimationFrame(loop);
    if (ms - last < 31) return;
    const gap = ms - last; last = ms;
    if (reveal < 1) { started ||= ms; const k = clamp((ms - started) / 1900); reveal = 1 - (1 - k) ** 3; }
    draw(ms);
    // 跟不上就降分辨率，不降帧
    if (gap > 58 && gap < 400) { slow += 1; if (slow > 24 && quality > 0.5) { quality *= 0.8; slow = 0; } } else slow = Math.max(0, slow - 0.25);
  }
  canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); ready = false; });
  canvas.addEventListener('webglcontextrestored', () => { try { build(); upload(); ready = true; draw(performance.now()); } catch { dead = true; onFail(); } });
  try { build(); } catch (error) { console.warn('今日长卷：着色器没有编译成功，改用静态画面', error?.message || error); return null; }
  load().then(() => { if (dead) return; upload(); ready = true; draw(performance.now()); onReady(); }).catch(() => { dead = true; onFail(); });
  return {
    update(next) { const points = state?.points; state = { ...state, ...next }; if (ready && state.points !== points) curve(); if (!playing) draw(performance.now()); },
    play(on) { const want = on && !calm; if (want === playing) { if (!want) draw(performance.now()); return; } playing = want; if (playing && !frame) { last = 0; frame = requestAnimationFrame(loop); } },
    replay() { if (!calm) { reveal = 0; started = 0; } },
    redraw() { draw(performance.now()); },
    /** 山脊在画面里的高度（0–1，自下而上），给叠在上面的题签和标注用。 */
    ridge(x) { const p = (FROM + (TO - FROM) * x) * 4; const i = clamp(Math.floor(p), 0, 95); const e = state ? lift(state.points[i].mean, range) : 0; return WATER + 0.03 + e * 0.4; },
    destroy() { dead = true; playing = false; if (frame) cancelAnimationFrame(frame); gl.getExtension('WEBGL_lose_context')?.loseContext(); },
  };
}

// ---- 鹤：群体运动（Reynolds, 1987 的三条局部规则）---------------------------------------------------------
/** 纯函数的一步：分离、对齐、聚合，加一条绕着“归处”盘旋的势。给定同样的输入必得同样的输出，可测。 */
export function flockStep(birds, home, dt = 1) {
  return birds.map((bird, i) => {
    let ax = 0; let ay = 0; let cx = 0; let cy = 0; let vx = 0; let vy = 0; let n = 0;
    birds.forEach((other, j) => {
      if (i === j) return;
      const dx = other.x - bird.x; const dy = other.y - bird.y; const d2 = dx * dx + dy * dy;
      if (d2 > 140 * 140) return;
      if (d2 < 34 * 34) { const d = Math.sqrt(d2) || 1; ax -= (dx / d) * (34 - d) * 0.010; ay -= (dy / d) * (34 - d) * 0.010; }
      cx += other.x; cy += other.y; vx += other.vx; vy += other.vy; n += 1;
    });
    if (n) { ax += (cx / n - bird.x) * 0.0006 + (vx / n - bird.vx) * 0.030; ay += (cy / n - bird.y) * 0.0006 + (vy / n - bird.vy) * 0.030; }
    const hx = home.x - bird.x; const hy = home.y - bird.y; const hd = Math.hypot(hx, hy) || 1;
    // 盘旋：离归处远就回头，近了就沿切线走
    const pull = clamp((hd - home.r) / home.r, -0.4, 1.4);
    ax += (hx / hd) * pull * 0.030 - (hy / hd) * 0.012; ay += (hy / hd) * pull * 0.022 + (hx / hd) * 0.006;
    let nx = bird.vx + ax * dt; let ny = (bird.vy + ay * dt) * 0.995;
    const speed = Math.hypot(nx, ny) || 1; const want = clamp(speed, 0.55, 1.35); nx *= want / speed; ny *= want / speed;
    return { ...bird, x: bird.x + nx * dt, y: bird.y + ny * dt, vx: nx, vy: ny, beat: bird.beat + (0.09 + 0.05 * bird.vigor) * dt };
  });
}
export function createCranes(canvas, { calm = false } = {}) {
  const context = canvas.getContext('2d'); if (!context) return null;
  let birds = []; let playing = false; let frame = 0; let last = 0; let tone = '#24323c'; let w = 0; let h = 0;
  const home = () => ({ x: w * 0.5, y: h * 0.24, r: Math.min(w * 0.3, 210) });
  function size() { const box = canvas.getBoundingClientRect(); const dpr = Math.min(window.devicePixelRatio || 1, 2); w = box.width; h = box.height; const cw = Math.round(w * dpr); const ch = Math.round(h * dpr); if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; } context.setTransform(dpr, 0, 0, dpr, 0, 0); }
  function born(i, from) { const a = i * 2.399963; const c = home(); return { x: from ? from.x : c.x + Math.cos(a) * c.r * 0.8, y: from ? from.y : c.y + Math.sin(a) * h * 0.1, vx: Math.cos(a + 1.6) * 0.8, vy: from ? -1 : Math.sin(a + 1.6) * 0.3, beat: i * 1.7, vigor: (i * 0.618) % 1 }; }
  function crane(bird) {
    const face = bird.vx >= 0 ? 1 : -1; const flap = Math.sin(bird.beat); const s = 7.5 + bird.vigor * 2.5;
    context.save(); context.translate(bird.x, bird.y); context.scale(face, 1); context.rotate(clamp(bird.vy * 0.35, -0.4, 0.4));
    context.strokeStyle = tone; context.fillStyle = tone; context.lineCap = 'round'; context.globalAlpha = 0.82;
    context.lineWidth = 1.5; context.beginPath(); context.moveTo(-s * 0.75, 0.4); context.quadraticCurveTo(0, -1.2, s * 0.7, -0.6); context.quadraticCurveTo(s * 1.15, -1.1, s * 1.45, -2.3); context.stroke(); // 身与颈
    context.lineWidth = 0.7; context.beginPath(); context.moveTo(-s * 0.7, 0.4); context.lineTo(-s * 1.5, 1.7); context.stroke(); // 腿
    const tip = -s * 1.05 * flap; const bend = tip * 0.45 - 1.6;
    for (const side of [-0.15, 0.32]) { context.beginPath(); context.moveTo(s * side + 1.4, -0.4); context.quadraticCurveTo(s * (side - 0.15), bend, s * (side - 0.62), tip); context.quadraticCurveTo(s * (side - 0.35), bend * 0.55 + 0.6, s * side - 1.6, 0.2); context.closePath(); context.fill(); }
    context.fillStyle = '#b8392c'; context.globalAlpha = 0.9; context.beginPath(); context.arc(s * 1.42, -2.7, 0.95, 0, 7); context.fill(); // 丹顶
    context.restore();
  }
  function paint() { size(); context.clearRect(0, 0, w, h); for (const bird of [...birds].sort((a, b) => a.y - b.y)) crane(bird); }
  function loop(ms) { frame = 0; if (!playing) return; frame = requestAnimationFrame(loop); if (ms - last < 31) return; last = ms; size(); birds = flockStep(birds, home(), 1); paint(); }
  return {
    set(count, from = null) { size(); const n = clamp(Math.round(count), 0, 24); while (birds.length < n) birds.push(born(birds.length, birds.length >= n - 1 ? from : null)); birds = birds.slice(0, n); if (!playing) paint(); },
    tone(color) { tone = color; if (!playing) paint(); },
    play(on) { const want = on && !calm && birds.length > 0; if (want === playing) { if (!want) paint(); return; } playing = want; if (playing && !frame) frame = requestAnimationFrame(loop); },
    count: () => birds.length,
  };
}
