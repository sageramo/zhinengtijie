/* 学业读取（只在用户点了「读取本页学业内容」后运行）：按表头认列，只带走课程号、课名、学分、学期、是否通过、课程组。
 * 分数只在页面里看一眼是不是“合格 / 不合格”这类字样；数字分数、姓名、学号等其他列一律不带出页面，也不返回原文。 */
(() => {
  const COLUMNS = {
    course_id: /^(课程号|课程代码|课程编号|课程编码)$/,
    title: /^(课程名|课程名称|课程)$/,
    credits: /^(学分|课程学分|学分数)$/,
    group: /^(课程组|课组|所属课组|课程模块|模块|课程类别|课程性质)$/,
    term: /^(学期|学年学期|修读学期|开课学期|建议学期|建议修读学期|计划学期)$/,
    status: /^(是否通过|通过情况|是否合格|修读状态|修读结果|是否及格)$/,
    score: /^(成绩|总评成绩|总成绩|最终成绩)$/,
  };
  const STATUS = { 是: 'passed', 通过: 'passed', 已通过: 'passed', 合格: 'passed', 及格: 'passed', 否: 'failed', 未通过: 'failed', 不通过: 'failed', 不合格: 'failed', 不及格: 'failed', 在修: 'in_progress', 修读中: 'in_progress', 正在修读: 'in_progress', 退课: 'withdrawn', 退选: 'withdrawn' };
  const squash = text => String(text ?? '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
  const visible = el => {
    if (typeof el.checkVisibility === 'function') return el.checkVisibility({ checkOpacity: false, checkVisibilityCSS: true });
    for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (node.hidden || style.display === 'none' || style.visibility === 'hidden') return false;
    }
    return true;
  };

  /** 展开 rowspan / colspan，否则合并过的课程组单元格会让后面几列整体错位。 */
  function gridOf(table) {
    const grid = [];
    let hidden = 0;
    const carry = [];
    for (const tr of table.rows) {
      if (tr.closest('table') !== table) continue;
      if (!visible(tr)) { hidden += 1; continue; }
      const row = [];
      let at = 0;
      const fill = () => { while (carry[at]?.left > 0) { row[at] = carry[at].text; carry[at].left -= 1; at += 1; } };
      for (const cell of tr.cells) {
        fill();
        const text = visible(cell) ? squash(cell.innerText ?? cell.textContent) : '';
        const across = Math.min(Number(cell.colSpan) || 1, 60);
        for (let i = 0; i < across; i += 1) { row[at] = text; carry[at] = { text, left: Math.min(Number(cell.rowSpan) || 1, 500) - 1 }; at += 1; }
      }
      fill();
      grid.push({ cells: row, single: tr.cells.length === 1 });
    }
    return { grid, hidden };
  }

  function readTable(table) {
    const { grid, hidden } = gridOf(table);
    let columns = null;
    let section = '';
    let unused = false; // 当前小标题下面还没有课程
    let notes = 0;
    const ruleLike = text => /\d|[一二两三四五六七八九十]\s*(?:门|学分|选)|学分|注|其中|不|限|超|至少|至多|除/.test(text);
    /** 单独成行的说明：紧跟着的子条件并进上一句，不能把“其中……”前面的总要求挤掉。 */
    const heading = text => {
      if (section && ((unused && ruleLike(section)) || /^(?:其中|且|并|另|同时|含|注)/.test(text))) section = `${section}；${text}`.slice(0, 120);
      else section = text.slice(0, 120);
      unused = true;
    };
    const rows = [];
    for (const { cells, single } of grid) {
      if (!columns) {
        const found = {};
        cells.forEach((text, index) => { for (const [name, pattern] of Object.entries(COLUMNS)) if (found[name] === undefined && pattern.test(text.replace(/[\s*＊:：]/g, ''))) { found[name] = index; break; } });
        if (found.title !== undefined && (found.course_id !== undefined || found.credits !== undefined)) columns = found;
        else if (single && cells[0]) heading(cells[0]);
        continue;
      }
      if (single) { if (cells[0]) heading(cells[0]); continue; }
      const take = name => (columns[name] === undefined ? '' : (cells[columns[name]] || '').slice(0, 120));
      const id = take('course_id');
      if ((!id && !take('title')) || COLUMNS.course_id.test(id) || /^(合计|小计|总计)/.test(id || take('title'))) continue;
      rows.push({ course_id: id, title: take('title'), credits: take('credits'), term: take('term'), group: (take('group') && ruleLike(section) ? `${section}；${take('group')}`.slice(0, 120) : take('group') || section), status: STATUS[take('status')] || STATUS[take('score')] || '' });
      unused = false;
    }
    if (unused && ruleLike(section)) notes += 1;
    if (!columns || !rows.length) return null;
    const guess = columns.status !== undefined || columns.score !== undefined ? 'attempts' : rows.some(row => row.group) ? 'requirements' : columns.term !== undefined ? 'guidance' : 'requirements';
    return { guess, hidden, notes, has_course_id: columns.course_id !== undefined, rows: rows.slice(0, 1500), over: rows.length > 1500 };
  }

  function scan() {
    const tables = [...document.querySelectorAll('table')].filter(visible).map(readTable).filter(Boolean);
    const incomplete = [];
    const text = squash(document.body?.innerText ?? document.body?.textContent);
    const total = Number(text.match(/共\s*(\d+)\s*(?:条|项|门)/)?.[1]);
    const pages = Number(text.match(/共\s*(\d+)\s*页/)?.[1]);
    const read = tables.reduce((sum, table) => Math.max(sum, table.rows.length), 0);
    if (pages > 1) incomplete.push(`页面写着共 ${pages} 页，只读到当前页`);
    else if (total > read && read) incomplete.push(`页面写着共 ${total} 条，只读到 ${read} 条`);
    if (tables.some(table => table.hidden)) incomplete.push('表格里有折叠或隐藏的行，没有读取');
    if (tables.some(table => table.notes)) incomplete.push('表格末尾有单独成行的说明，没有归到课程组，请对照原页核对规则');
    if (tables.some(table => table.over)) incomplete.push('行数过多，只取前 1500 行');
    return { ok: true, host: location.hostname, tables, incomplete, frames: [...document.querySelectorAll('iframe, frame')].filter(visible).length };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type !== 'SIXU_SCAN_ACADEMIC') return;
    try { sendResponse(scan()); } catch { sendResponse({ ok: false, error: '这个页面没有读成功，没有带走任何内容。' }); }
  });
})();
