import {
  buildWorkspaceSyncPayload,
  extractPortalTasksFromDocument,
  extractTimetableFromDocument,
  mergeCampusItemsIntoSnapshot,
} from './extractors.js';
import { ACADEMIC_KINDS, buildAcademicExport } from './academic-extract.js';

const API_BASE = 'https://campus-action-agent-back.onrender.com';
const STORE_KEY = 'sixuBridgeAuth';
const $ = id => document.getElementById(id);

let auth = null;
let scanned = { tasks: [], routines: [], rawText: '' };

function setStatus(text, tone = '') {
  const el = $('status');
  el.textContent = text || '';
  el.className = `status${tone ? ` ${tone}` : ''}`;
}

function renderAuth() {
  const signed = Boolean(auth?.token && auth?.user);
  $('loggedOut').hidden = signed;
  $('loggedIn').hidden = !signed;
  if (signed) $('userLabel').textContent = `已登录：${auth.user.display_name || auth.user.email}`;
  updateButtons();
}

function updateButtons() {
  const checks = [...document.querySelectorAll('#itemList input[type="checkbox"]')];
  const anyChecked = checks.some(c => c.checked);
  $('syncBtn').disabled = !(auth?.token && anyChecked);
  $('copyBtn').disabled = !scanned.rawText;
}

function renderItems() {
  const list = $('itemList');
  const rows = [
    ...scanned.tasks.map((t, i) => ({
      key: `t:${i}`,
      title: t.title,
      sub: `作业截止 · ${t.deadline_at.slice(0, 16).replace('T', ' ')}`,
    })),
    ...scanned.routines.map((r, i) => ({
      key: `r:${i}`,
      title: `课表 · ${r.title}`,
      sub: `周${r.weekdays.join('/')} ${r.start}-${r.end}${r.location ? ` · ${r.location}` : ''}`,
    })),
  ];
  $('emptyHint').hidden = rows.length > 0;
  list.innerHTML = rows.map(row => `
    <li>
      <input type="checkbox" data-key="${row.key}" checked>
      <div><strong>${row.title.replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]))}</strong><small>${row.sub}</small></div>
    </li>
  `).join('');
  updateButtons();
}

async function apiJson(pathname, { method = 'GET', body = null } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (auth?.token) headers.Authorization = `Bearer ${auth.token}`;
  const resp = await fetch(`${API_BASE}${pathname}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await resp.json().catch(() => ({}));
  return { ok: resp.ok, status: resp.status, data };
}

$('itemList').addEventListener('change', updateButtons);

$('loginBtn').addEventListener('click', async () => {
  const email = $('email').value.trim();
  const password = $('password').value;
  if (!email || !password) return setStatus('请填写司序账号邮箱与密码', 'err');
  setStatus('正在登录司序云端…');
  const res = await apiJson('/api/v3/auth/login', { method: 'POST', body: { email, password } });
  if (!res.ok) return setStatus(res.data?.error || '登录失败', 'err');
  auth = { token: res.data.token, user: res.data.user };
  await chrome.storage.local.set({ [STORE_KEY]: auth });
  $('password').value = '';
  renderAuth();
  setStatus('已登录，可以扫描并同步当前页。', 'ok');
});

$('logoutBtn').addEventListener('click', async () => {
  auth = null;
  await chrome.storage.local.remove(STORE_KEY);
  renderAuth();
  setStatus('已退出登录。');
});

$('scanBtn').addEventListener('click', async () => {
  setStatus('正在读取当前标签页…');
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return setStatus('未找到当前标签页', 'err');
  let reply;
  try {
    reply = await chrome.tabs.sendMessage(tab.id, { type: 'SIXU_SCAN_PAGE' });
  } catch {
    return setStatus('请先打开中传门户（i.cuc.edu.cn）、畅课（courses.cuc.edu.cn）或本科教务课表页后刷新一次。', 'err');
  }
  if (!reply?.ok) return setStatus(reply?.error || '未能读取页面', 'err');

  const portal = extractPortalTasksFromDocument(reply);
  let routines = [];
  if (reply.timetableHtml) {
    const doc = new DOMParser().parseFromString(reply.timetableHtml, 'text/html');
    routines = extractTimetableFromDocument(doc).routines;
  }
  scanned = { tasks: portal.tasks, routines, rawText: portal.rawText };
  renderItems();
  const count = scanned.tasks.length + scanned.routines.length;
  $('pageHint').textContent = `${reply.host} · 扫出 ${count} 项`;
  setStatus(count ? `扫描完成：${scanned.tasks.length} 项作业、${scanned.routines.length} 段课表。` : '当前页没有识别到课表或带截止日期的任务列表。', count ? 'ok' : '');
});

$('copyBtn').addEventListener('click', async () => {
  if (!scanned.rawText) return;
  await navigator.clipboard.writeText(scanned.rawText);
  setStatus('已复制清单文本，可直接粘进司序「研墨」默认模式导入。', 'ok');
});

$('syncBtn').addEventListener('click', async () => {
  const keys = [...document.querySelectorAll('#itemList input[type="checkbox"]:checked')].map(c => c.dataset.key);
  const pickedTasks = keys.filter(k => k.startsWith('t:')).map(k => scanned.tasks[Number(k.slice(2))]);
  const pickedRoutines = keys.filter(k => k.startsWith('r:')).map(k => scanned.routines[Number(k.slice(2))]);
  setStatus('正在合并推送到司序云端…');

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const cur = await apiJson('/api/v3/workspace');
    if (!cur.ok) {
      if (cur.status === 401) {
        auth = null;
        await chrome.storage.local.remove(STORE_KEY);
        renderAuth();
      }
      return setStatus(cur.data?.error || '拉取云端工作区失败', 'err');
    }
    const { snapshot, stats } = mergeCampusItemsIntoSnapshot(cur.data.snapshot, {
      tasks: pickedTasks,
      routines: pickedRoutines,
    });
    const pushed = await apiJson('/api/v3/workspace/sync', {
      method: 'POST',
      body: buildWorkspaceSyncPayload(cur.data, snapshot),
    });
    if (pushed.ok) {
      return setStatus(`同步成功：新增 ${stats.addedTasks} 项作业、${stats.addedRoutines} 段课表（更新 ${stats.updatedTasks + stats.updatedRoutines}）。`, 'ok');
    }
    if (pushed.status !== 409) {
      return setStatus(pushed.data?.error || '云端写入失败', 'err');
    }
  }
  setStatus('云端版本冲突，请重试一次。', 'err');
});

// ---- 学业：读取 → 预览 → 复制。不登录也能用，不经过 apiJson，不写 chrome.storage。 ----
let academic = null;
const safe = text => String(text ?? '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
const STATUS_TEXT = { passed: '已通过', in_progress: '在修', failed: '未通过', withdrawn: '退课', '': '状态待选' };
function renderAcademic(resetKind = true) {
  $('acResult').hidden = !academic;
  if (!academic) return;
  const table = academic.tables[academic.index];
  if (resetKind) $('acKind').value = table.guess;
  const kind = $('acKind').value;
  const warns = [...academic.incomplete];
  if (!table.has_course_id) warns.push('这张表没有课程号一列，每门都要到网页里补，不会按课名猜');
  if (kind === 'attempts' && table.rows.some(row => !row.status)) warns.push('有的行只有数字分数或没写是否通过，到网页里选一下状态；分数没有带出来');
  if (kind === 'guidance') warns.push('指导计划只是建议学期，不代表修过');
  $('acWarn').textContent = `${warns.join('；')}${warns.length ? '。' : ''}`;
  $('acRows').innerHTML = table.rows.map((row, index) => `<li><input type="checkbox" data-ac-row="${index}" checked aria-label="带上${safe(row.title || row.course_id)}"><div><strong>${safe(row.title || '缺课程名')}</strong><small>${safe([row.course_id || '缺课程号', row.credits && `${row.credits} 学分`, row.term, kind === 'attempts' ? STATUS_TEXT[row.status] : row.group].filter(Boolean).join(' · '))}</small></div></li>`).join('');
}
$('acKind').innerHTML = Object.entries(ACADEMIC_KINDS).map(([key, label]) => `<option value="${key}">${label}</option>`).join('');
$('acScanBtn').addEventListener('click', async () => {
  academic = null;
  renderAcademic();
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let reply;
  try { reply = await chrome.tabs.sendMessage(tab.id, { type: 'SIXU_SCAN_ACADEMIC' }); } catch {
    return setStatus('请先打开本科教务系统里的培养方案、指导计划或成绩页面，刷新一次再读。', 'err');
  }
  if (!reply?.ok) return setStatus(reply?.error || '没有读到内容', 'err');
  if (!reply.tables.length) {
    return setStatus(reply.frames ? '内容在内嵌框架里，这一版读不到。请在网页里手动录入，或用空白样板整理。' : '没有认出带课程名称、课程号或学分表头的表格。没有带走任何内容，请改用手动录入。', 'err');
  }
  academic = { ...reply, index: 0 };
  $('acTablePick').hidden = reply.tables.length < 2;
  $('acTable').innerHTML = reply.tables.map((table, index) => `<option value="${index}">第 ${index + 1} 张 · ${table.rows.length} 行</option>`).join('');
  renderAcademic();
  setStatus(`读到 ${academic.tables[0].rows.length} 行，请核对。`);
});
$('acTable').addEventListener('change', () => { academic.index = Number($('acTable').value); renderAcademic(); });
$('acKind').addEventListener('change', () => renderAcademic(false));
$('acCancel').addEventListener('click', () => { academic = null; renderAcademic(); setStatus('已取消，没有留下任何内容。'); });
$('acCopy').addEventListener('click', async () => {
  const picked = new Set([...document.querySelectorAll('[data-ac-row]:checked')].map(el => Number(el.dataset.acRow)));
  if (!picked.size) return setStatus('没有勾选任何一行。', 'err');
  await navigator.clipboard.writeText(JSON.stringify(buildAcademicExport(academic.tables[academic.index], $('acKind').value, { incomplete: academic.incomplete, picked }), null, 1));
  setStatus(`已复制 ${picked.size} 行。到「铺纸 · 方案 · 导入 JSON」粘贴。`, 'ok');
});

const saved = await chrome.storage.local.get(STORE_KEY);
auth = saved?.[STORE_KEY] || null;
renderAuth();
