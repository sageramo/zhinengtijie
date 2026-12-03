/* Classic MV3 content script: reads ONLY visible assignment/timetable DOM in the active user tab.
 * Never accesses browser session cookies or password fields. */
(() => {
  const TS_RE = /\d{4}[-/]\d{1,2}[-/]\d{1,2}[T\s]+\d{1,2}:\d{2}/;
  const squash = text => String(text ?? '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();

  function collectRows() {
    const out = [];
    const seen = new Set();
    const candidates = document.querySelectorAll('table tr, .task-item, .todo-item, [class*="task-row"], [class*="assignment"], li');
    for (const el of candidates) {
      const text = squash(el.innerText || el.textContent);
      if (!TS_RE.test(text) || text.length > 260) continue;
      let cols = [...el.querySelectorAll('td, [class*="title"], [class*="name"], [class*="course"], [class*="time"], [class*="date"]')]
        .map(n => squash(n.innerText || n.textContent))
        .filter(Boolean);
      if (cols.length < 2) {
        cols = String(el.innerText || el.textContent || '')
          .split(/\r?\n|\t+|\s{2,}/)
          .map(squash)
          .filter(Boolean);
      }
      if (cols.length < 2) continue;
      const sig = cols.join('|');
      if (seen.has(sig)) continue;
      seen.add(sig);
      out.push(cols);
    }
    return out;
  }

  function scanPage() {
    const table = document.querySelector('table.wut_table') || document.querySelector('[data-begin-unit]')?.closest('table');
    const weekText = squash(document.querySelector('#zkbzc')?.textContent || '');
    const timetableHtml = table
      ? `${table.outerHTML}${weekText ? `<span id="zkbzc">${weekText}</span>` : ''}`
      : '';
    return {
      ok: true,
      host: location.hostname,
      url: location.href,
      title: document.title,
      rows: collectRows(),
      pageText: document.body?.innerText || document.body?.textContent || '',
      timetableHtml,
    };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg && msg.type === 'SIXU_SCAN_PAGE') {
      try {
        sendResponse(scanPage());
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || '页面读取失败' });
      }
    }
  });
})();
