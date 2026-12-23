// 换版：先开手上这版，新版由 sw.js 在后台取齐，下次打开自然就是它。这里只做两件事：
// 隔一阵问一声有没有新版；取齐了说一句，愿意的话当场换上。不自动刷新，免得打断正在写的东西。
(() => {
  if (!('serviceWorker' in navigator)) return;
  const EVERY = 30 * 60 * 1000;
  const mine = document.querySelector('meta[name="sixu-ui-version"]')?.content;
  let asked = 0;
  const ask = () => {
    if (document.hidden || Date.now() - asked < EVERY) return;
    asked = Date.now();
    navigator.serviceWorker.ready.then(registration => registration.active?.postMessage({ type: 'sixu:look-for-release' })).catch(() => {});
  };
  function announce() {
    const line = document.getElementById('appMessage');
    if (!line) return;
    if (!line.hidden) { window.setTimeout(announce, 3000); return; } // 别的话还没说完
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'toast-action'; button.textContent = '现在换上';
    button.addEventListener('click', () => window.location.reload(), { once: true });
    line.textContent = '新版已经取好，下次打开就是它。'; line.append(button);
    line.className = 'message toast'; line.hidden = false;
    window.setTimeout(() => { if (line.contains(button)) line.hidden = true; }, 12000);
  }
  navigator.serviceWorker.addEventListener('message', event => { if (event.data?.type === 'sixu:release-ready' && event.data.version !== mine) announce(); });
  document.addEventListener('visibilitychange', ask);
  if (document.readyState === 'complete') ask(); else window.addEventListener('load', ask, { once: true });
})();
