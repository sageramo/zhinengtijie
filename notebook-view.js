/**
 * 草堂笔记的画面（第三阶段）：只把数据变成 HTML，没有存储、没有网络、没有事件。
 * 一切来自笔记的文字都先转义；预览不产生链接、图片或任何会去取外部东西的标签。
 */
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const svg = path => `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="${path}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

export const NB_PRIVACY = '只存在这台设备的浏览器里，不上云、不进清单备份，也不会发给模型。换设备或清理浏览器前，请先导出整本。';

/** 课程引用的唯一写法：方案、版本、课程号都相同才算同一门。 */
export const courseKey = course => (course ? JSON.stringify([course.planId, course.version, course.courseId]) : '');
const dayText = iso => { const ms = Date.parse(iso || ''); if (!Number.isFinite(ms)) return ''; const at = new Date(ms + 8 * 3600000).toISOString(); return `${Number(at.slice(5, 7))}月${Number(at.slice(8, 10))}日 ${at.slice(11, 16)}`; };

/** 列表与导出用的名字：没写标题就取正文第一行，再没有才叫“未命名”。 */
export function displayTitle(note) {
  const title = String(note?.title || '').trim();
  if (title) return title;
  const line = String(note?.markdown || '').split(/\r?\n/).map(text => text.replace(/^[\s#>*+-]+(\[[ xX]\]\s*)?/, '').trim()).find(Boolean);
  return line ? line.slice(0, 40) : '未命名的笔记';
}
const excerpt = note => String(note.markdown || '').split(/\r?\n/).map(line => line.replace(/^\s*(#{1,6}\s+|[-*+]\s+(\[[ xX]\]\s*)?|\d+[.)]\s+|`{3,}.*|~{3,}.*)/, '').replace(/\*\*|`/g, '').trim()).filter(text => text && text !== displayTitle(note)).join(' ').slice(0, 64);

// ---- 安全的 Markdown 预览：标题、段落、粗体、列表、任务框、代码块 ----
const inline = text => text.split(/(`[^`\n]+`)/).map((part, index) => (index % 2 ? `<code>${esc(part.slice(1, -1))}</code>` : esc(part).replace(/\*\*(?=\S)(.+?)(?<=\S)\*\*/g, '<strong>$1</strong>'))).join('');
/** todoAt(line) 返回任务行后面要跟的 HTML；哪些行算任务由 notebook-core 说了算，这里不另判。 */
export function renderMarkdown(markdown, todoAt = () => '') {
  const out = [];
  let para = [];
  let items = [];
  let fence = null;
  const flush = () => {
    if (para.length) out.push(`<p>${para.map(inline).join('<br>')}</p>`);
    if (items.length) out.push(`<ul class="nb-list">${items.join('')}</ul>`);
    para = []; items = [];
  };
  String(markdown || '').split(/\r?\n/).forEach((text, index) => {
    const mark = text.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (fence) {
      if (mark && mark[1][0] === fence.mark[0] && mark[1].length >= fence.mark.length && !mark[2].trim()) { out.push(`<pre><code>${esc(fence.lines.join('\n'))}</code></pre>`); fence = null; } else fence.lines.push(text);
      return;
    }
    if (mark && !(mark[1][0] === '`' && mark[2].includes('`'))) { flush(); fence = { mark: mark[1], lines: [] }; return; }
    if (!text.trim()) { flush(); return; }
    const heading = text.match(/^ {0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/);
    if (heading) { flush(); const level = Math.min(6, heading[1].length + 2); out.push(`<h${level} class="nb-h${heading[1].length}">${inline(heading[2])}</h${level}>`); return; }
    const item = text.match(/^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/);
    if (item) {
      if (para.length) flush();
      const depth = Math.min(5, Math.floor(item[1].replace(/\t/g, '    ').length / 2));
      const task = item[3].match(/^\[([ xX])\]\s+(.*)$/);
      const number = /\d/.test(item[2]);
      const done = task && task[1] !== ' ';
      const body = task ? `<i class="nb-box${done ? ' is-done' : ''}" role="img" aria-label="${done ? '已完成' : '未完成'}"></i><span>${inline(task[2])}</span>${todoAt(index + 1)}` : `<i class="nb-dot" aria-hidden="true">${number ? esc(item[2]) : '·'}</i><span>${inline(item[3])}</span>`;
      items.push(`<li class="${task ? 'is-task' : ''}${done ? ' is-done' : ''}" data-depth="${depth}">${body}</li>`);
      return;
    }
    if (items.length) flush();
    para.push(text);
  });
  if (fence) out.push(`<pre><code>${esc(fence.lines.join('\n'))}</code></pre>`);
  flush();
  return out.join('');
}

// ---- 目录 ----
export function coursesOf(notes, planned = []) {
  const all = new Map();
  for (const course of [...planned, ...notes.map(note => note.course)]) if (course && !all.has(courseKey(course))) all.set(courseKey(course), course);
  return [...all.values()];
}
const courseName = course => `${course.title || course.courseId}`;
const courseOptions = (courses, selected) => courses.map(course => `<option value="${esc(courseKey(course))}"${courseKey(course) === selected ? ' selected' : ''}>${esc(courseName(course))} · ${esc(course.version)}</option>`).join('');

export function filterMarkup({ notes, course }) {
  const used = coursesOf(notes);
  return `<option value="">全部课程</option>${courseOptions(used, course)}<option value="none"${course === 'none' ? ' selected' : ''}>没关联课程的</option>`;
}
export function listMarkup({ notes, total, openId, draftNew, reviews, loading, error, guest }) {
  if (error) return `<li class="nb-empty is-error" role="alert"><p>${esc(error)}</p><button type="button" data-nb="reload">重试</button></li>`;
  if (loading) return '<li class="nb-empty"><p role="status">正在取出笔记…</p></li>';
  const fresh = draftNew ? '<li><button type="button" class="nb-entry" data-nb="resume" aria-current="true"><strong>新的一篇</strong><small>还没存下</small></button></li>' : '';
  const rows = notes.map(note => `<li><button type="button" class="nb-entry" data-nb="open" data-id="${esc(note.id)}"${note.id === openId ? ' aria-current="true"' : ''}>
      <strong>${esc(displayTitle(note))}</strong>${reviews.has(note.id) ? '<em class="nb-seal" title="有一件做完的事没对上原文">核</em>' : ''}
      <span>${esc(excerpt(note)) || (String(note.markdown || '').trim() ? '' : '（没有正文）')}</span>
      <small>${note.course ? `${esc(courseName(note.course))} · ` : ''}${dayText(note.updatedAt)}</small></button></li>`).join('');
  const none = total ? '<li class="nb-empty"><p>没有找到。换个词，或把课程改回“全部课程”。</p></li>'
    : `<li class="nb-empty"><p>还没有笔记。课上听到的、读到的、想通的，写一两句就够。</p>${guest ? `<p>未登录时在这台设备上写过 ${guest} 篇，没有自动归到这个账号。</p><button type="button" data-nb="adopt">看看并拷一份过来</button>` : ''}</li>`;
  return fresh + (rows || (draftNew ? '' : none));
}

// ---- 单篇 ----
export function statusText(draft) {
  if (!draft) return '';
  if (draft.conflict) return '有两个版本，先选一个';
  if (draft.status === 'saving') return '正在保存…';
  if (draft.status === 'error') return '没存下，内容还在这里';
  if (draft.dirty) return '有改动，稍后自动保存';
  if (!draft.base.revision) return '写了才会保存';
  return `已存在这台设备 · ${dayText(draft.base.updatedAt)}`;
}
export function noticeMarkup(draft, review) {
  if (draft.conflict) {
    const gone = !draft.conflict.current;
    return `<div class="nb-notice is-warn" role="alert"><p><b>${gone ? '这篇在别处被删掉了。' : '这篇在另一个标签页改过了。'}</b>你这边写的都还在，没有覆盖任何一方。</p>
      <div><button type="button" class="primary-button" data-nb="save-copy">把我写的另存一篇</button>${gone ? '' : '<button type="button" data-nb="take-other">改用另一边的</button>'}<button type="button" data-nb="copy-text">复制我写的</button></div></div>`;
  }
  if (draft.status === 'error') {
    return `<div class="nb-notice is-warn" role="alert"><p><b>没有存下。</b>${esc(draft.error)} 先别关页面，可以重试，或把内容带走。</p>
      <div><button type="button" class="primary-button" data-nb="retry">再存一次</button><button type="button" data-nb="copy-text">复制全文</button><button type="button" data-nb="export-md">下载 .md</button></div></div>`;
  }
  if (review) {
    return `<div class="nb-notice" role="status"><p><b>「${esc(review.text)}」做完了，但没替你勾。</b>${esc(review.why)}</p>
      <div><button type="button" data-nb="locate" data-text="${esc(review.text)}">找到相关的行</button><button type="button" data-nb="dismiss-review" data-id="${esc(review.taskId)}">知道了</button></div></div>`;
  }
  return '';
}
export function todoButton(todo) {
  if (todo.checked) return '';
  if (todo.state === 'active') return `<small class="nb-when">已排 · ${esc(todo.when)}</small>`;
  if (todo.state === 'completed') return '<small class="nb-when">日程里已做完，待核</small>';
  return `<button type="button" class="nb-plan" data-nb="plan" data-line="${todo.line}">${todo.state === 'gone' ? '再排一次' : '排进日程'}</button>`;
}
export function todosMarkup(todos) {
  const open = todos.filter(todo => !todo.checked);
  if (!todos.length) return '';
  return `<summary>这篇里的事<b>${open.length ? `${open.length} 件没做` : '都做完了'}</b></summary>
    <ul>${open.map(todo => `<li><span>${esc(todo.text)}</span>${todoButton(todo)}</li>`).join('')}</ul>`;
}
export function editorMarkup({ draft, mode, courses, source }) {
  const selected = courseKey(draft.course);
  return `<header class="nb-bar">
      <button type="button" class="nb-back" data-nb="back">${svg('M15 5l-7 7 7 7')}<span>目录</span></button>
      <p class="nb-status" id="nbStatus" role="status"></p>
      <div class="nb-tools">
        <div class="nb-mode" role="group" aria-label="写或看"><button type="button" data-nb="mode" data-id="write" aria-pressed="${mode === 'write'}">写</button><button type="button" data-nb="mode" data-id="read" aria-pressed="${mode === 'read'}">看</button></div>
        <details class="nb-more"><summary aria-label="这篇的更多操作">更多</summary><div><button type="button" data-nb="export-md">下载这篇 .md</button><button type="button" data-nb="copy-text">复制全文</button><button type="button" class="is-danger" data-nb="delete">删除这篇</button></div></details>
      </div>
    </header>
    <div id="nbNotice"></div>
    <div class="nb-meta"><label class="nb-course"><span>课程</span><select data-nb-field="course"><option value="">不关联</option>${courseOptions(courses, selected)}</select></label>${source ? `<p class="nb-source">${esc(source)}</p>` : ''}</div>
    <input class="nb-title" data-nb-field="title" aria-label="标题" maxlength="200" placeholder="标题，可以不写" value="${esc(draft.title)}" autocomplete="off">
    ${mode === 'read' ? '<article class="nb-read" id="nbRead" tabindex="0" aria-label="预览"></article>'
    : `<textarea class="nb-text" data-nb-field="markdown" aria-label="正文，可用 Markdown" placeholder="写下学到的。一行写成“- [ ] 要做的事”，就能排进日程。" spellcheck="false">${/^\r?\n/.test(draft.markdown) ? '\n' : ''}${esc(draft.markdown)}</textarea>
    <div class="nb-keys" role="toolbar" aria-label="插入格式"><button type="button" data-nb="wrap" data-id="heading" aria-label="小标题">标题</button><button type="button" data-nb="wrap" data-id="bold" aria-label="加粗">粗体</button><button type="button" data-nb="wrap" data-id="list" aria-label="列表">列表</button><button type="button" data-nb="wrap" data-id="todo" aria-label="要做的事">待办</button><button type="button" class="nb-plan" data-nb="plan-caret" hidden>把这一行排进日程</button></div>`}
    <details class="nb-todos" id="nbTodos"></details>`;
}
export const emptyDesk = count => `<div class="nb-blank"><p class="nb-blank-title">${count ? '挑一篇接着写，或另起一篇' : '案上还是一张白纸'}</p><p>${esc(NB_PRIVACY)}</p><button type="button" class="primary-button" data-nb="new">写一篇</button></div>`;

// ---- 整个笔记视图的骨架：只画一次，之后各块各自更新，光标不会丢 ----
export function shellMarkup() {
  return `<aside class="nb-dir" aria-label="笔记目录">
      <div class="nb-dir-top"><button type="button" class="primary-button" data-nb="new">写一篇</button><button type="button" class="nb-fold" data-nb="fold" aria-label="收起目录">${svg('M19 5v14M14 8l-4 4 4 4M5 5v14')}</button></div>
      <label class="nb-search"><span class="sr-only">搜索标题和正文</span><input type="search" data-nb-search placeholder="搜标题、正文、课程" autocomplete="off"></label>
      <label class="nb-filter"><span class="sr-only">按课程看</span><select data-nb-course></select></label>
      <ul class="nb-entries" id="nbList"></ul>
      <details class="nb-chest"><summary>导入与备份</summary><div>
        <button type="button" data-nb="pick-md">导入 .md</button><button type="button" data-nb="export-all">导出整本</button><button type="button" data-nb="pick-json">从整本恢复</button>
        <p>${esc(NB_PRIVACY)}</p></div></details>
    </aside>
    <button type="button" class="nb-unfold" data-nb="fold" aria-label="打开目录">${svg('M5 5v14M10 8l4 4-4 4M19 5v14')}<span>目录</span></button>
    <section class="nb-desk" id="nbDesk" aria-label="写作区"></section>
    <div id="nbLayer"></div>
    <input type="file" data-nb-file="md" accept=".md,.markdown,.txt,text/markdown,text/plain" hidden><input type="file" data-nb-file="json" accept=".json,application/json" hidden>`;
}

// ---- 浮层：把一行排进日程 / 恢复整本 ----
const layer = (label, body) => `<div class="nb-veil" data-nb="close-layer"></div><div class="nb-sheet" role="dialog" aria-modal="true" aria-label="${label}" tabindex="-1">${body}</div>`;
export function planMarkup({ plan, days, slots, signedIn }) {
  return layer('研墨 · 把这一行排进日程', `<form data-nb-form="plan"><header><i class="nb-ink" aria-hidden="true">研</i><div><h3>把这一行排进日程</h3><p>在这台设备上预览，没有经过模型。</p></div></header>
    <label>要做的事<input name="title" required maxlength="120" value="${esc(plan.title)}" autocomplete="off"></label>
    <div class="nb-row"><label>哪一天<input name="day" type="date" required min="${days.min}" value="${esc(plan.day)}"></label>
      <label>什么时段<select name="slot">${slots.map(([key, name]) => `<option value="${key}"${key === plan.slot ? ' selected' : ''}>${esc(name)}</option>`).join('')}<option value="clock"${plan.slot === 'clock' ? ' selected' : ''}>写明钟点</option></select></label></div>
    <div class="nb-row" data-nb-clock${plan.slot === 'clock' ? '' : ' hidden'}><label>开始<input name="start" type="time" value="${esc(plan.start)}"></label><label>结束<input name="end" type="time" value="${esc(plan.end)}"></label></div>
    <p class="nb-tell">${plan.slot === 'clock' ? '会落进时序山水的这一段。' : '会放进手札烟水的这一格。'}</p>
    <p class="nb-tell">确认后，上面这一行会成为一条普通任务，${signedIn ? '并随日程同步到云端' : '登录后会随日程同步到云端'}。笔记的标题、正文和课程不会带过去。</p>
    ${plan.twin ? `<p class="nb-error">这篇里有一行同样的字已经排过（${esc(plan.twin)}），分不清是不是这一行。确认后会多排一件。</p>` : ''}
    ${plan.error ? `<p class="nb-error" role="alert">${esc(plan.error)}</p>` : ''}
    <footer><button type="button" data-nb="close-layer">算了</button><button type="submit" class="primary-button"${plan.busy ? ' disabled' : ''}>${plan.busy ? '正在排…' : '确认排进日程'}</button></footer></form>`);
}
export function restoreMarkup({ restore }) {
  const rows = restore.notes.slice(0, 60).map(note => `<li><strong>${esc(displayTitle(note))}</strong><small>${note.course ? `${esc(courseName(note.course))} · ` : ''}${dayText(note.updatedAt)}</small></li>`).join('');
  return layer('恢复整本笔记', `<form data-nb-form="restore"><header><i class="nb-ink" aria-hidden="true">归</i><div><h3>${esc(restore.heading)}</h3><p>${esc(restore.summary)}</p></div></header>
    ${rows ? `<ul class="nb-restore">${rows}${restore.notes.length > 60 ? `<li><small>还有 ${restore.notes.length - 60} 篇</small></li>` : ''}</ul>` : ''}
    <p class="nb-tell">不会覆盖现有的笔记。原来排进日程的关联不跟过来，日程里的任务也不受影响。</p>
    ${restore.error ? `<p class="nb-error" role="alert">${esc(restore.error)}</p>` : ''}
    <footer><button type="button" data-nb="close-layer">算了</button>${restore.notes.length ? `<button type="submit" class="primary-button"${restore.busy ? ' disabled' : ''}>${restore.busy ? '正在存…' : `存下这 ${restore.notes.length} 篇`}</button>` : ''}</footer></form>`);
}
