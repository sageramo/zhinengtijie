/**
 * 登录页（#/enter）：满屏是正在化开的墨，表单是压在画边的一张题签。
 * 页面只管样子与节奏；真正的登录、注册由 agent.js 传进来的 submit 去做，成功后墨收成一方朱印，再进去。
 */
import { createInk } from './ink-fluid.js';

const ART = './assets/hero-scroll.webp';
const TEXT = {
  login: { title: '登录', go: '登录', busy: '正在登录…', other: '还没有账号', swap: '注册一个', hint: '至少 6 位' },
  register: { title: '注册', go: '注册，存到云端', busy: '正在注册…', other: '已经有账号', swap: '去登录', hint: '自己定一个，至少 6 位' },
};

export function enterMarkup({ mode = 'login', email = '', name = '', error = '', busy = false } = {}) {
  const text = TEXT[mode]; const safe = value => String(value).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  return `<form class="en-slip" data-enter-form novalidate>
    <p class="en-spine" aria-hidden="true">司序</p>
    <div class="en-body">
      <h1 class="en-title">${text.title}</h1>
      <p class="en-why">日历、清单和笔记存到云端，换电脑、清记录都找得回。</p>
      <label class="en-field"><span>邮箱</span><input type="email" name="email" value="${safe(email)}" autocomplete="username" inputmode="email" spellcheck="false" required></label>
      <label class="en-field"><span>密码</span><input type="password" name="password" autocomplete="${mode === 'register' ? 'new-password' : 'current-password'}" minlength="6" placeholder="${text.hint}" required><button type="button" class="en-peek" data-enter-peek aria-pressed="false">显示</button></label>
      ${mode === 'register' ? `<label class="en-field"><span>怎么称呼你</span><input type="text" name="display_name" value="${safe(name)}" maxlength="40" autocomplete="nickname" placeholder="可以不填"></label>` : ''}
      <p class="en-error" role="alert">${safe(error)}</p>
      <button type="submit" class="en-go"${busy ? ' disabled' : ''}>${busy ? text.busy : text.go}</button>
      <p class="en-swap">${text.other}？<button type="button" data-enter-mode="${mode === 'login' ? 'register' : 'login'}">${text.swap}</button></p>
      <a class="en-skip" href="#/today" data-enter-skip>先不登录，直接用</a>
    </div>
    <i class="en-seal" aria-hidden="true"><b>司</b><b>序</b></i>
  </form>`;
}

/** 提交前先在本机看一眼，说清哪里不对。 */
export function enterProblem({ email, password }) {
  if (!email) return '还没写邮箱。';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return '邮箱看着不完整，检查一下 @ 和后缀。';
  if (!password) return '还没写密码。';
  if (password.length < 6) return '密码至少 6 位。';
  return '';
}

export function createEnter({ host, submit, onDone, calm = () => false }) {
  let mode = 'login'; let ink = null; let opened = 0; let busy = false; const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const kept = { email: '', name: '' };
  const slip = () => host.querySelector('.en-slip');
  const stage = document.createElement('div'); stage.className = 'en-stage'; stage.innerHTML = '<canvas class="en-ink" aria-hidden="true"></canvas>';
  const card = document.createElement('div'); card.className = 'en-card';
  const home = document.createElement('a'); home.className = 'en-home'; home.href = '#/'; home.textContent = '司序 · 知所先后';
  host.append(stage, home, card);

  function draw(error = '') { card.innerHTML = enterMarkup({ mode, ...kept, error, busy }); }
  function keep() { const form = slip(); if (!form) return; kept.email = form.elements.email.value.trim(); if (form.elements.display_name) kept.name = form.elements.display_name.value.trim(); }
  const place = (x, y) => { const box = stage.getBoundingClientRect(); return [(x - box.left) / box.width, 1 - (y - box.top) / box.height]; };

  async function open() {
    if (opened) return; const ticket = opened = Date.now();
    draw(); host.classList.remove('is-stamped'); host.classList.toggle('is-calm', calm());
    try {
      const canvas = stage.querySelector('canvas'); const made = await createInk(canvas, { art: ART, calm: calm() });
      if (opened !== ticket) { made?.destroy(); return; }
      ink = made;
    } catch (error) { console.warn('登录页：墨没有化开，改用静止的画', error); }
    host.classList.toggle('is-still', !ink); ink?.open();
  }
  function close() { if (!opened) return; opened = 0; ink?.destroy(); ink = null; stage.innerHTML = '<canvas class="en-ink" aria-hidden="true"></canvas>'; card.innerHTML = ''; busy = false; kept.name = ''; }

  host.addEventListener('pointermove', event => ink?.stir(...place(event.clientX, event.clientY)));
  host.addEventListener('pointerdown', event => { if (!event.target.closest('.en-slip, .en-home')) ink?.drop(...place(event.clientX, event.clientY), 0.9, Math.random() < 0.5 ? 'mo' : 'qing'); });
  host.addEventListener('input', event => {
    const box = event.target.getBoundingClientRect(); const paper = slip().getBoundingClientRect(); // 每敲一个字，纸边洇开一点
    if (box.width) ink?.drop(...place(paper.right + 24 + Math.random() * 60, box.top + box.height / 2 + (Math.random() - 0.5) * 30), 0.22, 'qing');
    const alert = host.querySelector('.en-error'); if (alert?.textContent) alert.textContent = '';
  });
  host.addEventListener('click', event => {
    const swap = event.target.closest('[data-enter-mode]'); const peek = event.target.closest('[data-enter-peek]');
    if (swap && !busy) { keep(); mode = swap.dataset.enterMode; draw(); slip().elements[kept.email ? 'password' : 'email'].focus(); }
    if (peek) { const field = slip().elements.password; const shown = field.type === 'password'; field.type = shown ? 'text' : 'password'; peek.textContent = shown ? '隐藏' : '显示'; peek.setAttribute('aria-pressed', String(shown)); field.focus(); }
  });
  host.addEventListener('submit', async event => {
    event.preventDefault(); if (busy) return;
    keep(); const form = slip(); const password = form.elements.password.value; const problem = enterProblem({ email: kept.email, password });
    const say = text => { form.querySelector('.en-error').textContent = text; };
    if (problem) { say(problem); form.elements[/密码/.test(problem) ? 'password' : 'email'].focus(); return; }
    const button = form.querySelector('.en-go'); const ticket = opened;
    busy = true; button.disabled = true; button.textContent = TEXT[mode].busy; say('');
    try {
      await submit({ mode, email: kept.email, password, displayName: kept.name });
      if (opened !== ticket) return;
      const seal = form.querySelector('.en-seal').getBoundingClientRect(); ink?.gather(...place(seal.left + seal.width / 2, seal.top + seal.height / 2));
      if (!calm()) await wait(ink ? 820 : 120);
      host.classList.add('is-stamped'); await wait(calm() ? 350 : 900);
      if (opened === ticket) onDone();
    } catch (error) {
      if (opened !== ticket || !form.isConnected) return;
      say(error.message || '没登录上，过一会儿再试。'); button.disabled = false; button.textContent = TEXT[mode].go; form.elements.password.focus();
    } finally { busy = false; }
  });
  return { open, close, setMode(next) { mode = next === 'register' ? 'register' : 'login'; if (opened) draw(); } };
}
