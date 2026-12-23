import { createAcademicPanel } from './academic-panel.js';
import { aboutMarkup } from './about-view.js';
import { createPlanPage } from './plan-page.js';
import { entryMarkup } from './plan-view.js';
import { cnDay, countdown, createDaysPanel, dayList, daysOn, saveDay } from './days.js';
import { examsAhead } from './exams.js';
import { normalizeCard, shrinkAvatar } from './card.js';
import { createPeaks, editGoal } from './peaks.js';
import { createLifePanel } from './life-panel.js';
import { createInkPanel } from './ink-panel.js';
import { entryText } from './life-parse.js';
import { academicScope } from './academic-store.js';
import { createNotebookPanel } from './notebook-panel.js';
import { extractNotice } from './notice-extraction.js';
import { createCalendarRefresh } from './calendar-refresh.js';
import { createWorkspaceSync } from './workspace-sync.js';
import { createServiceClient, normalizeApiBase } from './service-client.js';
import { isTimestamp } from './task-state.js';
import { SnapshotStore } from './snapshot-store.js';
import {
  TIME_STORAGE_KEY, ESTIMATE_PRESETS, createTimeSnapshot, serializeTimeSnapshot, parseTimeSnapshot, readTimeSnapshot,
  addImported, updateTask, updateEvent, addTask, addEvent, removeItem, setDailyWindow, addRoutine,
  addAdjustment, addTimetable, setReferenceTime, skipRoutineDate, isPersonal, isRoughPersonalBounds, personalDay, addPersonalTask, setPersonalDay, setTaskDeadline, slotBounds, PERSONAL_NOTE,
} from './time-state.js';
import { agendaReply, hasPersonalClock, isConversation, parseActivities } from './agenda.js';
import { calendarItems, calendarMarkup, CALENDAR_VIEWS, conflictKey, conflictsInWeek, visibleConflicts, digestChanges, minutesLabel, resultDigest, weekStart, weekRange } from './calendar.js';
import { shanshuiMarkup } from './shanshui.js';
import { alldayEntries, alldayMarkup, alldayMenu, dayWord, setDayMarks, deskMarkup, monthMarkup, monthModel, monthStartOf, paintingMarkup, quarterMarkup, ridgeMarkup, shiftMonth } from './calendar-parts.js';
import { createCalendarDrag } from './calendar-drag.js';
import { createDatePicker } from './date-picker.js';
import { isExam } from './exams.js';
import { readPaper, sheetOf, writePaper } from './papers.js';
import { dayItems, isPinned, ownDeadline } from './day-plan.js';
import { createEnter } from './enter-view.js';
import { createLake } from './lake.js';
import { LEADS, dueReminders, icsCalendar, reminderText, upcomingCount } from './reminders.js';
import { createBellToggle } from './bell-toggle.js';
import { readMemory, writeMemory, recordActual, suggestEstimate, readCalibration, writeCalibration, recordCalibration, calibrationFor } from './estimate-memory.js';
import { createRecognizer, imageProblem } from './screenshot-ocr.js';
import { parseChatAction, findTask, starterReply, nextChips, planCardMarkup, proposalCardMarkup, PROPOSAL_KIND_LABEL } from './chat-actions.js';
import { normalizeFocus, readFocus, writeFocus, pruneStates, setMark, setCommonWindows, addStates, removeState, parseStateSentence, draftLabel, previewRequest, confirmRequest, replanRange, lockedRests, bandMarkup, ribbonMarkup, bandUsed, daySegments, bandLegend, todayStateMarkup, replanMarkup, spanText, dayLabel, isoAt, effectiveRhythm } from './focus.js';
import { parseJwTimetable, termStartFrom } from './jw-timetable.js';
import { applyPortalDeadlineUpdates, dedupePortalImport, parsePortalTasksText } from './portal-tasks.js';
import { checkPersistentStorage, isVaultCode, openVault, requestPersistentStorage, sealVault, supportsLocalFileSync, writeLocalBackupFile } from './vault.js';
import { addGoal, addTimeLog, guanlanMarkup, inferSlotFromText, itemTier, migrateLegacyNotes, normalizeXieyiState, periodKeyFor, readXieyi, removeNote, removeTaskSlot, removeTimeLog, setTaskSlot, slotFromTimestamp, SLOT_NAMES, toggleGoal, toggleNote, weekDayItems, writeXieyi, weeklyLedgerStats, XIEYI_STORAGE_KEY } from './xieyi-scroll.js';
import { suggestGapSession } from './companion.js';
import { createStudyMate } from './study-mate.js';
import { isBlankWorkspace, mergeWithBase, mergeWorkspaces, sameWorkspace, workspaceChanges } from './cloud-merge.js';
import { addWish, inferWishKind, orderWoyouItems, relatedTurnMarkup, removeWish, reorderWishes, updateWish, woyouBoardMarkup, woyouTabs, woyouSceneMarkup } from './woyou.js';
import { SICE_LOCAL_STORAGE_KEY, accountMenuMarkup, currentInbox, computeLocalFeedback, liangliMarkup, reachCardMarkup, localDecomposeGoal, localSimulateScenarios, localWeeklyReport, normalizeProfile, readAuth, readProfile, sicePageMarkup, writeAuth, writeProfile, stepTitle } from './sice-agent.js';
import { computeLocalInterruptionCost, detectDroppedThreads, droppedThreadsCardMarkup, governanceSideCardMarkup, normalizeGovernance, recordTrustOutcome, setTrustLevelLocal, unionThreads } from './governance.js';
import { markTitleEdited, stampNewItems, stampUnseen, userEditedFields } from './item-meta.js';
import { createYanmo } from './yanmo.js';
import { cardMarkup, deskOf, directTo, errandMarkup, guideMarkup, isAsking, wantsSteward } from './steward-view.js';
import { beijingToday, friendlyError, hasRelativeWord, referenceFor } from './ink-input.js';

/*
 * Workbench for the four time layers (backend docs/time_layers_v3.md):
 * 导入 adds notice items at once, 事项 edits temporary occupancy and work,
 * 时间 sets the daily window, routines (manual or timetable) and free-time
 * adjustments, 日历 shows what /api/v3/calendar computes. Missing values stay
 * "undefined" and never block other items.
 */
const $ = id => document.getElementById(id);
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const DAY = 86400000;
const OFFSET = 8 * 3600000;
const WEEKDAY_NAMES = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const DEFAULT_WINDOW = [...Array(5).fill({ start: '08:00', end: '23:00' }), ...Array(2).fill({ start: '09:00', end: '23:00' })];
const DEFAULT_PERIODS = ['1 08:00-08:50', '2 09:00-09:50', '3 10:10-11:00', '4 11:10-12:00', '5 13:30-14:20', '6 14:20-15:10',
  '7 15:30-16:20', '8 16:20-17:00', '9 18:00-18:50', '10 19:00-19:50', '11 20:00-20:50', '12 21:00-21:50'].join('\n');
// 书画 names: 底色 routine, 留白 free, 落笔 work and appointments, 突发 temporary, 叠墨 conflict, 待书 undefined.
const TASK_STATE = { time_invalid: ['待书：请核对任务时间', 'undefined'], scheduled: ['已落笔', 'ok'], estimate_undefined: ['只标截止', ''], deadline_undefined: ['待书：截止未填', 'undefined'],
  free_time_undefined: ['待书：留白未设定', 'undefined'], short: ['留白不够落笔', 'conflict'], overdue: ['已过截止', 'conflict'],
  beyond_horizon: ['截止超出31天，临近再排', 'undefined'], not_attempted: ['暂未安排', 'undefined'], completed: ['已完成', 'done'], cancelled: ['不做了', 'done'] };
const currentMinuteISO = () => new Date(Math.ceil(Date.now() / 60000) * 60000).toISOString().replace(/\.\d{3}Z$/, 'Z');
const toLocalInput = iso => isTimestamp(iso) ? new Date(Date.parse(iso) + OFFSET).toISOString().slice(0, 16) : '';
const localDate = ms => new Date(ms + OFFSET).toISOString().slice(0, 10);
function fromLocalInput(value) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value || '')) return null;
  const iso = `${value}:00+08:00`;
  return isTimestamp(iso) ? iso : null;
}
function readable(iso) {
  if (!isTimestamp(iso)) return '';
  const local = new Date(Date.parse(iso) + OFFSET);
  return `${local.getUTCMonth() + 1}月${local.getUTCDate()}日 ${local.toISOString().slice(11, 16)}`;
}
const scrollBehavior = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';

let storage;
try { storage = window.localStorage; } catch { storage = null; }
const recovered = readTimeSnapshot(storage);
const snapshotStore = new SnapshotStore(storage, { key: TIME_STORAGE_KEY, initialRaw: recovered.raw, serialize: serializeTimeSnapshot });
let snapshot = recovered.snapshot || createTimeSnapshot({ referenceTime: currentMinuteISO() });
let storageLocked = Boolean(recovered.error);
let externalConflict = false;
let apiBase = window.CAMPUS_AGENT_API || 'http://127.0.0.1:8765';
try { apiBase = storage?.getItem('sixu.api-base') || apiBase; } catch { /* Data can still be edited in memory. */ }

let lifePanel = null; // 今日与六司（life-panel.js），在文件末尾接线
let inkPanel = { open() {}, close() {}, knock() {}, isOpen: () => false }; // 研墨抽屉（ink-panel.js），同样在末尾接线
let calendarResult = null;
const drawnWeeks = new Map(); // 每周上一次算好的结果：重算、翻回来的一瞬间拿它垫着，画面不闪
let calendarError = '';
let calendarLoading = false;
let calendarStale = null; // { at, behind }：正在显示的是上一次算好的日历
let calendarWeek = null;
let strategyUndo = null; // { before, label, note, digest, changes } of the last 叠墨 strategy applied
let calendarFocus = ''; // one layer of the week shown alone ('' = all)
let lastImport = null; // the latest import reply, so its estimate chips can redraw it
const held = new Map(); // 见 isPast：正在这一页上动着的事，先留在原处
const openCards = new Set(); // item cards whose editor the user opened; kept across re-renders
let solveState = null; // 精确重排 for the shown week: { loading } | { error } | { result }
let pendingDiff = null; // a change notice waiting for the user's word: { text, revision, result }
let skipDiffFor = ''; // the text the user chose to import as new despite a detected change
let groupMask = null; // my anonymous free mask for the shown week: { code, mask, range, slot }
let workGroup = null; // which 落笔 group is spread open ('appointment' | 'personal' | 'deadline' | 'temporary'); null = pick one
const weighs = {}; // conflictKey -> { loading, error, pick, reason, note } from 请模型权衡
const TIER_LABEL = { timed: '定时', deadline: '定期限', day: '定日', pending: '待定' };
const isPhoneViewport = () => typeof window !== 'undefined' && window.innerWidth <= 760;
// 日历的粗细（周 / 四时 / 月）与案头开合，只记在这台设备上；手札、锦囊、志向不再各占一幅画卷（v4.1）。
const CAL_VIEW_KEY = 'sixu.calendar-view.v1';
const savedCalView = (() => { try { return JSON.parse(storage?.getItem(CAL_VIEW_KEY) || 'null') || {}; } catch { return {}; } })();
let calView = CALENDAR_VIEWS.some(([key]) => key === savedCalView.view) ? savedCalView.view : 'week';
let deskOpen = typeof window !== 'undefined' && window.innerWidth < 900 ? false : typeof savedCalView.desk === 'boolean' ? savedCalView.desk : typeof window !== 'undefined' && window.innerWidth >= 1280;
let calMonth = null; // 月视图正在看的月初；null = 跟着正在看的那一周
let calTurn = ''; // 换周、换视图后的那一次重画带一下方向
let deskPick = ''; // 案头上正在挑日子的那条
let alldayPick = ''; // 当日栏里打开了小菜单的那件
const alldayFull = new Set(); // 点过“还有几件”的日子
function rememberCalView() { try { storage?.setItem(CAL_VIEW_KEY, JSON.stringify({ view: calView, desk: deskOpen })); } catch { /* 存不下就只在这一次有效 */ } }
// 草堂笔记（第三阶段）：正文只在 notebook-*.js 与它的本机分区里，这里只接线。commit 可能先于面板建好，所以先声明。
let notebook = null;
let notebookOn = false;
let notebookSource = null; // 上一次收香刚写下的日志与任务编号，供「记下这次收获」
const CAL_BG_PHOTO_KEY = 'sixu.cal-bg-photo.v1';
let calBgPhoto = (() => { try { return storage?.getItem(CAL_BG_PHOTO_KEY) || ''; } catch { return ''; } })();
let { paper: calBg, depth: calBgDepth } = readPaper(storage, { phone: isPhoneViewport(), photo: calBgPhoto });
let calBgMenu = false;
let datePicker = null; // 点左上角日期翻出的小月历
/** 把纸铺在整页上：花信跟着正在看的那一周换季。 */
function layPaper() {
  const page = document.querySelector('.page-calendar');
  if (!page) return;
  const at = calView === 'month' ? monthShown() + 14 * DAY : shownWeek() + 3 * DAY;
  page.dataset.sheet = sheetOf(calBg, at);
  page.style.setProperty('--sheet-depth', String(calBgDepth));
  if (calBg === 'custom') page.style.setProperty('--sheet-photo', `url("${calBgPhoto}")`); else page.style.removeProperty('--sheet-photo');
}
let mobileSpan = '3day'; // 手机上一屏看三天（桌面不受影响），可切回整周
let mobileDayOffset = 0;
let calendarAnalyzed = false; // 本周解析：打开时占着案头的位置

function syncMobileBoardClass() {
  const active = document.documentElement.dataset.current === 'calendar' && calView === 'week';
  document.documentElement.classList.toggle('cal-mobile-board', active);
}

function shrinkImageFile(file, maxSide = 1080) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('read_failed'));
    reader.onload = () => {
      const src = String(reader.result || '');
      const img = new Image();
      img.onerror = () => resolve(src);
      img.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round((img.width || 1) * scale));
        const h = Math.max(1, Math.round((img.height || 1) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        canvas.getContext('2d')?.drawImage(img, 0, 0, w, h);
        try { resolve(canvas.toDataURL('image/jpeg', 0.84)); } catch { resolve(src); }
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}

function openCalBgPicker() {
  let input = document.getElementById('calBgFile');
  if (!input) {
    input = document.createElement('input');
    input.id = 'calBgFile';
    input.type = 'file';
    input.accept = 'image/*';
    input.hidden = true;
    document.body.appendChild(input);
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      input.value = '';
      if (!file) return;
      try {
        calBgPhoto = await shrinkImageFile(file, 1920);
        calBg = 'custom';
        let kept = writePaper(storage, { paper: calBg, depth: calBgDepth });
        try { storage.setItem(CAL_BG_PHOTO_KEY, calBgPhoto); } catch { kept = false; }
        renderCalendar();
        tell(kept ? '日历换上了你的图片。' : '图片换上了，但浏览器存不下这么大的图，刷新后会变回原来的纸。');
      } catch {
        tell('图片读取失败，请换一张再试。');
      }
    });
  }
  input.click();
}
let focusSettings = pruneStates(readFocus(storage), Date.now()); // 专注时段、精力状态与任务标记 (focus.js), this browser only
let replanState = null; // the 重排卡: { loading, draft } | { error } | { preview, draft, body, range, revision, chosen } | { applied, label, starter }
let replanClock = null; // the 5-minute start: { left, timer }
let flipFrom = null; // work-block rectangles before a replan, so the blocks glide to their new places
let parseSequence = 0;
let lastTaskId = null;
// The days a 专注时段 question was just asked about ({weekday, weekend}); the next sentence is read as its answer.
let focusAsk = null;
const chatHistory = [];
/** 研墨的神情（yanmo.js 接）。 */
const mood = (name, ms = 0) => document.dispatchEvent(new CustomEvent('sixu:mood', { detail: [name, ms] }));
let connectionSequence = 0;
let timetableSequence = 0;
let lastTimetable = null;

// Messages float over the page and fade on their own (errors stay longer); a click dismisses them.
let tellTimer = null;
function tell(message, type = '', action = null) {
  $('appMessage').textContent = message;
  if (action) { const button = document.createElement('button'); button.type = 'button'; button.className = 'toast-action'; button.textContent = action.label; button.addEventListener('click', action.run, { once: true }); $('appMessage').append(button); }
  $('appMessage').className = `message toast ${type}`.trim();
  $('appMessage').hidden = !message;
  window.clearTimeout(tellTimer);
  if (message) tellTimer = window.setTimeout(() => { $('appMessage').hidden = true; }, type === 'error' ? 10000 : action ? 8000 : 5000);
}
$('appMessage').addEventListener('click', () => { window.clearTimeout(tellTimer); $('appMessage').hidden = true; });

// ---- The header floats over the page: pages leave room for it (--hdr-h), and it tucks away while the
// user scrolls down, coming back on scrolling up, on pointing at the top edge, on focus, or from its handle.
const siteHeader = document.querySelector('[data-app] .site-header');
if (typeof ResizeObserver === 'function') {
  const observer = new ResizeObserver(() => {
    document.documentElement.style.setProperty('--hdr-h', `${siteHeader.offsetHeight}px`);
  });
  observer.observe(siteHeader);
}
{
  let lastY = window.scrollY;
  // .130 去掉了收起后露出的「司序 ⌄」小签：往上滚、鼠标移到顶边或键盘聚焦都会让顶栏回来，用不着它。
  const tuck = on => { siteHeader.classList.toggle('is-tucked', on); };
  // 起居 / 诸事 run their entrances full-bleed under the header, so a tucked header there reads as the
  // navigation vanishing: on those pages it stays put. Every page change brings it back (.99).
  const pinned = () => ['time', 'items'].includes(document.documentElement.dataset.current);
  window.addEventListener('scroll', () => {
    const y = window.scrollY;
    if (y < 48 || y < lastY - 6 || pinned()) tuck(false);
    else if (y > lastY + 6 && !siteHeader.contains(document.activeElement)) tuck(true);
    lastY = y;
  }, { passive: true });
  document.addEventListener('sixu:route', () => { lastY = window.scrollY; tuck(false); });
  document.addEventListener('pointermove', event => { if (event.pointerType === 'mouse' && event.clientY < 40) tuck(false); }, { passive: true });
  siteHeader.addEventListener('focusin', () => tuck(false));
}
function openRoll(key) {
  const roll = document.querySelector(`[data-roll="${key}"]`);
  const group = roll?.closest('[data-rolls]');
  if (!group) return;
  group.dataset.open = key;
  for (const item of group.querySelectorAll('[data-roll]')) item.classList.toggle('is-open', item === roll);
  for (const face of group.querySelectorAll('[data-roll-open]')) face.setAttribute('aria-expanded', String(face.dataset.rollOpen === key));
}
function closeRolls(group) {
  settleHeld();
  delete group.dataset.open;
  for (const item of group.querySelectorAll('[data-roll]')) item.classList.remove('is-open');
  for (const face of group.querySelectorAll('[data-roll-open]')) face.setAttribute('aria-expanded', 'false');
}
document.addEventListener('click', event => {
  const face = event.target.closest('[data-roll-open]');
  if (face) {
    openRoll(face.dataset.rollOpen);
    $(face.getAttribute('aria-controls')).querySelector('[data-roll-close]').focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: scrollBehavior() });
    return;
  }
  const back = event.target.closest('[data-roll-close]');
  if (back) {
    const roll = back.closest('[data-roll]');
    closeRolls(roll.closest('[data-rolls]'));
    roll.querySelector('[data-roll-open]').focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: scrollBehavior() });
  }
});
function renderRollFaces() {
  const set = (key, lines) => {
    const el = $(`rollSummary-${key}`);
    if (el) el.innerHTML = lines.filter(Boolean).map(line => `<span>${line}</span>`).join('');
  };
  const piles = pastPiles();
  set('past', [Object.values(piles).some(list => list.length) ? `<b>${piles.missed.length}</b> 件过了没勾 · <b>${piles.done.length}</b> 件做完` : '眼下没有旧事']);
  const routines = snapshot.routines;
  set('routine', [routines.length ? `<b>${routines.length}</b> 处每周照例` : '没有底色也能算，铺了更准',
    routines.slice(0, 3).map(item => escapeHTML(item.title)).join('、') + (routines.length > 3 ? ' 等' : '')]);
  const windows = snapshot.daily_window;
  const ranges = windows ? [...new Set(windows.filter(Boolean).map(window => `${window.start}–${window.end}`))] : [];
  const adds = snapshot.free_adjustments.length;
  set('free', [windows ? `作息 ${ranges.slice(0, 2).join('、')}${ranges.length > 2 ? ' 等' : ''}` : '<em>作息未设定，留白待书</em>', adds ? `<b>${adds}</b> 处临时调整` : '']);
  const active = list => list.filter(item => item.status === 'active' && !isPast(item));
  const appointments = active(snapshot.events).filter(item => item.kind === 'appointment');
  const events = active(snapshot.events).filter(item => item.kind !== 'appointment');
  const tasks = active(snapshot.tasks).filter(task => !inMemo(task));
  const personal = tasks.filter(isPersonal).length;
  const pendingTasks = tasks.filter(task => task.deadline_at === null).length;
  const pendingEvents = events.filter(item => !item.start_at || !item.end_at).length;
  // 个人任务里只有填了预计用时（定了时）的算落笔；没填的是点墨里的待办，不重复计数。
  const timedPersonal = tasks.filter(task => isPersonal(task) && task.estimate_minutes !== null).length; // 与落笔卷里列出的同一口径
  set('work', [`<b>${appointments.length}</b> 件约定 · <b>${timedPersonal}</b> 件个人任务 · <b>${tasks.length - personal}</b> 件截止之事 · <b>${events.length}</b> 件突发`, pendingTasks + pendingEvents ? `<em>${pendingTasks + pendingEvents} 件待书</em>` : '']);
  const todos = tasks.filter(task => isPersonal(task) && task.estimate_minutes === null).length;
  const goals = currentGoals();
  set('event', [`<b>${todos}</b> 件待办 · <b>${goals.length}</b> 个目标`, goals.slice(0, 2).map(goal => escapeHTML(goal.title)).join('、')]);
}
function busy(button, value, idle, working) {
  button.disabled = value;
  button.setAttribute('aria-busy', String(value));
  // An icon button (the round send button) keeps its icon and says what it is doing through its label.
  if (button.hasAttribute('data-icon')) { button.setAttribute('aria-label', value ? working : idle); button.classList.toggle('is-busy', value); return; }
  button.textContent = value ? working : idle;
}

let autoBackupHandle = null;
let persistRequestedOnce = false;
let xieyiState = readXieyi(storage);
let authSession = readAuth(storage);
let userProfile = readProfile(storage);
function readLocalSice() {
  try {
    const raw = storage?.getItem(SICE_LOCAL_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object') {
      return {
        serverRevision: Number(parsed.serverRevision) || 0,
        inbox: Array.isArray(parsed.inbox) ? parsed.inbox : [],
        subscriptions: Array.isArray(parsed.subscriptions) ? parsed.subscriptions : [],
        report: parsed.report || null,
      };
    }
  } catch { /* ignore corrupted local sice cache */ }
  return { serverRevision: 0, inbox: [], subscriptions: [], report: null };
}
const cachedSice = readLocalSice();
// 上次与云端一致时的样子（按账号与服务地址认）。有了它才分得清“这条我删了”和“这条对方还没有”。
const CLOUD_BASE_KEY = 'sixu.cloud-base.v1';
function readCloudBase() {
  try {
    const kept = JSON.parse(storage?.getItem(CLOUD_BASE_KEY) || 'null');
    return kept && authSession?.user?.id && kept.user === authSession.user.id && kept.api === apiBase && Number.isInteger(kept.revision) && kept.snapshot ? kept : null;
  } catch { return null; }
}
let cloudBase = readCloudBase();
let cloudBaseUnsaved = false;
let syncedBefore = !cloudBase && Boolean(authSession?.token) && cachedSice.serverRevision > 0; // 旧版本同步过，但没留下基线
let cloudChoice = null; // 没有基线、两边又对不上：等用户说照哪边来，这期间不推也不并
const siceState = {
  authBusy: false,
  reach: null,
  reachBusy: '',
  reachTest: null,
  webPush: { supported: 'PushManager' in window && 'serviceWorker' in navigator && 'Notification' in window, iosNeedHomeScreen: false, subscribed: false, endpoint: '' },
  authPanelOpen: false,
  pwPanelOpen: false,
  pwBusy: false,
  syncStatus: authSession ? '云端已连接' : '',
  serverRevision: cloudBase?.revision ?? 0,
  inbox: cachedSice.inbox,
  subscriptions: cachedSice.subscriptions,
  governanceGate: null,
  droppedThreads: null,
  feedback: null,
  decomposition: null,
  simulation: null,
  report: cachedSice.report,
  loading: '',
};
function writeLocalSice() {
  if (!storage) return;
  try {
    storage.setItem(SICE_LOCAL_STORAGE_KEY, JSON.stringify({
      serverRevision: siceState.serverRevision || (syncedBefore ? cachedSice.serverRevision : 0),
      inbox: siceState.inbox.slice(0, 60),
      subscriptions: siceState.subscriptions,
      report: siceState.report,
    }));
  } catch { /* quota */ }
}
function scheduleCloudSync() { workspaceSync.schedule(); }
function syncLegacyXieyiNotes() {
  const res = migrateLegacyNotes(xieyiState, snapshot, addPersonalTask, updateTask);
  if (!res.migrated) return;
  xieyiState = res.xieyi;
  writeXieyi(storage, xieyiState);
  snapshot = res.snapshot;
  try { snapshotStore.save(snapshot); } catch { /* wait for commit */ }
}
syncLegacyXieyiNotes();
// 旧版本留下的事项没有创建时间：只记“最晚从此刻起就在”，不伪造。
{ const swept = stampUnseen(xieyiState.itemMeta, snapshot); if (swept !== xieyiState.itemMeta) { xieyiState = { ...xieyiState, itemMeta: swept }; writeXieyi(storage, xieyiState); } }
function commitXieyi(next) {
  xieyiState = normalizeXieyiState(next);
  writeXieyi(storage, xieyiState);
  renderDianmo();
  renderBoards();
  renderFocusPage();
  renderSicePage();
  scheduleCloudSync();
  lifePanel?.render();
}

// ---- 观澜 · 专注与锻炼：只管回看；坐下来专注是伴读那一页（study-mate.js） ------------------------
// Light to-dos (a 晨/午/晡/暮 slot, no real deadline): their deadline line is hidden from 时序卷, and with it any 金星
// on the ridge and any 已过截止 叠墨. One set, used by the render and by the header badge.
function lightDeadlineIds() {
  const ids = new Set();
  const scheduledWorkIds = new Set((calendarResult?.layers?.work || []).map(w => w.task_id).filter(Boolean));
  for (const t of snapshot.tasks || []) {
    if (isPersonal(t) && (isPinned(t) || (isRoughPersonalBounds(t) && (t.estimate_minutes === null || scheduledWorkIds.has(t.id))))) ids.add(t.id);
  }
  return ids;
}
function currentRhythm(nowMs = Date.now()) {
  return effectiveRhythm({ focus: focusSettings, profile: userProfile, snapshot, logs: xieyiState?.logs || [], now: nowMs });
}
function renderInkRhythmBar() {
  const box = $('inkRhythmBar');
  if (!box) return;
  const r = currentRhythm();
  if (!r.hasPersonalRhythm) { box.hidden = true; box.innerHTML = ''; return; }
  const parts = [];
  if (r.wakeSleepText) parts.push(`<span><b>起居</b>${escapeHTML(r.wakeSleepText)}</span>`);
  if (r.focusSummary) parts.push(`<span><b>专注</b>${escapeHTML(r.focusSummary)}</span>`);
  if (r.lowSummary) parts.push(`<span><b>易倦</b>${escapeHTML(r.lowSummary)}</span>`);
  if (r.constraints) parts.push(`<span><b>约束</b>${escapeHTML(r.constraints)}</span>`);
  if (!parts.length) { box.hidden = true; box.innerHTML = ''; return; }
  box.hidden = false;
  box.innerHTML = `<em class="ink-rhythm-tag">记住的作息</em><div class="ink-rhythm-items">${parts.join('')}</div>`;
}
/** 司身的运动记录变了：看得见锻炼的那两页跟着重画。 */
function showMoves() {
  const page = document.documentElement.dataset.current;
  if (page === 'focus') renderFocusPage(); else if (page === 'calendar' && calView === 'quarter') renderCalendar();
}
var study; // 伴读（var：观澜首次渲染早于它建好）
var lake; // 观澜的水面只有一块画布，页面重画时挪过去（var：首次渲染早于这一行）
function renderFocusPage() {
  const view = $('focusView');
  if (!view) return;
  const nowMs = Date.now();
  const rhythm = currentRhythm(nowMs);
  const dayStart = Date.parse(`${localDate(nowMs)}T00:00:00+08:00`);
  const dayItems = calendarResult ? calendarItems(calendarResult).filter(item => item.end > dayStart && item.start < dayStart + DAY) : null;
  view.innerHTML = guanlanMarkup({ state: xieyiState, now: nowMs, weekStart: weekStart(nowMs), snapshot, dayItems, rhythm, moves: lifePanel?.moves() || [], moveTarget: lifePanel?.moveTarget() || 0 });
  const water = view.querySelector('.gw-water');
  lake ??= createLake({ calm: Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) });
  lake.mount(water, JSON.parse(water.dataset.lake));
}

async function refreshPersistLabel() {
  const box = $('persistStatus');
  if (!box) return;
  const status = await checkPersistentStorage();
  if (!status.supported) box.textContent = '浏览器防清理保护：当前浏览器未开放持久存储接口，建议定期复制加密恢复码。';
  else box.textContent = status.persisted ? '浏览器防清理保护：已开启（浏览器不会轻易自动清空本地清单）。' : '浏览器防清理保护：未授权，可点击上方按钮申请；若手动清理缓存仍需加密恢复码还原。';
}

async function save() {
  if (storageLocked || externalConflict) {
    $('saveState').textContent = '当前修改尚未保存，请先导出备份';
    return false;
  }
  $('saveState').textContent = '正在保存当前清单…';
  const saved = await snapshotStore.save(snapshot);
  if (saved.superseded) return true; // 更晚的一次保存里已经带上这次的内容
  if (saved.conflict) {
    externalConflict = true;
    $('storageConflict').hidden = false;
    $('saveState').textContent = '保存遇到版本变化，请先导出当前内容';
    return false;
  }
  $('saveState').textContent = saved.saved ? '已保存在当前浏览器' : '浏览器保存失败，请导出清单备份';
  if (!saved.saved) {
    $('saveState').title = saved.error;
    return false;
  }
  storeCloudBase();
  scheduleCloudSync();
  if (!persistRequestedOnce && (snapshot.tasks.length + snapshot.events.length + snapshot.routines.length > 0)) {
    persistRequestedOnce = true;
    requestPersistentStorage().then(refreshPersistLabel).catch(() => {});
  }
  if (autoBackupHandle && saved.raw) {
    writeLocalBackupFile(autoBackupHandle, bundleText()).then(written => {
      const box = $('autoBackupStatus');
      if (!box) return;
      if (written.ok) {
        const clock = new Date(Date.now() + OFFSET).toISOString().slice(11, 16);
        box.textContent = `本地自动双写：已同步到 ${autoBackupHandle.name || '本地备份文件'}（${clock}）。`;
        markBackedUp();
      } else {
        box.textContent = `本地自动双写未成功（${written.error}），清单仍安全保存在浏览器中。`;
      }
    });
  }
  return true;
}
/** render: 'all' re-draws every list; 'none' keeps the inputs the user is typing in. */
// 每件事第一次出现时记下时间（item-meta.js）：本机新建记 created_at；同步、恢复、迁移进来的只记 first_seen_at。
function stampItems(before, after, origin) {
  const meta = stampNewItems(xieyiState.itemMeta, before, after, { origin });
  const swept = stampUnseen(meta, after);
  if (swept === xieyiState.itemMeta) return;
  xieyiState = { ...xieyiState, itemMeta: swept };
  writeXieyi(storage, xieyiState);
}
function commit(next, { render = 'all', unlock = false, origin = 'created' } = {}) {
  const before = snapshot;
  snapshot = next;
  stampItems(before, next, origin);
  if (unlock) {
    workspaceSync.reset(); discardCalendar();
    storageLocked = false; externalConflict = false; $('storageConflict').hidden = true;
    cloudBaseUnsaved = Boolean(cloudBase); // 另一个标签页可能换过基线，和这份清单配不上：存好清单后重写
    try { snapshotStore.adoptRaw(storage?.getItem(TIME_STORAGE_KEY) ?? null); } catch { snapshotStore.invalidate(); }
  }
  calendarResult = null;
  strategyUndo = null;
  solveState = null;
  const written = save();
  if (render === 'all') renderAll(); else { renderBadges(); renderItemStates(); }
  scheduleCalendar();
  remindTick();
  checkBackup();
  const doneBefore = new Set(before.tasks.filter(task => task.status === 'completed').map(task => task.id));
  const finished = next.tasks.some(task => task.status === 'completed' && !doneBefore.has(task.id));
  if (finished) mood('joy', 2800); else if (next.tasks.length + next.events.length > before.tasks.length + before.events.length) mood('write', 2600);
  notebook?.tasksChanged({ completed: finished });
  lifePanel?.onSnapshot(before, next);
  return written;
}
function showOnPage(element, block = 'start') {
  const roll = element.closest('[data-roll]');
  if (roll) openRoll(roll.dataset.roll);
  const group = element.closest?.('[data-group]');
  if (group) { workGroup = group.dataset.group; spreadWorkGroup(workGroup); }
  for (let fold = element.parentElement?.closest('details'); fold; fold = fold.parentElement.closest('details')) fold.open = true;
  const editor = element.querySelector?.(':scope > .item-edit');
  if (editor) { editor.open = true; openCards.add(element.dataset.itemId); }
  const page = element.closest('[data-page]')?.dataset.page;
  if (page) window.SixuRouter?.go(page);
  element.scrollIntoView({ behavior: scrollBehavior(), block });
  element.classList.remove('is-flash');
  void element.offsetWidth;
  element.classList.add('is-flash');
}

// ---- Service -------------------------------------------------------------
function askAccessCode(wrong) {
  return new Promise(resolve => {
    const box = $('accessAsk');
    $('accessHint').textContent = wrong ? '口令不对，请重新输入。' : '线上使用模型功能需要访问口令，可以向作者索取。口令只保存在这个浏览器里。';
    $('accessCode').value = '';
    box.hidden = false;
    $('accessCode').focus();
    const finish = value => {
      box.hidden = true;
      $('accessForm').removeEventListener('submit', submit);
      $('accessCancel').removeEventListener('click', cancel);
      resolve(value);
    };
    const submit = event => { event.preventDefault(); finish($('accessCode').value.trim()); };
    const cancel = () => finish('');
    $('accessForm').addEventListener('submit', submit);
    $('accessCancel').addEventListener('click', cancel);
  });
}
const serviceClient = createServiceClient({
  storage, getBase: () => apiBase, getToken: () => authSession?.token,
  getMeta: () => xieyiState?.itemMeta, tell, askAccessCode,
  connected: version => { $('connectionStatus').textContent = `已连接计算服务 ${version}`; },
  fetch: (...args) => fetch(...args),
});
const { request, modelRequest, ensureHealth } = serviceClient;
window.__sixuTraces = serviceClient.traces;

// ---- Calendar -----------------------------------------------------------
const shownWeek = () => calendarWeek ?? weekStart(Date.now());
const calendarRefresh = createCalendarRefresh({
  timers: window, ensureHealth,
  context: () => ({ base: apiBase, account: authSession?.token, week: shownWeek(), revision: snapshot.revision }),
  calculate(base, week) {
    const now = currentMinuteISO();
    const live = Math.max(Date.parse(snapshot.reference_time), Date.parse(now));
    const current = { ...snapshot, reference_time: new Date(live).toISOString() };
    return request('/api/v3/calendar', { snapshot: current, range: weekRange(week), now }, base);
  },
  loading(active) {
    calendarLoading = active;
    renderCalendar();
    if (!active) { renderItemStates(); renderBadges(); }
  },
  success(result, week) {
    calendarResult = result;
    drawnWeeks.delete(week); drawnWeeks.set(week, result);
    if (drawnWeeks.size > 8) drawnWeeks.delete(drawnWeeks.keys().next().value);
    calendarError = '';
    calendarStale = null;
    if (strategyUndo?.digest && !strategyUndo.changes) strategyUndo.changes = digestChanges(strategyUndo.digest, resultDigest(result, week, Date.now()));
  },
  failure(error, result, stale) {
    calendarResult = result;
    calendarStale = stale;
    calendarError = `日历这次没算出来：${friendlyError(error)}`;
  },
});
const { schedule: scheduleCalendar, run: computeCalendar } = calendarRefresh;
function discardCalendar() {
  calendarResult = calendarStale = null; drawnWeeks.clear();
  calendarError = '';
  calendarRefresh.reset();
}
const workspaceSync = createWorkspaceSync({
  timers: window, request,
  session: () => ({ token: authSession?.token, base: apiBase }),
  payload: () => ({
    base_revision: siceState.serverRevision, ...localWorkspace(),
  }),
  clean: () => Boolean(cloudBase) && sameWorkspace(cloudBase, localWorkspace()),
  held: () => Boolean(cloudChoice),
  settled(silent) {
    siceState.syncStatus = '云端已同步';
    renderSicePage();
    if (!silent) tell('已和云端一致。');
  },
  merge(server) { absorbServerWorkspace(server); },
  saved(res, silent, sent) {
    if (Number(res.revision) < siceState.serverRevision) return;
    keepCloudBase({ ...sent, revision: Number(res.revision) || siceState.serverRevision });
    if (res.feedback) siceState.feedback = res.feedback;
    siceState.syncStatus = '云端已同步';
    writeLocalSice();
    renderSicePage();
    if (!silent) tell('已把记忆、日程与当日事同步到云端。');
  },
  failed(err, silent) {
    if (err.status === 409) {
      siceState.syncStatus = '云端有更新，请重新同步';
    } else if (err.status === 401) {
      changeSession(null);
      siceState.syncStatus = '登录已过期，请重新登录';
    } else {
      siceState.syncStatus = '离线待同步（数据保存在本机）';
    }
    renderSicePage();
    if (!silent) tell(siceState.syncStatus, 'error');
  },
});
function syncWorkspaceToCloud(options) {
  if (cloudChoice && !options?.silent) { showCloudChoice(); tell('先在页面上方选一下照哪边来，选完就同步。', 'warning'); }
  return workspaceSync.sync(options);
}
function localWorkspace() {
  return { snapshot, xieyi: xieyiState, focus: focusSettings, calibration: readCalibration(storage), memory: readMemory(storage) };
}
function keepCloudBase(workspace) {
  const { revision, snapshot: list, xieyi, focus, calibration, memory } = workspace;
  cloudBase = { user: authSession?.user?.id, api: apiBase, revision: Number(revision) || 0, snapshot: list, xieyi, focus, calibration, memory };
  siceState.serverRevision = cloudBase.revision;
  syncedBefore = false;
  cloudBaseUnsaved = true;
  storeCloudBase();
}
/**
 * 基线只在清单与心愿都确实存进浏览器之后才写。旧基线配新清单没有关系（多对照一次而已）；反过来，清单还是旧的、
 * 基线却新了，下次打开就会把“没存下的”当成“用户删的”。所以没存好就先不写，等下一次保存成功再写。
 */
function storeCloudBase() {
  if (!cloudBaseUnsaved || !cloudBase || externalConflict || storageLocked) return;
  try {
    if (storage.getItem(TIME_STORAGE_KEY) === null) { void save(); return; } // 只用过锦囊、清单从没存过：先存下，存好会再回到这里
    if (storage.getItem(TIME_STORAGE_KEY) !== serializeTimeSnapshot(snapshot)) return;
    const kept = storage.getItem(XIEYI_STORAGE_KEY); const now = JSON.stringify(normalizeXieyiState(xieyiState));
    if (kept !== now) { // 内容一样、只是旧版本的写法（换过格式还没改动过）：换成新写法；真不一样就等存好再来
      if (!kept || JSON.stringify(normalizeXieyiState(JSON.parse(kept))) !== now) return;
      storage.setItem(XIEYI_STORAGE_KEY, now);
    }
    storage.setItem(CLOUD_BASE_KEY, JSON.stringify(cloudBase));
    cloudBaseUnsaved = false;
  } catch { /* 存不下：留着旧的那份，照样配得上 */ }
}
function changeSession(next) {
  workspaceSync.reset();
  authSession = next;
  writeAuth(storage, next);
  cloudBase = readCloudBase(); // 同一个账号重新登录，接着用上次的基线
  siceState.serverRevision = cloudBase?.revision ?? 0;
  syncedBefore = false;
  cloudChoice = null; showCloudChoice();
  discardCalendar();
  scheduleCalendar();
  renderAcademic();
  notebook?.sync();
  lifePanel?.session();
}

// ---- 学业规划（第二阶段）：数据、核算与界面都在 academic-*.js，这里只接线 -----------------------------------------
/** 事情住在哪：timed 在时间轴上，day 在当天顶上，memo 是锦囊，goal 是青云。旧名（四卷）也认。 */
const BOARD_OF = { gongbi: 'timed', xieyi: 'day', woyou: 'memo', xingyun: 'goal' };
function openBoard(where, { week = null } = {}) {
  const board = BOARD_OF[where] || where;
  if (board === 'memo') { notebookOn = false; window.SixuRouter?.go('notes'); renderNotes(); return; }
  if (board === 'goal') { window.SixuRouter?.go('goals'); renderGoals(); return; }
  calendarAnalyzed = false;
  if (board === 'day' || board === 'timed') { calView = 'week'; rememberCalView(); }
  showWeek(week);
  window.SixuRouter?.go('calendar');
}
/** 换到某一周（null 是本周）。先用本机清单画出来，再等计算服务补上留白与落笔。 */
function showWeek(ms) {
  const next = ms === null || weekStart(ms) === weekStart(Date.now()) ? null : weekStart(ms);
  calMonth = null; alldayPick = '';
  if (next === calendarWeek) { renderCalendar(); return; }
  calendarWeek = next; solveState = null; calendarResult = null;
  computeCalendar();
}
function downloadText(name, text, type = 'application/json') {
  const url = window.URL.createObjectURL(new window.Blob([text], { type: `${type};charset=utf-8` }));
  const link = document.createElement('a');
  link.href = url; link.download = name; link.click();
  window.setTimeout(() => window.URL.revokeObjectURL(url), 0);
}
const taskWhen = task => { const [, m, d] = personalDay(task).split('-').map(Number); return m ? `${m}月${d}日 ${SLOT_NAMES[xieyiState.slots?.[task.id]] || ''}`.trim() : '日程'; };
const academicPanel = createAcademicPanel({
  storage, request, ensureHealth, tell,
  session: () => authSession, base: () => apiBase,
  confirm: message => window.confirm(message),
  login() { showEnter(); },
  go(where) {
    if (!['plan', 'audit'].includes(where)) return openBoard(where);
    planPage.show(where === 'plan' ? 'manage' : 'audit');
    window.SixuRouter?.go('courses');
  },
  render: () => renderAcademic(),
  imported() { planPage.show('term'); planPage.open(); },
  download: downloadText,
  slots: Object.entries(SLOT_NAMES),
  tasks: {
    get: id => snapshot.tasks.find(task => task.id === id),
    when: taskWhen,
    save({ id, title, day, slot, note }) {
      try {
        const clean = snapshot.tasks.some(task => task.id === id) ? removeItem(snapshot, id) : snapshot;
        const next = addTask(clean, { id, title, notes: [PERSONAL_NOTE, note], ...slotBounds(day, slot) });
        xieyiState = normalizeXieyiState(setTaskSlot(xieyiState, id, slot));
        writeXieyi(storage, xieyiState);
        commit(next);
        return true;
      } catch (error) { tell(error.message, 'warning'); return false; }
    },
    cancel(id) {
      xieyiState = normalizeXieyiState(removeTaskSlot(xieyiState, id));
      writeXieyi(storage, xieyiState);
      commit(removeItem(snapshot, id));
    },
  },
});
/** 培养方案单独一页（plan-page.js）。课表里眼下正在上的课，用来认出哪些在修。 */
const planPage = createPlanPage({
  root: () => $('planView'), panel: academicPanel, tell, paint,
  classes: () => { const today = localDate(Date.now()); return snapshot.routines.filter(routine => routine.from <= today && (!routine.until || routine.until >= today)).map(routine => routine.title); },
});
/** 只在学业数据、账号或服务变了时重画方案那一页：别的刷新不会打断正在填的表单。没翻到那一页就先不画。 */
function renderAcademic() {
  if (['courses', '', undefined].includes(document.documentElement.dataset.current)) planPage.render();
  renderAbout();
}
document.addEventListener('sixu:route', event => { if (event.detail === 'courses') planPage.open(); });
document.addEventListener('click', event => planPage.onClick(event));
document.addEventListener('input', event => planPage.onInput(event));
document.addEventListener('keydown', event => planPage.onKeydown(event));
document.addEventListener('click', event => academicPanel.onClick(event));
document.addEventListener('submit', event => academicPanel.onSubmit(event));
document.addEventListener('input', event => academicPanel.onInput(event));
document.addEventListener('change', event => { void academicPanel.onChange(event); });
window.addEventListener('storage', event => { if (academicPanel.onStorage(event)) renderAcademic(); });
if (document.documentElement.dataset.current === 'courses') planPage.open();

// ---- 草堂笔记（第三阶段）：笔记正文不经过这里；只有用户确认过的那一行，从 tasks.save 进既有的个人任务入口 ------------
notebook = createNotebookPanel({
  host: $('notebookView'), tell, download: downloadText,
  scope: () => academicScope(authSession),
  signedIn: () => Boolean(authSession?.token),
  confirm: message => window.confirm(message),
  courses: () => academicPanel.courses(),
  slots: Object.entries(SLOT_NAMES),
  logOf: id => (xieyiState.logs || []).find(log => log.id === id),
  channel: typeof window.BroadcastChannel === 'function' ? new window.BroadcastChannel('sixu.notebook') : null, // 只说“有变化”，不带内容
  async copy(text) { try { await navigator.clipboard.writeText(text); return true; } catch { return false; } },
  tasks: {
    get: id => snapshot.tasks.find(task => task.id === id),
    when(task) { const start = toLocalInput(task.earliest_start_at); return isRoughPersonalBounds(task) || !start ? taskWhen(task) : `${taskWhen(task)} ${start.slice(11)}`; },
    /** 同一编号只会有一条：写之前先去掉同号的旧记录。写明钟点的按落笔的规则，落在日历。 */
    async save({ id, title, day, slot, start, end }) {
      if (storageLocked || externalConflict) return { ok: false, error: '日程清单现在存不了，请先按页面上方的提示处理。' };
      try {
        const clean = snapshot.tasks.some(task => task.id === id) ? removeItem(snapshot, id) : snapshot;
        const bounds = slot ? slotBounds(day, slot) : { earliest_start_at: `${day}T${start}:00+08:00`, deadline_at: `${day}T${end}:00+08:00` };
        const estimate = slot ? {} : { estimate_minutes: Math.round((Date.parse(bounds.deadline_at) - Date.parse(bounds.earliest_start_at)) / 60000) };
        const next = addTask(clean, { id, title, notes: [PERSONAL_NOTE], ...estimate, ...bounds });
        xieyiState = normalizeXieyiState(slot ? setTaskSlot(xieyiState, id, slot) : removeTaskSlot(xieyiState, id));
        writeXieyi(storage, xieyiState);
        return { ok: true, stored: await commit(next) };
      } catch (error) { return { ok: false, error: error.message }; }
    },
  },
});
/** 笔记住在锦囊页的固定节点里：备忘板重画，也碰不到正在写的字。 */
const notebookShown = () => notebookOn && document.documentElement.dataset.current === 'notes';
function syncNotebook() {
  const on = notebookShown();
  document.documentElement.classList.toggle('is-notebook', on);
  notebook.show(on);
}
function openNotebook(on = true) {
  notebookOn = on;
  window.SixuRouter?.go('notes');
  renderNotes();
  window.scrollTo({ top: 0 });
}
/** 锦囊页哪儿都能放笔记文件：放在随手记那一面，就翻到笔记再收。 */
const dropsNotes = event => !event.defaultPrevented && document.documentElement.dataset.current === 'notes' && [...(event.dataTransfer?.types || [])].includes('Files');
document.addEventListener('dragover', event => { if (dropsNotes(event)) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; } });
document.addEventListener('drop', event => { if (dropsNotes(event)) { event.preventDefault(); openNotebook(); void notebook.take(event.dataTransfer); } });
window.addEventListener('beforeunload', event => { if (notebook.unsaved()) { void notebook.flush(); event.preventDefault(); event.returnValue = ''; } });
window.addEventListener('pagehide', () => { void notebook.flush(); });
window.addEventListener('focus', () => notebook.refresh());
document.addEventListener('visibilitychange', () => { if (document.hidden) void notebook.flush(); });

// ---- 日历、锦囊、青云：三处各画各的 ------------------------------------------------------------------------
const boardHosts = () => ['calendarView', 'notesView', 'goalsView'].map($).filter(Boolean);
const onBoards = (type, handler, options) => boardHosts().forEach(host => host.addEventListener(type, handler, options));
/** 重画一处，但不打断正在输入的人：焦点、没写完的字和光标都留着。 */
function paint(host, html) {
  const field = host.contains(document.activeElement) && document.activeElement.matches('input, textarea, select') ? document.activeElement : null;
  const form = field?.form;
  const formKey = form && [...form.attributes].find(attr => attr.name.startsWith('data-'));
  const nth = field && (form && formKey ? [...host.querySelectorAll(`form[${formKey.name}="${window.CSS?.escape?.(formKey.value) ?? formKey.value}"]`)].indexOf(form) : -1);
  const slot = form && nth >= 0 ? [...form.elements].filter(el => el.name === field.name && el.name).indexOf(field) : -1;
  const keep = slot >= 0 && field.type !== 'hidden' ? { name: field.name, value: field.value, caret: [field.selectionStart, field.selectionEnd] } : null;
  host.innerHTML = html;
  if (!keep) return;
  const again = [...host.querySelectorAll(`form[${formKey.name}="${window.CSS?.escape?.(formKey.value) ?? formKey.value}"]`)][nth];
  const target = again && [...again.elements].filter(el => el.name === keep.name)[slot];
  if (!target) return;
  target.value = keep.value; target.focus({ preventScroll: true });
  try { if (keep.caret[0] !== null) target.setSelectionRange(...keep.caret); } catch { /* 日期、数字框没有光标 */ }
}
/** 计算服务还没答话时，先用本机清单把这一周画出来（没有留白和自动排的落笔段）。 */
function localWeek(startMs) {
  const seen = new Set(); const items = [];
  for (let index = 0; index < 7; index += 1) for (const item of dayItems({ snapshot, day: startMs + index * DAY })) {
    const key = `${item.type}:${item.id}:${item.start}`;
    if (!seen.has(key)) { seen.add(key); items.push({ ...item, key: item.type === 'routine' ? `${item.id}@${localDate(item.start)}` : item.id }); }
  }
  // 刚改过一笔、新结果还没回来：上一次算好的留白、自动排的落笔段和叠墨先照旧画着
  if (drawnWeeks.has(startMs)) {
    const pinned = new Set(items.filter(item => item.type === 'work').map(item => item.id));
    const live = new Map(snapshot.tasks.map(task => [task.id, task]));
    const old = calendarItems(drawnWeeks.get(startMs), startMs);
    const clash = new Set(old.filter(item => item.conflict).map(item => `${item.key || item.id}:${item.start}`));
    for (const item of items) if (clash.has(`${item.key}:${item.start}`)) item.conflict = true;
    for (const item of old) {
      const task = item.type === 'work' ? live.get(item.id) : null;
      if (item.type === 'free' || (task?.status === 'active' && task.estimate_minutes && !pinned.has(item.id) && itemTier(task, 'task') !== 'pending')) {
        const from = Math.max(item.start, Date.parse(task?.earliest_start_at) || 0); // 刚把开始往后挪过的，先画在新的时候
        items.push(from > item.start ? { ...item, start: from, end: from + item.end - item.start } : item);
      }
    }
  }
  return items;
}
/** 案头：还没定哪天的待办在前，锦囊里没着落的随手记在后。 */
function looseEntries() {
  const todos = memoTodos().slice().reverse().map(task => ({ ref: `task:${task.id}`, title: task.title || '未命名的事' }));
  const wishes = (xieyiState.wishes || []).filter(wish => wish.status === 'open' && wish.kind !== 'note').slice().reverse().map(wish => ({ ref: `wish:${wish.id}`, title: wish.title }));
  return [...todos, ...wishes];
}
/** 看过一眼的当日事：已经排进时间轴的不再重复列在顶上。 */
function alldayOf(startMs) {
  const week = weekDayItems(snapshot, xieyiState, startMs);
  const placed = new Set((calendarResult ? calendarItems(calendarResult, startMs) : localWeek(startMs)).filter(item => item.type === 'work').map(item => item.id));
  return day => alldayEntries(week, day).filter(entry => !placed.has(entry.id) || entry.done);
}
const dragRef = item => {
  if (item.type === 'appointment' || item.type === 'temporary') return `event:${item.id}`;
  if (item.type === 'work' && snapshot.tasks.some(task => task.id === item.id && (isPersonal(task) || ownDeadline(task)))) return `task:${item.id}`; // 有截止的只挪开始
  return '';
};
const monthShown = () => calMonth ?? monthStartOf(shownWeek() + 3 * DAY);

function renderCalendar() {
  const host = $('calendarView');
  const nowMs = Date.now();
  const startMs = shownWeek();
  const refMs = Date.parse(snapshot.reference_time);
  const futureRef = Number.isFinite(refMs) && refMs - nowMs > 5 * 60000 ? readable(snapshot.reference_time) : '';
  // The 重排卡 shows while a choice waits; after one is taken it stays only as long as it can be undone.
  if (replanState?.applied && !strategyUndo?.replan) replanState = null;
  const pending = replanState && !replanState.applied ? replanState.draft : null;
  const rhythm = currentRhythm(nowMs);
  const showBand = bandUsed(focusSettings, snapshot, pending, rhythm);
  const card = { ...replanState, timer: replanClock?.left || 0 };
  const waiting = Boolean(replanState?.preview && (replanState.preview.needs_decision || replanState.preview.status === 'infeasible'));
  const loose = looseEntries();
  const entriesOf = calView === 'month' ? null : alldayOf(startMs);
  const rhythmStrip = (rhythm.focusSummary || rhythm.lowSummary)
    ? `<div class="cal-rhythm-strip"><span>已记住作息：${[rhythm.focusSummary ? `专注 ${escapeHTML(rhythm.focusSummary)}` : '', rhythm.lowSummary ? `易倦 ${escapeHTML(rhythm.lowSummary)}` : ''].filter(Boolean).join(' · ')}</span></div>`
    : '';
  paint(host, calendarMarkup({
    result: calendarResult, local: calendarResult ? null : localWeek(startMs), start: startMs, now: nowMs, view: calView,
    loading: calendarLoading && !calendarResult, error: calendarError, stale: calendarStale, futureRef,
    undo: strategyUndo?.replan ? '' : strategyUndo?.label || '', note: strategyUndo?.note || '', changes: strategyUndo?.changes || [],
    focus: calendarFocus, plans: solveState, weighs, analyzed: calendarAnalyzed,
    desk: deskOpen && !calendarAnalyzed ? deskMarkup({ xieyi: xieyiState, start: calView === 'month' ? monthShown() + 10 * DAY : startMs, horizon: calView === 'month' ? 'month' : 'week', loose, openId: deskPick, today: Date.parse(`${localDate(nowMs)}T00:00:00+08:00`) }) : '',
    deskOpen, deskCount: loose.length,
    board: calView === 'quarter' ? quarterMarkup({ items: (calendarResult ? calendarItems(calendarResult, startMs) : localWeek(startMs)).filter(item => !(item.type === 'deadline' && lightDeadlineIds().has(item.id))), entriesOf, ledger: weeklyLedgerStats(xieyiState, null, startMs, lifePanel?.moves() || []).daily, start: startMs, now: nowMs, openId: alldayPick }) : '',
    month: calView === 'month' ? monthMarkup(monthModel({ snapshot, xieyi: xieyiState, month: monthShown(), now: nowMs })) : null,
    hiddenDeadlineIds: lightDeadlineIds(), headNote: dayWord, ridge: isPhoneViewport() ? options => ridgeMarkup({ ...options, weights: undefined }) : ridgeMarkup, dragRef,
    allday: calView === 'week' ? day => { const entries = entriesOf(day); const picked = alldayPick && entries.find(entry => entry.id === alldayPick); return alldayMarkup({ entries, day, openId: alldayPick, expanded: alldayFull.has(localDate(day)) }) + (picked ? alldayMenu(picked) : ''); } : null,
    band: showBand ? (dayStart, first, last) => bandMarkup(focusSettings, snapshot, dayStart, first, last, pending, rhythm) : null,
    ribbon: showBand ? (dayStart, first, last) => ribbonMarkup(focusSettings, snapshot, dayStart, first, last, pending, rhythm) : null,
    bandLegend: showBand ? bandLegend(focusSettings, snapshot, pending, rhythm) : '',
    banner: replanState ? replanMarkup(card, 'board') : '',
    sideTop: replanState ? replanMarkup(card, 'side') : '',
    sideToday: todayStateMarkup(focusSettings, snapshot, nowMs, pending, rhythm),
    alertLabel: waiting ? '1 个取舍' : '',
    rhythmStrip, calBg, calBgPhoto, calBgDepth, calBgMenu, mobileSpan, mobileDayOffset }));
  layPaper();
  datePicker?.sync();
  syncMobileBoardClass();
  if (calTurn) { host.querySelector('.cal-board')?.classList.add(calTurn); calTurn = ''; }
  host.querySelector('.cal-remind-slot')?.append(remindBar);
  fitCalendar();
  if (flipFrom && calendarResult && !calendarLoading) glideBlocks();
}
/** 锦囊：备忘板与笔记两处，随手记与没定日子的事都在这里。 */
function renderNotes() {
  const host = $('notesView');
  if (!host) return;
  if (notebook) syncNotebook();
  if (notebookShown()) {
    if (!host.querySelector('.nb-top')) host.innerHTML = `<header class="pg-head nb-top"><h2>笔记</h2><p>学下来的东西，记在这里。</p>${woyouTabs('notes')}</header>`;
    return;
  }
  const todos = memoTodos();
  paint(host, `<header class="pg-head"><h2>锦囊</h2><p>想到就投进来，回头再理。</p>${woyouTabs('board')}</header>` + woyouSceneMarkup({ state: xieyiState }) + woyouBoardMarkup({ state: xieyiState, now: Date.now(), open: woyouUi.open, todos }));
  lightWyBin();
}
/** 青云：立一志，起一峰（peaks.js）。这一页只说当下，不跟着日历翻到别的周。 */
var peaks; // var：首次渲染早于接线
function renderGoals() {
  if (!$('goalsView')) return;
  peaks ||= createPeaks({
    root: () => $('goalsView'), xieyi: () => xieyiState, commitXieyi, snapshot: () => snapshot, tell,
    place(title, day, minutes) {
      const next = addPersonalTask(snapshot, { title, day, slot: 'bu', estimate_minutes: minutes }); const { id } = next.tasks[next.tasks.length - 1];
      xieyiState = normalizeXieyiState(setTaskSlot(xieyiState, id, 'bu')); writeXieyi(storage, xieyiState); commit(next);
      return id;
    },
    setTask: (id, done) => commit(updateTask(snapshot, id, { status: done ? 'completed' : 'active' })),
    plan: goal => liangliMarkup({ goal, decomposition: siceState.decomposition, simulation: siceState.simulation, loading: siceState.loading }),
    clearPlan() { siceState.decomposition = null; siceState.simulation = null; siceState.loading = siceState.loading === 'plan' ? '' : siceState.loading; },
    decompose: decomposeGoal, adopt: adoptSteps,
  });
  peaks.render();
}
/** 替一条志向拆步，顺便核一核本周放不放得下；填了对照就两件事一起算。只是试算，不改日历。 */
async function decomposeGoal(goal, data) {
  const weeklyHours = Number(data.get('weekly_hours_hint')) || 4;
  const rivalTitle = String(data.get('compare_title') || '').trim(); const rivalHours = Number(data.get('compare_hours'));
  siceState.loading = 'plan'; siceState.decomposition = null; siceState.simulation = null;
  commitXieyi(editGoal(xieyiState, goal.id, { hours: weeklyHours }));
  const online = authSession?.token || serviceClient.online; const start = weekStart(Date.now());
  let dec = null; let sim = null;
  if (online) { try { dec = await request('/api/v3/agent/decompose-goal', { goal_title: goal.title, horizon: goal.horizon, weekly_hours_hint: weeklyHours, snapshot, now: planNow(), mode: 'rules' }, apiBase, 25000); } catch { dec = null; } }
  if (!dec) dec = localDecomposeGoal({ goalTitle: goal.title, horizon: goal.horizon, weeklyHours, result: calendarResult, start, now: Date.now() });
  if (rivalTitle && rivalHours > 0) {
    const scenarios = [{ id: 'sc-a', title: goal.title, weekly_hours: weeklyHours, preferred_slot: 'bu' }, { id: 'sc-b', title: rivalTitle, weekly_hours: rivalHours, preferred_slot: 'bu' }];
    if (online) { try { sim = await request('/api/v3/agent/simulate', { snapshot, now: planNow(), scenarios }, apiBase, 25000); } catch { sim = null; } }
    if (!sim) sim = localSimulateScenarios({ scenarios, result: calendarResult, start, now: Date.now() });
  }
  if (siceState.loading !== 'plan') return; // 算的时候已经换看别的志向了
  siceState.decomposition = dec; siceState.simulation = sim; siceState.loading = '';
  renderGoals();
}
/** 收下拆好的几步；toCalendar 时每一步同时记进那一周的日历，做完它，山就染上一截。 */
function adoptSteps(goal, toCalendar) {
  const dec = siceState.decomposition; if (!dec) return;
  const base = weekStart(Date.now()); const today = localDate(Date.now()); let next = snapshot; let state = xieyiState; const steps = [];
  const all = dec.milestones || []; const inWeek = week => all.filter(item => (Number(item.week_offset) || 0) === week);
  /** 同一周的几步匀开放：本周从今天起算，不会都堆在今天。 */
  const dayFor = item => { const week = Number(item.week_offset) || 0; const from = week ? 0 : Math.round((Date.parse(`${today}T00:00:00+08:00`) - base) / DAY); const mates = inWeek(week); return localDate(base + (week * 7 + from + Math.floor(((mates.indexOf(item) + (week ? 0.5 : 0)) * (7 - from)) / mates.length)) * DAY); };
  for (const [index, item] of all.entries()) {
    const minutes = Number(item.estimate_minutes) || 60; let taskId = null;
    if (toCalendar) {
      const slot = ['chen', 'wu', 'bu', 'mu'].includes(item.slot) ? item.slot : 'bu';
      next = addPersonalTask(next, { title: item.title, day: dayFor(item), slot, estimate_minutes: minutes });
      taskId = next.tasks[next.tasks.length - 1].id; state = setTaskSlot(state, taskId, slot);
    }
    steps.push({ id: `st-${Date.now().toString(36)}${index}`, title: stepTitle(item.title, goal.title), done: false, taskId, minutes });
  }
  siceState.decomposition = null; siceState.simulation = null;
  xieyiState = normalizeXieyiState(editGoal(state, goal.id, own => ({ steps: [...(own.steps || []), ...steps] }))); writeXieyi(storage, xieyiState);
  if (toCalendar) commit(next);
  commitXieyi(xieyiState);
  tell(toCalendar ? `${steps.length} 步都收下了，也排进了日历。` : `${steps.length} 步都收下了。`);
}
/** 清单或志向变了：三处一起重画（不在眼前的那两处等翻到时再画）。 */
function renderBoards() {
  renderCalendar();
  if (document.documentElement.dataset.current === 'notes') renderNotes();
  if (document.documentElement.dataset.current === 'goals') renderGoals();
}
/** Moved work blocks glide from where they were to where the chosen plan put them. */
function workRects() {
  const seen = {};
  const rects = {};
  for (const block of $('calendarView').querySelectorAll('.cal-block.cal-work')) {
    const id = block.dataset.calItem;
    seen[id] = (seen[id] || 0) + 1;
    rects[`${id}#${seen[id]}`] = block.getBoundingClientRect();
  }
  return rects;
}
function glideBlocks() {
  const before = flipFrom;
  flipFrom = null;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const seen = {};
  for (const block of $('calendarView').querySelectorAll('.cal-block.cal-work')) {
    const id = block.dataset.calItem;
    seen[id] = (seen[id] || 0) + 1;
    const old = before[`${id}#${seen[id]}`];
    if (!old) continue;
    const now = block.getBoundingClientRect();
    const dx = old.left - now.left;
    const dy = old.top - now.top;
    if (Math.abs(dx) < 2 && Math.abs(dy) < 2) continue;
    block.classList.add('is-gliding');
    block.animate?.([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 700, easing: 'cubic-bezier(.2,.7,.2,1)' })
      .finished.then(() => block.classList.remove('is-gliding'), () => {});
  }
}
/** Size the hour rows so as much of the day as possible fits the window (desktop and phone grid). */
function fitCalendar() {
  const week = $('calendarView').querySelector('.cal-week');
  if (!week || document.documentElement.dataset.current !== 'calendar') return;
  const phone = isPhoneViewport();
  const rows = Number(week.style.getPropertyValue('--rows')) || 14;
  const top = (week.querySelector('.cal-hours')?.getBoundingClientRect().top || 0) + window.scrollY;
  // Readable rows first: an hour is tall enough for a block's name and time; the page scrolls, the heads stay.
  const [least, most] = phone ? [44, 54] : [46, 64];
  week.style.setProperty('--row', `${Math.max(least, Math.min(most, Math.floor((window.innerHeight - top - 28) / rows)))}px`);
}
window.addEventListener('resize', fitCalendar);

// ---- Rendering ----------------------------------------------------------
function renderSources() {
  $('sourceCount').textContent = `${snapshot.sources.length} 份`;
  $('sourceList').innerHTML = snapshot.sources.length ? snapshot.sources.map((source, index) => `<details data-source-id="${escapeHTML(source.id)}"><summary>${index + 1}. ${escapeHTML(source.text.split('\n')[0].slice(0, 40))}${source.kind === 'synthetic' ? '（虚构示例）' : source.kind === 'timetable' ? '（课表）' : ''}</summary><pre>${escapeHTML(source.text)}</pre></details>`).join('') : '<p class="empty-note">导入后可随时回来核对。</p>';
}
function undefinedCount() {
  const tasks = snapshot.tasks.filter(task => task.status === 'active' && !inMemo(task) && task.deadline_at === null).length;
  const events = snapshot.events.filter(event => event.status === 'active' && (!event.start_at || !event.end_at)).length;
  return tasks + events;
}
function renderBadges() {
  renderRollFaces();
  const count = undefinedCount();
  const itemsCountEl = $('itemsCount');
  if (itemsCountEl) itemsCountEl.textContent = count ? String(count) : '';
  const summaryNote = $('itemsSummaryNote');
  if (summaryNote) {
    // 与诸事两卷同一口径：落笔 = 定了时间的（约定、突发、截止之事、填了用时的个人任务）；点墨 = 没填用时的个人待办 + 未成的目标。
    const live = snapshot.tasks.filter(t => t.status === 'active' && !inMemo(t) && !isPast(t));
    const todos = live.filter(t => isPersonal(t) && t.estimate_minutes === null).length;
    const luobi = live.length - todos + snapshot.events.filter(e => e.status === 'active' && !isPast(e)).length;
    const dianmo = todos + currentGoals().length;
    summaryNote.textContent = luobi + dianmo > 0 ? `落笔 ${luobi} 件 · 点墨 ${dianmo} 件` : '查看与管理导入事项';
  }
  const weekClashCount = calendarResult ? visibleConflicts(conflictsInWeek(calendarResult.conflicts, shownWeek()), lightDeadlineIds()).length : 0;
  $('conflictCount').textContent = weekClashCount ? String(weekClashCount) : '';
  const unreadInbox = liveInbox().filter(item => item.status === 'unread' && item.kind !== 'opportunity').length;
  const inboxBadge = $('agentInboxCount');
  if (inboxBadge) inboxBadge.textContent = unreadInbox ? String(unreadInbox) : '';
  const caught = siceState.inbox.filter(item => item.status === 'unread' && item.kind === 'opportunity').length;
  if ($('catchCount')) $('catchCount').textContent = caught ? String(caught) : '';
  renderCatch();
}
function evidenceMarkup(item) {
  const quotes = item.evidence.filter(entry => entry.origin === 'source_text' && entry.quote).map(entry => `<blockquote>${escapeHTML(entry.quote)}</blockquote>`);
  const edits = item.evidence.some(entry => entry.origin === 'user_input') ? '<p class="evidence-label">部分字段已由你修改。</p>' : '';
  const notes = item.notes.length ? `<ul>${item.notes.map(note => `<li>${escapeHTML(note)}</li>`).join('')}</ul>` : '';
  const extra = [item.location ? `地点：${escapeHTML(item.location)}` : '', item.materials?.length ? `材料：${escapeHTML(item.materials.join('、'))}` : ''].filter(Boolean).map(text => `<p class="evidence-label">${text}</p>`).join('');
  if (!quotes.length && !edits && !notes && !extra) return '';
  const handy = relatedTurnMarkup([item.title], xieyiState.wishes); // 卧游里相关的笔记，推到这件事手边
  return `<details class="item-more evidence"${handy ? ' data-has-handy' : ''}><summary>原文依据与提醒${handy ? ' · 锦囊里有相关笔记' : ''}</summary>${handy}${extra}${quotes.join('')}${edits}${notes}</details>`;
}
function taskState(task) {
  if (task.status !== 'active') return TASK_STATE[task.status];
  const computed = calendarResult?.tasks.find(entry => entry.id === task.id)?.state;
  if (isPersonal(task) && (computed === 'deadline_undefined' || (!computed && task.deadline_at === null))) return ['待书：哪天做未定', 'undefined'];
  if (computed) return TASK_STATE[computed] || ['', ''];
  if (task.deadline_at === null) return TASK_STATE.deadline_undefined;
  if (task.estimate_minutes === null) return TASK_STATE.estimate_undefined;
  return ['等待日历计算', ''];
}
function eventState(event) {
  if (event.status === 'cancelled') return ['不参加了', 'done'];
  if (!event.start_at) return ['待书：时间待定', 'undefined'];
  if (!event.end_at) return ['待书：结束未填', 'undefined'];
  if (calendarResult?.conflicts.some(conflict => conflict.items.some(item => item.id === event.id))) return ['叠墨：与他事相撞', 'conflict'];
  return [event.kind === 'appointment' ? '已落笔' : '已排上', 'ok'];
}
/** One plain line under the title: when, where, how long. The full fields sit in the folded editor. */
function itemMeta(item) {
  if (item.deadline_at !== undefined) {
    const when = isPersonal(item) && !hasPersonalClock(item) ? (personalDay(item) ? `${personalDay(item).slice(5).replace('-', '月')}日做` : '哪天做待书')
      : item.deadline_at ? `截止 ${readable(item.deadline_at)}` : '截止待书';
    return `${when} · ${item.estimate_minutes === null ? '用时选填' : `预计 ${minutesLabel(item.estimate_minutes)}`}`;
  }
  const when = item.start_at ? `${readable(item.start_at)}${item.end_at ? ` – ${readable(item.end_at).split(' ')[1]}` : ' 开始，结束待书'}` : '时间待书';
  return [when, item.location].filter(Boolean).join(' · ');
}
/** The editor opens when the user opened it, or when something is still missing (待书). */
function editorOpen(item) {
  if (openCards.has(item.id)) return true;
  if (item.status !== 'active') return false;
  return item.deadline_at !== undefined ? item.deadline_at === null && !(isPersonal(item) && personalDay(item))
    : !item.start_at || !item.end_at;
}
const stateBadge = ([text, kind]) => `<span class="item-state${kind ? ` is-${kind}` : ''}" data-item-state>${escapeHTML(text)}</span>`;
function taskMarkup(task) {
  const active = task.status === 'active';
  const learned = task.estimate_minutes === null && active ? suggestEstimate(estimateMemory, task.title) : null;
  const chips = (learned ? `<button type="button" class="chip is-learned" data-estimate="${learned.minutes}" aria-pressed="false" title="按你记录过的实际用时">${escapeHTML(learned.label)}</button>` : '')
    + ESTIMATE_PRESETS.map(preset => `<button type="button" class="chip" data-estimate="${preset.minutes}" aria-pressed="${task.estimate_minutes === preset.minutes}">${preset.label}</button>`).join('');
  const kind = isPersonal(task) ? ['work', '个人任务'] : ['deadline', '截止'];
  const tier = itemTier(task, 'task');
  const isRoughPersonal = isPersonal(task) && !hasPersonalClock(task);
  const slot = xieyiState.slots?.[task.id] || inferSlotFromText(task.title) || slotFromTimestamp(task.earliest_start_at || task.deadline_at) || 'bu';
  const slotLabel = tier === 'day' ? `定日 · ${SLOT_NAMES[slot] || '晡'}` : (isRoughPersonal && tier !== 'pending' ? `已排时序 · ${SLOT_NAMES[slot] || '晡'}` : TIER_LABEL[tier]);
  const slotField = isRoughPersonal && tier !== 'pending' ? `<label>时段<select data-field="xieyi_slot"><option value="chen"${slot === 'chen' ? ' selected' : ''}>晨 · 上午</option><option value="wu"${slot === 'wu' ? ' selected' : ''}>午 · 中午</option><option value="bu"${slot === 'bu' ? ' selected' : ''}>晡 · 下午</option><option value="mu"${slot === 'mu' ? ' selected' : ''}>暮 · 晚间</option></select></label>` : '';
  return `<article class="item-card is-${kind[0]}${active ? '' : ' is-inactive'}" data-item-id="${escapeHTML(task.id)}" data-kind="task" data-tier="${tier}" id="item-${escapeHTML(task.id)}">
    <div class="item-top"><i class="item-glyph" aria-hidden="true"></i><span class="item-kind">${kind[1]}</span><div class="item-heading"><input class="item-title" data-field="title" value="${escapeHTML(task.title)}" aria-label="工作名称" maxlength="200"><div class="item-meta-row"><span class="pool-tier-badge is-${tier}">${escapeHTML(slotLabel)}</span><p class="item-meta" data-item-meta>${escapeHTML(itemMeta(task))}</p></div></div>${stateBadge(taskState(task))}</div>
    <details class="item-edit"${editorOpen(task) ? ' open' : ''}><summary>修改${isPersonal(task) && !hasPersonalClock(task) ? '日期' : '截止'}、用时与拆分</summary>
    <div class="field-grid">
      ${isPersonal(task) && !hasPersonalClock(task) ? `<label>哪天做<input type="date" data-field="personal_day" value="${personalDay(task)}"></label>` : `<label>截止<input type="datetime-local" data-field="deadline_at" value="${toLocalInput(task.deadline_at)}"></label>`}
      ${slotField}
      <label>预计用时（分钟）<input type="number" inputmode="numeric" min="1" max="20160" data-field="estimate_minutes" value="${task.estimate_minutes ?? ''}" placeholder="未填"></label>
      <div class="field-wide chips" role="group" aria-label="预计用时快捷选择">${chips}</div>
      <label>能否拆开做<select data-field="splittable"><option value="true"${task.splittable ? ' selected' : ''}>可以分几次做</option><option value="false"${task.splittable ? '' : ' selected'}>需要一次做完</option></select></label>
      <label>优先级 <span class="optional">可选，0–100</span><input type="number" inputmode="numeric" min="0" max="100" data-field="priority" value="${task.priority ?? ''}" placeholder="未填按50"></label>
      <div class="field-wide chips mark-chips" role="group" aria-label="这件事适合什么时候做（选填，计划被打断时用来重排）"><span class="chips-label">这件事<span class="optional">选填</span></span><button type="button" class="chip" data-mark="focus" aria-pressed="${focusSettings.marks[task.id] === 'focus'}">需要专注</button><button type="button" class="chip" data-mark="fragment" aria-pressed="${focusSettings.marks[task.id] === 'fragment'}">适合碎片时间</button></div>
    </div></details>
    ${evidenceMarkup(task)}
    ${active ? `<details class="item-edit task-starter"><summary>五分钟起步</summary>
      <form data-task-starter>
        <label>材料摘录 <span class="optional">选填</span><textarea name="material" rows="3" maxlength="6000" placeholder="粘贴作业要求、论文摘要或讨论记录"></textarea></label>
        <p class="field-help">材料仅随这次请求发给计算服务。</p>
        <button type="submit">生成起步卡</button>
        <p class="field-help" data-starter-feedback role="status"></p>
        <div data-starter-result hidden></div>
      </form>
    </details>` : ''}
    <div class="item-actions"><button type="button" data-action="complete">${task.status === 'completed' ? '恢复' : '完成了'}</button><button type="button" data-action="cancel">${task.status === 'cancelled' ? '恢复' : '不做了'}</button><button type="button" class="danger-text" data-action="delete">删除</button></div>
    <p class="field-error" data-item-error role="status"></p>
  </article>`;
}
function eventMarkup(event) {
  const appointment = event.kind === 'appointment';
  const tier = itemTier(event, 'event');
  return `<article class="item-card is-${appointment ? 'appointment' : 'temporary'}${event.status === 'active' ? '' : ' is-inactive'}" data-item-id="${escapeHTML(event.id)}" data-kind="event" data-tier="${tier}" id="item-${escapeHTML(event.id)}">
    <div class="item-top"><i class="item-glyph" aria-hidden="true"></i><span class="item-kind">${appointment ? '约定' : '突发'}</span><div class="item-heading"><input class="item-title" data-field="title" value="${escapeHTML(event.title)}" aria-label="${appointment ? '约定' : '突发'}名称" maxlength="200"><div class="item-meta-row"><span class="pool-tier-badge is-${tier}">${TIER_LABEL[tier]}</span><p class="item-meta" data-item-meta>${escapeHTML(itemMeta(event))}</p></div></div>${stateBadge(eventState(event))}</div>
    <details class="item-edit"${editorOpen(event) ? ' open' : ''}><summary>修改时间、地点与类别</summary>
    <div class="field-grid">
      <label class="field-wide">这件事是<select data-field="kind"><option value="temporary"${appointment ? '' : ' selected'}>突发：外部安排的一次性事项（讲座、考试等）</option><option value="appointment"${appointment ? ' selected' : ''}>约定：自己约好的事，属于落笔（如和朋友出去）</option></select></label>
      <label>开始<input type="datetime-local" data-field="start_at" value="${toLocalInput(event.start_at)}"></label>
      <label>结束<input type="datetime-local" data-field="end_at" value="${toLocalInput(event.end_at)}"></label>
      <label class="field-wide">地点 <span class="optional">可选</span><input data-field="location" value="${escapeHTML(event.location ?? '')}" maxlength="500"></label>
    </div></details>
    ${evidenceMarkup(event)}
    <div class="item-actions"><button type="button" data-action="cancel">${event.status === 'cancelled' ? '恢复' : '不参加了'}</button><button type="button" class="danger-text" data-action="delete">删除</button></div>
    <p class="field-error" data-item-error role="status"></p>
  </article>`;
}
// 点墨（.116）：不定时的待办（没填预计用时的个人事项，在日历每天顶上）与目标（青云）。只读列表，编辑回到各自的页面。
// 诸事的口径（.135）：落笔 = 定时之事（约定、个人任务、截止之事、突发）；点墨 = 定天之事（定了哪天、没定几点的待办）与当期的志向。
// 锦囊里的一切（还没定哪天的待办、导入时没给时间的事、随手记）都不进诸事——它们在锦囊里，定了日子才出来。
/** 旧墨：做完的、不做的、过了日子的，不再占着落笔和点墨。个人的事按天算，今天上午的到晚上还算今天的。
 * 正在这一页上动着的那件先不挪：日期改到一半、刚勾掉还想撤回时，卡片不该从手底下跑掉。收起这一卷或离开这一页再归位。 */
const isPast = item => held.get(item.id) ?? isOver(item);
function isOver(item, now = Date.now()) {
  if (item.status !== 'active') return true;
  if (item.deadline_at === undefined) return Date.parse(item.end_at || '') < now;
  const due = Date.parse(item.deadline_at || '');
  return isPersonal(item) && Number.isFinite(due) ? localDate(due) < localDate(now) : due < now;
}
function hold(item) { if (!held.has(item.id)) held.set(item.id, isPast(item)); }
function settleHeld() { if (!held.size) return; held.clear(); renderItems(); renderBadges(); }
function inMemo(task) { return itemTier(task, 'task') === 'pending'; }
function dayTodos() { return snapshot.tasks.filter(task => task.status === 'active' && !isPast(task) && isPersonal(task) && task.estimate_minutes === null && !inMemo(task)); }
/** 当期的志向：本周的周志、本月的月志、本学期的学期志，与青云卷上看到的一致（往期的不再出现）。 */
function currentGoals(now = Date.now()) { return (xieyiState.goals || []).filter(goal => !goal.done && goal.periodKey === periodKeyFor(goal.horizon, now)); }
function renderDianmo() {
  if (!$('todoList')) return;
  const todos = dayTodos().sort((a, b) => personalDay(a).localeCompare(personalDay(b)));
  const goals = currentGoals();
  const HORIZON = { week: '周志', month: '月志', term: '学期志' };
  $('todoCount').textContent = String(todos.length);
  $('goalCount').textContent = String(goals.length);
  $('todoList').innerHTML = todos.length
    ? todos.slice(0, 30).map(task => { const [, m, d] = personalDay(task).split('-').map(Number); return `<li><span>${escapeHTML(task.title || '未命名的事')}</span><em>${m}月${d}日 · ${escapeHTML(SLOT_NAMES[xieyiState.slots?.[task.id]] || '未定时段')}${task.id.startsWith('t-acad-') ? ` <button type="button" class="text-button" data-ac-trace="${escapeHTML(task.id)}">学业来源</button>` : ''}</em></li>`; }).join('')
    : '<li class="empty-note">没有定了哪天的待办。还没定哪天的在锦囊，定了日子才会出现在这里。</li>';
  $('goalList').innerHTML = goals.length
    ? goals.slice(0, 30).map(goal => `<li><span>${escapeHTML(goal.title)}</span><em>${HORIZON[goal.horizon] || '目标'}</em></li>`).join('')
    : '<li class="empty-note">还没有志向。去青云立一个，那里就起一座峰。</li>';
}
document.addEventListener('click', event => {
  const link = event.target.closest('[data-goto-scroll]');
  if (link) { event.preventDefault(); openBoard(link.dataset.gotoScroll); return; }
  // 今日页的「这七天」：点哪天，日历就翻到哪天所在的那一周
  const strip = event.target.closest('[data-ws-day]');
  if (strip && !event.metaKey && !event.ctrlKey) { event.preventDefault(); openBoard('timed', { week: Date.parse(`${strip.dataset.wsDay}T00:00:00+08:00`) }); }
});

function renderItems() {
  const current = snapshot.events.filter(event => !isPast(event));
  const points = current.filter(event => event.kind !== 'appointment');
  const appointments = current.filter(event => event.kind === 'appointment');
  $('eventList').innerHTML = points.length ? points.map(eventMarkup).join('') : '<p class="empty-note">还没有突发事项。导入通知或手动添加。</p>';
  $('appointmentList').innerHTML = appointments.length ? appointments.map(eventMarkup).join('') : '<p class="empty-note">还没有约定。和别人约好的事可以加在这里。</p>';
  renderDianmo();
  // 落笔只收定了时间的个人任务（填了预计用时）；没填用时的是点墨里的待办，在点墨卷与日历的当日栏里。
  const personal = snapshot.tasks.filter(task => isPersonal(task) && task.estimate_minutes !== null && !inMemo(task) && !isPast(task));
  // 先到的排前，没填截止的随后：按添加先后排，新来的作业会压在一串旧事下面。
  const dueRank = task => Date.parse(task.deadline_at || '') || Number.MAX_SAFE_INTEGER;
  const deadlines = snapshot.tasks.filter(task => !isPersonal(task) && !inMemo(task) && !isPast(task)).sort((a, b) => dueRank(a) - dueRank(b));
  $('personalList').innerHTML = personal.length ? personal.map(taskMarkup).join('') : '<p class="empty-note">还没有定了时间的个人任务。点“添加个人任务”，或在日历的当日事里给一件事补上预计用时。</p>';
  $('taskList').innerHTML = deadlines.length ? deadlines.map(taskMarkup).join('') : '<p class="empty-note">还没有截止之事。导入通知或手动添加。</p>';
  for (const [id, list] of [['eventCount', points], ['appointmentCount', appointments], ['personalCount', personal], ['deadlineCount', deadlines]]) $(id).textContent = String(list.length);
  const sizes = { appointment: appointments.length, personal: personal.length, deadline: deadlines.length, temporary: points.length };
  for (const [key, size] of Object.entries(sizes)) document.querySelector(`[data-group-count="${key}"]`)?.replaceChildren(document.createTextNode(String(size)));
  spreadWorkGroup(workGroup || ['deadline', 'personal', 'appointment', 'temporary'].find(key => sizes[key]) || 'deadline');
  renderPast();
}
/** 旧墨里的四堆，都是近的在前。 */
function pastPiles() {
  const when = item => Date.parse(item.deadline_at || item.end_at || item.start_at || '') || 0;
  const olds = [...snapshot.tasks.filter(task => !inMemo(task)), ...snapshot.events].filter(item => isPast(item)).sort((a, b) => when(b) - when(a));
  const isEvent = item => item.deadline_at === undefined;
  return { missed: olds.filter(item => item.status === 'active' && !isEvent(item)), done: olds.filter(item => item.status === 'completed'), over: olds.filter(item => item.status === 'active' && isEvent(item)), dropped: olds.filter(item => item.status === 'cancelled') };
}
let pastShown = '';
const pastSign = piles => Object.values(piles).map(list => list.map(item => item.id).join()).join('|');
function renderPast() {
  const piles = pastPiles(); pastShown = pastSign(piles);
  for (const [key, list] of Object.entries(piles)) {
    $(`${key}Count`).textContent = String(list.length);
    $(`${key}List`).innerHTML = list.map(item => (item.deadline_at === undefined ? eventMarkup(item) : taskMarkup(item))).join('');
    const fold = $(`${key}List`).closest('details'); if (fold) fold.hidden = !list.length;
  }
  if (!piles.missed.length) $('missedList').innerHTML = '<p class="empty-note">没有落下的，都勾掉了。</p>';
  $('missedAllDone').hidden = piles.missed.length < 2;
}
/** Spread one 落笔 group open when strips exist; inside flat 诸事 pool all groups stay legible. */
function spreadWorkGroup(key) {
  $('taskSection').dataset.active = key;
  for (const group of $('taskSection').querySelectorAll('[data-group]')) {
    const open = group.dataset.group === key;
    group.classList.toggle('is-spread', open);
    group.querySelector('.group-expand')?.setAttribute('aria-expanded', String(open));
  }
}
function renderItemStates() {
  for (const card of document.querySelectorAll('[data-item-id]')) {
    const id = card.dataset.itemId;
    const item = card.dataset.kind === 'task' ? snapshot.tasks.find(entry => entry.id === id) : snapshot.events.find(entry => entry.id === id);
    if (!item) continue;
    card.querySelector('[data-item-state]').outerHTML = stateBadge(card.dataset.kind === 'task' ? taskState(item) : eventState(item));
    const meta = card.querySelector('[data-item-meta]');
    if (meta) meta.textContent = itemMeta(item);
    for (const chip of card.querySelectorAll('[data-estimate]')) chip.setAttribute('aria-pressed', String(item.estimate_minutes === Number(chip.dataset.estimate)));
  }
}
function renderDayGrid() {
  const windows = snapshot.daily_window || DEFAULT_WINDOW;
  $('dayGrid').innerHTML = WEEKDAY_NAMES.map((name, index) => {
    const window = windows[index];
    const on = snapshot.daily_window ? Boolean(window) : true;
    const value = window || DEFAULT_WINDOW[index];
    return `<div class="day-row"><label class="check-row"><input type="checkbox" data-day-on="${index}"${on ? ' checked' : ''}>${name}</label><label class="sr-only" for="day-start-${index}">${name}开始</label><input type="time" id="day-start-${index}" data-day-start="${index}" value="${value.start}"><span aria-hidden="true">至</span><label class="sr-only" for="day-end-${index}">${name}结束</label><input type="time" id="day-end-${index}" data-day-end="${index}" value="${value.end === '24:00' ? '23:59' : value.end}"></div>`;
  }).join('') + `<p class="field-help" id="windowState">${snapshot.daily_window ? '已保存。改动后再点保存。' : '还没有保存，留白暂为“待书”。下面是常用作息，确认后点保存。'}</p>`;
}
const weekdayText = days => days.map(day => WEEKDAY_NAMES[day - 1].slice(1)).join('、');
const dateText = value => { const [, month, day] = value.split('-').map(Number); return `${month}月${day}日`; };
function renderRoutines() {
  $('routineList').innerHTML = snapshot.routines.length ? `<ul class="plain-list">${snapshot.routines.map(routine => `<li id="routine-${escapeHTML(routine.id)}"><div><strong>${escapeHTML(routine.title)}</strong><span>每周${weekdayText(routine.weekdays)} ${routine.start}–${routine.end}${routine.week_interval === 2 ? '（隔周）' : ''} · ${dateText(routine.from)}起${routine.until ? `至${dateText(routine.until)}` : ''}${routine.location ? ` · ${escapeHTML(routine.location)}` : ''}</span></div><button type="button" class="danger-text" data-remove="${escapeHTML(routine.id)}">删除</button></li>`).join('')}</ul>` : '<p class="empty-note">还没有底色。底色可以不铺，叠墨照样能查；铺上课表后，留白和落笔会更准。</p>';
  $('routineWeekdays').innerHTML = WEEKDAY_NAMES.map((name, index) => `<label class="check-row"><input type="checkbox" value="${index + 1}">${name}</label>`).join('');
}
function renderAdjustments() {
  $('adjustmentList').innerHTML = snapshot.free_adjustments.length ? `<ul class="plain-list">${snapshot.free_adjustments.map(item => `<li><div><strong>${item.kind === 'add' ? '增加' : '扣除'}${item.note ? ` · ${escapeHTML(item.note)}` : ''}</strong><span>${readable(item.start_at)} 至 ${readable(item.end_at)}</span></div><button type="button" class="danger-text" data-remove="${escapeHTML(item.id)}">删除</button></li>`).join('')}</ul>` : '<p class="empty-note">没有调整。</p>';
}
function renderTime() {
  renderDayGrid();
  renderRoutines();
  renderAdjustments();
  $('referenceTime').value = toLocalInput(snapshot.reference_time);
}
function renderAll() { renderSources(); renderItems(); renderTime(); renderFocusSetup();
renderInkRhythmBar(); renderInkRail(); renderBoards(); renderBadges(); renderHeaderAccount(); renderSicePage(); lifePanel?.render(); }

// ---- Import -------------------------------------------------------------
let parseTimer = null;
function showParseProgress(mode) {
  mood('think');
  const started = Date.now();
  $('parseProgress').hidden = false;
  $('inkwell').classList.add('is-grinding');
  $('parseStep').textContent = mode === 'model' ? '正在连接服务，随后由模型阅读原文' : '正在按规则读取原文';
  $('parseHint').textContent = mode === 'model' ? '模型提取通常需要几秒到一分钟。' : '';
  $('parseElapsed').textContent = '';
  window.clearInterval(parseTimer);
  parseTimer = window.setInterval(() => { $('parseElapsed').textContent = `已用 ${Math.round((Date.now() - started) / 1000)} 秒。`; }, 1000);
}
function hideParseProgress() { window.clearInterval(parseTimer); parseTimer = null; $('parseProgress').hidden = true; $('inkwell').classList.remove('is-grinding'); if (document.documentElement.dataset.ym === 'think') mood('idle'); }
const durationText = (start, end) => minutesLabel(Math.round((Date.parse(end) - Date.parse(start)) / 60000));
/** Rows and the one-line tally of an import, read from the current list so estimates set here show at once. */
function importResult(imported) {
  const current = item => (item.deadline_at !== undefined ? snapshot.tasks : snapshot.events).find(entry => entry.id === item.id) || item;
  const events = imported.events.map(current);
  const tasks = imported.tasks.map(current);
  const pending = tasks.filter(task => task.estimate_minutes === null && task.status === 'active').length;
  const noDeadline = tasks.filter(task => task.deadline_at === null && !isPersonal(task)).length;
  const noDay = tasks.filter(task => task.deadline_at === null && isPersonal(task)).length;
  const openEvents = events.filter(event => !event.start_at || !event.end_at).length;
  const points = events.filter(event => event.kind !== 'appointment').length;
  const appointments = events.length - points;
  const personal = tasks.filter(isPersonal).length;
  const deadlines = tasks.length - personal;
  const parts = [];
  if (points) parts.push(`${points} 件突发`);
  if (appointments) parts.push(`${appointments} 件约定`);
  if (personal) parts.push(`${personal} 件个人任务`);
  if (deadlines) parts.push(`${deadlines} 件截止之事`);
  const missing = [noDeadline && `${noDeadline} 件的截止`, noDay && `${noDay} 件个人任务的日期`, openEvents && `${openEvents} 件事的结束时间`].filter(Boolean);
  const eventRow = event => {
    const kind = event.kind === 'appointment' ? ['appointment', '约定'] : ['temporary', '突发'];
    const span = event.start_at ? `${readable(event.start_at)}${event.end_at ? ` – ${readable(event.end_at).split(' ')[1]}` : ' 开始'}` : '时间待书';
    const meta = [event.start_at && event.end_at ? `占用 ${durationText(event.start_at, event.end_at)}` : '结束时间待书', event.location].filter(Boolean).map(escapeHTML).join(' · ');
    return `<li class="turn-item is-${kind[0]}"><i class="turn-glyph" aria-hidden="true"></i><span class="turn-kind">${kind[1]}</span><strong>${escapeHTML(event.title)}</strong><span class="turn-when"><b>${span}</b><small>${meta}</small></span></li>`;
  };
  const taskRow = task => {
    const kind = isPersonal(task) ? ['work', '个人任务'] : ['deadline', '截止'];
    const when = isPersonal(task) && !hasPersonalClock(task) && task.earliest_start_at ? `${readable(task.earliest_start_at).split(' ')[0]} 做` : task.deadline_at ? `${readable(task.deadline_at)} 前` : '时间待书';
    const estimate = task.estimate_minutes === null
      ? `<span class="turn-estimate" role="group" aria-label="「${escapeHTML(task.title)}」的预计用时"><span>预计用时（选填）</span>${ESTIMATE_PRESETS.slice(0, 4).map(preset => `<button type="button" class="chip" data-turn-estimate="${escapeHTML(task.id)}:${preset.minutes}">${preset.label}</button>`).join('')}</span>`
      : `<span class="turn-estimate is-set">预计 ${minutesLabel(task.estimate_minutes)}<small>日历会在截止前的留白里排入</small></span>`;
    return `<li class="turn-item is-${kind[0]}"><i class="turn-glyph" aria-hidden="true"></i><span class="turn-kind">${kind[1]}</span><strong>${escapeHTML(task.title)}</strong><span class="turn-when"><b>${when}</b><small>${task.deadline_at ? '截止前找留白去做' : '先记下，日期可在诸事补'}</small></span>${estimate}</li>`;
  };
  const group = (key, title, hint, rows) => rows ? `<section class="turn-group is-${key}"><h4>${title}<small>${hint}</small></h4><ul class="turn-items">${rows}</ul></section>` : '';
  const handy = relatedTurnMarkup([...events, ...tasks].map(item => item.title), xieyiState.wishes);
  return `<div class="turn-result" data-turn-result>${handy}${group('fixed', '要到场', '占用一段固定时间', events.map(eventRow).join(''))}${group('due', '要完成', '有截止，需要留出做事的时间', tasks.map(taskRow).join(''))}<p class="turn-tally"><strong>已加入 ${parts.join('、') || '0 项'}。</strong>${missing.length ? `${missing.join('、')}还是待书，可以随时补；没补之前它们不会挡住其他事项。` : '时间信息都已写清楚。'}${pending ? ' 预计用时可以不填，只标截止；填了用时，日历会在截止前为它找留白。' : ''}</p></div>`;
}
function importSummary(imported) {
  lastImport = imported;
  const warnings = (imported.warnings || []).map(note => `<li>${escapeHTML(note)}</li>`).join('');
  return `${importResult(imported)}
    ${warnings ? `<ul>${warnings}</ul>` : ''}<p class="inline-links"><a href="#/items">去诸事补充</a><a href="#/calendar">看日历</a></p>`;
}
// 抽屉里还压着没发出去的字，这时从别处送来一句：先发那一句，压着的字发完再放回来。
let heldDraft = '';
function showTurn(text, html, { quiet = false } = {}) {
  if (!quiet) inkPanel.knock();
  archiveTurn();
  pushUserTurn(text);
  $('importSummary').dataset.turn = '1';
  $('importSummary').innerHTML = html;
  $('importSummary').hidden = false;
  $('noticeText').value = heldDraft;
  heldDraft = '';
  $('noticeText').style.height = '';
  $('noticeDate').value = '';
  clearOcrPreview();
  // Like a chat: the composer stays put at the bottom, and the thread scrolls so this turn starts at the top.
  const turn = $('importSummary').previousElementSibling;
  (window.requestAnimationFrame || window.setTimeout)(() => turn?.scrollIntoView?.({ block: 'start', behavior: scrollBehavior() }));
}
function replyMarkup(reply) {
  const links = { calendar: '<a href="#/calendar" data-agenda-calendar>看日历</a>',
    setup: '<a href="#/time">去起居设置</a>', tasks: '<a href="#/items">去落笔查看</a>' };
  return `<p>${escapeHTML(reply.text)}</p>${reply.extraHtml || ''}${links[reply.action] ? `<p class="inline-links">${links[reply.action]}</p>` : ''}`;
}
let agendaWeek = null;
$('importSummary').addEventListener('click', event => {
  if (event.target.closest('[data-diff-apply]')) { applyDiff(); return; }
  if (event.target.closest('[data-diff-import]') && pendingDiff) {
    skipDiffFor = pendingDiff.text;
    $('noticeText').value = pendingDiff.text;
    $('noticeDate').value = pendingDiff.referenceDate || '';
    pendingDiff = null;
    $('noticeForm').requestSubmit ? $('noticeForm').requestSubmit() : $('noticeForm').dispatchEvent(new Event('submit', { cancelable: true }));
    return;
  }
  const chip = event.target.closest('[data-turn-estimate]');
  if (chip) {
    const [id, minutes] = chip.dataset.turnEstimate.split(':');
    if (!snapshot.tasks.some(task => task.id === id)) return tell('这件事已经不在清单里了。', 'warning');
    commit(updateTask(snapshot, id, { estimate_minutes: Number(minutes) }));
    const box = $('importSummary').querySelector('[data-turn-result]');
    if (box && lastImport) box.outerHTML = importResult(lastImport);
    else {
      const wrap = chip.closest('.turn-estimate');
      if (wrap) { wrap.classList.add('is-set'); wrap.innerHTML = `预计 ${minutesLabel(Number(minutes))}<small>日历会在截止前的留白里排入</small>`; }
    }
    tell(`已记下预计用时 ${minutesLabel(Number(minutes))}，日历会在截止前的留白里排入。`);
    return;
  }
  if (!event.target.closest('[data-agenda-calendar]')) return;
  if (agendaWeek !== null && agendaWeek !== shownWeek()) {
    calendarWeek = agendaWeek;
    calendarResult = null;
    scheduleCalendar();
  }
});
// 转发的通知缺参照日：两个快捷入口，不露字段名。
function referenceAskMarkup(text) {
  return `<div class="ink-ask" data-ink-text="${escapeHTML(text)}"><p>这条通知里有「明天」「下周」这类说法，要按哪一天算？</p><div class="inline-actions"><button type="button" class="primary-button" data-ref-today>按今天算</button><button type="button" data-ref-pick>选择通知日期</button></div></div>`;
}
// 没认出来的句子原样留着，点「补写」放回输入框，不静默丢掉。
function unrecognizedMarkup(list = []) {
  if (!list.length) return '';
  return `<div class="ink-unrecognized"><p>这${list.length > 1 ? '几' : ''}句还没认出事项，原话保留在这里：</p><ul>${list.map(part => `<li><q>${escapeHTML(part)}</q><button type="button" class="text-button" data-ink-retry="${escapeHTML(part)}">补写</button></li>`).join('')}</ul></div>`;
}
$('importSummary').addEventListener('click', event => {
  const ask = event.target.closest('.ink-ask');
  const retry = event.target.closest('[data-ink-retry]');
  if (retry) {
    $('noticeText').value = retry.dataset.inkRetry;
    $('noticeText').focus();
    return;
  }
  if (!ask) return;
  $('noticeText').value = ask.dataset.inkText;
  if (event.target.closest('[data-ref-today]')) {
    $('noticeDate').value = beijingToday();
    ask.querySelector('.inline-actions')?.remove();
    $('noticeForm').requestSubmit ? $('noticeForm').requestSubmit() : $('noticeForm').dispatchEvent(new Event('submit', { cancelable: true }));
  } else if (event.target.closest('[data-ref-pick]')) {
    const more = document.querySelector('.tool-more');
    if (more) more.open = true;
    $('noticeDate').focus();
    $('noticeDate').showPicker?.();
  }
});
let lifeTurn = null;
const lifeTurnMarkup = caught => `<div class="life-turn" data-life-turn="${caught.turn}"><p>记下了 ${caught.entries.length} 条日常。</p><ul>${caught.entries.map(entry => `<li>${escapeHTML(entryText(entry))}</li>`).join('')}</ul><p class="inline-links"><button type="button" class="text-button" data-life-undo>撤回</button><a href="#/today">看今日</a><a href="#/council">看六司</a></p></div>`;
$('importSummary').addEventListener('click', event => {
  if (!event.target.closest('[data-life-undo]') || !lifeTurn) return;
  lifeTurn.undo(); lifeTurn = null;
});
/** 一句话里已经发生的部分记进六司。soft：「有点累」既是一条精神记录，也是要重排的信号，记下之后还得接着重排。 */
function catchLife(text) {
  const caught = lifePanel.capture(text);
  const undo = caught.undo;
  caught.undo = () => {
    if (caught.gone) return;
    caught.gone = true; // 今日和研墨两处都写着这一条，撤一处，两处都算撤了
    undo();
    for (const node of document.querySelectorAll(`[data-life-turn="${caught.turn}"]`)) node.innerHTML = '<p>已经撤回，没有留下记录。</p>';
  };
  const soft = Boolean(caught.entries.length && caught.entries.every(entry => ['energy', 'mood'].includes(entry.kind)) && parseStateSentence(text, Date.now()));
  return { caught, soft };
}
let lifeSeen = '';
/** 别的页面把一句话交给研墨：唤出抽屉、放进砚池；send 时直接发出去。 */
function openInk(text, send = true) {
  inkPanel.open();
  const box = $('noticeText');
  if (!send || $('parseNotice').disabled) { if (box.value.trim() !== text) appendNotice(text); return; }
  if (box.value.trim() && box.value.trim() !== text) heldDraft = box.value;
  box.value = text;
  $('noticeForm').requestSubmit?.();
}
/** 今日的落笔框。纯日常就地记下、不打扰；要安排的、要问的，才把研墨请出来接着说。两处是同一段对话。 */
function sayFromToday(text) {
  if (isAsking(text)) { openInk(text); return { entries: [], rest: text, newcomers: [], undo: () => {} }; }
  const { caught, soft } = catchLife(text);
  if (caught.entries.length) { lifeTurn = caught; const draft = $('noticeText').value; showTurn(text, lifeTurnMarkup(caught), { quiet: true }); $('noticeText').value = draft; }
  const rest = soft ? text : caught.entries.length ? caught.rest : text;
  if (rest) { if (soft) lifeSeen = text; openInk(rest); }
  return caught;
}
const stewardReady = base => ensureHealth(base).then(service => service.capabilities.includes('agenda_chat_steward_v1') && Boolean(service.timetable_model?.configured), () => false);
/** 问研墨：它带着项目说明书和案头（所在页、日程的标题时间、目标标题）作答。卡片里的数字由这里用本机数据填。没开模型时返回 null，照旧走规则。 */
async function askSteward(text, base, stillCurrent, { must = false } = {}) {
  const service = await ensureHealth(base);
  const steward = service.capabilities.includes('agenda_chat_steward_v1');
  if (!service.capabilities.includes('agenda_chat_v1') || !service.timetable_model?.configured || (!steward && !must)) {
    if (must) throw new Error('当前服务尚未开启模型聊天。');
    return null;
  }
  if ([...text].length > 2000) { if (must) throw new Error('聊天消息每次最多 2000 字。'); return null; }
  $('parseStep').textContent = '研墨在想';
  const messages = [...chatHistory.slice(-8), { role: 'user', text }];
  const tools = service.capabilities.includes('agenda_chat_tools_v1');
  const r = currentRhythm();
  const chatProfile = {
    ...userProfile,
    rhythm_summary: [
      r.wakeSleepText ? `起居留白 ${r.wakeSleepText}` : '',
      r.focusSummary ? `专注 ${r.focusSummary}` : '',
      r.lowSummary ? `易倦 ${r.lowSummary}` : '',
    ].filter(Boolean).join('；'),
  };
  const desk = steward ? { desk: deskOf({ route: document.documentElement.dataset.current, goals: xieyiState.goals, now: Date.now(), signedIn: authSession?.token, timetable: snapshot.routines.length, routineWindow: snapshot.daily_window, degreePlan: academicPanel.overview().plan, lifeRecords: lifePanel?.size(), notes: (xieyiState.wishes || []).length }) } : {};
  const result = await modelRequest('/api/v3/chat', { mode: 'model', messages, profile: chatProfile, ...(tools ? { snapshot, now: planNow(), ...desk } : {}) }, base, 90000);
  if (!stillCurrent()) return null;
  chatHistory.splice(0, chatHistory.length, ...messages.slice(-7), { role: 'assistant', text: result.reply });
  const data = result.show?.length ? stewardData() : null;
  const extras = [
    result.capacity ? planCardMarkup(result.capacity, keepPlan(result.capacity)) : '',
    result.proposal ? proposalCardMarkup(result.proposal, keepProposal(result.proposal)) : '',
    ...(result.show || []).map(name => cardMarkup(name, data, result.open)),
    result.do ? errandMarkup(result.do, keepErrand(result.do)) : '',
    result.open ? guideMarkup(result.open) : '',
  ].join('');
  if (result.open) mood('lead', 6000);
  const reply = { text: result.reply, ...(extras ? { extraHtml: extras } : {}) };
  if (result.capacity?.scope?.from) reply.week = weekStart(Date.parse(result.capacity.scope.from));
  else if (result.proposal?.week_anchor) reply.week = weekStart(Date.parse(`${result.proposal.week_anchor}T00:00:00+08:00`));
  return reply;
}
/** 填卡片用的本机数据，只在画卡片时取，不出这台设备。 */
function stewardData() {
  const now = Date.now(); const life = lifePanel.glance();
  return { now, snapshot, result: calendarResult, xieyi: xieyiState, life: life.life, settings: life.settings, records: life.records, state: id => life.states.find(item => item.id === id),
    moves: lifePanel.moves(), moveTarget: lifePanel.moveTarget(), plan: planPage.model(),
    days: countdown({ now, exams: examsAhead(snapshot, now), list: dayList({ days: xieyiState.days, card: xieyiState.card, people: lifePanel.people() }) }) };
}
const errands = new Map();
function keepErrand(errand) { const id = `do-${errands.size + 1}`; errands.set(id, errand); return id; }
/** 用户点了头才办。坐下、记一笔、收进锦囊，都走各自原来的那条路。 */
function runErrand(id, button) {
  const errand = errands.get(id); if (!errand) return;
  const done = words => { errands.delete(id); button.closest('.st-do').innerHTML = words; };
  if (errand.kind === 'sit') {
    if (study.busy()) return tell('伴读里正坐着一场，先收了它再开新的。', 'warning');
    done(`<p>坐下了，${errand.minutes} 分钟。</p>`); window.SixuRouter?.go('study'); study.begin(errand); return;
  }
  if (errand.kind === 'note') { commitXieyi(addWish(xieyiState, { title: errand.text })); mood('write', 2600); done('<p>收进锦囊了。</p>'); return; }
  const { caught } = catchLife(errand.text);
  if (!caught.entries.length) return tell('这句没认出要记什么，换个说法试试，比如「午饭 18 元」。', 'warning');
  lifeTurn = caught; mood('write', 2600); done(lifeTurnMarkup(caught));
}
$('noticeForm').addEventListener('submit', async event => {
  event.preventDefault();
  if ($('parseNotice').disabled) return;
  if (externalConflict) return tell('请先处理另一个标签页的清单变化。', 'warning');
  const text = $('noticeText').value.trim();
  const mode = $('extractionMode').value;
  // 自己说的话按今天换算相对日期；转发的通知不替用户猜，缺参照日时先问（见 ink-input.js）。
  const reference = referenceFor(text, $('noticeDate').value || null);
  const referenceDate = reference.date;
  if (!text) { $('noticeText').focus(); return tell('先写一句话，或粘贴一条通知。', 'warning'); }
  const ticket = ++parseSequence;
  const base = apiBase;
  const sameWorkspace = workspaceSync.guard();
  const stillCurrent = () => ticket === parseSequence && sameWorkspace() && !externalConflict;
  busy($('parseNotice'), true, '发送', '正在处理…');
  showParseProgress(mode);
  $('parseStep').textContent = '正在理解这条消息';
  tell('');
  try {
    const inputSnapshot = snapshot;
    // 日常流水（花销、睡眠、运动、心情、来往……）先由六司接住；剩下的半句照旧往下走。模型对话模式不拦。
    const seen = lifeSeen === text; // 今日的落笔框已经记过这一句，这里只接着排
    lifeSeen = '';
    // 问句先答，不落笔：研墨在的时候，「看看我的志向怎么样」不会又立一条志向。
    const asking = mode === 'rules' && !focusAsk && isAsking(text) && await stewardReady(base);
    if (!stillCurrent()) return;
    if (mode !== 'chat' && !asking && lifePanel && !seen) {
      const { caught, soft } = catchLife(text);
      if (caught.entries.length && !soft) {
        lifeTurn = caught;
        showTurn(text, lifeTurnMarkup(caught));
        if (caught.rest) window.setTimeout(() => { $('noticeText').value = caught.rest; $('noticeForm').requestSubmit?.(); }, 60);
        return;
      }
    }
    // 「去观澜」「打开课表」：带路不必问模型。
    const place = mode === 'chat' ? '' : directTo(text);
    if (place) { showTurn(text, replyMarkup({ text: '跟我来。' }) + guideMarkup(place)); mood('lead', 3200); window.SixuRouter?.go(place); return; }
    // One sentence does what the detail pages do: 起步卡, 专注时段, 任务标记, 点名完成与估时.
    const afterAsk = focusAsk;
    focusAsk = null;
    let action = mode === 'chat' || asking ? null : parseChatAction(text, { afterAsk });
    // An answer that only counts as one because of the question (no 平时/经常…) still yields to a task it names.
    if (action?.kind === 'focus-window' && action.byContext && findTask(snapshot, text).byName) action = null;
    if (action && await runChatAction(text, action)) return;
    // "下午四点半到五点半想歇会儿" / "三点到四点临时要帮辅导员搬东西" / "有点累": a change to the plan, not an item.
    const draft = mode === 'chat' || asking ? null : parseStateSentence(text, Date.now());
    if (draft) {
      if (draft.missing) { showTurn(text, replyMarkup({ text: `这次打断大概${draft.missing}？比如说「3点到4点半临时开会」，我好算要挪哪些事。` })); return; }
      $('parseStep').textContent = '正在按你说的重算这一周';
      const state = await startReplan(draft);
      if (!stillCurrent()) return;
      agendaWeek = weekStart(Date.parse(draft.disruption?.start_at || draft.rest?.start || draft.state?.start_at || '') || Date.now());
      showTurn(text, stateReply(draft, state));
      return;
    }
    // 排不排得开: two or more activities with lengths go to the backend's planner (capacity_plan_v1).
    const asked = mode === 'chat' ? null : parseActivities(text);
    if (asked) {
      const service = await ensureHealth(base);
      if (service.capabilities.includes('capacity_plan_v1')) {
        $('parseStep').textContent = '正在试算这几件事排不排得开';
        const body = { snapshot, now: planNow(), scope: asked.scope, activities: asked.activities, reserve_rest_minutes: asked.reserve_rest_minutes };
        if (asked.scope === 'weekday') Object.assign(body, { weekday_index: asked.weekdayIndex, weekday_next: asked.weekdayNext });
        const plan = await request('/api/v3/capacity/plan', body, base);
        if (!stillCurrent()) return;
        agendaWeek = plan.scope?.from ? weekStart(Date.parse(plan.scope.from)) : null;
        showTurn(text, `<p>${escapeHTML(plan.summary || '')}</p>${planCardMarkup(plan, keepPlan(plan))}`);
        return;
      }
    }
    let reply = mode === 'chat' ? null : await agendaReply(text, { snapshot, lastTaskId, calculate: async body => {
      await ensureHealth(base);
      return request('/api/v3/calendar', body, base);
    } });
    if (!stillCurrent()) return;
    if (reply && inputSnapshot !== snapshot) throw new Error('清单刚刚有变化，请再发送一次。');
    if (!reply && (mode === 'chat' || (mode === 'rules' && wantsSteward(text)))) reply = await askSteward(text, base, stillCurrent, { must: mode === 'chat' });
    if (!stillCurrent()) return;
    // 问句没人答，也不能当成一件事记下来。
    if (!reply && (isConversation(text) || (mode === 'rules' && wantsSteward(text)))) {
      reply = { text: '这句我还接不住。可以继续问本周空档，或一键交给模型深度理解。', extraHtml: escalateMarkup(text) };
    }
    if (reply?.capacity) reply.extraHtml = await calibrationNote(reply.capacity, base).catch(() => '');
    if (!stillCurrent()) return;
    if (reply) {
      if (reply.next) commit(reply.next);
      agendaWeek = reply.week ?? null;
      showTurn(text, replyMarkup(reply));
      return;
    }
    if (mode === 'model' && [...text].length > 20000) throw new Error('模型提取每次最多两万字，请拆分通知后重试。');
    const portalImported = mode === 'rules' ? parsePortalTasksText(text) : null;
    if (portalImported) {
      const { imported: cleanImport, addedCount, updatedCount, skippedCount, updates } = dedupePortalImport(snapshot, portalImported);
      if (addedCount === 0 && updatedCount === 0) {
        showTurn(text, replyMarkup({ text: `这 ${skippedCount} 项中传门户/畅课任务已经在清单里了，无需重复导入。`, action: 'tasks' }));
        return;
      }
      let next = addedCount > 0 ? addImported(snapshot, cleanImport) : snapshot;
      if (updatedCount > 0) next = applyPortalDeadlineUpdates(next, updates, cleanImport.source);
      const defaulted = !next.daily_window;
      if (defaulted) next = setDailyWindow(next, DEFAULT_WINDOW);
      const nowMs = Date.now();
      const refMs = Date.parse(next.reference_time);
      const changedDeadlines = [...cleanImport.tasks.map(t => t.deadline_at), ...updates.map(u => u.nextDeadline)];
      if (Number.isFinite(refMs) && refMs - nowMs > 5 * 60000
        && changedDeadlines.some(dl => dl && Date.parse(dl) > nowMs && Date.parse(dl) <= refMs)) {
        next = setReferenceTime(next, currentMinuteISO());
        calendarWeek = null;
      }
      commit(next);
      agendaWeek = null;
      const firstTitle = cleanImport.tasks[0]?.title || updates[0]?.title;
      const nextSay = nextChips(firstTitle ? [`这周还剩多少时间？`, `${firstTitle}大概1小时`] : ['这周还剩多少时间？']);
      const summaryParts = [];
      if (updatedCount) summaryParts.push(`<p class="field-help">已原位更新 ${updatedCount} 项改期任务的截止时间（未重复新增）。</p>`);
      if (skippedCount) summaryParts.push(`<p class="field-help">已自动跳过 ${skippedCount} 项清单里未变的任务。</p>`);
      if (defaulted) summaryParts.push('<p class="field-help">先用默认作息（工作日 08:00–23:00，周末 09:00–23:00）。课表和作息可以在起居里补齐。</p>');
      const summaryBody = addedCount > 0
        ? importSummary(cleanImport)
        : `<p>已同步更新 ${updatedCount} 项中传门户/畅课改期任务。</p>${cleanImport.warnings.map(note => `<p class="field-help">${escapeHTML(note)}</p>`).join('')}`;
      showTurn(text, summaryBody + summaryParts.join('') + nextSay);
      return;
    }
    const matchingSources = new Set(snapshot.sources.filter(source => source.text === text).map(source => source.id));
    if (matchingSources.size && !/^(?:提醒我|帮我记|别忘了|记得|待办)|^(?:今天|明天|后天|今晚|明早|明晚|(?:下)?周[一二三四五六日天])/.test(text)) {
      throw new Error('这份通知已经导入过了，可以在诸事直接修改。');
    }
    const service = await ensureHealth(base, { fresh: mode === 'model' });
    if (mode === 'model' && !service.model_extraction?.configured) throw new Error('当前服务没有启用模型提取，可以改用默认模式。');
    if (!stillCurrent()) return;
    const known = [...snapshot.events, ...snapshot.tasks].some(item => item.status === 'active');
    if (known && mode !== 'model' && skipDiffFor !== text && service.capabilities.includes('notice_diff_v1')) {
      $('parseStep').textContent = '正在核对是不是已有事项的变更';
      const live = { ...snapshot, reference_time: new Date(Math.max(Date.parse(snapshot.reference_time), Date.parse(currentMinuteISO()))).toISOString() };
      const edited = service.capabilities.includes('task_created_at_v1') ? { user_edited_fields: userEditedFields(xieyiState.itemMeta) } : {};
      const diff = await request('/api/v3/notice-diff', { snapshot: live, text, reference_date: referenceDate, range: weekRange(shownWeek()), mode: 'rules', ...edited }, base, 30000);
      if (!stillCurrent()) return;
      if (diff.summary.updated + diff.summary.cancelled > 0) {
        pendingDiff = { text, referenceDate, revision: snapshot.revision, result: diff };
        showTurn(text, diffMarkup(diff));
        return;
      }
    }
    skipDiffFor = '';
    if (reference.basis === 'none' && hasRelativeWord(text)) {
      // 转发的通知里有「明天」「下周三」：先问按哪天算，不先导入一份缺日期的半成品。
      showTurn(text, referenceAskMarkup(text));
      return;
    }
    $('parseStep').textContent = '正在整理事项与时间';
    const imported = await extractNotice({
      text, mode, base, referenceDate, capabilities: service.capabilities, request, modelRequest,
      current: stillCurrent, progress: (n, total) => { $('parseStep').textContent = `正在整理第 ${n} / ${total} 句`; },
    });
    if (!imported || !stillCurrent()) return;
    // 后端 1.31.1 对没把握的相对日期返回 pending_confirmations（契约 2.1）：不导入缺日期的半成品，先问按哪天算。
    if (reference.basis === 'none' && (imported.pending_confirmations || []).some(item => item.kind === 'missing_reference_date')) {
      showTurn(text, referenceAskMarkup(text));
      return;
    }
    if (reference.basis === 'today' && hasRelativeWord(text)) imported.warnings.unshift(`「明天」「下周」等按今天（${beijingToday().slice(5).replace('-', '月')}日）算；若是转发的通知，可在“更多选项”里选通知日期后重发。`);
    if (!imported.tasks.length && !imported.events.length) {
      const answer = mode === 'rules' ? await askSteward(text, base, stillCurrent) : null;
      if (!stillCurrent()) return;
      if (answer) { agendaWeek = answer.week ?? null; showTurn(text, replyMarkup(answer)); return; }
      showTurn(text, replyMarkup({ text: '这句里暂时没有识别出事项。试试「提醒我今天写实验报告，30分钟」，也可以一键交给模型深度理解。', extraHtml: escalateMarkup(text) }));
      return;
    }
    if (matchingSources.size) {
      const same = (item, list, when) => list.some(saved => matchingSources.has(saved.source_id) && saved.title === item.title && saved[when] === item[when]);
      if (imported.tasks.every(task => same(task, snapshot.tasks, 'deadline_at'))
          && imported.events.every(event => same(event, snapshot.events, 'start_at'))) throw new Error('这份通知已经导入过了，可以在诸事直接修改。');
    }
    if (text.startsWith('【虚构示例】')) imported.source.kind = 'synthetic';
    let next = addImported(snapshot, imported);
    const defaulted = !next.daily_window;
    if (defaulted) next = setDailyWindow(next, DEFAULT_WINDOW);
    // If a demo button left reference_time pinned in the future, snap back to real now when the user adds
    // a real task whose deadline falls between now and that future reference_time.
    const nowMs = Date.now();
    const refMs = Date.parse(next.reference_time);
    const needsLiveClock = Number.isFinite(refMs) && refMs - nowMs > 5 * 60000
      && (imported.tasks.some(task => task.deadline_at && Date.parse(task.deadline_at) > nowMs && Date.parse(task.deadline_at) <= refMs)
        || imported.events.some(ev => ev.start_at && Date.parse(ev.start_at) > nowMs && Date.parse(ev.start_at) <= refMs));
    if (needsLiveClock) { next = setReferenceTime(next, currentMinuteISO()); calendarWeek = null; }
    for (const t of imported.tasks || []) {
      if (isPersonal(t) && !hasPersonalClock(t)) {
        const added = next.tasks.find(item => item.title === t.title && item.source_id === imported.source.id);
        if (added) {
          const slot = inferSlotFromText(`${t.title} ${text}`) || slotFromTimestamp(added.earliest_start_at || added.deadline_at) || currentBeijingSlot();
          if (!added.deadline_at && !added.earliest_start_at) {
            next = setPersonalDay(next, added.id, localDate(nowMs), slot);
          }
          if (!xieyiState.slots?.[added.id]) {
            xieyiState = normalizeXieyiState(setTaskSlot(xieyiState, added.id, slot));
          }
        }
      }
    }
    writeXieyi(storage, xieyiState);
    commit(next);
    const personal = imported.tasks.filter(isPersonal);
    lastTaskId = personal.length === 1 && imported.tasks.length === 1 && !imported.events.length ? personal[0].id : null;
    agendaWeek = null;
    const follow = lastTaskId && personal[0].estimate_minutes === null
      ? '<p>这件事大约要多久？可以直接回“30分钟”，做完也可以告诉我。</p>' : '';
    const first = imported.tasks.find(task => task.status === 'active');
    const nextSay = nextChips(first ? [`帮我开个头：${first.title}`, `${first.title}需要专注`, '这周还剩多少时间？'] : ['这周还剩多少时间？']);
    showTurn(text, importSummary(imported) + unrecognizedMarkup(imported.unrecognized) + follow + (defaulted ? '<p class="field-help">先用默认作息（工作日 08:00–23:00，周末 09:00–23:00）。课表和作息可以在起居里补齐。</p>' : '') + endAskMarkup(imported) + nextSay);
    estimateEnds('rules', imported.source.text);
  } catch (error) {
    if (stillCurrent()) tell(`处理未完成：${friendlyError(error)} 输入内容仍在，可以直接再点发送重试。`, 'error');
  } finally {
    if (ticket === parseSequence) { busy($('parseNotice'), false, '发送', '正在处理…'); hideParseProgress(); }
  }
});
// ---- The 研墨 conversation: what was sent, and what 司序 added, newest last above the composer.
function archiveTurn() {
  const current = $('importSummary');
  if (!current.dataset.turn) return; // the box is hidden while a new send runs, so a flag says it holds a reply
  delete current.dataset.turn;
  const past = document.createElement('div');
  past.className = 'import-summary turn-agent is-past';
  past.innerHTML = current.innerHTML;
  past.querySelectorAll('.end-ask, .inline-links, .turn-estimate:not(.is-set), .turn-next, .turn-card-actions').forEach(node => node.remove());
  past.querySelector('[data-turn-result]')?.removeAttribute('data-turn-result');
  current.before(past);
}
function pushUserTurn(text) {
  const turn = document.createElement('div');
  turn.className = 'turn-user';
  turn.textContent = text;
  $('importSummary').before(turn);
}
// ---- 研墨的左栏：导入过的通知与说过的状态（清单里的东西，不是另一套会话） ----------------
// ---- 收 · 待收（.115）：后台在订阅的学院通知里筛中的机会，收进砚池后走和手贴通知同一条解析管线 ----------
function catchText(item) {
  const url = item.payload?.url || item.payload?.suggested_task?.location || '';
  return [item.title, item.summary?.replace(/^命中关键词：[^。]*。/, ''), url].filter(Boolean).join('\n');
}
function renderCatch() {
  const list = $('railCatch');
  if (!list) return;
  const caught = siceState.inbox.filter(item => item.kind === 'opportunity' && item.status === 'unread').slice(0, 12);
  $('railCatchBlock').hidden = !caught.length;
  list.innerHTML = caught.map(item => {
    const reasonLine = Array.isArray(item.payload?.reasons) && item.payload.reasons.length
      ? item.payload.reasons[0]
      : (item.payload?.matched?.length ? `命中 ${item.payload.matched.join('、')}` : '');
    return `<li class="catch-item"><b>${escapeHTML(item.title)}</b><span>${escapeHTML(item.payload?.source_name || '订阅的通知源')}${reasonLine ? ` · ${escapeHTML(reasonLine)}` : ''}</span><div class="catch-ops"><button type="button" class="primary-button" data-catch-take="${escapeHTML(item.id)}">收进砚池</button><button type="button" class="text-button" data-catch-drop="${escapeHTML(item.id)}">不要</button><button type="button" class="text-button" data-gov-mute-item="${escapeHTML(item.id)}">少推此类</button></div></li>`;
  }).join('');
}
function recordGovernanceTrust(category, outcome, { sync = true } = {}) {
  userProfile = normalizeProfile({
    ...userProfile,
    governance: recordTrustOutcome(userProfile.governance, category, outcome),
  });
  writeProfile(storage, userProfile);
  if (sync && authSession?.token) {
    request('/api/v3/agent/governance/trust', { action: 'record', category, outcome }, apiBase, 12000)
      .then(res => {
        if (res?.governance) {
          userProfile = normalizeProfile({ ...userProfile, governance: res.governance });
          writeProfile(storage, userProfile);
          renderSicePage();
        }
      })
      .catch(() => {});
  }
}
function resolveCaught(id, action) {
  const item = siceState.inbox.find(i => i.id === id);
  if (!item) return null;
  if (authSession?.token) request(`/api/v3/agent/inbox/${encodeURIComponent(id)}/resolve`, { action }, apiBase, 12000).catch(() => {});
  item.status = action === 'accept' ? 'accepted' : 'dismissed';
  if (item.kind === 'opportunity') {
    recordGovernanceTrust('opportunity_capture', action === 'accept' ? 'accept' : 'reject', { sync: false });
  }
  writeLocalSice();
  renderBadges();
  renderSicePage();
  return item;
}
$('railCatch')?.addEventListener('click', event => {
  const take = event.target.closest('[data-catch-take]');
  if (take) {
    const item = resolveCaught(take.dataset.catchTake, 'accept');
    if (!item) return;
    const box = $('noticeText');
    box.value = catchText(item);
    box.dispatchEvent(new (box.ownerDocument.defaultView?.Event || Event)('input', { bubbles: true }));
    setRail(false);
    box.focus({ preventScroll: true });
    tell('已收进砚池。确认原文后点「导入」，司序会像手贴的通知一样解析时间、排进日历。');
    return;
  }
  const muteBtn = event.target.closest('[data-gov-mute-item]');
  if (muteBtn) {
    const id = muteBtn.dataset.govMuteItem;
    const item = siceState.inbox.find(i => i.id === id);
    if (!item) return;
    const kw = String((item.payload?.matched || [])[0] || item.title || '').trim().slice(0, 12);
    resolveCaught(id, 'dismiss');
    if (kw) {
      const gov = normalizeGovernance(userProfile.governance);
      if (!gov.muted_keywords.some(k => k.toLowerCase() === kw.toLowerCase())) {
        gov.muted_keywords = [kw, ...gov.muted_keywords].slice(0, 24);
      }
      userProfile = normalizeProfile({ ...userProfile, governance: gov });
      writeProfile(storage, userProfile);
      renderSicePage();
      if (authSession?.token) {
        request('/api/v3/agent/governance/feedback', { action: 'mute', keyword: kw }, apiBase, 12000)
          .then(ov => { if (ov?.governance) { userProfile = normalizeProfile({ ...userProfile, governance: ov.governance }); writeProfile(storage, userProfile); renderSicePage(); } })
          .catch(() => {});
      }
      tell(`已屏蔽关键词「${kw}」，后续同类通知会走静默审计。`);
    }
    return;
  }
  const drop = event.target.closest('[data-catch-drop]');
  if (drop) { resolveCaught(drop.dataset.catchDrop, 'dismiss'); tell('已放下这条。'); }
});

function renderInkRail() {
  if (!$('railSources')) return;
  const sources = snapshot.sources.filter(source => source.kind !== 'timetable').slice().reverse().slice(0, 40);
  $('railSources').innerHTML = sources.length ? sources.map(source => {
    const count = [...snapshot.events, ...snapshot.tasks].filter(item => item.source_id === source.id).length;
    const first = source.text.split('\n').map(line => line.trim()).find(Boolean) || '（空白通知）';
    return `<li><details><summary><span>${escapeHTML(first.slice(0, 36))}</span><em>${count} 项${source.kind === 'synthetic' ? ' · 示例' : ''}</em></summary><pre>${escapeHTML(source.text)}</pre></details></li>`;
  }).join('') : '<li class="rail-empty">导入的通知会列在这里，随时回来核对原文。</li>';
  const now = Date.now();
  const states = focusSettings.states.filter(state => Date.parse(state.end_at) > now).map(state => ({ at: Date.parse(state.start_at), html: `<li><b>${state.level === 'low' ? '精力偏低' : '临时专注'} ${escapeHTML(dayLabel(Date.parse(state.start_at)))} ${spanText(Date.parse(state.start_at), Date.parse(state.end_at))}</b><span>“${escapeHTML(state.text)}”</span><button type="button" class="text-button" data-focus-state="${escapeHTML(state.id)}">删去</button></li>` }));
  const rests = lockedRests(snapshot).filter(rest => rest.end > now).map(rest => ({ at: rest.start, html: `<li><b>休息 ${escapeHTML(dayLabel(rest.start))} ${spanText(rest.start, rest.end)}</b><span>“${escapeHTML(rest.label)}” · 已写进留白</span></li>` }));
  const rows = [...states, ...rests].sort((a, b) => a.at - b.at).map(row => row.html).join('');
  $('railStates').innerHTML = rows || '<li class="rail-empty">说一句“下午四点半到五点半想歇会儿”或“有点累”，会记在这里。</li>';
}
$('railStates')?.addEventListener('click', event => {
  const button = event.target.closest('[data-focus-state]');
  if (button) saveFocus(removeState(focusSettings, button.dataset.focusState));
});
$('newThread')?.addEventListener('click', () => {
  for (const node of [...$('inkThread').children]) if (node.id !== 'importSummary') node.remove();
  const box = $('importSummary');
  box.hidden = true; box.innerHTML = ''; delete box.dataset.turn;
  chatHistory.splice(0); lastTaskId = null; pendingDiff = null;
  clearOcrPreview();
  setRail(false);
  $('inkScroll').scrollTop = 0;
  $('noticeText').focus({ preventScroll: true });
  tell('已开始新对话。清单不变，导入过的通知仍在「记录与工具」里。');
});
function setRail(open) {
  $('inkPanel').classList.toggle('is-rail-open', open);
  $('railOpen')?.setAttribute('aria-expanded', String(open));
}
$('railOpen')?.addEventListener('click', () => setRail($('railOpen').getAttribute('aria-expanded') !== 'true'));
$('railClose')?.addEventListener('click', () => setRail(false));

const growNotice = () => { const box = $('noticeText'); box.style.height = 'auto'; box.style.height = `${Math.min(box.scrollHeight + 2, window.innerHeight * 0.45)}px`; };
$('noticeText').addEventListener('input', growNotice);
$('noticeText').addEventListener('keydown', event => {
  if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); $('noticeForm').requestSubmit(); }
});

// ---- 大约几点结束？ Many notices give only a start. Right after import each such 突发 gets a
// suggested end (rules by kind of event, or DeepSeek reading the notice on request); the user
// adjusts it and saves, or leaves it 待书.
const beijingDay = iso => new Date(Date.parse(iso) + 8 * 3600000).toISOString().slice(0, 10);
const beijingClock = iso => new Date(Date.parse(iso) + 8 * 3600000).toISOString().slice(11, 16);
let endSource = '';
function endAskMarkup(imported) {
  const open = imported.events.filter(event => event.start_at && !event.end_at);
  if (!open.length) return '';
  const rows = open.map(event => `<li class="end-row" data-end-for="${escapeHTML(event.id)}" data-start="${escapeHTML(event.start_at)}"><div><strong>${escapeHTML(event.title)}</strong><span>${beijingDay(event.start_at).slice(5).replace('-', '月')}日 ${beijingClock(event.start_at)} 开始</span></div><label>大约<input type="time" data-end-input aria-label="${escapeHTML(event.title)}大约几点结束">结束</label><button type="button" data-end-save>就这样</button><em class="end-reason" data-end-reason>正在估计…</em></li>`).join('');
  return `<section class="end-ask" aria-labelledby="endAskHeading"><h3 id="endAskHeading">这些突发事项只写了开始，大约几点结束？</h3><p>先按活动类型估了一个时间，改一改再保存；不填也行，它会先作为待书。</p><ul>${rows}</ul><div class="inline-actions"><button type="button" class="primary-button" data-end-save-all>全部按此保存</button><button type="button" data-end-model hidden>结合原文问问模型</button></div></section>`;
}
async function estimateEnds(mode, sourceText) {
  const rows = [...$('importSummary').querySelectorAll('.end-row:not(.is-saved)')];
  if (!rows.length) return;
  endSource = sourceText ?? endSource;
  const base = apiBase;
  const button = $('importSummary').querySelector('[data-end-model]');
  try {
    const result = await ensureHealth(base);
    if (button) button.hidden = !result.timetable_model?.configured;
    if (!result.capabilities.includes('end_estimate_v1')) throw new Error('计算服务还不支持估计结束时间，请重启到1.19或更新。');
    if (mode === 'model' && button) busy(button, true, '结合原文问问模型', '模型正在读原文…');
    const items = rows.map(row => ({ id: row.dataset.endFor, title: snapshot.events.find(event => event.id === row.dataset.endFor)?.title || '活动', start_at: row.dataset.start, context: endSource.slice(0, 4000) }));
    const { estimates } = await (mode === 'model' ? modelRequest : request)('/api/v3/estimate-end', { mode, items }, base, mode === 'model' ? 60000 : 15000);
    for (const estimate of estimates) {
      const row = rows.find(item => item.dataset.endFor === estimate.id);
      if (!row) continue;
      row.querySelector('[data-end-input]').value = beijingClock(estimate.end_at);
      row.querySelector('[data-end-reason]').textContent = `${estimate.basis === 'model' ? '模型：' : ''}${estimate.reason}`;
    }
  } catch (error) {
    for (const row of rows) if (row.querySelector('[data-end-reason]').textContent === '正在估计…') row.querySelector('[data-end-reason]').textContent = '填一下大约几点结束。';
    if (mode === 'model') tell(`模型没能估计：${error.message}`, 'error');
  } finally {
    if (mode === 'model' && button) busy(button, false, '结合原文问问模型');
  }
}
function saveEnd(row) {
  const value = row.querySelector('[data-end-input]').value;
  if (!/^\d{2}:\d{2}$/.test(value)) { row.querySelector('[data-end-reason]').textContent = '请先填一个结束时刻。'; return false; }
  const start = row.dataset.start;
  let end = Date.parse(`${beijingDay(start)}T${value}:00+08:00`);
  if (end <= Date.parse(start)) end += 86400000;
  const endAt = new Date(end + 8 * 3600000).toISOString().slice(0, 19) + '+08:00';
  try { commit(updateEvent(snapshot, row.dataset.endFor, { end_at: endAt })); } catch (error) { row.querySelector('[data-end-reason]').textContent = error.message; return false; }
  row.classList.add('is-saved');
  row.querySelector('[data-end-reason]').textContent = `已补上：${beijingClock(endAt)} 结束${end - Date.parse(start) >= 86400000 ? '（次日）' : ''}`;
  return true;
}
$('importSummary').addEventListener('click', event => {
  const one = event.target.closest('[data-end-save]');
  if (one) { saveEnd(one.closest('.end-row')); return; }
  if (event.target.closest('[data-end-save-all]')) {
    const rows = [...$('importSummary').querySelectorAll('.end-row:not(.is-saved)')];
    const saved = rows.filter(saveEnd).length;
    if (saved) tell(`已补上 ${saved} 件突发的结束时间。`);
    return;
  }
  if (event.target.closest('[data-end-model]')) estimateEnds('model');
});
for (const id of ['noticeText', 'noticeDate', 'extractionMode']) $(id).addEventListener('input', () => { parseSequence += 1; busy($('parseNotice'), false, '发送'); hideParseProgress(); });

const recognizeScreenshot = createRecognizer(...(window.SIXU_OCR_ENGINE ? [async () => window.SIXU_OCR_ENGINE] : []));
let ocrSequence = 0;
let ocrPreviewUrl = null;
// Local OCR reads lines, not grids. A timetable screenshot belongs to timetable reading,
// so the last recognised image can be handed over there.
let ocrHandoff = null;
let ocrCurrentFile = null;
let ocrTextBefore = '';
const TIMETABLE_LIKE = /[一二三四五六日]{4,}|第\s*0*\d+\s*周|星期[一二三四五六日天]|第\s*\d+\s*[-—~至]\s*\d+\s*节/;
const ocrActions = Object.assign(document.createElement('div'), { className: 'ocr-actions', hidden: true });
const ocrAsVision = Object.assign(document.createElement('button'), { type: 'button', id: 'ocrAsVision', className: 'primary-button', hidden: true, textContent: '海报 / 复杂版面？用大模型识图' });
const ocrAsTimetable = Object.assign(document.createElement('button'), { type: 'button', id: 'ocrAsTimetable', hidden: true, textContent: '这是课表？改用课表截图识别' });
ocrActions.append(ocrAsVision, ocrAsTimetable);
$('ocrStatus').after(ocrActions);
function syncOcrActions() { ocrActions.hidden = ocrAsVision.hidden && ocrAsTimetable.hidden; }
function ocrStatus(message) { $('ocrStatus').textContent = message; }
function clearOcrPreview({ keepStatus = false } = {}) {
  ocrSequence += 1;
  ocrHandoff = null;
  ocrCurrentFile = null;
  ocrAsVision.hidden = true;
  ocrAsTimetable.hidden = true;
  syncOcrActions();
  if (ocrPreviewUrl) { window.URL.revokeObjectURL(ocrPreviewUrl); ocrPreviewUrl = null; }
  $('ocrPreviewImage')?.removeAttribute('src');
  if ($('ocrPreview')) $('ocrPreview').hidden = true;
  if ($('chooseNoticeImage')) $('chooseNoticeImage').disabled = false;
  if (!keepStatus) ocrStatus('');
}
$('clearOcrPreview')?.addEventListener('click', () => {
  clearOcrPreview();
  $('noticeText')?.focus({ preventScroll: true });
});
async function recognizeNotice(file) {
  const problem = imageProblem(file);
  if (problem) return ocrStatus(problem);
  const ticket = ++ocrSequence;
  ocrHandoff = null;
  ocrCurrentFile = file;
  ocrTextBefore = $('noticeText').value;
  ocrAsVision.hidden = false;
  ocrAsTimetable.hidden = true;
  syncOcrActions();
  if (ocrPreviewUrl) window.URL.revokeObjectURL(ocrPreviewUrl);
  ocrPreviewUrl = window.URL.createObjectURL(file);
  $('ocrPreviewImage').src = ocrPreviewUrl;
  $('ocrPreview').hidden = false;
  $('chooseNoticeImage').disabled = true;
  ocrStatus('正在本机识别截图… 若是海报或周历表，可直接点下方「用大模型识图」。');
  try {
    const text = await recognizeScreenshot(file, progress => { if (ticket === ocrSequence) ocrStatus(`正在本机识别截图… ${Math.round(progress * 100)}%`); });
    if (ticket !== ocrSequence) return;
    if (!text) return ocrStatus('没有识别出文字。可以点下方「用大模型识图」，或换一张更清晰的截图。');
    const box = $('noticeText');
    ocrHandoff = { file, textBefore: box.value };
    box.value = box.value.trim() ? `${box.value.trimEnd()}\n\n${text}` : text;
    box.dispatchEvent(new window.Event('input', { bubbles: true }));
    ocrAsTimetable.hidden = false;
    syncOcrActions();
    ocrStatus(TIMETABLE_LIKE.test(text)
      ? '这张图像是一张课表。本机识别只能读一行行的通知文字，课表格子会被读乱；请点下面的按钮改用课表截图识别。'
      : '已把识别出的文字放进输入框。请对照截图核对；若海报排版复杂，可直接点下方「用大模型识图」。');
  } catch (error) {
    if (ticket === ocrSequence) ocrStatus(`未能识别这张截图（${error.message}）。可以改点下方「用大模型识图」或手动输入。`);
  } finally {
    if (ticket === ocrSequence) $('chooseNoticeImage').disabled = false;
  }
}
$('chooseNoticeImage').addEventListener('click', () => $('noticeImage').click());
ocrAsVision.addEventListener('click', async () => {
  const file = ocrCurrentFile || ocrHandoff?.file;
  if (!file || ocrAsVision.disabled) return;
  if (externalConflict) return tell('请先处理另一个标签页的清单变化。', 'warning');
  const restoreText = ocrHandoff ? ocrHandoff.textBefore : ocrTextBefore;
  ocrSequence += 1; // cancel any still-running local OCR
  $('chooseNoticeImage').disabled = false;
  busy(ocrAsVision, true, '海报 / 复杂版面？用大模型识图', '大模型正在识图…');
  showParseProgress('model');
  $('parseStep').textContent = '大模型正在识别海报版面与日期';
  const base = apiBase;
  try {
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) {
      throw new Error('请选择 PNG、JPG、WebP 或 GIF 格式的图片。');
    }
    const image = await imageToDataUrl(file);
    const service = await ensureHealth(base, { fresh: true });
    if (!service.capabilities.includes('notice_image_v1')) throw new Error('当前计算服务尚未启用海报大模型识图，请稍后再试。');
    if (!service.timetable_model?.configured) throw new Error('当前服务尚未配置视觉模型 Key。');
    const referenceDate = $('noticeDate').value || null;
    const imported = await modelRequest('/api/v3/extract', { mode: 'image', image, reference_date: referenceDate }, base, 100000);
    if (!imported.events.length && !imported.tasks.length) {
      showTurn('（上传了一张海报/通知截图）', replyMarkup({ text: imported.warnings?.join(' ') || '没有从图片里读出明确的日程或任务。' }));
      clearOcrPreview();
      return;
    }
    let next = addImported(snapshot, imported);
    const defaulted = !next.daily_window;
    if (defaulted) next = setDailyWindow(next, DEFAULT_WINDOW);
    commit(next);
    const firstDateIso = imported.events.find(e => e.start_at)?.start_at || imported.tasks.find(t => t.deadline_at)?.deadline_at;
    agendaWeek = firstDateIso ? weekStart(Date.parse(firstDateIso)) : null;
    lastTaskId = null;
    $('noticeText').value = restoreText;
    const first = imported.tasks.find(task => task.status === 'active');
    const nextSay = nextChips(first ? [`帮我开个头：${first.title}`, '这周还剩多少时间？'] : ['这周还剩多少时间？']);
    showTurn(`（大模型识图）${imported.source.text.split('\n')[0].slice(0, 48)}`, importSummary(imported) + (defaulted ? '<p class="field-help">先用默认作息（工作日 08:00–23:00，周末 09:00–23:00）。课表和作息可以在起居里补齐。</p>' : '') + endAskMarkup(imported) + nextSay);
    estimateEnds('rules', imported.source.text);
    tell(`大模型识图完成：已导入 ${imported.events.length} 项到场安排、${imported.tasks.length} 项截止任务，点「看日历」即可查看。`);
  } catch (error) {
    tell(`大模型识图未完成：${error.message}`, 'error');
  } finally {
    busy(ocrAsVision, false, '海报 / 复杂版面？用大模型识图');
    hideParseProgress();
  }
});
ocrAsTimetable.addEventListener('click', () => {
  if (!ocrHandoff) return;
  const { file, textBefore } = ocrHandoff;
  clearOcrPreview({ keepStatus: true });
  $('noticeText').value = textBefore;
  $('noticeText').dispatchEvent(new window.Event('input', { bubbles: true }));
  ocrStatus('已把这张图交给课表截图识别，结果在“起居”页的“从课表铺底色”里。');
  window.SixuRouter?.go('time');
  openRoll('routine');
  $('timetableSection').scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
  runTimetable('image', file);
});
// Several screenshots at once: read one after another, each appended to the inkwell.
async function recognizeMany(files) {
  const images = Array.from(files || []).filter(Boolean);
  for (const [index, file] of images.entries()) {
    if (images.length > 1) tell(`正在识别第 ${index + 1}/${images.length} 张截图…`);
    await recognizeNotice(file);
  }
  if (images.length > 1) tell(`${images.length} 张截图都已识别，文字依次放进了砚池，请对照核对后再导入。`);
}
$('noticeImage').addEventListener('change', event => {
  recognizeMany(event.target.files);
  event.target.value = '';
});
// One tap instead of long-press → 粘贴: text goes into the inkwell, a copied image goes to OCR.
$('pasteClipboard').addEventListener('click', async () => {
  const clip = navigator.clipboard;
  if (!clip) return tell('这个浏览器不让网页读取剪贴板，请在砚池里长按粘贴。', 'warning');
  try {
    if (typeof clip.read === 'function') {
      const entries = await clip.read();
      const images = [];
      for (const entry of entries) {
        const type = entry.types.find(kind => kind.startsWith('image/'));
        if (type) images.push(new window.File([await entry.getType(type)], `clipboard.${type.split('/')[1]}`, { type }));
      }
      if (images.length) return recognizeMany(images);
    }
    const text = (await clip.readText()).trim();
    if (!text) return tell('剪贴板里没有文字。先在微信里长按通知 → 复制，再回来点一下。', 'warning');
    appendNotice(text);
    tell('已从剪贴板放进砚池，核对后点“导入”。');
  } catch {
    tell('没能读取剪贴板（浏览器需要你允许）。也可以在砚池里长按粘贴。', 'warning');
  }
});
function appendNotice(text) {
  const box = $('noticeText');
  box.value = box.value.trim() ? `${box.value.trimEnd()}\n\n${text}` : text;
  box.dispatchEvent(new window.Event('input', { bubbles: true }));
}
$('noticeText').addEventListener('paste', event => {
  const item = Array.from(event.clipboardData?.items || []).find(entry => entry.kind === 'file' && entry.type.startsWith('image/'));
  if (!item) return;
  event.preventDefault();
  recognizeNotice(item.getAsFile());
});

// ---- Items --------------------------------------------------------------
function itemError(card, message) { card.querySelector('[data-item-error]').textContent = message; }
function fieldValue(input) {
  const field = input.dataset.field;
  const raw = input.value.trim();
  if (['deadline_at', 'start_at', 'end_at'].includes(field)) {
    if (!raw) return null;
    const value = fromLocalInput(raw);
    if (!value) throw new Error('请填写完整的日期和时刻');
    return value;
  }
  if (['estimate_minutes', 'priority'].includes(field)) {
    if (!raw) return null;
    if (!/^\d+$/.test(raw)) throw new Error('请填写整数');
    return Number(raw);
  }
  if (field === 'splittable') return raw === 'true';
  if (field === 'location') return raw || null;
  if (field === 'kind') return raw;
  return raw;
}
function editItem(card, patch) {
  const id = card.dataset.itemId;
  const current = [...snapshot.tasks, ...snapshot.events].find(item => item.id === id);
  if (Object.hasOwn(patch, 'title') && current && patch.title !== current.title) {
    xieyiState = { ...xieyiState, itemMeta: markTitleEdited(xieyiState.itemMeta, id) }; // 用户亲手改过的标题，之后的纠错不再覆盖
    writeXieyi(storage, xieyiState);
  }
  if (card.dataset.kind === 'task' && Object.hasOwn(patch, 'deadline_at')) return setTaskDeadline(snapshot, id, patch.deadline_at);
  return card.dataset.kind === 'task' ? updateTask(snapshot, id, patch) : updateEvent(snapshot, id, patch);
}
function onItemChange(event) {
  const input = event.target.closest('[data-field]');
  const card = event.target.closest('[data-item-id]');
  if (!input || !card) return;
  try {
    if (input.dataset.field === 'xieyi_slot') {
      const nextSlot = input.value || 'bu';
      xieyiState = normalizeXieyiState(setTaskSlot(xieyiState, card.dataset.itemId, nextSlot));
      writeXieyi(storage, xieyiState);
      itemError(card, '');
      const target = snapshot.tasks.find(t => t.id === card.dataset.itemId);
      const day = target ? personalDay(target) : '';
      if (target && day && !hasPersonalClock(target)) {
        commit(setPersonalDay(snapshot, target.id, day, nextSlot));
      } else {
        renderItems();
        renderCalendar();
      }
      return;
    }
    const beforeTier = card.dataset.tier;
    const curSlot = xieyiState.slots?.[card.dataset.itemId] || null;
    const next = input.dataset.field === 'personal_day' ? setPersonalDay(snapshot, card.dataset.itemId, input.value || null, curSlot)
      : editItem(card, { [input.dataset.field]: fieldValue(input) });
    input.setAttribute('aria-invalid', 'false');
    itemError(card, '');
    const updated = card.dataset.kind === 'task'
      ? next.tasks.find(t => t.id === card.dataset.itemId)
      : next.events.find(e => e.id === card.dataset.itemId);
    const afterTier = updated ? itemTier(updated, card.dataset.kind) : beforeTier;
    const tierChanged = beforeTier !== afterTier;
    const was = (card.dataset.kind === 'task' ? snapshot.tasks : snapshot.events).find(entry => entry.id === card.dataset.itemId);
    hold(was);
    if (updated?.status === 'active' && isPast(was) && isOver(was) && !isOver(updated)) tell('日子改好了，收起旧墨，它就回到原处。');
    // Changing 突发/约定 or upgrading between 定日/定期限/定时 moves or updates the badge immediately.
    commit(next, { render: (input.dataset.field === 'kind' || input.dataset.field === 'personal_day' || tierChanged) ? 'all' : 'none' });
    if (card.dataset.kind === 'task' && ['title', 'estimate_minutes'].includes(input.dataset.field) && !tierChanged) refreshLearned(card);
    if (input.dataset.field === 'title') clearStarterResult(card.querySelector('[data-task-starter]'));
  } catch (error) {
    input.setAttribute('aria-invalid', 'true');
    itemError(card, `没有保存：${error.message}。`);
  }
}
function clearStarterResult(form) {
  if (!form) return;
  const result = form.querySelector('[data-starter-result]');
  result.hidden = true;
  result.replaceChildren();
  form.querySelector('[data-starter-feedback]').textContent = '';
}
async function prepareTaskStarter(event) {
  const form = event.target.closest('[data-task-starter]');
  if (!form) return;
  event.preventDefault();
  const task = snapshot.tasks.find(item => item.id === form.closest('[data-item-id]').dataset.itemId);
  const textarea = form.elements.namedItem('material');
  const submit = form.querySelector('button[type="submit"]');
  if (!task || task.status !== 'active' || submit.disabled) return;
  const result = form.querySelector('[data-starter-result]');
  const feedback = form.querySelector('[data-starter-feedback]');
  const base = apiBase;
  const material = textarea.value.trim();
  const now = Date.now();
  const rest = lockedRests(snapshot).find(item => item.start <= now && now < item.end);
  const current = () => form.isConnected && base === apiBase &&
    snapshot.tasks.some(item => item.id === task.id && item.title === task.title && item.status === 'active');
  clearStarterResult(form);
  feedback.textContent = '正在整理…';
  textarea.readOnly = true;
  busy(submit, true, '生成起步卡', '正在整理…');
  try {
    const service = await ensureHealth(base);
    // 1.30 reads the material; 1.29.1 still gives a first step from the title alone.
    const rich = service.capabilities?.includes('starter_material_v1');
    if (!rich && !service.capabilities?.includes('replan_loop_v1')) throw new Error('起步卡需要 1.29 或更新的计算服务。');
    if (!current()) throw new Error('任务或服务地址已变化。');
    const body = { task_id: task.id, title: task.title, mode: 'rules' };
    if (rich) Object.assign(body, { material_text: material, resting: Boolean(rest), resting_label: rest?.label || '', ...(rest ? { resting_until: new Date(rest.end).toISOString() } : {}) });
    const card = await request('/api/v3/starter', body, base);
    if (!current()) throw new Error('任务或服务地址已变化。');
    const excerpts = card.material_brief?.excerpts || [];
    const draft = [task.title, ...(excerpts.length ? ['', '材料原文', ...excerpts.map(text => `- ${text}`)] : []), '', '第一步', card.action].join('\n');
    result.innerHTML = `<p class="starter-action"><strong>${card.resting ? '现在正休息' : '先做这一步'}</strong><span>${escapeHTML(card.action)}</span></p>
      ${material && !rich ? '<p class="field-help">当前计算服务还不能读材料，先按任务名给出第一步。</p>' : ''}
      ${excerpts.length ? `<h4>材料原文</h4><ul>${excerpts.map(text => `<li>${escapeHTML(text)}</li>`).join('')}</ul>` : ''}
      <button type="button" data-starter-copy>复制草稿</button>
      <label data-starter-copy-fallback hidden>草稿<textarea readonly rows="5">${escapeHTML(draft)}</textarea></label>`;
    result.hidden = false;
    feedback.textContent = '起步卡已生成。';
  } catch (error) {
    feedback.textContent = `没能生成起步卡：${error.message}`;
  } finally {
    textarea.readOnly = false;
    busy(submit, false, '生成起步卡', '正在整理…');
  }
}
async function copyStarterDraft(button) {
  const fallback = button.parentElement.querySelector('[data-starter-copy-fallback]');
  const draft = fallback.querySelector('textarea');
  try {
    await navigator.clipboard.writeText(draft.value);
    tell('起步草稿已复制。');
  } catch {
    fallback.hidden = false;
    draft.focus();
    draft.select();
    tell('草稿已选中，可以用复制快捷键。');
  }
}
function onItemClick(event) {
  const card = event.target.closest('[data-item-id]');
  if (!card) return;
  const id = card.dataset.itemId;
  const isTask = card.dataset.kind === 'task';
  const item = isTask ? snapshot.tasks.find(entry => entry.id === id) : snapshot.events.find(entry => entry.id === id);
  const copyStarter = event.target.closest('[data-starter-copy]');
  if (copyStarter) { copyStarterDraft(copyStarter); return; }
  try {
    const actual = event.target.closest('[data-actual]');
    if (actual) { saveActual(id, actual.dataset.actual); return; }
    const mark = event.target.closest('[data-mark]');
    if (mark) {
      saveFocus(setMark(focusSettings, id, mark.dataset.mark));
      for (const button of card.querySelectorAll('[data-mark]')) button.setAttribute('aria-pressed', String(focusSettings.marks[id] === button.dataset.mark));
      return;
    }
    const chip = event.target.closest('[data-estimate]');
    if (chip) {
      const minutes = Number(chip.dataset.estimate);
      const beforeTier = card.dataset.tier;
      card.querySelector('[data-field="estimate_minutes"]').value = String(minutes);
      const next = updateTask(snapshot, id, { estimate_minutes: minutes });
      const updated = next.tasks.find(t => t.id === id);
      const afterTier = updated ? itemTier(updated, 'task') : beforeTier;
      commit(next, { render: beforeTier !== afterTier ? 'all' : 'none' });
      return;
    }
    const action = event.target.closest('[data-action]')?.dataset.action;
    if (!action) return;
    const old = Boolean(card.closest('[data-roll="past"]'));
    if (!old && action !== 'delete') hold(item);
    if (action === 'delete') {
      if (!window.confirm(`删除「${item.title}」？`)) return;
      if (isTask && xieyiState.slots?.[id]) {
        xieyiState = normalizeXieyiState(removeTaskSlot(xieyiState, id));
        writeXieyi(storage, xieyiState);
      }
      commit(removeItem(snapshot, id));
    } else if (action === 'complete') {
      const finishing = item.status !== 'completed';
      commit(updateTask(snapshot, id, { status: finishing ? 'completed' : 'active' }));
      if (finishing && !old) askActual(id); // 隔了些天的旧事，用时已经记不准了
    } else if (action === 'cancel') {
      const status = item.status === 'cancelled' ? 'active' : 'cancelled';
      commit(isTask ? updateTask(snapshot, id, { status }) : updateEvent(snapshot, id, { status }));
    }
  } catch (error) { itemError(card, error.message); }
}
// ---- 越用越准的估时 -----------------------------------------------------
let estimateMemory = readMemory(storage);
const ACTUAL_CHOICES = [[30, '半小时'], [60, '1小时'], [120, '2小时'], [180, '3小时'], [300, '5小时']];
function askActual(id) {
  const card = $(`item-${id}`);
  if (!card) return;
  const task = snapshot.tasks.find(item => item.id === id);
  const choices = ACTUAL_CHOICES.map(([minutes, label]) => `<button type="button" class="chip" data-actual="${minutes}"${task?.estimate_minutes === minutes ? ' aria-pressed="true"' : ''}>${label}</button>`).join('');
  card.querySelector('.item-actions').insertAdjacentHTML('afterend', `<div class="actual-ask" role="group" aria-label="实际用了多久"><span>实际用了多久？记下来，下次同类的事会按你的实际用时估。</span><div class="chips">${choices}<button type="button" class="text-button" data-actual="skip">不记了</button></div></div>`);
}
/** A renamed task without an estimate gets (or loses) its learned suggestion without redrawing the card. */
function refreshLearned(card) {
  const task = snapshot.tasks.find(item => item.id === card.dataset.itemId);
  card.querySelector('.chip.is-learned')?.remove();
  const learned = task && task.status === 'active' && task.estimate_minutes === null ? suggestEstimate(estimateMemory, task.title) : null;
  if (!learned) return;
  card.querySelector('.chips[aria-label="预计用时快捷选择"]')?.insertAdjacentHTML('afterbegin', `<button type="button" class="chip is-learned" data-estimate="${learned.minutes}" aria-pressed="false" title="按你记录过的实际用时">${escapeHTML(learned.label)}</button>`);
}
function saveActual(id, value) {
  const card = $(`item-${id}`);
  card?.querySelector('.actual-ask')?.remove();
  if (value === 'skip') return;
  const task = snapshot.tasks.find(item => item.id === id);
  const before = estimateMemory;
  estimateMemory = recordActual(estimateMemory, task?.title, Number(value));
  writeMemory(storage, estimateMemory);
  if (task?.estimate_minutes) writeCalibration(storage, recordCalibration(readCalibration(storage), task.title, task.estimate_minutes, Number(value)));
  tell(estimateMemory === before ? '记下了；这类事还没有归类，暂不用于估时。' : '记下了，下次同类的事会参考这次的实际用时。');
}

for (const list of ['eventList', 'appointmentList', 'personalList', 'taskList', 'missedList', 'doneList', 'overList', 'droppedList']) {
  $(list).addEventListener('change', onItemChange);
  $(list).addEventListener('click', onItemClick);
  // Only a click on the summary counts as the user's choice: a card rendered open (because something is
  // missing) also fires 'toggle', and recording that would keep it open after the gap is filled.
  $(list).addEventListener('click', event => {
    const summary = event.target.closest('.item-edit:not(.task-starter) > summary');
    const id = summary?.closest('[data-item-id]')?.dataset.itemId;
    if (!id) return;
    if (summary.parentElement.open) openCards.delete(id); else openCards.add(id); // the click flips it right after
  });
}
$('missedAllDone').addEventListener('click', () => {
  const ids = pastPiles().missed.filter(task => isOver(task)).map(task => task.id); // 刚改好日子、还没归位的不算
  const mark = (from, to) => ids.reduce((next, id) => (next.tasks.some(task => task.id === id && task.status === from) ? updateTask(next, id, { status: to }) : next), snapshot);
  commit(mark('active', 'completed'));
  tell(`${ids.length} 件都勾掉了。`, '', { label: '撤回', run() { commit(mark('completed', 'active')); tell(''); } });
});
document.addEventListener('sixu:route', event => { if (event.detail !== 'items') settleHeld(); });
// 页面开着时到了点的，也收过去；正在这一页上写字就等一等
window.setInterval(() => {
  const busyHere = document.documentElement.dataset.current === 'items' && document.activeElement?.closest?.('[data-item-id]');
  if (!busyHere && !document.hidden && pastSign(pastPiles()) !== pastShown) { renderItems(); renderBadges(); }
}, 60000);
$('taskSection').addEventListener('submit', prepareTaskStarter);
$('taskSection').addEventListener('input', event => {
  if (event.target.name === 'material') clearStarterResult(event.target.closest('[data-task-starter]'));
});
$('taskSection').addEventListener('click', event => {
  const strip = event.target.closest('[data-group-open]');
  if (!strip) return;
  workGroup = strip.dataset.groupOpen;
  spreadWorkGroup(workGroup);
  strip.closest('[data-group]').querySelector('.group-head button')?.focus({ preventScroll: true });
});
$('addPersonal').addEventListener('click', () => {
  let next = addPersonalTask(snapshot, { day: localDate(Date.now()), slot: 'bu', estimate_minutes: 60 });
  const created = next.tasks[next.tasks.length - 1];
  if (created) {
    xieyiState = normalizeXieyiState(setTaskSlot(xieyiState, created.id, 'bu'));
    writeXieyi(storage, xieyiState);
  }
  const refMs = Date.parse(next.reference_time);
  if (Number.isFinite(refMs) && refMs - Date.now() > 5 * 60000) { next = setReferenceTime(next, currentMinuteISO()); calendarWeek = null; }
  commit(next);
  const title = $('personalList').lastElementChild?.querySelector('[data-field="title"]');
  title?.focus(); title?.select();
});
$('addTask').addEventListener('click', () => {
  commit(addTask(snapshot, { title: '新的截止之事' }));
  const title = document.getElementById(`item-${snapshot.tasks.at(-1).id}`).querySelector('[data-field="title"]');
  title.focus(); title.select();
});
$('addEvent').addEventListener('click', () => {
  commit(addEvent(snapshot, { title: '新的突发事项' }));
  const title = $('eventList').lastElementChild.querySelector('[data-field="title"]');
  title.focus(); title.select();
});
$('addAppointment').addEventListener('click', () => {
  commit(addEvent(snapshot, { title: '新的约定', kind: 'appointment' }));
  const title = $('appointmentList').lastElementChild.querySelector('[data-field="title"]');
  title.focus(); title.select();
});

// ---- Time ---------------------------------------------------------------
function readDayGrid() {
  return WEEKDAY_NAMES.map((_, index) => {
    if (!document.querySelector(`[data-day-on="${index}"]`).checked) return null;
    return { start: document.querySelector(`[data-day-start="${index}"]`).value, end: document.querySelector(`[data-day-end="${index}"]`).value };
  });
}
$('windowForm').addEventListener('submit', event => {
  event.preventDefault();
  try { commit(setDailyWindow(snapshot, readDayGrid())); $('windowError').textContent = ''; tell('作息范围已保存，留白会按它推算。'); }
  catch (error) { $('windowError').textContent = error.message; }
});
$('presetWindow').addEventListener('click', () => {
  commit(setDailyWindow(snapshot, DEFAULT_WINDOW));
  tell('已填入常用作息：工作日 8:00–23:00，周末 9:00–23:00，可以按自己的情况修改后再保存。');
});
$('clearWindow').addEventListener('click', () => {
  commit(setDailyWindow(snapshot, null));
  renderInkRhythmBar();
  renderSicePage();
  tell('已清除起居作息，自由时间已恢复未定义。');
});
$('referenceTime').addEventListener('change', event => {
  const value = fromLocalInput(event.target.value);
  if (!value) return tell('请填写完整的开始安排时刻。', 'warning');
  calendarWeek = null;
  commit(setReferenceTime(snapshot, value), { render: 'none' });
  renderCalendar();
});
$('useCurrentTime').addEventListener('click', () => { calendarWeek = null; commit(setReferenceTime(snapshot, currentMinuteISO())); });
$('addRoutine').addEventListener('click', () => {
  $('routineForm').hidden = false;
  $('routineFrom').value = localDate(Date.parse(snapshot.reference_time));
  $('routineError').textContent = '';
  $('routineTitle').focus();
});
$('cancelRoutine').addEventListener('click', () => { $('routineForm').hidden = true; });
$('routineForm').addEventListener('submit', event => {
  event.preventDefault();
  try {
    const weekdays = Array.from($('routineWeekdays').querySelectorAll('input:checked'), input => Number(input.value));
    commit(addRoutine(snapshot, { title: $('routineTitle').value, weekdays, start: $('routineStart').value, end: $('routineEnd').value,
      from: $('routineFrom').value, until: $('routineUntil').value || null, week_interval: Number($('routineInterval').value), location: $('routineLocation').value.trim() || null }));
    $('routineForm').reset();
    $('routineForm').hidden = true;
  } catch (error) { $('routineError').textContent = error.message; }
});
$('routineList').addEventListener('click', event => {
  const id = event.target.closest('[data-remove]')?.dataset.remove;
  if (id && window.confirm('删除这条例行占用？')) commit(removeItem(snapshot, id));
});
$('addAdjustment').addEventListener('click', () => { $('adjustmentForm').hidden = false; $('adjustmentError').textContent = ''; $('adjustmentStart').focus(); });
$('cancelAdjustment').addEventListener('click', () => { $('adjustmentForm').hidden = true; });
$('adjustmentForm').addEventListener('submit', event => {
  event.preventDefault();
  try {
    commit(addAdjustment(snapshot, { kind: $('adjustmentKind').value, start_at: fromLocalInput($('adjustmentStart').value), end_at: fromLocalInput($('adjustmentEnd').value), note: $('adjustmentNote').value.trim() || null }));
    $('adjustmentForm').reset();
    $('adjustmentForm').hidden = true;
  } catch (error) { $('adjustmentError').textContent = error.message; }
});
$('adjustmentList').addEventListener('click', event => {
  const id = event.target.closest('[data-remove]')?.dataset.remove;
  if (id) commit(removeItem(snapshot, id));
});

// ---- Timetable ----------------------------------------------------------
function readPeriods() {
  const periods = {};
  for (const line of $('periodText').value.split('\n').map(text => text.trim()).filter(Boolean)) {
    const match = /^(\d{1,2})\s+(\d{1,2}):(\d{2})\s*[-–—~至]\s*(\d{1,2}):(\d{2})$/.exec(line);
    if (!match) throw new Error(`节次时间“${line}”看不懂，请写成“1 08:00-08:45”`);
    const pad = value => value.padStart(2, '0');
    periods[String(Number(match[1]))] = { start: `${pad(match[2])}:${match[3]}`, end: `${pad(match[4])}:${match[5]}` };
  }
  return periods;
}
const periodLines = periods => Object.entries(periods).sort((a, b) => Number(a[0]) - Number(b[0])).map(([number, item]) => `${number} ${item.start}-${item.end}`);
function periodDifference(seen) {
  if (!seen) return '';
  let mine = {};
  try { mine = readPeriods(); } catch { /* An unreadable table differs from anything seen. */ }
  const differs = Object.entries(seen).some(([number, item]) => mine[number]?.start !== item.start || mine[number]?.end !== item.end);
  if (!differs) return '<p class="field-help">截图上的节次时间与下面填的一致。</p>';
  return `<div class="period-diff"><h4>截图上的节次时间与下面填的不同</h4><p class="field-help">${escapeHTML(periodLines(seen).join('；'))}</p><button type="button" id="usePeriodsSeen">改用截图上的节次时间并重新换算</button></div>`;
}
function timetablePreview(result) {
  const routines = result.routines.map(routine => `<li><strong>${escapeHTML(routine.title)}</strong><span>每周${weekdayText(routine.weekdays)} ${routine.start}–${routine.end}${routine.week_interval === 2 ? '（隔周）' : ''} · ${dateText(routine.from)}起${routine.until ? `至${dateText(routine.until)}` : ''}${routine.location ? ` · ${escapeHTML(routine.location)}` : ''}</span></li>`).join('');
  const drafts = result.drafts.map(draft => `<li><strong>${escapeHTML(draft.course.title)}</strong><span>${escapeHTML(draft.problem)}</span></li>`).join('');
  // The backend marks dropped courses with 未采用; other notes are the model's remarks about courses it did keep.
  const list = notes => notes.map(note => `<li>${escapeHTML(note)}</li>`).join('');
  const rejected = list(result.warnings.filter(note => note.includes('未采用')));
  const remarks = list(result.warnings.filter(note => !note.includes('未采用')));
  return `<div class="timetable-result">
    <h3>整理出 ${result.routines.length} 处底色${result.drafts.length ? `，${result.drafts.length} 门课还缺信息` : ''}</h3>
    <p class="field-help">课表是整学期的数据，请逐条对照原课表核对后再导入。</p>
    ${periodDifference(result.periods_seen)}
    ${routines ? `<ul class="plain-list">${routines}</ul>` : ''}
    ${drafts ? `<h4>还缺信息</h4><ul class="plain-list is-draft">${drafts}</ul>` : ''}
    ${rejected ? `<h4>没有采用的部分</h4><ul>${rejected}</ul>` : ''}
    ${remarks ? `<h4>整理时的提醒</h4><ul>${remarks}</ul>` : ''}
    ${result.routines.length ? `<button type="button" class="primary-button" id="adoptTimetable">核对无误，铺上这 ${result.routines.length} 处底色</button>` : ''}
  </div>`;
}
/** Shrink a screenshot to at most 2000px on its long side as JPEG; without canvas support, send it as it is. */
async function imageToDataUrl(file) {
  const read = blob => new Promise((resolve, reject) => { const reader = new window.FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(new Error('图片读取失败')); reader.readAsDataURL(blob); });
  try {
    const bitmap = await window.createImageBitmap(file);
    const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.9);
  } catch { return read(file); }
}
const TIMETABLE_BUTTONS = { model: ['recognizeTimetable', '整理课表', '正在整理…'], image: ['chooseTimetableImage', '从课表截图识别', '正在读截图…'], convert: ['reconvertTimetable', '按新的日期和节次重新换算', '正在换算…'] };
async function runTimetable(mode, file = null) {
  const text = $('timetableText').value.trim();
  if (mode !== 'image' && !text) return tell('请先粘贴课表文字，或上传课表截图。', 'warning');
  let periods;
  try { periods = readPeriods(); } catch (error) { return tell(error.message, 'warning'); }
  const body = { mode, term_start: $('termStart').value || null, periods };
  if (mode === 'convert') {
    if (!lastTimetable || lastTimetable.text !== text) return tell('课表文字改过了，请重新整理。', 'warning');
    body.courses = lastTimetable.result.courses;
  }
  const ticket = ++timetableSequence;
  const base = apiBase;
  const [buttonId, idle, working] = TIMETABLE_BUTTONS[mode];
  const button = $(buttonId);
  busy(button, true, idle, working);
  try {
    if (mode === 'image') {
      if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) throw new Error('请选择PNG、JPG、WebP或GIF格式的截图。');
      body.image = await imageToDataUrl(file);
    } else body.text = text;
    const result = await ensureHealth(base, { fresh: mode !== 'convert' });
    if (!result.capabilities.includes(mode === 'image' ? 'timetable_image_v3' : 'timetable_v3')) throw new Error(`计算服务还不支持${mode === 'image' ? '课表截图识别（需要后端1.15或更新）' : '课表识别（需要后端1.13或更新）'}。`);
    if (mode !== 'convert' && !result.timetable_model?.configured) throw new Error('本地服务没有配置 DeepSeek Key。重启服务时输入 Key 后再试。');
    const data = await (mode === 'convert' ? request : modelRequest)('/api/v3/timetable', body, base, mode === 'convert' ? 30000 : 100000);
    if (ticket !== timetableSequence) return;
    if (mode === 'image') $('timetableText').value = data.source.text;
    lastTimetable = { text: mode === 'image' ? data.source.text : text, result: data };
    $('timetablePreview').innerHTML = timetablePreview(data);
    $('reconvertTimetable').hidden = !data.courses.length;
  } catch (error) {
    if (ticket === timetableSequence) tell(`课表没有整理完成：${error.message}`, 'error');
  } finally {
    busy(button, false, idle);
  }
}
// 教务网页: a saved 金智「我的课表」page is read here in the browser (jw-timetable.js). Its period table
// and the week number shown on the page fill the form, and the courses go through the same
// convert step and preview as the other timetable routes; no model, no access code.
$('chooseJwPage').addEventListener('click', () => $('jwPage').click());
$('jwPage').addEventListener('change', async event => {
  const [file] = event.target.files || [];
  event.target.value = '';
  if (!file) return;
  try {
    if (!/\.html?$/i.test(file.name) && file.type !== 'text/html') throw new Error('请上传另存下来的 .html 网页文件。');
    if (file.size > 5_000_000) throw new Error('这个文件太大，不像是课表网页。');
    const source = typeof file.text === 'function' ? await file.text()
      : await new Promise((resolve, reject) => { const reader = new window.FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error('文件读不出来。')); reader.readAsText(file); });
    const parsed = parseJwTimetable(source);
    if (!parsed.courses.length) throw new Error('网页里的课程都没读懂，请改用复制课表文字或截图识别。');
    $('timetableText').value = parsed.text;
    const lines = Object.entries(parsed.periods).sort((a, b) => Number(a[0]) - Number(b[0])).map(([number, item]) => `${number} ${item.start}-${item.end}`);
    if (lines.length) $('periodText').value = lines.join('\n');
    const savedOn = new Date((file.lastModified || Date.now()) + 8 * 3600000).toISOString().slice(0, 10);
    const firstMonday = termStartFrom(savedOn, parsed.currentWeek);
    if (firstMonday) $('termStart').value = firstMonday;
    lastTimetable = { text: parsed.text, result: { courses: parsed.courses } };
    await runTimetable('convert');
    const notes = [`读出 ${parsed.courses.length} 种上课安排`];
    if (firstMonday) notes.push(`按网页上的「第${parsed.currentWeek}周」（${savedOn}保存）推算第1周周一为 ${firstMonday}，请核对`);
    if (parsed.skipped.length) notes.push(`${parsed.skipped.length} 个格子没读懂，未采用：${parsed.skipped.join('、')}`);
    tell(`${notes.join('；')}。`);
  } catch (error) {
    tell(`教务网页没有读成：${error.message}`, 'error');
  }
});
$('chooseTimetableImage').addEventListener('click', () => $('timetableImage').click());
$('timetableImage').addEventListener('change', event => {
  const [file] = event.target.files || [];
  if (file) runTimetable('image', file);
  event.target.value = '';
});
$('timetableForm').addEventListener('submit', event => { event.preventDefault(); runTimetable('model'); });
$('reconvertTimetable').addEventListener('click', () => runTimetable('convert'));
$('timetablePreview').addEventListener('click', event => {
  if (event.target.closest('#usePeriodsSeen') && lastTimetable?.result.periods_seen) {
    $('periodText').value = periodLines(lastTimetable.result.periods_seen).join('\n');
    runTimetable('convert');
    return;
  }
  if (!event.target.closest('#adoptTimetable') || !lastTimetable) return;
  const { source, routines } = lastTimetable.result;
  commit(addTimetable(snapshot, { source, routines }));
  $('timetablePreview').innerHTML = `<p class="field-help">已铺上 ${routines.length} 处底色。</p>`;
  lastTimetable = null;
  $('reconvertTimetable').hidden = true;
  tell(`已铺上 ${routines.length} 处底色（例行占用），留白会扣除这些时间。`);
});

// ---- Calendar interactions ------------------------------------------------
/** 换周、换月：第一眼就画出来，方向带一点位移。 */
function stepCalendar(step) {
  calTurn = step > 0 ? 'is-turn-next' : step < 0 ? 'is-turn-prev' : 'is-turn-home';
  if (calView === 'month') {
    const month = step ? shiftMonth(monthShown(), step) : monthStartOf(Date.now());
    const now = month === monthStartOf(Date.now());
    calendarWeek = now ? null : weekStart(month); calendarResult = null; solveState = null; calMonth = month;
    renderCalendar();
    return;
  }
  if (!step && calendarWeek === null) { renderCalendar(); window.scrollTo({ top: 0, behavior: scrollBehavior() }); return; }
  showWeek(step ? shownWeek() + step * 7 * DAY : null);
}
function setCalView(view) {
  if (view === calView || !CALENDAR_VIEWS.some(([key]) => key === view)) return;
  calView = view; calTurn = 'is-turn-home'; alldayPick = ''; calBgMenu = false;
  if (view === 'month') calMonth = null; else { calMonth = null; if (!calendarResult && !calendarLoading) computeCalendar(); }
  if (view !== 'week') calendarAnalyzed = false;
  rememberCalView();
  renderCalendar();
}
$('calendarView').addEventListener('input', event => {
  if (!event.target.matches('[data-cal-bg-depth]')) return;
  calBgDepth = Number(event.target.value);
  writePaper(storage, { paper: calBg, depth: calBgDepth });
  layPaper();
});
window.SixuCalendarFlip = { step(step) { if (datePicker?.isOpen()) return false; stepCalendar(step); return true; } };
/** 点左上角的日期跳过去：周视图与四时跳到那一周，月历跳到那个月。 */
function goToDate(ms) {
  const from = calView === 'month' ? monthShown() : shownWeek();
  if (calView === 'month') {
    const month = monthStartOf(ms); const now = month === monthStartOf(Date.now());
    calTurn = month === from ? 'is-turn-home' : month > from ? 'is-turn-next' : 'is-turn-prev';
    calendarWeek = now ? null : weekStart(month); calendarResult = null; solveState = null; calMonth = month;
    renderCalendar();
    return;
  }
  const week = weekStart(ms);
  calTurn = week === from ? 'is-turn-home' : week > from ? 'is-turn-next' : 'is-turn-prev';
  if (isPhoneViewport() && mobileSpan === '3day') mobileDayOffset = 0;
  showWeek(week);
}
/** 小月历上的记号：考试、截止、有安排。课每周都有，不标。 */
function dateMarks(day) {
  const items = dayItems({ snapshot, day });
  const events = items.filter(item => ['temporary', 'appointment', 'start', 'work'].includes(item.type));
  const exam = events.some(item => isExam(item.title));
  const due = items.filter(item => item.type === 'deadline').length;
  return exam || due || events.length ? { exam, due, events: events.length } : null;
}
datePicker = createDatePicker({
  shown: () => (calView === 'month' ? monthShown() : shownWeek()),
  unit: () => (calView === 'month' ? 'month' : 'week'),
  marks: dateMarks,
  heat: month => { const next = shiftMonth(month, 1); const inside = at => at >= month && at < next; return (snapshot.events.filter(event => event.status === 'active' && inside(Date.parse(event.start_at || ''))).length + snapshot.tasks.filter(task => task.status === 'active' && inside(Date.parse(task.deadline_at || ''))).length) / 12; },
  pick: goToDate,
});

/** 把还没定的事放到某天，或把已定的挪个时候。at 是钟点（落在时间轴上），day 只定哪天。 */
const DROP_MINUTES = 60;
function placeItem(ref, { day = '', at = null, desk = false, slot = null }) {
  const [kind, ...rest] = ref.split(':'); const id = rest.join(':');
  const before = { snapshot, xieyi: xieyiState };
  const when = at !== null ? readable(isoAt(at)) : day ? `${Number(day.slice(5, 7))}月${Number(day.slice(8))}日` : '';
  let title = ''; let next = snapshot; let state = xieyiState; let said = '';
  try {
    if (kind === 'event') {
      const event = snapshot.events.find(entry => entry.id === id);
      if (!event || desk) return;
      const from = Date.parse(event.start_at); const long = Date.parse(event.end_at) - from;
      const start = at ?? Date.parse(`${day}T${isoAt(from).slice(11, 16)}:00+08:00`);
      if (start === from) return;
      title = event.title;
      next = updateEvent(snapshot, id, { start_at: isoAt(start), end_at: isoAt(start + long) });
    } else if (kind === 'note') {
      const note = (xieyiState.notes || []).find(entry => entry.id === id);
      if (!note || desk || !(day || at !== null)) return;
      title = note.title;
      state = { ...state, notes: state.notes.map(entry => (entry.id === id ? { ...entry, date: day || localDate(at) } : entry)) };
    } else {
      let taskId = id;
      if (kind === 'wish' || kind === 'goal') {
        const source = kind === 'wish' ? (xieyiState.wishes || []).find(wish => wish.id === id) : (xieyiState.goals || []).find(goal => goal.id === id);
        if (!source || desk) return;
        next = addPersonalTask(next, { title: source.title });
        taskId = next.tasks[next.tasks.length - 1].id;
        if (kind === 'wish') state = updateWish(state, id, { status: 'started', linkId: taskId });
      }
      const task = next.tasks.find(entry => entry.id === taskId);
      if (!task) return;
      title = task.title;
      const due = ownDeadline(task);
      if (due) {
        const minutes = task.estimate_minutes || DROP_MINUTES;
        if (desk) { tell(`「${title}」${readable(task.deadline_at)} 截止，放不回案头。真不急了，去诸事里把截止去掉。`, 'warning'); return; }
        const from = at ?? Date.parse(slotBounds(day, slot).earliest_start_at);
        if (from + minutes * 60000 > due) { tell(`「${title}」${readable(task.deadline_at)} 截止，挪到那时就迟了。`, 'warning'); return; }
        next = updateTask(next, taskId, { estimate_minutes: minutes, earliest_start_at: isoAt(from) });
        said = `「${title}」从${readable(isoAt(from))}起做，截止不变。`;
      }
      else if (desk) {
        if (!isPersonal(task) || (!task.deadline_at && !task.earliest_start_at)) return;
        const from = (state.wishes || []).find(wish => wish.linkId === taskId && ['started', 'scheduled'].includes(wish.status));
        if (from) { next = removeItem(next, taskId); state = updateWish(state, from.id, { title, status: 'open', linkId: null }); } // 原是一条锦囊，就放回那一条，不留两份
        else next = setPersonalDay(next, taskId, '');
        state = removeTaskSlot(state, taskId);
      }
      else if (at !== null) {
        const minutes = task.estimate_minutes || DROP_MINUTES;
        next = updateTask(next, taskId, { estimate_minutes: minutes, earliest_start_at: isoAt(at), deadline_at: isoAt(at + minutes * 60000) });
        state = removeTaskSlot(state, taskId);
      } else {
        const to = slot || state.slots?.[taskId] || inferSlotFromText(task.title) || 'bu';
        next = setPersonalDay(next, taskId, day, to); state = setTaskSlot(state, taskId, to);
      }
    }
  } catch (error) { tell(error.message, 'warning'); return; }
  deskPick = ''; alldayPick = '';
  xieyiState = normalizeXieyiState(state); writeXieyi(storage, xieyiState);
  if (next !== snapshot) commit(next); else commitXieyi(xieyiState);
  tell(said || (desk ? `「${title}」放回案头，日子以后再定。` : `「${title}」定在${when}。`), '', { label: '撤回', run() {
    xieyiState = normalizeXieyiState(before.xieyi); writeXieyi(storage, xieyiState);
    commit({ ...before.snapshot, revision: snapshot.revision + 1 });
  } });
}
createCalendarDrag({
  hosts: [$('calendarView')],
  minutesOf(ref) {
    const id = ref.slice(ref.indexOf(':') + 1);
    const event = ref.startsWith('event:') && snapshot.events.find(entry => entry.id === id);
    if (event) return Math.max(15, (Date.parse(event.end_at) - Date.parse(event.start_at)) / 60000);
    return snapshot.tasks.find(task => task.id === id)?.estimate_minutes || DROP_MINUTES;
  },
  onDrop: placeItem,
});

onBoards('click', event => {
  const modeBtn = event.target.closest('[data-cal-mode]');
  if (modeBtn) { setCalView(modeBtn.dataset.calMode); return; }
  if (event.target.closest('[data-cal-desk]')) {
    deskOpen = calendarAnalyzed ? true : !deskOpen; calendarAnalyzed = false; deskPick = '';
    rememberCalView(); renderCalendar();
    return;
  }
  if (event.target.closest('[data-cal-painting]')) { openPainting(); return; }
  const monthDay = event.target.closest('[data-mo-day]');
  if (monthDay) { calView = 'week'; calTurn = 'is-turn-home'; rememberCalView(); showWeek(Date.parse(`${monthDay.dataset.moDay}T00:00:00+08:00`)); return; }
  const deskItem = event.target.closest('[data-dk-open]');
  if (deskItem) { deskPick = deskPick === deskItem.dataset.dkOpen ? '' : deskItem.dataset.dkOpen; renderCalendar(); return; }
  const put = event.target.closest('[data-dk-put]');
  if (put) { const [ref, day] = put.dataset.dkPut.split('|'); placeItem(ref, { day }); return; }
  const more = event.target.closest('[data-ca-open]');
  if (more) { alldayPick = alldayPick === more.dataset.caOpen ? '' : more.dataset.caOpen; renderCalendar(); $('calendarView').querySelector('.ca-menu button')?.focus({ preventScroll: true }); return; }
  const full = event.target.closest('[data-ca-expand]');
  if (full) { alldayFull.add(full.dataset.caExpand); renderCalendar(); return; }
  const slotPick = event.target.closest('[data-ca-slot]');
  if (slotPick) {
    const cutAt = slotPick.dataset.caSlot.lastIndexOf(':'); const id = slotPick.dataset.caSlot.slice(0, cutAt);
    const task = snapshot.tasks.find(entry => entry.id === id);
    if (task) placeItem(`task:${id}`, { day: personalDay(task), slot: slotPick.dataset.caSlot.slice(cutAt + 1) });
    return;
  }
  const shelve = event.target.closest('[data-ca-shelve]');
  if (shelve) { placeItem(`task:${shelve.dataset.caShelve}`, { desk: true }); return; }
  if (alldayPick && !event.target.closest('.ca-menu')) { alldayPick = ''; renderCalendar(); return; }
  const goalToggleBtn = event.target.closest('[data-xy-goal-toggle]');
  if (goalToggleBtn) { commitXieyi(toggleGoal(xieyiState, goalToggleBtn.dataset.xyGoalToggle)); return; }
  const taskToggleBtn = event.target.closest('[data-xy-task-toggle]');
  if (taskToggleBtn) {
    const task = snapshot.tasks.find(t => t.id === taskToggleBtn.dataset.xyTaskToggle);
    if (!task) return;
    const finishing = task.status !== 'completed';
    commit(updateTask(snapshot, task.id, { status: finishing ? 'completed' : 'active' }));
    return;
  }
  const taskDelBtn = event.target.closest('[data-xy-task-del]');
  if (taskDelBtn) {
    const taskId = taskDelBtn.dataset.xyTaskDel;
    if (xieyiState.slots?.[taskId]) {
      xieyiState = normalizeXieyiState(removeTaskSlot(xieyiState, taskId));
      writeXieyi(storage, xieyiState);
    }
    commit(removeItem(snapshot, taskId));
    return;
  }
  const upgradeBtn = event.target.closest('[data-xy-upgrade]');
  if (upgradeBtn) {
    const [taskId, minRaw] = upgradeBtn.dataset.xyUpgrade.split(':');
    applyXieyiDuration(taskId, Number(minRaw));
    return;
  }
  const noteToggleBtn = event.target.closest('[data-xy-note-toggle]');
  if (noteToggleBtn) { commitXieyi(toggleNote(xieyiState, noteToggleBtn.dataset.xyNoteToggle)); return; }
  const noteDelBtn = event.target.closest('[data-xy-note-del]');
  if (noteDelBtn) { commitXieyi(removeNote(xieyiState, noteDelBtn.dataset.xyNoteDel)); return; }
  const presetBtn = event.target.closest('[data-xy-log-preset]');
  if (presetBtn) {
    const form = presetBtn.closest('[data-xy-log-form]');
    const input = form?.querySelector('input[name="minutes"]');
    if (input) input.value = presetBtn.dataset.xyLogPreset;
    return;
  }
  const logDelBtn = event.target.closest('[data-xy-log-del]');
  if (logDelBtn) { commitXieyi(removeTimeLog(xieyiState, logDelBtn.dataset.xyLogDel)); return; }
  if (event.target.closest('[data-cal-pick]')) { calBgMenu = false; $('calendarView').querySelector('.pp')?.remove(); datePicker.toggle(); return; }
  if (calBgMenu && !event.target.closest('.cal-bg-wrap')) {
    calBgMenu = false;
    if (!event.target.closest('[data-cal-span-toggle], [data-cal-week], [data-cal-analyze], [data-cal-mode]')) {
      renderCalendar();
      return;
    }
  }
  if (event.target.closest('[data-cal-span-toggle]')) {
    mobileSpan = mobileSpan === '3day' ? 'week' : '3day';
    mobileDayOffset = 0;
    calBgMenu = false;
    renderCalendar();
    (window.requestAnimationFrame || window.setTimeout)(fitCalendar);
    return;
  }
  if (event.target.closest('[data-cal-bg-toggle]')) {
    calBgMenu = !calBgMenu;
    renderCalendar();
    return;
  }
  const bgPick = event.target.closest('[data-cal-bg-pick]');
  if (bgPick) {
    const mode = bgPick.dataset.calBgPick;
    if (mode === 'custom' && !calBgPhoto) { openCalBgPicker(); return; }
    calBg = mode;
    writePaper(storage, { paper: calBg, depth: calBgDepth });
    renderCalendar(); // 菜单不收：一张张换着看，看中了再点别处
    $('calendarView').querySelector(`[data-cal-bg-pick="${mode}"]`)?.focus({ preventScroll: true });
    return;
  }
  if (event.target.closest('[data-cal-bg-upload]')) {
    openCalBgPicker();
    return;
  }
  const week = event.target.closest('[data-cal-week]');
  if (week) {
    const step = Number(week.dataset.calWeek);
    if (isPhoneViewport() && mobileSpan === '3day' && step !== 0) {
      const startMs = shownWeek();
      const todayIdx = Math.floor((Date.now() - startMs) / DAY);
      const anchor = todayIdx >= 0 && todayIdx <= 6 ? Math.min(4, todayIdx) : 0;
      const curStart = Math.max(0, Math.min(4, anchor + mobileDayOffset));
      let nextStart = curStart + step * 3;
      if (step > 0 && curStart < 4 && nextStart > 4) nextStart = 4;
      if (step < 0 && curStart > 0 && nextStart < 0) nextStart = 0;
      if (nextStart >= 0 && nextStart <= 4) {
        mobileDayOffset = nextStart - anchor;
        renderCalendar();
        (window.requestAnimationFrame || window.setTimeout)(fitCalendar);
        return;
      }
      mobileDayOffset = step > 0 ? -4 : 4;
    } else if (step === 0) {
      mobileDayOffset = 0;
    }
    stepCalendar(step);
    return;
  }
  if (event.target.closest('[data-cal-analyze]')) {
    calendarAnalyzed = !calendarAnalyzed;
    if (calendarAnalyzed && calView !== 'week') { calView = 'week'; calMonth = null; rememberCalView(); if (!calendarResult && !calendarLoading) computeCalendar(); }
    renderCalendar();
    if (calendarAnalyzed) $('calendarView').querySelector('.is-analysis')?.scrollIntoView?.({ block: 'nearest', behavior: scrollBehavior() });
    return;
  }
  if (event.target.closest('[data-use-now]')) {
    calendarWeek = null;
    commit(setReferenceTime(snapshot, currentMinuteISO()));
    tell('已恢复按当前时间安排。');
    return;
  }
  // 点留白、或这一天里还没定义的空处，就在那个时刻落一笔（.139）。
  const day = event.target.closest('.cal-day');
  const freeBand = event.target.closest('[data-cal-pen]');
  if (day && (freeBand || event.target === day)) {
    const rect = day.getBoundingClientRect();
    const top = Number(day.dataset.dayTop);
    const span = Number(day.dataset.daySpan);
    const ratio = rect.height ? Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)) : 0;
    const at = Math.floor((top + ratio * span) / (15 * 60000)) * 15 * 60000;
    openPen(at, freeBand ? Number(freeBand.dataset.freeEnd) : null);
    return;
  }
  const goto = event.target.closest('[data-cal-goto="time"]');
  if (goto) { window.SixuRouter?.go('time'); openRoll(goto.dataset.calRoll || 'free'); return; }
  if (event.target.closest('[data-strategy-undo]')) { undoStrategy(); return; }
  const pick = event.target.closest('[data-rp-pick]');
  if (pick && replanState?.preview) { replanState.chosen = pick.dataset.rpPick; renderCalendar(); return; }
  if (event.target.closest('[data-rp-apply]')) { applyReplan(); return; }
  if (event.target.closest('[data-rp-dismiss]')) { dismissReplan(); return; }
  if (event.target.closest('[data-rp-start]')) { toggleStart(); return; }
  if (event.target.closest('[data-solve]')) { runSolve(); return; }
  const plan = event.target.closest('[data-plan]');
  if (plan) { applyPlan(Number(plan.dataset.plan)); return; }
  const focus = event.target.closest('[data-cal-focus]');
  if (focus) { calendarFocus = calendarFocus === focus.dataset.calFocus ? '' : focus.dataset.calFocus; renderCalendar(); return; }
  if (event.target.closest('[data-cal-retry]')) { calendarError = ''; computeCalendar(); return; }
  const weigh = event.target.closest('[data-weigh]');
  if (weigh) { weighConflict(weigh.dataset.weigh); return; }
  if (event.target.closest('[data-copy-note]')) { copyNote(); return; }
  const option = event.target.closest('[data-strategy]');
  if (option) { applyStrategy(option.dataset.strategy); return; }
  const target = event.target.closest('[data-cal-item]');
  if (!target) return;
  const { calItem: id, calLayer: layer } = target.dataset;
  const element = $(layer === 'routine' ? `routine-${id}` : `item-${id}`);
  if (element) showOnPage(element, 'center');
});

function handleXieyiLogSubmit(logForm) {
  try {
    const el = logForm.elements;
    const kind = String(el.kind?.value || 'study');
    const minutes = Number(el.minutes?.value);
    const date = String(el.date?.value || localDate(Date.now()));
    const taskId = String(el.taskId?.value || '').trim() || null;
    if (kind === 'move') {
      const activity = String(el.activity?.value || '其他');
      lifePanel.logMove({ activity, minutes, date });
      tell(`已记下${activity === '其他' ? '锻炼' : activity} ${minutes} 分钟，司身那边也一起算上了。`);
      return;
    }
    const linked = taskId ? snapshot.tasks.find(t => t.id === taskId) : null;
    const rawTitle = String(el.title?.value || '').trim();
    const title = rawTitle || linked?.title || '专注砚耕';
    commitXieyi(addTimeLog(xieyiState, { kind: 'study', title, minutes, date, taskId, source: 'manual' }));
    if (linked) {
      estimateMemory = recordActual(estimateMemory, linked.title, minutes);
      writeMemory(storage, estimateMemory);
      if (linked.estimate_minutes) writeCalibration(storage, recordCalibration(readCalibration(storage), linked.title, linked.estimate_minutes, minutes));
      tell(`已记入砚耕 ${minutes} 分钟，并同步校准「${linked.title}」的耗时记忆。`);
    } else {
      tell(`已记入砚耕 ${minutes} 分钟。`);
    }
  } catch (error) { tell(error.message, 'warning'); }
}

function applyXieyiDuration(taskId, minutes) {
  const task = snapshot.tasks.find(t => t.id === taskId);
  if (!task || !Number.isFinite(minutes)) return;
  alldayPick = '';
  if (minutes <= 0) {
    commit(updateTask(snapshot, taskId, { estimate_minutes: null }));
    tell(`「${task.title}」不占时间了，留在当天顶上。`);
    return;
  }
  const mins = Math.min(720, Math.max(5, Math.round(minutes)));
  const day = personalDay(task);
  const slot = xieyiState.slots?.[taskId] || inferSlotFromText(task.title) || slotFromTimestamp(task.earliest_start_at || task.deadline_at) || 'bu';
  const patch = { estimate_minutes: mins, ...(day && !hasPersonalClock(task) ? slotBounds(day, slot) : {}) };
  commit(updateTask(snapshot, taskId, patch));
  tell(`「${task.title}」预计 ${minutesLabel(mins)}，替你排进${SLOT_NAMES[slot] || '当天'}的空档。`);
}

onBoards('change', event => {
  const pick = event.target.closest('[data-dk-date]');
  if (pick?.value) placeItem(pick.dataset.dkDate, { day: pick.value });
});
onBoards('submit', event => {
  const quick = event.target.closest('[data-ca-add], [data-dk-add]');
  if (quick) {
    event.preventDefault();
    const title = quick.elements.title.value.trim();
    if (!title) return;
    quick.reset();
    const day = quick.dataset.caAdd || '';
    const slot = day ? quick.dataset.caSlotTo || inferSlotFromText(title) || 'bu' : null;
    const next = addPersonalTask(snapshot, { title, ...(day ? { day, slot } : {}) });
    if (day) { alldayFull.add(day); xieyiState = normalizeXieyiState(setTaskSlot(xieyiState, next.tasks[next.tasks.length - 1].id, slot)); writeXieyi(storage, xieyiState); }
    commit(next);
    return;
  }
  const goalForm = event.target.closest('[data-xy-goal-form]');
  if (goalForm) {
    event.preventDefault();
    try {
      const { horizon, periodKey, title } = goalForm.elements;
      const goal = { horizon: String(horizon?.value || 'week'), periodKey: String(periodKey?.value || periodKeyFor('week', shownWeek())), title: String(title?.value || '') };
      goalForm.reset();
      commitXieyi(addGoal(xieyiState, goal));
      tell(`立下了：${goal.title}。`);
    } catch (error) { tell(error.message, 'warning'); }
    return;
  }
  const logForm = event.target.closest('[data-xy-log-form]');
  if (logForm) {
    event.preventDefault();
    handleXieyiLogSubmit(logForm);
  }
});
/** Apply one rule-based strategy from the calendar result; the previous list is kept for one undo. */
/** One rule-based change (a 叠墨 strategy or a step of a 多方案 plan) applied to a list; null for 'review'. */
function withAction(base, { action, params }) {
  if (action === 'skip_routine_date') return skipRoutineDate(base, params.routine_id, params.date);
  if (action === 'cancel_event') return updateEvent(base, params.event_id, { status: 'cancelled' });
  if (action === 'move_event') return updateEvent(base, params.event_id, { start_at: params.start_at, end_at: params.end_at });
  if (action === 'update_task') return updateTask(base, params.task_id, params.patch);
  if (action === 'add_free') return addAdjustment(base, { kind: 'add', start_at: params.start_at, end_at: params.end_at, note: params.note });
  return null;
}

// ---- 精确重排与多方案对比（后端 /api/v3/solve）--------------------------------
async function runSolve() {
  const revision = snapshot.revision;
  const base = apiBase;
  solveState = { loading: true };
  renderCalendar();
  try {
    const live = Math.max(Date.parse(snapshot.reference_time), Date.parse(currentMinuteISO()));
    const result = await request('/api/v3/solve', { snapshot: { ...snapshot, reference_time: new Date(live).toISOString() }, range: weekRange(shownWeek()), transit_minutes: 10 }, base, 60000);
    if (revision !== snapshot.revision || base !== apiBase) return;
    solveState = { result };
  } catch (error) {
    if (revision !== snapshot.revision) return;
    solveState = { error: `没能求解：${error.message}` };
  }
  renderCalendar();
}
function applyPlan(index) {
  const plan = solveState?.result?.pareto_plans?.[index];
  if (!plan) return;
  let next = snapshot;
  try {
    for (const action of plan.actions) next = withAction(next, action) || next;
  } catch (error) { tell(`这个方案没能采用：${error.message}`, 'error'); return; }
  const before = snapshot;
  const digest = calendarResult ? resultDigest(calendarResult, shownWeek(), Date.now()) : null;
  commit(next);
  strategyUndo = { before, label: `${plan.name}（${plan.actions.map(action => action.label).join('；')}）`, note: '', digest, changes: null };
  tell(`已采用：${plan.name}`);
}

// ---- 计划被打断：重排预览与确认（后端 /api/v3/replan/*）-----------------------------
// One sentence in 研墨 becomes a draft (an interruption, a rest to keep, a low/high-energy window). The backend
// plans every option inside the hard constraints and says whether the user has to choose; only then a card shows.
// Nothing is written until a plan is taken, and what is written is exactly what the 日历 then draws.
function saveFocus(next, { render = true } = {}) {
  focusSettings = next;
  writeFocus(storage, next);
  renderFocusSetup();
renderInkRhythmBar();
  renderInkRail();
  if (render) renderCalendar();
  scheduleCloudSync();
}
function liveSnapshot() {
  return { ...snapshot, reference_time: new Date(Math.max(Date.parse(snapshot.reference_time), Date.parse(currentMinuteISO()))).toISOString() };
}
async function startReplan(draft) {
  const base = apiBase;
  const revision = snapshot.revision;
  const range = replanRange(snapshot, draft, Date.now());
  const loading = { loading: true, draft };
  replanState = loading;
  stopStart();
  renderCalendar();
  try {
    const service = await ensureHealth(base);
    if (!service.capabilities?.includes('replan_loop_v1')) throw new Error('当前计算服务还不能重排（需要后端 1.29 及以上）。');
    const body = previewRequest({ snapshot: liveSnapshot(), focus: focusSettings, draft, now: Date.now(), range, history: readCalibration(storage) });
    const preview = await request('/api/v3/replan/preview', body, base, 60000);
    // The list changed (cleared, edited, another plan taken) while the preview was computed: it no longer applies.
    if (replanState !== loading) return replanState;
    if (base !== apiBase || snapshot.revision !== revision) { replanState = { error: '清单在重算途中有变化，这次没有记下；需要的话请再说一遍。', draft }; return replanState; }
    replanState = { preview, draft, body, range, revision, chosen: null };
    if (preview.status === 'ready' && !preview.needs_decision) await applyReplan({ quiet: true });
  } catch (error) {
    replanState = { error: `没能按这句话重算：${error.message}`, draft };
  } finally { renderCalendar(); }
  return replanState;
}
async function applyReplan({ quiet = false } = {}) {
  const state = replanState;
  if (!state?.preview || state.applying || state.preview.status !== 'ready') return;
  const plans = state.preview.candidate_plans || [];
  const plan = plans.find(item => item.plan_id === state.chosen) || plans.find(item => item.recommended) || plans[0];
  if (!plan) return;
  if (state.revision !== snapshot.revision) { tell('清单刚刚变过，已按最新清单重算。', 'warning'); await startReplan(state.draft); return; }
  state.applying = true;
  renderCalendar();
  const moved = plan.task_changes.filter(change => change.changed);
  const before = snapshot;
  const focusBefore = focusSettings;
  const base = apiBase;
  try {
    const result = await request('/api/v3/replan/confirm', confirmRequest({ snapshot: state.body.snapshot, range: state.range, preview: state.preview, plan, now: state.body.now }), base, 60000);
    // Checked again on the way back: if the list changed while the server confirmed (清空清单, an edit,
    // another tab), writing the old plan back would undo the user's newer change. Drop it instead.
    if (replanState !== state || snapshot !== before || base !== apiBase) {
      if (replanState === state) replanState = null;
      tell('清单在写回途中有变化，这次重排没有写入；需要的话请再说一遍。', 'warning');
      renderCalendar();
      return;
    }
    const next = parseTimeSnapshot(JSON.stringify({ ...result.snapshot, revision: snapshot.revision + 1 }));
    if (state.draft?.state) saveFocus(addStates(focusSettings, [state.draft.state]), { render: false });
    flipFrom = moved.length ? workRects() : null;
    commit(next);
    const said = draftLabel(state.draft || {});
    const label = moved.length ? `${plan.name}：${moved.map(change => `「${change.title}」挪到 ${change.after.map(block => spanText(Date.parse(block.start), Date.parse(block.end))).join('、')}`).join('；')}` : `${said}，安排不用动`;
    strategyUndo = { before, label, note: '', digest: null, changes: [], replan: true, focusBefore };
    replanState = { applied: true, label, starter: state.preview.five_minute_starter || null };
    if (!quiet) tell(`已采用：${plan.name}`);
  } catch (error) {
    if (replanState !== state) return; // the card was dismissed or the list cleared meanwhile
    if (error.code === 'stale_preview') { tell('清单刚刚变过，已按最新清单重算。', 'warning'); await startReplan(state.draft); return; }
    // Nothing was for the user to choose, so there is no card to fall back to: say it was not recorded.
    replanState = quiet ? { error: `没能记下这次变化：${error.message}`, draft: state.draft } : { ...state, applying: false };
    if (!quiet) tell(`没能写回：${error.message}`, 'error');
  }
  renderCalendar();
}
function dismissReplan() {
  const waiting = replanState && !replanState.applied;
  replanState = null;
  stopStart();
  renderCalendar();
  if (waiting) tell('没改安排；你刚才说的没有写进日历。');
}
function stopStart() {
  if (replanClock) window.clearInterval(replanClock.timer);
  replanClock = null;
}
function toggleStart() {
  if (replanClock) { stopStart(); renderCalendar(); return; }
  replanClock = { left: 300, timer: window.setInterval(() => {
    replanClock.left -= 1;
    for (const button of $('calendarView').querySelectorAll('[data-rp-start]')) button.textContent = `还剩 ${Math.floor(replanClock.left / 60)}:${String(replanClock.left % 60).padStart(2, '0')} · 结束`;
    if (replanClock.left <= 0) { stopStart(); renderCalendar(); tell('五分钟到了。想接着做就继续，停在这里也算开了头。'); }
  }, 1000) };
  renderCalendar();
}
/** 起居 · 常用专注时段 and the temporary states said in 研墨 (each can be removed). */
function renderFocusSetup() {
  const form = $('focusForm');
  if (!form) return;
  const fill = (key, id) => {
    const w = focusSettings.windows.find(item => item.id === id);
    $(`focus${key}On`).checked = Boolean(w);
    if (w) { $(`focus${key}Start`).value = w.start; $(`focus${key}End`).value = w.end; }
  };
  fill('Weekday', 'w-weekday');
  fill('Weekend', 'w-weekend');
  const states = focusSettings.states.filter(state => Date.parse(state.end_at) > Date.now());
  const lw = (focusSettings.lowWindows || [])[0];
  if ($('focusLowOn')) {
    $('focusLowOn').checked = Boolean(lw);
    if (lw) { $('focusLowStart').value = lw.start; $('focusLowEnd').value = lw.end; }
  }
  $('focusStates').innerHTML = states.length ? `<p class="field-help">研墨里说过的状态</p><ul class="focus-state-list">${states.map(state => `<li><span>${state.level === 'low' ? '精力偏低' : '临时专注'} ${escapeHTML(dayLabel(Date.parse(state.start_at)))} ${spanText(Date.parse(state.start_at), Date.parse(state.end_at))}</span><em>“${escapeHTML(state.text)}”</em><button type="button" class="text-button" data-focus-state="${escapeHTML(state.id)}">删去</button></li>`).join('')}</ul>` : '';
  renderInkRhythmBar();
}
$('focusForm')?.addEventListener('submit', event => {
  event.preventDefault();
  const span = key => ($(`focus${key}On`)?.checked ? { start: $(`focus${key}Start`).value, end: $(`focus${key}End`).value } : null);
  try {
    saveFocus(setCommonWindows(focusSettings, { weekday: span('Weekday'), weekend: span('Weekend'), low: span('Low') }));
    $('focusError').textContent = '';
    tell((focusSettings.windows.length || (focusSettings.lowWindows || []).length) ? '作息节律已保存。日历、观澜和知己都会跟着调整。' : '已清除自定义专注与易倦时段。');
  } catch (error) { $('focusError').textContent = error.message; }
});
$('clearFocusBtn')?.addEventListener('click', () => {
  const nextFocus = { ...setCommonWindows(focusSettings, { weekday: null, weekend: null, low: null }), states: [] };
  userProfile = normalizeProfile({ ...userProfile, preferred_focus_slots: [], rhythm_customized: false });
  writeProfile(storage, userProfile);
  saveFocus(nextFocus);
  renderSicePage();
  if (authSession?.token) request('/api/v3/agent/profile', { profile: userProfile }, apiBase, 12000).catch(() => {});
  if ($('focusError')) $('focusError').textContent = '';
  tell('已清空自定义专注与易倦时段。');
});
$('focusStates')?.addEventListener('click', event => {
  const button = event.target.closest('[data-focus-state]');
  if (button) saveFocus(removeState(focusSettings, button.dataset.focusState));
});

// ---- 研墨里一句话完成的操作（chat-actions.js 解析，这里执行并回复） -----------------------
function currentBeijingSlot(nowMs = Date.now()) {
  const h = new Date(nowMs + OFFSET).getUTCHours();
  const m = new Date(nowMs + OFFSET).getUTCMinutes();
  const mins = h * 60 + m;
  if (mins < 12 * 60) return 'chen';
  if (mins < 13 * 60 + 30) return 'wu';
  if (mins < 18 * 60) return 'bu';
  return 'mu';
}
const activeTitles = () => snapshot.tasks.filter(task => task.status === 'active').slice(0, 3).map(task => task.title);
/** Runs one sentence action and answers in the thread; false hands the sentence on to the usual flow. */
async function runChatAction(text, action) {
  const reply = (body, says = []) => { showTurn(text, body + nextChips(says)); return true; };
  if (action.kind === 'low-window') {
    const next = {
      ...focusSettings,
      lowWindows: [{ id: 'lw-daily', weekdays: [1, 2, 3, 4, 5, 6, 7], start: action.span.start, end: action.span.end, label: action.span.label }],
    };
    saveFocus(next);
    return reply(replyMarkup({ text: `记下了：每天 ${action.span.start}–${action.span.end} 是你的易倦时段${action.guessed ? '（先按午后常用时段记下）' : ''}。日历会标出这一段，往后尽量不把费神的事排进去。` }), ['查看或调整作息', '这周还剩多少时间？']);
  }
  if (action.kind === 'sleep-habit') {
    // 改起居作息会改掉一周的留白：先给出将要写成的样子，点「写进起居」才生效（.145）
    const baseWin = snapshot.daily_window || DEFAULT_WINDOW;
    const updatedWin = baseWin.map(day => day && ({
      start: action.wake || day.start,
      end: action.sleep && action.sleep > (action.wake || day.start) ? action.sleep : day.end,
    }));
    const parts = [action.wake ? `${action.wake} 起床` : '', action.sleep ? `${action.sleep === '23:59' ? '午夜前后' : action.sleep} 就寝` : ''].filter(Boolean).join('，');
    pendingSleep = { action, updatedWin, parts };
    const same = updatedWin.every(d => !d || (d.start === updatedWin[0]?.start && d.end === updatedWin[0]?.end));
    const preview = same && updatedWin[0] ? `每天 ${updatedWin[0].start}–${updatedWin[0].end}` : `工作日 ${updatedWin[0]?.start}–${updatedWin[0]?.end} · 周末 ${updatedWin[5]?.start}–${updatedWin[5]?.end}`;
    return reply(`${replyMarkup({ text: `听起来是你的起居作息（${parts}）。要把每天的起居改成 ${preview} 吗？这会改变每天留白的边界。` })}<p class="inline-links"><button type="button" class="primary-button" data-sleep-apply>写进起居</button><button type="button" class="text-button" data-sleep-skip>不用</button></p>`, []);
  }
  if (action.kind === 'focus-window') {
    if (action.missing) {
      focusAsk = action.days;
      const which = action.days.weekend && !action.days.weekday ? '周末' : action.days.weekday && !action.days.weekend ? '工作日' : '';
      return reply(replyMarkup({ text: `你${which}常在几点到几点最能专注？说「下午」「晚上」「全天」也行，比如「${which || '工作日'}晚上7点到9点最专注」。` }), ['常在下午专注', '全天都能专注']);
    }
    const span = id => { const w = focusSettings.windows.find(item => item.id === id); return w ? { start: w.start, end: w.end } : null; };
    const next = setCommonWindows(focusSettings, { weekday: action.weekday || span('w-weekday'), weekend: action.weekend || span('w-weekend') });
    saveFocus(next);
    const said = [action.weekday && `工作日 ${action.weekday.start}–${action.weekday.end}`, action.weekend && `周末 ${action.weekend.start}–${action.weekend.end}`].filter(Boolean).join('、');
    const titles = activeTitles();
    const guess = action.guessed ? `没说具体几点，先按${action.guessed} 记下，可以在「起居 · 留白」里微调。` : '';
    return reply(replyMarkup({ text: `记下了：${said} 是你的常用专注时段。${guess}计划被打断时，标了“需要专注”的事会优先排进这里；平时不打扰你。` }), titles.length ? [`${titles[0]}需要专注`] : []);
  }
  // 倒数日：说一句就记上，两头都数
  if (action.kind === 'countdown') {
    const day = { id: `dy-${Date.now().toString(36)}`, title: action.title, date: action.date, repeat: action.repeat, lunar: action.lunar };
    try { commitXieyi(saveDay(xieyiState, day)); } catch (error) { return reply(replyMarkup({ text: error.message })); }
    const { ahead, past } = countdown({ list: [day], now: Date.now() }); const shown = past[0] || ahead[0];
    const count = shown.left < 0 ? `已经 ${-shown.left} 天` : shown.left === 0 ? '就是今天' : `还有 ${shown.left} 天`;
    return reply(`<div class="turn-result" data-turn-result><section class="turn-group is-goal"><h4>记进倒数日<small>今朝和岁时里都看得到</small></h4><ul class="turn-items"><li class="turn-item is-goal"><i class="turn-glyph" aria-hidden="true"></i><span class="turn-kind">日子</span><strong>${escapeHTML(day.title)}</strong><span class="turn-when"><b>${count}</b><small>${escapeHTML(cnDay(shown.ms))}</small></span></li></ul></section></div><p class="inline-links"><button type="button" class="text-button" data-days-edit="${escapeHTML(day.id)}">改一改</button></p>`, []);
  }
  // 点墨 · 目标 → 青云
  if (action.kind === 'goal') {
    const HORIZON = { week: '周志', month: '月志', term: '学期志' };
    try {
      commitXieyi(addGoal(xieyiState, { horizon: action.horizon, periodKey: periodKeyFor(action.horizon, Date.now()), title: action.title }));
    } catch (error) { return reply(replyMarkup({ text: error.message })); }
    const html = `<div class="turn-result" data-turn-result><section class="turn-group is-goal"><h4>立下一个志向<small>青云里起了一座峰</small></h4><ul class="turn-items"><li class="turn-item is-goal"><i class="turn-glyph" aria-hidden="true"></i><span class="turn-kind">${HORIZON[action.horizon]}</span><strong>${escapeHTML(action.title)}</strong><span class="turn-when"><small>不占日历的时段；要落到某天，就在青云里把它拆成几步，再放进日历</small></span></li></ul></section></div><p class="inline-links"><a href="#/calendar" data-open-scroll="xingyun">去青云看</a></p>${relatedTurnMarkup([action.title], xieyiState.wishes)}`;
    return reply(html, ['这周还剩多少时间？']);
  }
  // 点墨 · 待办 → 日历的当日栏（今日对应时段；锦囊不通过研墨写入）
  if (action.kind === 'todo') {
    const today = localDate(Date.now());
    const createdRows = [];
    let next = snapshot;
    for (const title of action.items) {
      const slot = inferSlotFromText(title) || currentBeijingSlot();
      next = addPersonalTask(next, { title, day: today, slot, estimate_minutes: null });
      const added = next.tasks[next.tasks.length - 1];
      if (added) {
        xieyiState = normalizeXieyiState(setTaskSlot(xieyiState, added.id, slot));
        createdRows.push({ title, slot });
      }
    }
    writeXieyi(storage, xieyiState);
    commit(next);
    const rows = createdRows.map(r => `<li class="turn-item is-todo"><i class="turn-glyph" aria-hidden="true"></i><span class="turn-kind">当日</span><strong>${escapeHTML(r.title)}</strong><span class="turn-when"><b>今天 · ${escapeHTML(SLOT_NAMES[r.slot] || r.slot)}</b><small>记在那天的当日事里，不占钟点</small></span></li>`).join('');
    const html = `<div class="turn-result" data-turn-result><section class="turn-group is-todo"><h4>已记进当日事<small>不占钟点</small></h4><ul class="turn-items">${rows}</ul></section></div><p class="inline-links"><a href="#/calendar" data-open-scroll="xieyi">去日历看</a><a href="#/items">去诸事查看</a></p>${relatedTurnMarkup(action.items, xieyiState.wishes)}`;
    return reply(html, []);
  }
  if (action.kind === 'rough-schedule' && Array.isArray(action.items) && action.items.length) {
    let next = snapshot;
    const defaulted = !next.daily_window;
    if (defaulted) next = setDailyWindow(next, DEFAULT_WINDOW);
    const createdRows = [];
    for (const item of action.items) {
      next = addPersonalTask(next, { title: item.title, day: item.date, slot: item.slot, estimate_minutes: item.minutes ?? null });
      const added = next.tasks[next.tasks.length - 1];
      if (added) {
        xieyiState = normalizeXieyiState(setTaskSlot(xieyiState, added.id, item.slot));
        createdRows.push({ ...item, id: added.id });
      }
    }
    writeXieyi(storage, xieyiState);
    commit(next);
    const firstMs = Date.parse(`${action.items[0].date}T00:00:00+08:00`);
    agendaWeek = Number.isFinite(firstMs) ? weekStart(firstMs) : null;
    lastTaskId = createdRows.length === 1 ? createdRows[0].id : null;
    const hasTimed = createdRows.some(r => r.minutes !== null);
    const rowsHtml = createdRows.map(r => `<li class="turn-item is-work"><i class="turn-glyph" aria-hidden="true"></i><span class="turn-kind">当日</span><strong>${escapeHTML(r.title)}</strong><span class="turn-when"><b>${escapeHTML(r.date.slice(5).replace('-', '月'))}日 · ${escapeHTML(SLOT_NAMES[r.slot] || r.slot)}</b><small>${r.minutes !== null ? `预计 ${minutesLabel(r.minutes)} · 已排进时间轴` : '留在当日事里，可以补上用时'}</small></span></li>`).join('');
    const html = `<div class="turn-result" data-turn-result><section class="turn-group is-due"><h4>已记进当日事<small>${hasTimed ? '有预计用时的已同步排入时序卷' : '纯轻记不占用时序卷精密时段'}</small></h4><ul class="turn-items">${rowsHtml}</ul></section><p class="turn-tally"><strong>共记入 ${createdRows.length} 项。</strong>在当日事点右侧小钟即可按 15分/30分/45分/1小时或自定义时长随时同步进时序卷。</p></div><p class="inline-links"><a href="#/calendar" data-open-scroll="xieyi">去日历看</a>${hasTimed ? '<a href="#/calendar" data-open-scroll="gongbi">看时序卷</a>' : ''}<a href="#/items">去诸事修改</a></p>${relatedTurnMarkup(createdRows.map(r => r.title), xieyiState.wishes)}`;
    return reply(html, ['这周还剩多少时间？']);
  }
  const { task, byName } = findTask(snapshot, action.phrase, lastTaskId);
  if (action.kind === 'complete' || action.kind === 'estimate') {
    if (!byName) return false; // "做完了" without a name: agenda.js answers for the task just talked about
    if (action.kind === 'complete') {
      commit(updateTask(snapshot, task.id, { status: 'completed' }));
      lastTaskId = task.id;
      return reply(replyMarkup({ text: `已把「${task.title}」标记完成。` }), ['这周还剩多少时间？']);
    }
    commit(updateTask(snapshot, task.id, { estimate_minutes: action.minutes }));
    lastTaskId = task.id;
    return reply(replyMarkup({ text: `「${task.title}」的预计用时改成 ${minutesLabel(action.minutes)}，日历会在截止前为它找留白。` }), [`帮我开个头：${task.title}`]);
  }
  if (!task) {
    const titles = activeTitles();
    return reply(replyMarkup({ text: titles.length ? '你说的是哪件事？点一下下面的说法就行。' : '清单里还没有要做的事。先说一件，比如「提醒我周五前交实验报告」。' }),
      titles.map(title => (action.kind === 'starter' ? `帮我开个头：${title}` : `${title}${action.mark === 'fragment' ? '碎片时间做就行' : '需要专注'}`)));
  }
  lastTaskId = task.id;
  if (action.kind === 'mark') {
    if (focusSettings.marks[task.id] !== action.mark) saveFocus(setMark(focusSettings, task.id, action.mark));
    const hasWindow = focusSettings.windows.length > 0;
    return reply(replyMarkup({ text: action.mark === 'focus'
      ? `记下了：「${task.title}」需要专注。${hasWindow ? '计划被打断时，它会优先排进你的专注时段。' : '再说一句你平时几点最专注，重排时它就会优先排进那段时间。'}`
      : `记下了：「${task.title}」适合碎片时间，重排时会用零碎空档来做它。` }),
      action.mark === 'focus' && !hasWindow ? ['我工作日晚上7点到9点最专注'] : [`帮我开个头：${task.title}`]);
  }
  // 起步卡: the backend picks one concrete first step, and quotes the material if the user gave any.
  $('parseStep').textContent = '正在想第一步';
  const service = await ensureHealth(apiBase);
  const rich = service.capabilities?.includes('starter_material_v1');
  if (!rich && !service.capabilities?.includes('replan_loop_v1')) return reply(replyMarkup({ text: '当前计算服务还不能生成起步卡，请更新到后端 1.29 以上。' }));
  const now = Date.now();
  const rest = lockedRests(snapshot).find(item => item.start <= now && now < item.end);
  const body = { task_id: task.id, title: task.title, mode: 'rules' };
  if (task.estimate_minutes) body.estimate_minutes = task.estimate_minutes;
  if (task.deadline_at) body.deadline_at = task.deadline_at;
  // Fields are left out rather than sent as null: the backend reads them with .get(key, "").
  if (rich && action.material) body.material_text = action.material;
  if (rich && rest) Object.assign(body, { resting: true, resting_label: rest.label, resting_until: new Date(rest.end).toISOString() });
  const card = await request('/api/v3/starter', body, apiBase);
  return reply(starterReply(task, card, { degraded: Boolean(action.material) && !rich }), ['这周还剩多少时间？', `${task.title}需要专注`]);
}
// 试算 starts from now, or from the list's planning start when that is later (the roadshow case).
function planNow() {
  const ref = Date.parse(snapshot.reference_time || '');
  return new Date(Math.max(Date.now(), Number.isFinite(ref) ? ref : 0)).toISOString();
}
// Plans shown in the thread, so a card's 记进日历 adds exactly what it showed.
const shownPlans = new Map();
function keepPlan(plan) {
  if (plan?.tool !== 'plan_activities' || !plan.feasible) return '';
  const id = `plan-${shownPlans.size + 1}`;
  shownPlans.set(id, plan);
  return id;
}
function adoptPlan(id, button) {
  const plan = shownPlans.get(id);
  if (!plan) return;
  let next = snapshot;
  let count = 0;
  for (const item of plan.placements || []) for (const block of item.blocks || []) {
    next = addEvent(next, { title: item.title, kind: 'appointment', start_at: block.start, end_at: block.end, notes: ['研墨试算后记下的约定'] });
    count += 1;
  }
  if (!count) return;
  commit(next);
  shownPlans.delete(id);
  button.disabled = true;
  button.textContent = `已记进日历 · ${count} 段约定`;
  tell(`已把 ${count} 段时间记成约定，日历里能看到；在诸事 · 约定里可以改或删。`);
}
// Action proposals from /api/v3/chat (agenda_chat_proposals_v1): nothing writes until the user clicks confirm.
const shownProposals = new Map();
function escalateMarkup(text) {
  return `<div class="pc-actions"><button type="button" class="text-button" data-escalate-chat="${escapeHTML(text)}">交给司序深度理解（模型）</button></div>`;
}
function keepProposal(proposal) {
  if (!proposal || typeof proposal !== 'object') return '';
  const id = `prop-${shownProposals.size + 1}`;
  const choices = (proposal.items || []).map(item => item.layer || (item.kind === 'event' ? 'appointment' : 'deadline'));
  shownProposals.set(id, { proposal, revision: snapshot.revision, choices, initialChoices: [...choices] });
  return id;
}
function switchProposalKind(spec, button) {
  const [id, idxText, nextKind] = String(spec || '').split(':');
  const idx = Number(idxText);
  const entry = shownProposals.get(id);
  if (!entry || !Number.isInteger(idx) || idx < 0 || idx >= entry.choices.length || !PROPOSAL_KIND_LABEL[nextKind]) return;
  entry.choices[idx] = nextKind;
  const row = button.closest('[data-prop-item]');
  if (row) {
    for (const pill of row.querySelectorAll('.pc-pill')) {
      const on = pill === button;
      pill.classList.toggle('is-on', on);
      pill.setAttribute('aria-pressed', String(on));
    }
    const titleEl = row.querySelector('[data-prop-title]');
    const item = entry.proposal.items[idx];
    if (titleEl && item) titleEl.textContent = `${PROPOSAL_KIND_LABEL[nextKind]} · ${item.title}`;
  }
  const card = button.closest('.plan-card');
  const confirmBtn = card?.querySelector('[data-proposal-adopt]');
  if (confirmBtn && !confirmBtn.disabled) {
    const allDisrupt = entry.choices.every(choice => choice === 'disruption');
    const anyDisrupt = entry.choices.some(choice => choice === 'disruption');
    confirmBtn.textContent = allDisrupt ? '按临时打断重算本周' : anyDisrupt ? '确认记入并重算' : '确认记入清单';
  }
}
function offerOptionalDurations(card, addedEvents, addedTasks, sourceText = '') {
  if (!card || !card.closest('#importSummary')) return;
  const unestimated = (addedTasks || []).filter(task => task.status === 'active' && task.estimate_minutes === null);
  const estMarkup = unestimated.map(task => `<div class="turn-estimate" role="group" aria-label="「${escapeHTML(task.title)}」的预计用时"><span>「${escapeHTML(task.title)}」预计用时（选填）</span>${ESTIMATE_PRESETS.slice(0, 4).map(preset => `<button type="button" class="chip" data-turn-estimate="${escapeHTML(task.id)}:${preset.minutes}">${preset.label}</button>`).join('')}</div>`).join('');
  const endMarkup = endAskMarkup({ events: addedEvents || [], tasks: addedTasks || [] });
  if (estMarkup || endMarkup) card.insertAdjacentHTML('afterend', estMarkup + endMarkup);
  if (endMarkup) estimateEnds('rules', sourceText);
}
async function adoptProposal(id, button) {
  const entry = shownProposals.get(id);
  if (!entry) return;
  const { proposal, revision, choices, initialChoices } = entry;
  const card = button.closest('.plan-card');
  const lockPills = () => card?.querySelectorAll('.pc-pill').forEach(pill => { pill.disabled = true; });
  if (proposal.kind === 'add_items') {
    if (revision !== snapshot.revision) { shownProposals.delete(id); return tell('清单刚刚有变化，请再发一次以重新核对冲突。', 'warning'); }
    const prevEventIds = new Set(snapshot.events.map(ev => ev.id));
    const prevTaskIds = new Set(snapshot.tasks.map(tk => tk.id));
    const unchanged = choices.every((choice, i) => choice === initialChoices[i]);
    if (unchanged) {
      let next;
      try { next = parseTimeSnapshot(JSON.stringify({ ...proposal.preview_snapshot, revision: snapshot.revision + 1 })); }
      catch (error) { return tell(`草案没能写入：${error.message}`, 'error'); }
      if (!next.daily_window) next = setDailyWindow(next, DEFAULT_WINDOW);
      const addedEvents = next.events.filter(ev => !prevEventIds.has(ev.id));
      const addedTasks = next.tasks.filter(tk => !prevTaskIds.has(tk.id));
      for (const item of (proposal.items || []).filter(it => it.layer === 'goal')) {
        const horizon = ['week', 'month', 'term'].includes(item.horizon) ? item.horizon : 'month';
        try { xieyiState = normalizeXieyiState(addGoal(xieyiState, { horizon, periodKey: periodKeyFor(horizon, Date.now()), title: item.title })); } catch { /* duplicate or empty title */ }
      }
      for (const tk of addedTasks) {
        if (isPersonal(tk) && !hasPersonalClock(tk)) {
          const matchedItem = (proposal.items || []).find(it => it.title === tk.title);
          const slot = matchedItem?.slot || inferSlotFromText(tk.title) || slotFromTimestamp(tk.earliest_start_at || tk.deadline_at) || currentBeijingSlot();
          if (!tk.deadline_at && !tk.earliest_start_at) {
            const fallbackDay = matchedItem?.date || localDate(Date.now());
            next = setPersonalDay(next, tk.id, fallbackDay, slot);
          }
          if (!xieyiState.slots?.[tk.id]) {
            xieyiState = normalizeXieyiState(setTaskSlot(xieyiState, tk.id, slot));
          }
        }
      }
      writeXieyi(storage, xieyiState);
      commit(next);
      if ((proposal.items || []).some(it => it.layer === 'goal')) recordGovernanceTrust('goal_cloud', 'accept');
      if (addedTasks.some(tk => isPersonal(tk) && !tk.deadline_at && !tk.earliest_start_at)) recordGovernanceTrust('light_todo', 'accept');
      shownProposals.delete(id);
      lockPills();
      button.disabled = true;
      button.textContent = `已记入清单 · ${(proposal.items || []).length} 项`;
      offerOptionalDurations(card, addedEvents, addedTasks, next.sources.at(-1)?.text || '');
      tell('已按确认的草案记入清单，日历已更新。');
      return;
    }
    let next = snapshot;
    let addedCount = 0;
    const disruptions = [];
    for (const [index, item] of (proposal.items || []).entries()) {
      const chosen = choices[index] || 'appointment';
      if (chosen === 'goal') {
        const horizon = ['week', 'month', 'term'].includes(item.horizon) ? item.horizon : 'month';
        try { xieyiState = normalizeXieyiState(addGoal(xieyiState, { horizon, periodKey: periodKeyFor(horizon, Date.now()), title: item.title })); writeXieyi(storage, xieyiState); } catch { /* duplicate */ }
        addedCount += 1;
        continue;
      }
      if (chosen === 'todo') {
        const day = item.date || (item.deadline_at ? item.deadline_at.slice(0, 10) : '') || (item.start_at ? item.start_at.slice(0, 10) : '') || localDate(Date.now());
        const slot = item.slot || inferSlotFromText(item.title) || currentBeijingSlot();
        next = addPersonalTask(next, { title: item.title, day, slot, estimate_minutes: null });
        const createdTodo = next.tasks[next.tasks.length - 1];
        if (createdTodo?.id) xieyiState = normalizeXieyiState(setTaskSlot(xieyiState, createdTodo.id, slot));
        addedCount += 1;
        continue;
      }
      if (chosen === 'disruption') {
        const startAt = item.start_at || item.deadline_at;
        if (!startAt) continue;
        const startMs = Date.parse(startAt);
        const endAt = item.end_at && Date.parse(item.end_at) > startMs ? item.end_at : isoAt(startMs + 60 * 60000);
        disruptions.push({ title: item.title, start_at: startAt, end_at: endAt });
      } else if (chosen === 'temporary' || chosen === 'appointment') {
        const startAt = item.start_at || item.deadline_at || null;
        const endAt = item.end_at && startAt && Date.parse(item.end_at) > Date.parse(startAt) ? item.end_at : null;
        next = addEvent(next, { title: item.title, kind: chosen, start_at: startAt, end_at: endAt, location: item.location || null, notes: ['由司序语义理解生成草案，经用户切换归类后记入'] });
        addedCount += 1;
      } else {
        const deadlineAt = item.deadline_at || item.end_at || item.start_at || null;
        let earliest = item.earliest_start_at || (chosen === 'personal' && deadlineAt ? `${deadlineAt.slice(0, 10)}T00:00:00+08:00` : null);
        if (earliest && deadlineAt && Date.parse(earliest) >= Date.parse(deadlineAt)) earliest = null;
        const notes = chosen === 'personal'
          ? ['个人任务', '由司序语义理解生成草案，经用户切换归类后记入']
          : ['由司序语义理解生成草案，经用户切换归类后记入'];
        next = addTask(next, { title: item.title, deadline_at: deadlineAt, earliest_start_at: earliest, estimate_minutes: item.estimate_minutes ?? null, location: item.location || null, notes });
        addedCount += 1;
      }
    }
    let addedEvents = [], addedTasks = [];
    if (addedCount) {
      if (!next.daily_window) next = setDailyWindow(next, DEFAULT_WINDOW);
      addedEvents = next.events.filter(ev => !prevEventIds.has(ev.id));
      addedTasks = next.tasks.filter(tk => !prevTaskIds.has(tk.id));
      for (const tk of addedTasks) {
        if (isPersonal(tk) && !hasPersonalClock(tk) && !xieyiState.slots?.[tk.id]) {
          xieyiState = normalizeXieyiState(setTaskSlot(xieyiState, tk.id, inferSlotFromText(tk.title) || slotFromTimestamp(tk.earliest_start_at || tk.deadline_at) || currentBeijingSlot()));
        }
      }
      writeXieyi(storage, xieyiState);
      commit(next);
    }
    const chosenSet = new Set(choices);
    if (chosenSet.has('goal')) recordGovernanceTrust('goal_cloud', 'accept');
    if (chosenSet.has('todo')) recordGovernanceTrust('light_todo', 'accept');
    shownProposals.delete(id);
    lockPills();
    button.disabled = true;
    if (addedCount) offerOptionalDurations(card, addedEvents, addedTasks, next.sources.at(-1)?.text || '');
    if (disruptions.length) {
      button.textContent = '正在按临时打断重算…';
      const state = await startReplan({ kind: 'disruption', disruption: disruptions[0] });
      if (state?.error) { button.textContent = addedCount ? `已记入 ${addedCount} 项（重算未完成）` : '重算未完成'; return tell(state.error, 'error'); }
      button.textContent = addedCount ? `已记入 ${addedCount} 项并重算` : (state?.applied ? '已记下临时打断（原安排不用动）' : '已生成重排方案 · 去日历选');
      tell(state?.applied ? '已按临时打断记下，原来的安排都赶得上。' : '已按临时打断重算这一周，请到日历查看并选择方案。');
      return;
    }
    button.textContent = `已记入清单 · ${addedCount} 项`;
    tell('已按你切换后的归类记入清单，日历已更新。');
    return;
  }
  if (proposal.kind === 'update_item') {
    if (revision !== snapshot.revision) { shownProposals.delete(id); return tell('清单刚刚有变化，请再发一次以重新核对冲突。', 'warning'); }
    let next;
    try { next = parseTimeSnapshot(JSON.stringify({ ...proposal.preview_snapshot, revision: snapshot.revision + 1 })); }
    catch (error) { return tell(`草案没能写入：${error.message}`, 'error'); }
    if (!next.daily_window) next = setDailyWindow(next, DEFAULT_WINDOW);
    commit(next);
    shownProposals.delete(id);
    button.disabled = true;
    button.textContent = '已采用这项改动';
    tell('已按确认的改动更新清单，日历已重算。');
    return;
  }
  if (proposal.kind === 'focus_window') {
    const existing = {
      weekday: focusSettings.windows.find(w => w.id === 'w-weekday') || null,
      weekend: focusSettings.windows.find(w => w.id === 'w-weekend') || null,
    };
    try {
      saveFocus(setCommonWindows(focusSettings, {
        weekday: proposal.weekday || (existing.weekday ? { start: existing.weekday.start, end: existing.weekday.end } : null),
        weekend: proposal.weekend || (existing.weekend ? { start: existing.weekend.start, end: existing.weekend.end } : null),
      }));
    } catch (error) { return tell(`专注时段没能保存：${error.message}`, 'error'); }
    shownProposals.delete(id);
    button.disabled = true;
    button.textContent = '已保存常用专注时段';
    tell('已保存常用专注时段，可在起居调整，日历顶部已标出。');
    return;
  }
  if (proposal.kind === 'replan_draft' && proposal.draft) {
    shownProposals.delete(id);
    button.disabled = true;
    button.textContent = '正在重算…';
    const state = await startReplan(proposal.draft);
    if (state?.error) { button.disabled = false; button.textContent = '按此重算这一周'; return tell(state.error, 'error'); }
    button.textContent = state?.applied ? '已记下状态（原安排不用动）' : '已生成重排方案 · 去日历选';
    tell(state?.applied ? '已记下当前状态，原来的安排都赶得上。' : '已按你说的重算这一周，请到日历查看并选择方案。');
  }
}
// The chips send their sentence; a 起步卡 has its own 5-minute timer and copy button.
let pendingSleep = null;
function applySleepHabit() {
  if (!pendingSleep) return;
  const { action, updatedWin, parts } = pendingSleep;
  pendingSleep = null;
  userProfile = normalizeProfile({
    ...userProfile,
    constraints: parts ? `${parts}${userProfile.constraints ? `；${userProfile.constraints}` : ''}`.slice(0, 240) : userProfile.constraints,
    memory_facts: [
      ...(userProfile.memory_facts || []).filter(f => !/起床|就寝|睡觉/.test(f.text)),
      { id: `mf-${Date.now()}`, text: action.text, category: 'habit', confirmed: true },
    ],
  });
  writeProfile(storage, userProfile);
  commit(setDailyWindow(snapshot, updatedWin));
  renderInkRhythmBar();
  renderSicePage();
  if (authSession?.token) request('/api/v3/agent/profile', { profile: userProfile }, apiBase, 12000).catch(() => {});
  tell(`已记住起居作息（${parts}），日历的空闲跟着重算。`);
}
$('inkThread').addEventListener('click', event => {
  if (event.target.closest('[data-sleep-apply]')) { applySleepHabit(); event.target.closest('.inline-links')?.remove(); return; }
  if (event.target.closest('[data-sleep-skip]')) { pendingSleep = null; event.target.closest('.inline-links')?.remove(); tell('好，起居没动。'); return; }
  const toBoard = event.target.closest('[data-open-scroll]');
  if (toBoard) { event.preventDefault(); openBoard(toBoard.dataset.openScroll, { week: agendaWeek }); return; }
  const errand = event.target.closest('[data-st-do]');
  if (errand) { runErrand(errand.dataset.stDo, errand); return; }
  const adopt = event.target.closest('[data-plan-adopt]');
  if (adopt && !adopt.disabled) { adoptPlan(adopt.dataset.planAdopt, adopt); return; }
  const propKind = event.target.closest('[data-prop-kind]');
  if (propKind && !propKind.disabled) { switchProposalKind(propKind.dataset.propKind, propKind); return; }
  const propBtn = event.target.closest('[data-proposal-adopt]');
  if (propBtn && !propBtn.disabled) { adoptProposal(propBtn.dataset.proposalAdopt, propBtn); return; }
  const escalate = event.target.closest('[data-escalate-chat]');
  if (escalate && !$('parseNotice').disabled) {
    $('extractionMode').value = 'chat';
    $('noticeText').value = escalate.dataset.escalateChat;
    $('noticeForm').requestSubmit ? $('noticeForm').requestSubmit() : $('noticeForm').dispatchEvent(new Event('submit', { cancelable: true }));
    return;
  }
  const chip = event.target.closest('[data-say]');
  if (chip && !$('parseNotice').disabled) { $('noticeText').value = chip.dataset.say; $('noticeForm').requestSubmit(); return; }
  const timer = event.target.closest('[data-turn-timer]');
  if (timer) {
    if (timer.dataset.running) { window.clearInterval(Number(timer.dataset.running)); delete timer.dataset.running; timer.textContent = '开始 5 分钟'; return; }
    let left = 300;
    const tick = () => { timer.textContent = `还剩 ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} · 停下`; };
    tick();
    timer.dataset.running = String(window.setInterval(() => {
      left -= 1; tick();
      if (left <= 0) { window.clearInterval(Number(timer.dataset.running)); delete timer.dataset.running; timer.textContent = '再来 5 分钟'; tell('五分钟到了。想接着做就继续，停在这里也算开了头。'); }
    }, 1000));
    return;
  }
  const copy = event.target.closest('[data-turn-copy]');
  if (copy) {
    const draft = copy.parentElement.querySelector('[data-turn-draft]');
    navigator.clipboard?.writeText(draft.value).then(() => tell('起步草稿已复制。'), () => { draft.classList.remove('sr-only'); draft.select(); tell('草稿已选中，可以用复制快捷键。'); });
  }
});

/** What 研墨 answers after a sentence about one's state or an interruption. */
function stateReply(draft, state) {
  const said = escapeHTML(draftLabel(draft));
  const go = '<p class="inline-links"><a href="#/calendar" data-agenda-calendar>去日历看</a></p>';
  if (!state || state.error) return `<p>${escapeHTML(state?.error || '没能重算。')}</p>`;
  if (state.applied) return `<p>记下了：${said}。原来的安排不用动，截止都赶得上。</p>${state.starter ? `<p class="field-help">现在五分钟能做：${escapeHTML(state.starter.action)}</p>` : ''}`;
  if (state.preview?.status === 'infeasible') return `<p>记下了：${said}。照这样，截止前排不下：${escapeHTML((state.preview.missing_windows || []).map(gap => `「${gap.title}」还差 ${gap.shortfall_minutes} 分钟`).join('；'))}。</p>${go}`;
  return `<p>记下了：${said}。${escapeHTML(state.preview?.decision_reason || '')}</p><p class="inline-links"><a href="#/calendar" data-agenda-calendar class="primary-link">去日历选方案</a></p>`;
}

// ---- 通知变更识别（后端 /api/v3/notice-diff）---------------------------------
const DIFF_FIELD = { start_at: '开始', end_at: '结束', location: '地点', deadline_at: '截止', earliest_start_at: '哪天做', status: '状态' };
function diffValue(field, value) {
  if (value === null || value === undefined || value === '') return '未填';
  if (field === 'status') return value === 'cancelled' ? '取消' : value === 'completed' ? '完成' : '照常';
  return /_at$/.test(field) ? readable(value) : String(value);
}
function diffMarkup(diff) {
  const ops = diff.operations.filter(op => op.action === 'update' || op.action === 'cancel').map(op => {
    const kind = op.kind === 'event' ? '突发' : '截止';
    const rows = op.action === 'cancel' ? '<li><span>状态</span><s>照常</s><i aria-hidden="true">→</i><b>取消</b></li>'
      : Object.entries(op.changes).map(([field, change]) => `<li><span>${DIFF_FIELD[field] || field}</span><s>${escapeHTML(diffValue(field, change.from))}</s><i aria-hidden="true">→</i><b>${escapeHTML(diffValue(field, change.to))}</b></li>`).join('');
    return `<li class="diff-op is-${op.action}"><p><em>${kind}</em><strong>${escapeHTML(op.target_title || op.incoming?.title || '')}</strong>${op.action === 'cancel' ? '<span class="diff-tag">取消</span>' : '<span class="diff-tag">改动</span>'}</p><ul>${rows}</ul></li>`;
  }).join('');
  // 新增的也逐条列出（Codex 实测：「另有 1 项」看不出是什么，采用前无从核对）。
  const addOps = diff.operations.filter(op => op.action === 'add');
  const added = addOps.length ? addOps.map(op => {
    const item = op.incoming || {};
    const when = op.kind === 'event' ? (item.start_at ? readable(item.start_at) : '时间待定') : (item.deadline_at ? `截止 ${readable(item.deadline_at)}` : '未写截止');
    return `<li class="diff-op is-add"><p><em>${op.kind === 'event' ? '突发' : '截止'}</em><strong>${escapeHTML(item.title || '')}</strong><span class="diff-tag">新增</span></p><ul><li><span>时间</span><b>${escapeHTML(when)}</b></li></ul></li>`;
  }).join('') : '';
  const impact = diff.impact || {};
  const titles = Object.fromEntries(snapshot.tasks.map(task => [task.id, task.title]));
  const shifts = (impact.work_shifts || []).map(shift => `<li><span>落笔「${escapeHTML(titles[shift.id] || '')}」</span><s>${shift.from ? `${readable(shift.from[0])}–${readable(shift.from[1]).split(' ')[1]}` : '未排入'}</s><i aria-hidden="true">→</i><b>${shift.to ? `${readable(shift.to[0])}–${readable(shift.to[1]).split(' ')[1]}` : '未排入'}</b></li>`).join('');
  const conflictLine = `<li><span>叠墨</span><s>${impact.conflicts_before ?? '–'} 处</s><i aria-hidden="true">→</i><b>${impact.conflicts_after ?? '–'} 处</b></li>`;
  const freeLine = impact.free_delta_minutes ? `<li><span>本周留白</span><s>原来</s><i aria-hidden="true">→</i><b>${impact.free_delta_minutes > 0 ? '+' : '−'}${minutesLabel(Math.abs(impact.free_delta_minutes))}</b></li>` : '';
  return `<div class="diff-card"><p class="diff-head"><strong>这像是一条变更通知</strong>：修改 ${diff.summary.updated} 件 · 取消 ${diff.summary.cancelled} 件 · 新增 ${addOps.length} 件。司序没有新建重复事项，先逐条给你看看变化。</p>
    <ol class="diff-ops">${ops}${added}</ol>
    <div class="cx-changes diff-impact"><p>采用后，日历会这样变化</p><ul>${conflictLine}${freeLine}${shifts}</ul></div>
    ${impact.conflicts_after > impact.conflicts_before ? '<p class="diff-warn">注意：改动后会多出叠墨，采用后到日历查看对策。</p>' : impact.conflicts_after ? `<p class="diff-warn">改动后仍有 ${impact.conflicts_after} 处叠墨（可能换成了和别的事相撞），采用后到日历查看对策。</p>` : ''}
    <div class="inline-actions diff-actions"><button type="button" class="primary-button" data-diff-apply>采用这些变更</button><button type="button" data-diff-import>仍当新通知导入</button></div></div>`;
}
function applyDiff() {
  if (!pendingDiff) return;
  if (pendingDiff.revision !== snapshot.revision) { pendingDiff = null; return tell('清单刚刚有变化，请再发送一次这条通知。', 'warning'); }
  let next;
  try { next = parseTimeSnapshot(JSON.stringify({ ...pendingDiff.result.preview_snapshot, revision: snapshot.revision + 1 })); }
  catch (error) { return tell(`这些变更没能采用：${error.message}`, 'error'); }
  const { summary } = pendingDiff.result;
  pendingDiff = null;
  commit(next);
  $('importSummary').querySelector('.diff-actions')?.replaceWith(Object.assign(document.createElement('p'), { className: 'diff-done', textContent: `已采用：改动 ${summary.updated} 件、取消 ${summary.cancelled} 件${summary.added ? `、新增 ${summary.added} 件` : ''}。` }));
  tell('已按变更通知更新清单，日历随之重算。');
}

// ---- 个人估时校准（后端 /api/v3/calibrate-capacity）---------------------------
async function calibrationNote(capacity, base) {
  const history = readCalibration(storage);
  if (calibrationFor(history, null).count < 2) return '';
  const service = await ensureHealth(base);
  if (!service.capabilities.includes('capacity_calibration_v1')) return '';
  const today = localDate(Date.now());
  const range = capacity.scope === 'today' ? { from: today, to: today } : weekRange(capacity.scope === 'next' ? weekStart(Date.now()) + 7 * DAY : weekStart(Date.now()));
  const live = { ...snapshot, reference_time: new Date(Math.max(Date.parse(snapshot.reference_time), Date.parse(currentMinuteISO()))).toISOString() };
  const result = await request('/api/v3/calibrate-capacity', { history, nominal_minutes: capacity.needed, reserve_minutes: capacity.reserve, splittable: Boolean(capacity.split), snapshot: live, range }, base, 30000);
  if (!result.calibrated_verdict) return '';
  const factor = result.calibration.factor;
  return `<div class="calib${result.optimism_risk ? ' is-risk' : ''}"><p class="calib-head">${result.optimism_risk ? '乐观偏差预警' : '按你的历史节奏复核'}<span>以往 ${result.calibration.sample_count} 次实际用时约为预估的 ${factor} 倍</span></p>
    <ul><li><span>按你说的</span><b>${minutesLabel(result.nominal_minutes)}</b><em>${result.nominal_verdict.fits ? '排得下' : '排不下'}</em></li><li><span>按以往节奏</span><b>${minutesLabel(result.calibrated_minutes)}</b><em>${result.calibrated_verdict.fits ? '排得下' : '排不下'}</em></li></ul>
    <p>${escapeHTML(result.optimism_risk ? `按以往节奏要 ${minutesLabel(result.calibrated_minutes)}，算上预留的 ${minutesLabel(result.reserve_minutes)} 休息就不够了；答应之前再想想，或者把事拆小。` : result.calibrated_verdict.summary)}</p></div>`;
}

function applyStrategy(key) {
  const [conflictId, index] = key.split(':');
  const strategy = calendarResult?.conflicts.find(conflict => conflict.id === conflictId)?.strategies?.[Number(index)];
  if (!strategy) return;
  const params = strategy.params;
  if (strategy.action === 'review') {
    const element = params.item ? $(`item-${params.item}`) : null;
    if (element) showOnPage(element, 'center'); else { window.SixuRouter?.go(params.page); if (params.page === 'time') openRoll('routine'); }
    return;
  }
  let next;
  try {
    next = withAction(snapshot, strategy);
    if (!next) return;
  } catch (error) { tell(`这条对策没能采用：${error.message}`, 'error'); return; }
  const before = snapshot;
  const conflict = calendarResult.conflicts.find(item => item.id === conflictId);
  const weighed = weighs[conflictKey(conflict)];
  const digest = resultDigest(calendarResult, shownWeek(), Date.now());
  commit(next);
  strategyUndo = { before, label: strategy.label, note: weighed?.pick === Number(index) ? weighed.note || '' : '', digest, changes: null };
  tell(`已采用：${strategy.label}`);
  // Skipping a class leaves one more step: a leave note to the teacher, drafted by the same rules.
  if (strategy.action === 'skip_routine_date' && !strategyUndo.note) {
    const undo = strategyUndo;
    request('/api/v3/advise', { ...advicePayload(conflict), strategies: [strategy].map(adviceOption) }, apiBase)
      .then(result => { if (strategyUndo === undo && result.note) { undo.note = result.note; renderCalendar(); } })
      .catch(() => { /* the plan itself is applied; the note is optional */ });
  }
}

// ---- 叠墨：请模型权衡 ------------------------------------------------------
// The rules computed every option; the model only weighs them and says why, by option number.
const adviceOption = strategy => ({ action: strategy.action, label: strategy.label, detail: strategy.detail, recommended: Boolean(strategy.recommended) });
function advicePayload(conflict) {
  const located = item => {
    if (item.layer === 'routine') return snapshot.routines.find(routine => routine.id === item.id.split('@')[0])?.location || null;
    return snapshot.events.find(event => event.id === item.id)?.location || null;
  };
  const items = conflict.items.slice(0, 2).map(item => ({ title: item.title, layer: item.layer, start: item.start || null, end: item.end || null, location: located(item) }));
  const sources = new Set(conflict.items.map(item => snapshot.events.find(event => event.id === item.id)?.source_id).filter(Boolean));
  const context = snapshot.sources.filter(source => sources.has(source.id)).map(source => source.text).join('\n\n').slice(0, 4000);
  return { type: conflict.type, items, advice: (conflict.advice || '').slice(0, 300), context };
}
async function weighConflict(key) {
  const conflict = calendarResult?.conflicts.find(item => conflictKey(item) === key);
  if (!conflict || weighs[key]?.loading) return;
  weighs[key] = { loading: true };
  renderCalendar();
  try {
    const result = await modelRequest('/api/v3/advise', { mode: 'model', ...advicePayload(conflict), strategies: conflict.strategies.map(adviceOption) }, apiBase, 60000);
    weighs[key] = { pick: result.pick, reason: result.reason, note: result.note || '' };
  } catch (error) {
    weighs[key] = { error: `没能权衡：${error.message}` };
  }
  renderCalendar();
}
async function copyNote() {
  const box = $('leaveNote');
  if (!box) return;
  try { await navigator.clipboard.writeText(box.value); tell('请假说明已复制，记得把【】换成你的信息。'); }
  catch { box.select(); tell('请长按或用快捷键复制选中的文字。', 'warning'); }
}
function undoStrategy() {
  if (!strategyUndo) return;
  const { before, label, focusBefore, replan } = strategyUndo;
  strategyUndo = null;
  if (focusBefore) saveFocus(focusBefore, { render: false });
  if (replan) { replanState = null; stopStart(); flipFrom = workRects(); }
  commit({ ...before, revision: snapshot.revision + 1 });
  tell(`已撤销：${label}`);
}
// Hovering a 叠墨 card lights up the blocks it is about.
for (const [type, lit] of [['mouseover', true], ['mouseout', false], ['focusin', true], ['focusout', false]]) {
  $('calendarView').addEventListener(type, event => {
    const card = event.target.closest('[data-conflict-keys]');
    if (!card || (!lit && card.contains(event.relatedTarget))) return;
    for (const key of card.dataset.conflictKeys.split(' ')) {
      for (const block of $('calendarView').querySelectorAll('[data-cal-key], [data-cal-item]')) {
        if (block.dataset.calKey === key || (!block.dataset.calKey && block.dataset.calItem === key && !block.closest('[data-conflict-keys]'))) block.classList.toggle('is-lit', lit);
      }
    }
  });
}
// 赏画：把这一周当一幅山水看。只是看，随时合上（从前它挡在日历前面，要点三下才见得到日子）。
function openPainting() {
  document.getElementById('paintStage')?.remove();
  const startMs = shownWeek(); const now = Date.now();
  const hidden = lightDeadlineIds();
  const items = (calendarResult ? calendarItems(calendarResult, startMs) : localWeek(startMs))
    .filter(item => item.start < startMs + 7 * DAY && (item.end > startMs || item.start >= startMs) && !(item.type === 'deadline' && hidden.has(item.id)));
  const conflicts = calendarResult ? visibleConflicts(conflictsInWeek(calendarResult.conflicts || [], startMs), hidden) : [];
  const pending = replanState && !replanState.applied ? replanState.draft : null; const rhythm = currentRhythm(now);
  // 标过哪几点有精神，那天的峰顶就有暖光；说过没劲的时段起薄雾
  const energy = bandUsed(focusSettings, snapshot, pending, rhythm) ? Array.from({ length: 7 }, (_, index) => daySegments(focusSettings, snapshot, startMs + index * DAY, pending, rhythm)).flat() : [];
  const stage = document.createElement('div');
  stage.id = 'paintStage'; stage.className = 'paint'; stage.setAttribute('role', 'dialog'); stage.setAttribute('aria-modal', 'true'); stage.setAttribute('aria-label', '这一周的山水');
  stage.innerHTML = paintingMarkup({ art: shanshuiMarkup({ items, start: startMs, now, conflicts, energy, id: 'pt' }), items, start: startMs, conflicts: conflicts.length });
  const back = document.activeElement;
  const close = () => { stage.remove(); document.removeEventListener('keydown', onKey); back?.focus?.({ preventScroll: true }); };
  const onKey = event => { if (event.key === 'Escape') close(); if (event.key === 'Tab') { event.preventDefault(); stage.querySelector('button').focus(); } };
  stage.addEventListener('click', event => { if (event.target === stage || event.target.closest('[data-paint-close]')) close(); });
  document.addEventListener('keydown', onKey);
  document.body.append(stage);
  stage.querySelector('button').focus({ preventScroll: true });
}
// 触屏左右滑、触控板横扫：换上一周、下一周。
(() => {
  const cal = $('calendarView');
  if (!cal) return;
  let touchStartX = 0;
  let touchStartY = 0;
  let lastWheelFlip = 0;
  cal.addEventListener('touchstart', e => {
    const t = e.touches?.[0];
    if (!t) return;
    touchStartX = t.clientX;
    touchStartY = t.clientY;
  }, { passive: true });
  cal.addEventListener('touchend', e => {
    if (document.documentElement.dataset.current !== 'calendar') return;
    const t = e.changedTouches?.[0];
    if (!t) return;
    const dx = t.clientX - touchStartX;
    const dy = t.clientY - touchStartY;
    if (Math.abs(dx) < 76 || Math.abs(dy) > 48) return;
    if (document.documentElement.classList.contains('is-dragging') || e.target.closest?.('.cal-aside, input')) return;
    window.SixuCalendarFlip.step(dx < 0 ? 1 : -1);
  }, { passive: true });
  cal.addEventListener('wheel', e => {
    if (document.documentElement.dataset.current !== 'calendar') return;
    if (Math.abs(e.deltaX) < 52 || Math.abs(e.deltaY) > 22) return;
    const now = Date.now();
    if (now - lastWheelFlip < 900) return;
    const scroller = e.target instanceof Element ? e.target.closest('.cal-week, .xy-grid') : null;
    if (scroller && scroller.scrollWidth > scroller.clientWidth + 4) {
      if (e.deltaX > 0 && scroller.scrollLeft + scroller.clientWidth < scroller.scrollWidth - 4) return;
      if (e.deltaX < 0 && scroller.scrollLeft > 4) return;
    }
    if (window.SixuCalendarFlip.step(e.deltaX > 0 ? 1 : -1)) lastWheelFlip = now;
  }, { passive: true });
})();
document.addEventListener('click', event => {
  const link = event.target.closest('a[href="#/import?capacity=1"]');
  if (!link) return;
  const input = $('noticeText');
  if (!input.value.trim()) {
    input.value = '这周再接4小时的社团工作，留6小时休息，时间够吗？';
    input.dispatchEvent(new Event('input'));
  }
});
// ---- 锦囊（#/notes）：随手记、三个去向、了却与删除；还没定哪天的待办也在这里 ----------------------------
const woyouUi = { open: '' };
let wyDragId = '';
let wyDragJustEnded = false;
/** 还没定哪天的事（点墨 · 待办里没有日子的、导入时没给时间的）：日历的案头和锦囊页看的是同一份。 */
function memoTodos() {
  return (snapshot.tasks || []).filter(task => task.status === 'active' && itemTier(task, 'task') === 'pending');
}
function commitWoyouReorder(fromId, toId) {
  if (!fromId || !toId || fromId === toId) return;
  const liveWishes = (xieyiState.wishes || []).filter(w => w.status !== 'done').slice().reverse();
  const liveTodos = memoTodos().slice().reverse();
  const allIds = orderWoyouItems([...liveTodos, ...liveWishes], xieyiState.wishOrder).map(item => item.id);
  commitXieyi(reorderWishes(xieyiState, fromId, toId, { allIds }));
  renderNotes();
}
/** 拖着一条：落在另一条上就排到它那里；落进另一处（要办、想做、记着），就换到那一处。清单里的待办只排序，不换处。 */
const wyDropAt = event => { const over = event.target.closest?.('[data-wy-drag-id]'); const bin = event.target.closest?.('[data-wy-bin]'); return { over: over && over.dataset.wyDragId !== wyDragId ? over : null, bin }; };
const clearWyDragMarks = () => { for (const el of $('notesView').querySelectorAll('.is-dragging, .is-drag-over')) el.classList.remove('is-dragging', 'is-drag-over'); };
$('notesView').addEventListener('dragstart', event => {
  const card = event.target.closest?.('[data-wy-drag-id]'); if (!card) return;
  wyDragId = card.dataset.wyDragId; card.classList.add('is-dragging');
  if (event.dataTransfer) { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', wyDragId); }
});
$('notesView').addEventListener('dragover', event => {
  if (!wyDragId) return; const { over, bin } = wyDropAt(event); if (!over && !bin) return;
  event.preventDefault(); if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
  for (const el of $('notesView').querySelectorAll('.is-drag-over')) if (el !== over && el !== bin) el.classList.remove('is-drag-over');
  bin?.classList.add('is-drag-over'); over?.classList.add('is-drag-over');
});
$('notesView').addEventListener('drop', event => {
  if (!wyDragId) return; const { over, bin } = wyDropAt(event); const id = wyDragId; wyDragId = ''; clearWyDragMarks(); if (!over && !bin) return;
  event.preventDefault(); wyDragJustEnded = true; window.setTimeout(() => { wyDragJustEnded = false; }, 120);
  const wish = (xieyiState.wishes || []).find(item => item.id === id);
  if (wish && bin && wish.kind !== bin.dataset.wyBin) xieyiState = updateWish(xieyiState, id, { kind: bin.dataset.wyBin });
  if (over) commitWoyouReorder(id, over.dataset.wyDragId); else { commitXieyi(xieyiState); renderNotes(); }
});
$('notesView').addEventListener('dragend', () => { wyDragId = ''; clearWyDragMarks(); });
/** 边写边亮出它会归到哪一处；自己点过就不再猜。 */
var wyBinPick = ''; // var：首次渲染早于接线
function lightWyBin() { const field = $('wyTitle'); if (!field) return; const text = field.value.trim(); if (!text) wyBinPick = ''; const on = text ? wyBinPick || inferWishKind(text) : ''; for (const radio of field.form.querySelectorAll('.wy-bins input')) radio.checked = radio.value === on; }
$('notesView').addEventListener('input', event => {
  if (event.target.matches('.wy-bins input')) { wyBinPick = event.target.value; $('wyTitle').focus(); }
  else if (event.target.id === 'wyTitle') lightWyBin();
  else if (event.target.closest('[data-wy-edit]')) event.target.form.classList.add('is-dirty');
});
/** 记着的一条写成一篇笔记：笔记只在这个浏览器里，所以原来那一条留着，标成有了去处。 */
async function writeUp(id) {
  const wish = (xieyiState.wishes || []).find(item => item.id === id); if (!wish) return;
  woyouUi.open = ''; openNotebook();
  if (await notebook.fromJot({ title: wish.title, markdown: wish.detail })) commitXieyi(updateWish(xieyiState, id, { status: 'done' }));
}
function settleWish(id, patch, message) {
  commitXieyi(updateWish(xieyiState, id, patch));
  woyouUi.open = '';
  renderNotes();
  if (message) tell(message);
}
$('notesView').addEventListener('submit', event => {
  const add = event.target.closest('[data-wy-add]');
  if (add) {
    event.preventDefault();
    const data = new (add.ownerDocument.defaultView?.FormData || FormData)(add);
    try {
      commitXieyi(addWish(xieyiState, { title: data.get('title'), kind: String(data.get('kind') || ''), detail: String(data.get('detail') || '') }));
      wyBinPick = ''; for (const field of [$('wyTitle'), add.querySelector('textarea')]) field.value = '';
      renderNotes();
      $('wyTitle')?.focus();
    } catch (error) { tell(error.message, 'warning'); }
    return;
  }
  const edit = event.target.closest('[data-wy-edit]');
  if (edit) {
    event.preventDefault();
    const title = edit.elements.title.value.trim(); if (!title) return;
    document.activeElement?.blur?.();
    settleWish(edit.dataset.wyEdit, { title: title.slice(0, 120), detail: edit.elements.detail.value.trim().slice(0, 1200) }, '');
    return;
  }
  const form = event.target.closest('[data-wy-form]');
  if (!form) return;
  event.preventDefault();
  const data = new (form.ownerDocument.defaultView?.FormData || FormData)(form);
  const kind = form.dataset.wyForm;
  if (form.dataset.wyTarget === 'task') {
    const task = snapshot.tasks.find(t => t.id === form.dataset.wyId);
    if (!task) return;
    try {
      if (kind === 'start') {
        const day = String(data.get('day') || '');
        const slot = String(data.get('slot') || 'bu');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('先选哪一天。');
        xieyiState = normalizeXieyiState(setTaskSlot(xieyiState, task.id, slot));
        writeXieyi(storage, xieyiState);
        woyouUi.open = '';
        commit(setPersonalDay(snapshot, task.id, day, slot));
        tell(`「${task.title}」定在${day.slice(5).replace('-', '月')}日${SLOT_NAMES[slot] || ''}。`);
      } else if (kind === 'deadline') {
        const local = String(data.get('deadline') || '');
        if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) throw new Error('截止时间要写到几点。');
        let next = setTaskDeadline(snapshot, task.id, `${local}:00+08:00`);
        const estimate = Number(data.get('estimate')) || null;
        if (estimate) next = updateTask(next, task.id, { estimate_minutes: estimate });
        if (!next.daily_window) next = setDailyWindow(next, DEFAULT_WINDOW);
        woyouUi.open = '';
        commit(next);
        tell(`「${task.title}」记进日历，截止 ${local.replace('T', ' ')}。`);
      }
    } catch (error) { tell(error.message, 'warning'); }
    return;
  }
  const wish = (xieyiState.wishes || []).find(w => w.id === form.dataset.wyId);
  if (!wish) return;
  try {
    if (kind === 'deadline') {
      const local = String(data.get('deadline') || '');
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) throw new Error('截止时间要写到几点。');
      const estimate = Number(data.get('estimate')) || null;
      let next = addTask(snapshot, { title: wish.title, deadline_at: `${local}:00+08:00`, estimate_minutes: estimate, notes: ['来自锦囊'] });
      if (!next.daily_window) next = setDailyWindow(next, DEFAULT_WINDOW);
      const created = next.tasks[next.tasks.length - 1];
      commit(next);
      settleWish(wish.id, { status: 'scheduled', linkId: created?.id || null }, `「${wish.title}」记进日历，截止 ${local.replace('T', ' ')}。`);
    } else if (kind === 'start') {
      const day = String(data.get('day') || '');
      const slot = String(data.get('slot') || 'bu');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('先选哪一天。');
      const next = addPersonalTask(snapshot, { title: wish.title, day, slot, estimate_minutes: null });
      const created = next.tasks[next.tasks.length - 1];
      if (created) xieyiState = normalizeXieyiState(setTaskSlot(xieyiState, created.id, slot));
      commit(next);
      settleWish(wish.id, { status: 'started', linkId: created?.id || null }, `「${wish.title}」定在${day.slice(5).replace('-', '月')}日${SLOT_NAMES[slot] || ''}。`);
    } else if (kind === 'goal') {
      const horizon = ['week', 'month', 'term'].includes(String(data.get('horizon'))) ? String(data.get('horizon')) : 'month';
      const next = addGoal(xieyiState, { horizon, periodKey: periodKeyFor(horizon, Date.now()), title: wish.title });
      const created = next.goals[next.goals.length - 1];
      xieyiState = normalizeXieyiState(next);
      settleWish(wish.id, { status: 'goaled', linkId: created?.id || null }, `「${wish.title}」立成了志向，在青云。`);
    }
  } catch (error) { tell(error.message, 'warning'); }
});
$('notesView').addEventListener('click', event => {
  const viewTab = event.target.closest('[data-wy-view]');
  if (viewTab) { openNotebook(viewTab.dataset.wyView === 'notes'); $('notesView').querySelector('.wy-tabs [aria-pressed="true"]')?.focus({ preventScroll: true }); return; }
  const moveBtn = event.target.closest('[data-wy-move]');
  if (moveBtn) { const [id, kind] = moveBtn.dataset.wyMove.split(':'); commitXieyi(updateWish(xieyiState, id, { kind })); renderNotes(); return; }
  const writeBtn = event.target.closest('[data-wy-write]');
  if (writeBtn) { void writeUp(writeBtn.dataset.wyWrite); return; }
  const putBtn = event.target.closest('[data-wy-put]');
  if (putBtn) { const id = putBtn.dataset.wyPut; placeItem(`${snapshot.tasks.some(task => task.id === id) ? 'task' : 'wish'}:${id}`, { day: localDate(Date.now() + Number(putBtn.dataset.wyDays) * DAY) }); return; }
  const openBtn = event.target.closest('[data-wy-open]');
  if (openBtn) { const v = openBtn.dataset.wyOpen; woyouUi.open = woyouUi.open === v ? v.split(':')[0] : v; renderNotes(); return; }
  const pickBtn = event.target.closest('[data-wy-pick]');
  if (pickBtn) { if (wyDragJustEnded) return; woyouUi.open = pickBtn.dataset.wyPick; renderNotes(); return; }
  if (event.target.closest('[data-wy-close]')) { woyouUi.open = ''; renderNotes(); return; }
  const doneBtn = event.target.closest('[data-wy-done]');
  if (doneBtn) { const id = doneBtn.dataset.wyDone; settleWish(id, { status: 'done' }, ''); tell('办完一件。', '', { label: '放回来', run: () => settleWish(id, { status: 'open' }, '') }); return; }
  const reopenBtn = event.target.closest('[data-wy-reopen]');
  if (reopenBtn) { settleWish(reopenBtn.dataset.wyReopen, { status: 'open', linkId: null }, ''); return; }
  const delBtn = event.target.closest('[data-wy-del]');
  if (delBtn) {
    const gone = (xieyiState.wishes || []).find(wish => wish.id === delBtn.dataset.wyDel); woyouUi.open = '';
    commitXieyi(removeWish(xieyiState, delBtn.dataset.wyDel)); renderNotes();
    if (gone) tell(`删掉了「${gone.title}」。`, '', { label: '放回来', run() { commitXieyi({ ...xieyiState, wishes: [...(xieyiState.wishes || []), gone] }); renderNotes(); } });
    return;
  }
  const taskDone = event.target.closest('[data-wy-task-done]');
  if (taskDone) { commit(updateTask(snapshot, taskDone.dataset.wyTaskDone, { status: 'completed' })); tell('做完一件。'); return; }
  const taskDel = event.target.closest('[data-wy-task-del]');
  if (taskDel) {
    const id = taskDel.dataset.wyTaskDel;
    if (xieyiState.slots?.[id]) { xieyiState = normalizeXieyiState(removeTaskSlot(xieyiState, id)); writeXieyi(storage, xieyiState); }
    commit(removeItem(snapshot, id));
  }
});

document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && woyouUi.open && document.querySelector('#notesView .wy-modal')) { woyouUi.open = ''; renderNotes(); }
});
// ---- 落笔 · 点日历的空处，直接记一件定时之事（.139）---------------------------------------
// 约定、突发是一段时间；个人任务钉在这一段里做完；截止是一个时刻。和在研墨里说一句、或在诸事里改，落进的是同一份数据。
const PEN_KINDS = [['appointment', '约定'], ['task', '个人任务'], ['deadline', '截止'], ['temporary', '突发']];
function penClock(ms) { return isoAt(ms).slice(11, 16); }
function openPen(at, freeEnd = null) {
  closePen();
  const end = Math.min(at + 60 * 60000, freeEnd && freeEnd > at + 15 * 60000 ? freeEnd : at + 60 * 60000);
  const ymd = isoAt(at).slice(0, 10);
  const stage = document.createElement('div');
  stage.id = 'penStage';
  stage.innerHTML = `<div class="wy-veil" data-pen-close></div>
    <form class="wy-modal pen-modal" role="dialog" aria-modal="true" aria-label="落笔" data-pen-form>
      <header><strong>落笔 · ${Number(ymd.slice(5, 7))}月${Number(ymd.slice(8))}日 ${penClock(at)}</strong><button type="button" class="xy-del" data-pen-close aria-label="关上">×</button></header>
      <label class="pen-title"><span class="sr-only">什么事</span><input name="title" type="text" maxlength="80" required placeholder="什么事？如：和导师面谈 / 写实验报告"></label>
      <div class="wy-ways pen-kinds" role="radiogroup" aria-label="这件事是">${PEN_KINDS.map(([k, n], i) => `<button type="button" data-pen-kind="${k}" aria-pressed="${i === 0}">${n}</button>`).join('')}</div>
      <input type="hidden" name="kind" value="appointment">
      <div class="wy-act-form pen-times">
        <label>日期<input name="day" type="date" value="${ymd}" required></label>
        <label><span data-pen-start-label>开始</span><input name="start" type="time" step="900" value="${penClock(at)}" required></label>
        <label data-pen-end>结束<input name="end" type="time" step="900" value="${penClock(end)}"></label>
        <label data-pen-est hidden>预计用时<select name="estimate"><option value="">先不填</option><option value="30">30 分钟</option><option value="60">1 小时</option><option value="120">2 小时</option><option value="180">3 小时</option></select></label>
      </div>
      <footer><button type="button" class="text-button" data-pen-close>算了</button><button type="submit" class="primary-button">记进日历</button></footer>
    </form>`;
  document.body.append(stage);
  stage.querySelector('input[name="title"]').focus();
}
function closePen() { document.getElementById('penStage')?.remove(); }
document.addEventListener('click', event => {
  const stage = event.target.closest('#penStage');
  if (!stage) return;
  if (event.target.closest('[data-pen-close]')) { closePen(); return; }
  const kindBtn = event.target.closest('[data-pen-kind]');
  if (kindBtn) {
    const kind = kindBtn.dataset.penKind;
    stage.querySelector('input[name="kind"]').value = kind;
    for (const b of stage.querySelectorAll('[data-pen-kind]')) b.setAttribute('aria-pressed', String(b === kindBtn));
    stage.querySelector('[data-pen-end]').hidden = kind === 'deadline';
    stage.querySelector('[data-pen-est]').hidden = kind !== 'deadline';
    stage.querySelector('[data-pen-start-label]').textContent = kind === 'deadline' ? '截止' : '开始';
  }
});
document.addEventListener('keydown', event => { if (event.key === 'Escape' && document.getElementById('penStage')) closePen(); });
document.addEventListener('submit', event => {
  const form = event.target.closest('[data-pen-form]');
  if (!form) return;
  event.preventDefault();
  const data = { get: name => form.elements.namedItem(name)?.value ?? '' };
  const title = String(data.get('title') || '').trim();
  const kind = String(data.get('kind') || 'appointment');
  const day = String(data.get('day') || '');
  const startAt = `${day}T${data.get('start')}:00+08:00`;
  const endAt = `${day}T${data.get('end') || data.get('start')}:00+08:00`;
  try {
    if (!title) throw new Error('先写是什么事。');
    if (!isTimestamp(startAt)) throw new Error('时间没填对。');
    if (kind !== 'deadline' && !(Date.parse(endAt) > Date.parse(startAt))) throw new Error('结束要晚于开始。');
    let next;
    if (kind === 'appointment' || kind === 'temporary') next = addEvent(snapshot, { kind, title, start_at: startAt, end_at: endAt });
    else if (kind === 'deadline') {
      const est = Number(data.get('estimate')) || null;
      next = addTask(snapshot, { title, deadline_at: startAt, estimate_minutes: est });
    } else {
      const minutes = Math.round((Date.parse(endAt) - Date.parse(startAt)) / 60000);
      const made = addPersonalTask(snapshot, { title, estimate_minutes: minutes });
      const created = made.tasks[made.tasks.length - 1];
      next = updateTask(made, created.id, { earliest_start_at: startAt, deadline_at: endAt });
    }
    closePen();
    commit(next);
    tell(`「${title}」记进日历了。`);
  } catch (error) { tell(error.message, 'warning'); }
});

document.addEventListener('sixu:route', event => {
  syncMobileBoardClass();
  if (event.detail !== 'notes') syncNotebook();
  if (event.detail === 'notes') renderNotes();
  else if (event.detail === 'goals') renderGoals();
  else if (event.detail === 'calendar') {
    renderCalendar();
    (window.requestAnimationFrame || window.setTimeout)(fitCalendar);
    if (!calendarResult && !calendarLoading) computeCalendar();
  }
});
// 指针每分钟走一格；正在拖、正在写的时候不打断
window.setInterval(() => { if (document.documentElement.dataset.current === 'calendar' && !document.hidden && !document.documentElement.classList.contains('is-dragging')) renderCalendar(); }, 60000);

// ---- Service settings, backup -------------------------------------------
$('apiBase').value = apiBase;
$('apiForm').addEventListener('submit', async event => {
  event.preventDefault();
  const ticket = ++connectionSequence;
  try {
    const nextBase = normalizeApiBase($('apiBase').value.trim());
    if (nextBase !== apiBase) { workspaceSync.reset(); discardCalendar(); }
    apiBase = nextBase;
    cloudBase = readCloudBase(); siceState.serverRevision = cloudBase?.revision ?? 0; cloudChoice = null; showCloudChoice(); // 换了服务，基线各归各的
    serviceClient.resetHealth();
    try { storage?.setItem('sixu.api-base', apiBase); } catch { /* Current session can still connect. */ }
    renderAcademic();
    $('connectionStatus').textContent = '正在检查连接…';
    const checked = apiBase;
    await ensureHealth(checked, { fresh: true });
    if (checked !== apiBase || ticket !== connectionSequence) return;
    tell('服务已连接。');
    computeCalendar();
  } catch (error) {
    if (ticket !== connectionSequence) return;
    serviceClient.resetHealth();
    $('connectionStatus').textContent = error.message; tell(error.message, 'error');
  }
});
$('exportSnapshot').addEventListener('click', () => {
  try {
    const blob = new Blob([bundleText()], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url; link.download = `司序-清单-${localDate(Date.now())}.json`;
    document.body.append(link); link.click(); link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    tell('已导出清单，文件包含通知原文与个人安排，请妥善保存。');
    markBackedUp();
  } catch (error) { tell(error.message, 'error'); }
});
$('importSnapshot').addEventListener('click', () => $('importFile').click());
function unpackVaultPayload(raw) {
  let parsed = null;
  try { parsed = JSON.parse(raw); } catch { /* fall through to parseTimeSnapshot for clear error */ }
  if (parsed && parsed._sixu_bundle === 1 && parsed.snapshot) {
    return {
      nextSnapshot: parseTimeSnapshot(JSON.stringify(parsed.snapshot)),
      nextXieyi: normalizeXieyiState(parsed.xieyi),
      nextLife: parsed.life || null,
    };
  }
  return { nextSnapshot: parseTimeSnapshot(raw), nextXieyi: null, nextLife: null };
}
/** 整份备份：四层清单、日历与专注记录、六司的日常。 */
const bundleText = () => JSON.stringify({ _sixu_bundle: 1, snapshot: JSON.parse(serializeTimeSnapshot(snapshot)), xieyi: xieyiState, life: lifePanel?.pack() ?? null });

$('importFile').addEventListener('change', async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    if (file.size > 15000000) throw new Error('导入文件超过15MB，请缩小清单。');
    let raw = await file.text();
    if (isVaultCode(raw)) {
      const pass = window.prompt('这是司序加密恢复文件，请输入恢复口令：');
      if (pass === null) return;
      raw = await openVault(raw, pass);
    }
    const { nextSnapshot, nextXieyi, nextLife } = unpackVaultPayload(raw);
    const hasData = snapshot.events.length || snapshot.tasks.length || snapshot.routines.length;
    if (hasData && !window.confirm('导入会替换当前清单；六司的日常只合并，不替换。请先导出需要保留的内容，是否继续？')) return;
    if (nextXieyi) { xieyiState = nextXieyi; writeXieyi(storage, xieyiState); }
    calendarWeek = null;
    commit({ ...nextSnapshot, revision: snapshot.revision + 1 }, { unlock: true, origin: 'seen' });
    syncLegacyXieyiNotes();
    save();
    if (nextLife) lifePanel?.unpack(nextLife); // 合并，不覆盖现有的日常
    renderAll();
    tell('已载入清单。旧版清单会自动转换成四层时间格式。');
  } catch (error) { tell(`导入未完成：${error.message}`, 'error'); }
  finally { event.target.value = ''; }
});
$('clearSnapshot').addEventListener('click', () => {
  if (!window.confirm('清空此浏览器中的当前清单？六司里记的日常不会动。请先导出需要保留的内容。')) return;
  calendarWeek = null;
  replanState = null; // a waiting or in-flight replan belongs to the list being cleared
  stopStart();
  commit({ ...createTimeSnapshot({ referenceTime: currentMinuteISO() }), revision: snapshot.revision + 1 }, { unlock: true });
  $('noticeText').value = ''; $('noticeDate').value = ''; $('importSummary').hidden = true;
  tell('清单已清空。');
});
$('reloadLatest').addEventListener('click', () => {
  const latest = readTimeSnapshot(storage);
  if (latest.error || !latest.snapshot) return tell('最新清单无法读取，请先导出当前内容，保留备份后重试。', 'error');
  if (!window.confirm('载入另一个标签页保存的清单？当前未保存修改将被替换，请先导出需要保留的内容。')) return;
  workspaceSync.reset(); discardCalendar();
  snapshot = latest.snapshot;
  xieyiState = readXieyi(storage);
  cloudBase = readCloudBase(); siceState.serverRevision = cloudBase?.revision ?? 0;
  snapshotStore.adoptRaw(latest.raw);
  externalConflict = false; storageLocked = false;
  $('storageConflict').hidden = true;
  calendarResult = null;
  renderAll(); scheduleCalendar();
  $('saveState').textContent = '已载入浏览器保存的最新清单';
  notebook.tasksChanged({ completed: true });
});
window.addEventListener('storage', event => {
  // 同一个浏览器的另一个窗口改了：这边没有没存的东西就直接跟上。写入顺序是心愿、清单、基线，照顺序收就始终配得上。
  if (event.key === XIEYI_STORAGE_KEY && event.newValue && !externalConflict) {
    const next = readXieyi(storage);
    if (JSON.stringify(next) !== JSON.stringify(xieyiState)) { xieyiState = next; renderDianmo(); renderBoards(); renderFocusPage(); renderSicePage(); lifePanel?.render(); }
    return;
  }
  if (event.key === CLOUD_BASE_KEY && event.newValue && !externalConflict) {
    const next = readCloudBase();
    if (next && next.revision >= siceState.serverRevision) { cloudBase = next; siceState.serverRevision = next.revision; if (cloudChoice) { cloudChoice = null; showCloudChoice(); } }
    return;
  }
  if (event.key !== TIME_STORAGE_KEY) return;
  let mine = null;
  try { mine = serializeTimeSnapshot(snapshot); } catch { /* Oversized memory state must not overwrite stored data. */ }
  if (mine !== null && event.newValue === mine) return;
  if (mine !== null && event.newValue && event.oldValue === mine && !externalConflict && !storageLocked) {
    try {
      const next = parseTimeSnapshot(event.newValue);
      snapshotStore.adoptRaw(event.newValue);
      snapshot = next;
      calendarResult = null;
      renderAll(); scheduleCalendar();
      notebook.tasksChanged({ completed: true });
      return;
    } catch { /* 读不懂就按冲突处理 */ }
  }
  externalConflict = true;
  snapshotStore.invalidate();
  $('storageConflict').hidden = false;
  $('saveState').textContent = '其他标签页已修改，请先处理版本变化';
});

// ---- 多人约时：匿名空闲码（后端 /api/v3/group/*）-------------------------------
// A code carries only the week, the slot size and a 0/1 free mask (hex), never a title, place or task.
const GROUP_SLOT = 30;
function maskCode(range, mask) {
  const padded = mask.padEnd(Math.ceil(mask.length / 4) * 4, '0');
  let hex = '';
  for (let i = 0; i < padded.length; i += 4) hex += parseInt(padded.slice(i, i + 4), 2).toString(16);
  return `SX1.${range.from}.${range.to}.${GROUP_SLOT}.${mask.length}.${hex}`;
}
function readMaskCode(code) {
  const parts = code.trim().split('.');
  if (parts.length !== 6 || parts[0] !== 'SX1' || !/^[0-9a-f]+$/i.test(parts[5])) throw new Error('这不是司序空闲码');
  const length = Number(parts[4]);
  const bits = [...parts[5]].map(digit => parseInt(digit, 16).toString(2).padStart(4, '0')).join('').slice(0, length);
  if (bits.length !== length) throw new Error('空闲码不完整');
  return { range: { from: parts[1], to: parts[2] }, slot: Number(parts[3]), mask: bits };
}
async function exportMask() {
  const range = weekRange(weekStart(Date.now()));
  const live = { ...snapshot, reference_time: new Date(Math.max(Date.parse(snapshot.reference_time), Date.parse(currentMinuteISO()))).toISOString() };
  const result = await request('/api/v3/group/export-mask', { snapshot: live, range, slot_minutes: GROUP_SLOT }, apiBase, 30000);
  groupMask = { code: maskCode(range, result.free_mask), mask: result.free_mask, range };
  $('groupMine').value = groupMask.code;
  return groupMask;
}
$('groupExport').addEventListener('click', async () => {
  try { await exportMask(); tell('已生成本周空闲码，复制发给要约的同学。'); }
  catch (error) { tell(`没能生成空闲码：${error.message}`, 'error'); }
});
$('groupCopy').addEventListener('click', async () => {
  if (!$('groupMine').value) return tell('先生成空闲码。', 'warning');
  try { await navigator.clipboard.writeText($('groupMine').value); tell('空闲码已复制。'); }
  catch { $('groupMine').select(); tell('请用快捷键复制选中的空闲码。', 'warning'); }
});
$('groupFind').addEventListener('click', async () => {
  const box = $('groupResult');
  try {
    const mine = groupMask || await exportMask();
    const others = $('groupOthers').value.split(/\n+/).map(line => line.trim()).filter(Boolean).map(readMaskCode);
    if (!others.length) throw new Error('先贴上至少一位同学的空闲码');
    if (others.some(other => other.range.from !== mine.range.from || other.slot !== GROUP_SLOT || other.mask.length !== mine.mask.length)) throw new Error('有的空闲码不是同一周生成的，请大家都生成本周的码');
    // Slots already past are nobody's free time: blank them in every code before ranking.
    const past = Math.max(0, Math.ceil((Date.now() - Date.parse(`${mine.range.from}T00:00:00+08:00`)) / (GROUP_SLOT * 60000)));
    const ahead = mask => '0'.repeat(Math.min(past, mask.length)) + mask.slice(past);
    const participants = [{ label: '我', free_mask: ahead(mine.mask) }, ...others.map((other, index) => ({ label: `同学${index + 1}`, free_mask: ahead(other.mask) }))];
    const result = await request('/api/v3/group/coordinate', { range: mine.range, slot_minutes: GROUP_SLOT, duration_minutes: Number($('groupDuration').value), top_k: 20, participants }, apiBase, 30000);
    // The code covers the whole week; only slots still ahead are worth proposing.
    const upcoming = result.recommended_slots.filter(slot => Date.parse(slot.start) > Date.now()).slice(0, 3);
    const rows = upcoming.map(slot => `<li><b>${readable(slot.start)}–${readable(slot.end).split(' ')[1]}</b><span>${slot.available_count}/${result.participant_count} 人有空${slot.conflict_count ? `，${slot.conflict_count} 人撞了` : ''}</span></li>`).join('');
    box.innerHTML = rows ? `<p class="group-head">${result.participant_count} 人的共同空档（只比对空闲码）</p><ol class="group-slots">${rows}</ol>` : '<p>这一周找不到够长的共同空档，可以缩短时长再试。</p>';
  } catch (error) { box.innerHTML = `<p class="field-error">${escapeHTML(error.message)}</p>`; }
});

// ---- 司序链接：一个人做，全班点开即导入 ----------------------------------
const SHARE_LIMIT = 1500;
$('makeShareLink').addEventListener('click', async () => {
  const text = $('noticeText').value.trim();
  if (!text) return tell('先把通知粘进砚池，再做成链接。', 'warning');
  if ([...text].length > SHARE_LIMIT) return tell(`链接最多放${SHARE_LIMIT}字的通知，请删去无关内容后再做。`, 'warning');
  const link = `${location.origin}${location.pathname}#/import?from=link&text=${encodeURIComponent(text)}`;
  const firstLine = text.split('\n').find(line => line.trim())?.trim().slice(0, 30) || '通知';
  const message = `【司序】${firstLine}\n点开即可把这条通知排进你的一周：\n${link}`;
  try { await navigator.clipboard.writeText(message); tell('司序链接已复制，粘贴到群里即可；同学点开后核对再导入。'); }
  catch { window.prompt('复制下面这段发到群里：', message); }
});

// ---- 备份提醒：清单只在这个浏览器里 ----------------------------------------
const BACKUP_KEY = 'sixu.backup';
function backupState() { return { at: 0, revision: -1, snoozed: '', ...readJSON(BACKUP_KEY, {}) }; }
function markBackedUp() { writeJSON(BACKUP_KEY, { ...backupState(), at: Date.now(), revision: snapshot.revision }); $('backupNudge').hidden = true; }
function checkBackup() {
  const state = backupState();
  const items = snapshot.tasks.length + snapshot.events.length + snapshot.routines.length;
  const today = localDate(Date.now());
  const stale = !state.at || (Date.now() - state.at > 7 * DAY && snapshot.revision !== state.revision);
  $('backupNudge').hidden = Boolean(authSession?.token) || !(items >= 3 && stale && state.snoozed !== today && !storageLocked);
}
$('backupCloud')?.addEventListener('click', () => {
  enterPage?.setMode('register');
  showEnter();
});
$('backupNow').addEventListener('click', () => $('exportSnapshot').click());
$('backupLater').addEventListener('click', () => { writeJSON(BACKUP_KEY, { ...backupState(), snoozed: localDate(Date.now()) }); $('backupNudge').hidden = true; });

$('makeVaultCode')?.addEventListener('click', async () => {
  try {
    const code = await sealVault(bundleText(), $('vaultPassphrase').value);
    $('vaultCodeBox').value = code;
    const clock = new Date(Date.now() + OFFSET).toISOString().slice(11, 16);
    $('vaultStatus').textContent = `已生成加密恢复码（${code.length} 字符，${clock}，含清单、日历、专注和六司的日常），可复制发给微信“文件传输助手”。`;
    markBackedUp();
    tell('已生成本机加密恢复码，可直接复制保存。');
  } catch (error) {
    $('vaultStatus').textContent = error.message;
    tell(error.message, 'error');
  }
});
$('copyVaultCode')?.addEventListener('click', async () => {
  const code = $('vaultCodeBox').value.trim();
  if (!code) return tell('请先生成或粘贴加密恢复码。', 'warning');
  try { await navigator.clipboard.writeText(code); tell('加密恢复码已复制，可直接发给微信“文件传输助手”。'); }
  catch { $('vaultCodeBox').select(); tell('请用快捷键复制已选中的恢复码。', 'warning'); }
});
$('restoreVaultCode')?.addEventListener('click', async () => {
  try {
    const json = await openVault($('vaultCodeBox').value, $('vaultPassphrase').value);
    const { nextSnapshot, nextXieyi, nextLife } = unpackVaultPayload(json);
    const hasData = snapshot.events.length || snapshot.tasks.length || snapshot.routines.length || xieyiState.goals.length || xieyiState.notes.length || xieyiState.logs.length || (xieyiState.wishes || []).length;
    if (hasData && !window.confirm('还原会替换当前的清单、日历与专注记录；六司的日常只合并，不替换。是否继续？')) return;
    if (nextXieyi) { xieyiState = nextXieyi; writeXieyi(storage, xieyiState); }
    calendarWeek = null;
    commit({ ...nextSnapshot, revision: snapshot.revision + 1 }, { unlock: true, origin: 'seen' });
    syncLegacyXieyiNotes();
    save();
    if (nextLife) lifePanel?.unpack(nextLife); // 合并，不覆盖现有的日常
    renderAll();
    $('vaultPassphrase').value = '';
    $('vaultStatus').textContent = '已从恢复码还原清单、日历与专注记录，六司的日常并进了现有的，都存在当前浏览器里。';
    tell('已从加密恢复码完整还原清单。');
  } catch (error) {
    $('vaultStatus').textContent = error.message;
    tell(`未能还原：${error.message}`, 'error');
  }
});
$('bindAutoBackup')?.addEventListener('click', async () => {
  if (!supportsLocalFileSync()) {
    const hint = '当前浏览器暂不支持目录文件直写，请使用上方的加密恢复码或“导出清单”。';
    $('autoBackupStatus').textContent = hint;
    return tell(hint, 'warning');
  }
  try {
    const handle = await window.showSaveFilePicker({
      suggestedName: '司序-自动备份.json',
      types: [{ description: '司序清单 JSON', accept: { 'application/json': ['.json'] } }],
    });
    const written = await writeLocalBackupFile(handle, bundleText());
    if (!written.ok) throw new Error(written.error);
    autoBackupHandle = handle;
    $('autoBackupStatus').textContent = `本地自动双写：已绑定 ${handle.name || '本地备份文件'}，之后每次改动都会自动同步写入。`;
    markBackedUp();
    tell('已绑定本地自动备份文件，此后每次修改都会双写保留。');
  } catch (error) {
    if (error?.name === 'AbortError') return;
    $('autoBackupStatus').textContent = `绑定未完成：${error.message}`;
    tell(`绑定本地自动备份未完成：${error.message}`, 'error');
  }
});
$('requestPersist')?.addEventListener('click', async () => {
  const status = await requestPersistentStorage();
  await refreshPersistLabel();
  if (!status.supported) return tell('当前浏览器不支持主动申请持久存储，请使用加密恢复码备份。', 'warning');
  tell(status.persisted ? '已开启浏览器防清理保护。' : '浏览器暂未授予持久存储权限，建议结合加密恢复码保存。', status.persisted ? '' : 'warning');
});

// ---- 提醒 ---------------------------------------------------------------
// While the page is open, a reminder pops up `lead` minutes before each 截止 and each 突发 / 约定
// start (a system notification when allowed, the page's toast always). A web page cannot wake up
// once closed, so 加到手机日历 writes the same reminders as calendar alarms the phone keeps.
const REMIND_KEY = 'sixu.remind';
const FIRED_KEY = 'sixu.remind.fired';
const readJSON = (key, fallback) => { try { return JSON.parse(storage?.getItem(key) || 'null') ?? fallback; } catch { return fallback; } };
const writeJSON = (key, value) => { try { storage?.setItem(key, JSON.stringify(value)); } catch { /* kept for this visit */ } };
const remind = { on: false, lead: 30, ...readJSON(REMIND_KEY, {}) };
if (!LEADS.includes(remind.lead)) remind.lead = 30;
const fired = new Set(readJSON(FIRED_KEY, []));
let swRegistration = null;
const remindBar = document.createElement('div');
remindBar.className = 'cal-remind';
const bell = createBellToggle({ offLabel: '提醒我', onLabel: '已开启提醒', label: '截止和突发事项开始前提醒我', defaultPressed: remind.on, onChange: toggleRemind });
const leadPick = document.createElement('select');
leadPick.setAttribute('aria-label', '提前多久提醒');
leadPick.innerHTML = LEADS.map(minutes => `<option value="${minutes}">提前${minutes === 60 ? '1小时' : `${minutes}分钟`}</option>`).join('');
leadPick.value = String(remind.lead);
leadPick.addEventListener('change', () => { remind.lead = Number(leadPick.value); writeJSON(REMIND_KEY, remind); remindTick(); });
const icsScope = document.createElement('select');
icsScope.id = 'icsScope';
icsScope.setAttribute('aria-label', '导出日历范围');
icsScope.innerHTML = '<option value="full">完整日程（课表+落笔+突发与截止）</option><option value="alerts">仅突发与截止提醒</option>';
const icsButton = Object.assign(document.createElement('button'), { type: 'button', className: 'text-button', id: 'exportIcsBtn', textContent: '加到手机日历' });
icsButton.addEventListener('click', downloadCalendar);
const remindNote = Object.assign(document.createElement('p'), { className: 'cal-remind-note', textContent: '页面开着时到点弹出提醒；关掉页面也要提醒，选“完整日程”或“仅突发与截止”后点“加到手机日历”，即可把课表重复规律与排期一起导入手机日历。' });
remindBar.append(bell.element, leadPick, icsScope, icsButton, remindNote);

async function toggleRemind(on) {
  remind.on = on;
  writeJSON(REMIND_KEY, remind);
  if (!on) { tell('已关闭提醒。'); return; }
  if ('Notification' in window && window.Notification.permission === 'default') {
    try { await window.Notification.requestPermission(); } catch { /* falls back to the toast */ }
  }
  const allowed = 'Notification' in window && window.Notification.permission === 'granted';
  tell(allowed ? `已开启：截止和突发事项开始前${remind.lead === 60 ? '1小时' : `${remind.lead}分钟`}提醒。` : '浏览器没有允许通知，页面开着时会用提示条提醒；也可以“加到手机日历”。', allowed ? '' : 'warning');
  remindTick();
}
function showReminder(reminder) {
  const { title, body } = reminderText(reminder);
  tell(`${title}（${body}）`, 'warning');
  if (!('Notification' in window) || window.Notification.permission !== 'granted') return;
  const options = { body, tag: reminder.key, icon: './assets/icon-192.png', badge: './assets/icon-192.png', data: { url: './#/calendar' } };
  try {
    if (swRegistration) swRegistration.showNotification(title, options);
    else new window.Notification(title, options);
  } catch { /* the toast already showed it */ }
}
function remindTick() {
  const now = Date.now();
  bell.setCount(upcomingCount(snapshot, now));
  if (!remind.on) return;
  const due = dueReminders(snapshot, { now, lead: remind.lead, fired });
  if (!due.length) return;
  for (const reminder of due) { fired.add(reminder.key); showReminder(reminder); }
  writeJSON(FIRED_KEY, [...fired].slice(-300));
}
function downloadCalendar() {
  const full = icsScope.value === 'full';
  const { text, count, breakdown } = icsCalendar(snapshot, {
    now: Date.now(),
    lead: remind.lead,
    calendarResult,
    includeRoutines: full,
    includeWork: full,
  });
  if (!count) return tell(full ? '当前没有可导出的课表、排期、截止或突发，暂时不用加。' : '接下来60天里没有截止或突发，暂时不用加。', 'warning');
  const url = window.URL.createObjectURL(new window.Blob([text], { type: 'text/calendar;charset=utf-8' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: full ? '司序-完整日程.ics' : '司序-截止与落笔.ics' });
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => window.URL.revokeObjectURL(url), 10000);
  const parts = [];
  if (breakdown?.routines) parts.push(`${breakdown.routines} 门底色课表`);
  if (breakdown?.work) parts.push(`${breakdown.work} 块落笔排期`);
  if (breakdown?.events) parts.push(`${breakdown.events} 件突发/约定`);
  if (breakdown?.deadlines) parts.push(`${breakdown.deadlines} 项截止`);
  tell(`已生成 ${count} 项日历事件（${parts.join('、')}，各带提前${remind.lead === 60 ? '1小时' : `${remind.lead}分钟`}提醒）。打开该 .ics 文件选“全部添加”即可写入手机系统日历。`);
}
window.setInterval(remindTick, 30000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') remindTick(); });

// ---- 外面送进来的通知：快捷指令（#/import?text=…）、群里的司序链接与系统分享（sw.js 暂存）。路由把人留在手边这一页，话由这里接 ----
$('shortcutUrl').textContent = `${location.origin}${location.pathname}#/import?text=`;
function answerCaller() {
  const caller = window.SixuRouter?.takeInk?.();
  if (!caller) return;
  inkPanel.open();
  const params = new URLSearchParams(caller.query || '');
  const text = params.get('text');
  if (text && text.trim()) {
    appendNotice(text.trim().slice(0, 100000));
    tell(params.get('from') === 'link' ? '已从司序链接收到一条通知，核对后点“导入”。' : '已收到快捷指令送来的通知，核对后点“导入”。');
  }
  if (params.get('shared')) takeShared();
}
async function takeShared() {
  if (!('caches' in window)) return;
  try {
    const cache = await window.caches.open('sixu-share');
    const meta = await cache.match('share/meta');
    if (!meta) return;
    const { text, count } = await meta.json();
    const files = [];
    for (let index = 0; index < count; index += 1) {
      const response = await cache.match(`share/file-${index}`);
      if (response) { const blob = await response.blob(); files.push(new window.File([blob], `shared-${index}`, { type: blob.type })); }
    }
    await window.caches.delete('sixu-share');
    if (text && text.trim()) appendNotice(text.trim());
    if (files.length) await recognizeMany(files);
    else if (text) tell('已收到分享来的文字，核对后点“导入”。');
  } catch { tell('没能读取分享来的内容，请再分享一次或直接粘贴。', 'warning'); }
}
document.addEventListener('sixu:ink', answerCaller);
if ('serviceWorker' in navigator && (location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname))) {
  navigator.serviceWorker.register('./sw.js').then(registration => { swRegistration = registration; }).catch(() => { /* reminders still use the toast */ });
}

renderAcademic(); renderAll();
remindTick();
checkBackup();
refreshPersistLabel();
if (recovered.error) tell(`本地清单未能读取：${recovered.error}。为保护原数据，当前修改暂不覆盖保存；请导入备份或明确清空后重建。`, 'warning');
else if (recovered.migrated) { tell('已把旧版清单转换成四层时间格式；旧数据仍保留在浏览器中，没有删除。'); save(); }
if (location.protocol === 'file:') tell('请通过本地HTTP服务打开此页面，直接打开文件无法完整加载编辑模块。', 'warning');
$('timetableText').value ||= '';
$('periodText').value = DEFAULT_PERIODS;
scheduleCalendar();

// ---- 伴读（v4.2）：画面、计时、声音都在 study-mate.js，这里只交代它要碰的家当 --------------------
function studyTasks() {
  const today = localDate(Date.now()); const active = (snapshot.tasks || []).filter(task => task.status === 'active' && !inMemo(task));
  const own = active.filter(task => isPersonal(task) && personalDay(task) === today); const mine = new Set(own.map(task => task.id));
  const due = active.filter(task => !mine.has(task.id) && Number.isFinite(Date.parse(task.deadline_at || ''))).sort((a, b) => Date.parse(a.deadline_at) - Date.parse(b.deadline_at)).slice(0, 8);
  const length = task => (task.estimate_minutes ? `${task.estimate_minutes} 分` : '');
  return [
    { name: '今天', tasks: own.map(task => ({ id: task.id, title: task.title, note: length(task) })) },
    { name: '有截止的', tasks: due.map(task => ({ id: task.id, title: task.title, note: Date.parse(task.deadline_at) < Date.now() ? '已过截止' : `${readable(task.deadline_at)} 截止` })) },
    { name: '锦囊', tasks: (snapshot.tasks || []).filter(task => task.status === 'active' && inMemo(task)).slice(0, 6).map(task => ({ id: task.id, title: task.title, note: length(task) })) },
  ];
}
/** 一坐收了：记进专注账；关联着事项的，顺手把「估多久」也校准一次。 */
function logStudy({ kind, title, minutes, taskId }) {
  const linked = taskId ? snapshot.tasks.find(task => task.id === taskId) : null;
  const next = addTimeLog(xieyiState, { kind, title, minutes, date: localDate(Date.now()), taskId: linked?.id || null, source: 'focus' });
  if (kind === 'study' && linked) {
    estimateMemory = recordActual(estimateMemory, linked.title, minutes); writeMemory(storage, estimateMemory);
    if (linked.estimate_minutes) writeCalibration(storage, recordCalibration(readCalibration(storage), linked.title, linked.estimate_minutes, minutes));
  }
  commitXieyi(next);
  if (kind === 'study') notebookSource = { logId: next.logs.at(-1).id, taskId: linked?.id || null }; // 账已结清；写不写笔记都不影响它
}
let beforeStudy = 'today';
const passThrough = page => { if (page && !['study', 'home', 'enter'].includes(page)) { beforeStudy = page; warmPictures(); } };
// 各页的大图先取好：进了里头、手上闲下来才取，一张接一张，用省流量或网很慢时不取。不然第一次翻到那页，要对着空白等。
var picturesWarmed;
function warmPictures() {
  const line = navigator.connection || {};
  if (picturesWarmed || line.saveData || /2g/.test(line.effectiveType || '')) return;
  picturesWarmed = true;
  const sheet = window.getComputedStyle(document.querySelector('.page-calendar') || document.body).getPropertyValue('--sheet').match(/assets\/paper\/[\w-]+\.webp/)?.[0];
  const queue = [sheet, 'assets/lake-peaks.webp', ...[1, 2, 3, 4].flatMap(n => [`assets/peaks/gao-${n}.webp`, `assets/peaks/se-${n}.webp`]), 'assets/yun-open-1.webp', 'assets/yun-open-2.webp', 'assets/woyou-bg.webp', 'assets/guanlan-bg.webp', 'assets/tiba-bg.webp'].filter(Boolean);
  const next = () => { const src = queue.shift(); if (!src) return; const picture = new window.Image(); picture.fetchPriority = 'low'; picture.onload = picture.onerror = next; picture.src = `./${src}`; };
  window.setTimeout(() => (window.requestIdleCallback || (run => run()))(next), 4000);
}
passThrough(document.documentElement.dataset.current); // 一打开就在别的页上：路由那一声已经喊过了
document.addEventListener('sixu:route', event => passThrough(event.detail));
study = createStudyMate({
  stage: $('companionStage'),
  host: {
    storage, tell, tasks: studyTasks, log: logStudy,
    logs: () => xieyiState.logs || [], today: () => localDate(Date.now()),
    finishTask: id => commit(updateTask(snapshot, id, { status: 'completed' })),
    jot: title => commitXieyi(addWish(xieyiState, { title })),
    suggestion: () => suggestGapSession(calendarResult, Date.now(), currentRhythm()),
    next() {
      const now = Date.now(); const item = calendarResult ? calendarItems(calendarResult).filter(entry => ['routine', 'temporary', 'appointment'].includes(entry.type) && entry.start > now && localDate(entry.start) === localDate(now)).sort((a, b) => a.start - b.start)[0] : null;
      return item ? { title: item.title, clock: new Date(item.start + OFFSET).toISOString().slice(11, 16) } : null;
    },
    /** 从伴读那一页起身：回到来的那一页；一打开就在伴读的，回今日。 */
    leave() { window.SixuRouter?.go(beforeStudy); },
    note() { const source = notebookSource; openNotebook(); if (source) void notebook.fromFocus(source); },
    notify(title, body) { try { if (window.Notification?.permission === 'granted') new window.Notification(title, { body, tag: 'sixu-study' }); } catch { /* 发不出就只响一声磬 */ } },
  },
});

$('focusView')?.addEventListener('click', event => {
  const adoptRhythmBtn = event.target.closest('[data-gl-adopt-rhythm]');
  if (adoptRhythmBtn) {
    const [start, end] = String(adoptRhythmBtn.dataset.glAdoptRhythm || '').split('-');
    if (start && end) {
      try { saveFocus(setCommonWindows(focusSettings, { weekday: { start, end }, weekend: { start, end } })); } catch (error) { tell(error.message, 'warning'); return; }
      renderFocusPage();
      renderInkRhythmBar();
      renderSicePage();
      if (authSession?.token) syncWorkspaceToCloud({ silent: true }).catch(() => {});
      tell(`已将 ${start}–${end} 记住为你的常用专注时段，日历与知己同步生效。`);
    }
    return;
  }
  const presetBtn = event.target.closest('[data-xy-log-preset]');
  if (presetBtn) {
    const input = presetBtn.closest('[data-xy-log-form]')?.querySelector('input[name="minutes"]');
    if (input) input.value = presetBtn.dataset.xyLogPreset;
    return;
  }
  const logDelBtn = event.target.closest('[data-xy-log-del]');
  if (logDelBtn) commitXieyi(removeTimeLog(xieyiState, logDelBtn.dataset.xyLogDel));
  const moveDel = event.target.closest('[data-gl-move-del]');
  if (moveDel) lifePanel?.dropMove(moveDel.dataset.glMoveDel);
});
$('focusView')?.addEventListener('change', event => { if (event.target.name === 'kind') event.target.form.dataset.kind = event.target.value; }); // 记锻炼时换成选项目，不问关联事项
$('focusView')?.addEventListener('submit', event => {
  const logForm = event.target.closest('[data-xy-log-form]');
  if (!logForm) return;
  event.preventDefault();
  handleXieyiLogSubmit(logForm);
});
document.addEventListener('sixu:route', event => { if (event.detail === 'focus') renderFocusPage(); });
// ---- 侧边导航（v4.3）：平时不占地方。宽屏上鼠标碰到左边缘，整条侧栏才滑出来盖在页面上，离开就收回；
// 键盘走到它、点左缘的小把手也会出来。想让它一直在的人按「钉住」，页面才给它让出位置。窄屏仍是原来的顶栏。
// 移动的是同一组节点，点击、角标与路由高亮都跟着走；顶栏有 overflow:hidden，所以侧栏挂在 [data-app] 下。
const SIDE_NAV_KEY = 'sixu.sidenav.pinned.v1';
const sideNavQuery = window.matchMedia?.('(min-width: 1100px)');
const sideNav = { pinned: false, timer: 0 };
try { sideNav.pinned = window.localStorage.getItem(SIDE_NAV_KEY) === '1'; } catch { /* private mode */ }
function placeNav() {
  const nav = document.querySelector('.page-tabs');
  const app = document.querySelector('[data-app]');
  const header = document.querySelector('.site-header');
  if (!nav || !app || !header) return;
  let rail = $('sideNav');
  if (!rail) {
    rail = document.createElement('aside');
    rail.id = 'sideNav';
    rail.className = 'side-nav';
    rail.innerHTML = '<div class="side-nav-top"><button type="button" class="side-nav-pin" id="sideNavPin" aria-pressed="false"><svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><path d="M9 3.8h6l-.7 6 3.2 3.4v1.6h-11v-1.6l3.2-3.4zM12 14.8v5.6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/></svg></button></div><div class="side-nav-foot"></div>';
    const edge = document.createElement('button');
    edge.type = 'button';
    edge.id = 'sideNavEdge';
    edge.className = 'side-nav-edge';
    edge.setAttribute('aria-controls', 'sideNav');
    edge.setAttribute('aria-label', '打开导航');
    edge.innerHTML = '<i aria-hidden="true"></i>';
    app.prepend(edge, rail);
    wireSideNav(rail, edge);
  }
  const brand = document.querySelector('.brand-lockup');
  const account = $('headerAccount');
  const top = rail.querySelector('.side-nav-top');
  const foot = rail.querySelector('.side-nav-foot');
  const wide = Boolean(sideNavQuery?.matches);
  if (wide) {
    if (brand && brand.parentElement !== top) top.prepend(brand);
    if (nav.parentElement !== rail) rail.insertBefore(nav, foot);
    if (account && account.parentElement !== foot) foot.append(account);
    if ($('backupNudge') && $('backupNudge').parentElement !== foot) foot.prepend($('backupNudge')); // 提示放在侧栏底下，不盖住正在看的东西
  } else {
    if (brand && brand.parentElement !== header) header.prepend(brand);
    if (nav.parentElement !== header) brand ? brand.after(nav) : header.prepend(nav);
    const right = header.querySelector('.hdr-right');
    if (account && right && account.parentElement !== right) right.prepend(account);
    const page = document.querySelector('[data-app] .workspace');
    if ($('backupNudge') && page && page.lastElementChild !== $('backupNudge')) page.append($('backupNudge')); // 窄屏放在页尾，登录按钮上另有一点朱砂提醒
  }
  rail.hidden = !wide;
  $('sideNavEdge').hidden = !wide;
  document.documentElement.classList.toggle('has-side-nav', wide);
  pinSideNav(sideNav.pinned);
  placeAccountPopover();
}
function setSideNavOpen(open) {
  window.clearTimeout(sideNav.timer);
  $('sideNav')?.classList.toggle('is-open', open);
  document.documentElement.classList.toggle('side-nav-open', open);
  $('sideNavEdge')?.setAttribute('aria-expanded', String(open));
}
function pinSideNav(on, remember = false) {
  sideNav.pinned = on;
  document.documentElement.classList.toggle('side-nav-pinned', on);
  const pin = $('sideNavPin');
  pin?.setAttribute('aria-pressed', String(on));
  if (pin) { pin.title = on ? '取消钉住，平时收起来' : '钉住，一直显示'; pin.setAttribute('aria-label', pin.title); }
  if (on) setSideNavOpen(true);
  else if (!remember) setSideNavOpen(false);
  if (remember) {
    try { window.localStorage.setItem(SIDE_NAV_KEY, on ? '1' : '0'); } catch { /* private mode */ }
    window.dispatchEvent(new Event('resize')); // 正文宽度变了，画布要重新量
  }
}
function wireSideNav(rail, edge) {
  // 收起之前再看一眼：账号弹层开着、鼠标还在上面、或键盘焦点还在里面，都不收。
  const busy = () => sideNav.pinned || siceState.authPanelOpen || rail.matches(':hover') || edge.matches(':hover') || (rail.contains(document.activeElement) && document.activeElement.matches(':focus-visible'));
  const later = (wait = 260) => { window.clearTimeout(sideNav.timer); sideNav.timer = window.setTimeout(() => { if (!busy()) setSideNavOpen(false); }, wait); };
  // 停一小会儿才开，免得鼠标路过就弹出来；手指没有悬停，点一下就开。
  // 看的是「动」而不是「在」：换页时鼠标恰好停在边上，不算是来找导航的。
  let coming = 0;
  edge.addEventListener('pointermove', event => { if (event.pointerType === 'touch' || coming || !(event.movementX || event.movementY)) return; window.clearTimeout(sideNav.timer); coming = window.setTimeout(() => { coming = 0; setSideNavOpen(true); }, 70); });
  edge.addEventListener('pointerleave', () => { window.clearTimeout(coming); coming = 0; later(180); });
  edge.addEventListener('click', event => { setSideNavOpen(true); if (event.detail === 0) rail.querySelector('.page-tabs a')?.focus(); });
  rail.addEventListener('pointerenter', () => window.clearTimeout(sideNav.timer));
  rail.addEventListener('pointerleave', () => later());
  rail.addEventListener('focusin', () => setSideNavOpen(true));
  rail.addEventListener('focusout', () => later(0));
  rail.addEventListener('click', event => { if (event.target.closest('.page-tabs a, .brand-lockup') && !sideNav.pinned && window.matchMedia?.('(hover: none)').matches) setSideNavOpen(false); });
  $('sideNavPin').addEventListener('click', () => pinSideNav(!sideNav.pinned, true));
  document.addEventListener('pointerdown', event => { if (!sideNav.pinned && rail.classList.contains('is-open') && !event.target.closest?.('#sideNav, #sideNavEdge, #accountLayer')) setSideNavOpen(false); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && !sideNav.pinned && !siceState.authPanelOpen && rail.classList.contains('is-open')) { setSideNavOpen(false); if (rail.contains(document.activeElement)) document.activeElement.blur(); } });
}
placeNav();
sideNavQuery?.addEventListener?.('change', placeNav);

if (document.documentElement.dataset.current === 'focus') renderFocusPage();
if (document.documentElement.dataset.current === 'study') study.show({ page: true });

// ---- 知己 · 替你盯着（#/agent：信箱、记忆、通知订阅）+ 右上角账号同步胶囊；量力（拆志向与对照）在青云 ------------
// 顶栏是 overflow:hidden 且带 backdrop-filter，弹窗留在里面会被裁掉，所以移到 body 下的 #accountLayer，按按钮位置固定定位。
function placeAccountPopover() {
  const pop = $('accountLayer')?.querySelector('.hdr-account-pop');
  const btn = $('hdrAccountBtn');
  if (!pop || !btn) return;
  const rect = btn.getBoundingClientRect();
  if (btn.closest('#sideNav')) {
    pop.style.top = 'auto';
    pop.style.right = 'auto';
    pop.style.left = `${Math.round(rect.right + 12)}px`;
    pop.style.bottom = `${Math.max(12, Math.round(window.innerHeight - rect.bottom))}px`;
    return;
  }
  pop.style.left = 'auto';
  pop.style.bottom = 'auto';
  pop.style.top = `${Math.round(rect.bottom + 10)}px`;
  pop.style.right = `${Math.max(12, Math.round(document.documentElement.clientWidth - rect.right))}px`;
}
function renderHeaderAccount() {
  document.querySelector('.hero-login')?.toggleAttribute('hidden', Boolean(authSession)); // 登录过了，首页就不再叫人登录
  const host = $('headerAccount');
  if (!host) return;
  host.innerHTML = accountMenuMarkup({
    card: xieyiState.card,
    auth: authSession,
    syncStatus: siceState.syncStatus,
    open: siceState.authPanelOpen,
    pwOpen: siceState.pwPanelOpen,
  });
  const layer = $('accountLayer');
  if (!layer) return;
  layer.replaceChildren();
  const pop = host.querySelector('.hdr-account-pop');
  if (pop) {
    layer.append(pop);
    placeAccountPopover();
  }
}
window.addEventListener('resize', placeAccountPopover);

function renderSicePage() {
  renderHeaderAccount();
  const view = $('siceView');
  if (!view) return;
  renderAbout();
  const nowMs = Date.now();
  const gate = siceState.governanceGate || computeLocalInterruptionCost({ snapshot, focus: focusSettings, now: nowMs });
  // 本机清点（自然周、上周未竟、跨周计龄）为准，云端清点里本机没有的条目补进来。
  const localThreads = detectDroppedThreads({ snapshot, xieyi: xieyiState, inbox: siceState.inbox, now: nowMs });
  const threads = Array.isArray(siceState.droppedThreads) && authSession?.token ? unionThreads(localThreads, siceState.droppedThreads) : localThreads;
  paint($('siceRest'), sicePageMarkup({
    auth: authSession,
    subscriptions: siceState.subscriptions,
    inbox: liveInbox(),
    report: siceState.report,
    loading: siceState.loading,
    calibration: readCalibration(storage),
    memory: estimateMemory,
    feedback: computeLocalFeedback({ snapshot, xieyiState, calibration: readCalibration(storage), profile: userProfile, moves: lifePanel?.moves() || [], now: nowMs }),
    reachHtml: reachCardMarkup({ auth: authSession, reach: siceState.reach, apiBase, busy: siceState.reachBusy, testResult: siceState.reachTest, webPush: siceState.webPush }),
    droppedHtml: droppedThreadsCardMarkup({ threads }),
    governanceHtml: governanceSideCardMarkup({ governance: userProfile.governance, gate, auth: authSession }),
  }));
}
/** 「关于你」：没变就不动它，正在查的课、正在填的作息都不会被后台刷新冲掉。 */
var aboutHtml; // var：首次渲染早于这一行
var cardUi; // 名帖正在改时的草稿：{ editing, draft, busy, error }
function renderAbout() {
  const host = $('siceAbout');
  if (!host) return;
  if (cardUi?.editing && !cardUi.redraw && host.querySelector('[data-card-form]')) return; // 正写着名帖，后台刷新不来打断
  if (cardUi) delete cardUi.redraw;
  const open = name => Boolean(host.querySelector(name)?.open);
  const html = aboutMarkup({
    card: xieyiState.card, account: authSession?.user?.display_name || '', cardUi,
    profile: userProfile, rhythm: currentRhythm(), focus: focusSettings, windows: snapshot.daily_window, plan: entryMarkup(planPage.model(), planPage.error()),
    profileOpen: open('.sc-profile'), rhythmOpen: open('.sc-rhythm-edit'),
  });
  if (html === aboutHtml && host.firstElementChild) return;
  aboutHtml = html;
  paint(host, html);
}

// ---- 提醒：日历订阅地址与推送设置（后端 /api/v3/reach + Web Push）--------------------------------------
function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const out = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) out[i] = rawData.charCodeAt(i);
  return out;
}
function deviceLabel() {
  const ua = navigator.userAgent || '';
  if (/iPhone/i.test(ua)) return 'iPhone 主屏幕';
  if (/iPad/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'iPad 主屏幕';
  if (/Android/i.test(ua)) return 'Android 手机';
  if (/Macintosh|Mac OS/i.test(ua)) return 'Mac 浏览器';
  return '电脑浏览器';
}
async function refreshWebPushEnv() {
  const ua = navigator.userAgent || '';
  const isIos = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = Boolean(window.matchMedia?.('(display-mode: standalone)')?.matches || navigator.standalone === true);
  if (isIos && !standalone) {
    siceState.webPush = { supported: false, iosNeedHomeScreen: true, subscribed: false, endpoint: '' };
    return;
  }
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  if (!supported) {
    siceState.webPush = { supported: false, iosNeedHomeScreen: false, subscribed: false, endpoint: '' };
    return;
  }
  try {
    const reg = swRegistration || await navigator.serviceWorker.getRegistration('./sw.js');
    const sub = await reg?.pushManager?.getSubscription?.();
    siceState.webPush = {
      supported: true,
      iosNeedHomeScreen: false,
      subscribed: Boolean(sub?.endpoint),
      endpoint: sub?.endpoint || '',
    };
  } catch {
    siceState.webPush = { supported: true, iosNeedHomeScreen: false, subscribed: false, endpoint: '' };
  }
}
async function loadReach() {
  refreshWebPushEnv().then(() => renderSicePage()).catch(() => {});
  if (!authSession?.token) { siceState.reach = null; return; }
  siceState.reachBusy = siceState.reach ? siceState.reachBusy : 'load';
  try {
    siceState.reach = await request('/api/v3/reach', undefined, apiBase, 15000);
  } catch { /* the card offers 重新获取 */ }
  if (siceState.reachBusy === 'load') siceState.reachBusy = '';
  renderSicePage();
}
async function saveReach(patch, busy, okText) {
  if (!authSession?.token) return;
  siceState.reachBusy = busy;
  siceState.reachTest = null;
  renderSicePage();
  try {
    siceState.reach = await request('/api/v3/reach/settings', patch, apiBase, 15000);
    if (okText) tell(okText);
  } catch (err) {
    tell(err.message || '保存提醒设置失败。', 'error');
  } finally {
    siceState.reachBusy = '';
    renderSicePage();
  }
}

/** 换上一份工作区：只动真的变了的几节，照常写盘、重绘。 */
function adoptWorkspace(next) {
  const mine = localWorkspace();
  const moved = part => next[part] && !sameWorkspace({ [part]: next[part] }, { [part]: mine[part] });
  if (moved('memory')) writeMemory(storage, next.memory);
  if (moved('calibration')) writeCalibration(storage, next.calibration);
  if (moved('focus')) saveFocus(normalizeFocus(next.focus));
  if (moved('xieyi')) commitXieyi(next.xieyi); // 先带上另一台设备记下的创建时间，再并入它的事项
  if (moved('snapshot')) commit(next.snapshot, { origin: 'seen' });
}
const readsBack = list => { try { parseTimeSnapshot(serializeTimeSnapshot(list)); return true; } catch { return false; } };
const hasContent = value => (Array.isArray(value) ? value.length > 0 : Boolean(value) && Object.keys(value).length > 0);
/** 整份照云端来；云端没存过的那几节留着本机的。 */
const takeCloud = (mine, server) => Object.fromEntries(Object.keys(mine).map(part => [part, hasContent(server[part]) ? server[part] : mine[part]]));
const titles = (items, most = 12) => items.slice(0, most).map(item => `「${item.title || '未命名'}」`).join('') + (items.length > most ? `等 ${items.length} 条` : '');

/** 云端有更新：并进本机。推送、打开页面、回到页面，走的都是这里。 */
function absorbServerWorkspace(raw) {
  if (!raw || typeof raw !== 'object' || !raw.snapshot) return;
  const server = { ...raw, xieyi: raw.xieyi && Object.keys(raw.xieyi).length ? normalizeXieyiState(raw.xieyi) : null };
  const local = localWorkspace();
  if (isBlankWorkspace(snapshot, xieyiState)) {
    // 清过浏览记录或换了设备：本机是一张白纸，云端整份取回。
    adoptWorkspace(takeCloud(local, server));
    keepCloudBase(server);
    if (!isBlankWorkspace(server.snapshot, server.xieyi)) tell('已从云端取回你的清单、日历与专注记录。');
    return;
  }
  let next;
  if (cloudBase) {
    next = mergeWithBase(cloudBase, local, server);
    if (!readsBack(next.snapshot)) next = { ...next, snapshot: mergeWorkspaces(local, server).snapshot }; // 逐字段拼出的清单不成立，退回按条目取并集
  } else if (syncedBefore) {
    // 旧版本留下的数据：同步过，却说不清只在这里有的是没传上去，还是别处删掉的。不猜，问一次。
    const diff = workspaceChanges(server, local);
    if (diff.added.length || diff.changed.length) { cloudChoice = { server, diff }; showCloudChoice(); return; }
    next = takeCloud(local, server);
  } else next = { ...local, ...mergeWorkspaces(local, server) };
  const { added, removed, changed } = workspaceChanges(local, next);
  adoptWorkspace(next);
  keepCloudBase(server);
  const parts = [added.length && `新增 ${added.length} 条`, removed.length && `删去 ${removed.length} 条`, changed.length && `改了 ${changed.length} 条`].filter(Boolean);
  if (parts.length) tell(`已跟上你在别处的改动：${parts.join('，')}。`);
}

function showCloudChoice() {
  const box = $('cloudChoice');
  if (!box) return;
  box.hidden = !cloudChoice;
  if (!cloudChoice) return;
  const { added, changed } = cloudChoice.diff;
  $('cloudChoiceText').textContent = [
    '这台设备和云端的清单对不上，先选一次照哪边来，之后各处的增删改会自动跟上。',
    added.length ? `只有这里还有：${titles(added)}。` : '',
    changed.length ? `两边写得不一样：${titles(changed)}（选「两边都留着」时以这台为准）。` : '',
  ].filter(Boolean).join('');
}
function settleCloudChoice(keepMine) {
  if (!cloudChoice) return;
  const { server } = cloudChoice;
  const before = localWorkspace();
  cloudChoice = null; showCloudChoice();
  const keepBoth = () => { adoptWorkspace({ ...before, ...mergeWorkspaces(before, server) }); workspaceSync.schedule(); tell('两边的都留下了，云端也会补上。'); };
  keepCloudBase(server);
  if (keepMine) return keepBoth();
  adoptWorkspace(takeCloud(before, server));
  workspaceSync.schedule();
  tell('已照云端的来。', '', { label: '还是都留着', run: keepBoth });
}
$('cloudChoiceCloud')?.addEventListener('click', () => settleCloudChoice(false));
$('cloudChoiceMine')?.addEventListener('click', () => settleCloudChoice(true));

// 回到页面就看一眼云端：手机、另一个浏览器、学校同步刚改过的，不用刷新就跟上。正在打字时先不动，写完再看。
const PULL_GAP = 4000;
let lastPull = 0;
let pullTimer;
const typing = () => { const at = document.activeElement; return Boolean(at?.matches?.('textarea, input:not([type="checkbox"], [type="radio"], [type="button"], [type="submit"], [type="range"])') ? at.value : at?.isContentEditable); };
function pullCloud() {
  if (!authSession?.token || document.visibilityState === 'hidden') return;
  window.clearTimeout(pullTimer);
  const wait = lastPull + PULL_GAP - Date.now();
  if (wait > 0 || typing()) { pullTimer = window.setTimeout(pullCloud, Math.max(wait, 2000)); return; }
  lastPull = Date.now();
  void workspaceSync.pull();
  void pullInbox();
}
/** 在别处点过「知道了」的、刚到的，也跟上；页面开着时过了点的提醒，顺手撤掉。 */
const INBOX_GAP = 60000;
let lastInbox = Date.now();
async function pullInbox() {
  const current = workspaceSync.guard();
  if (Date.now() - lastInbox >= INBOX_GAP) {
    lastInbox = Date.now();
    const res = await request('/api/v3/agent/inbox', undefined, apiBase, 15000).catch(() => null);
    if (!current()) return;
    if (Array.isArray(res?.items)) { siceState.inbox = res.items; writeLocalSice(); }
  }
  renderBadges();
  renderSicePage();
}
window.addEventListener('focus', pullCloud);
window.addEventListener('online', pullCloud);
document.addEventListener('visibilitychange', pullCloud);

async function refreshCloudAgentState() {
  if (!authSession?.token) return;
  const current = workspaceSync.guard();
  const [profRes, inboxRes, subRes, wsRes, govRes] = await Promise.allSettled([
    request('/api/v3/agent/profile', undefined, apiBase, 15000),
    request('/api/v3/agent/inbox', undefined, apiBase, 15000),
    request('/api/v3/agent/subscriptions', undefined, apiBase, 15000),
    request('/api/v3/workspace', undefined, apiBase, 15000),
    request('/api/v3/agent/governance', undefined, apiBase, 15000),
  ]);
  if (!current()) return;
  const allRejected = [profRes, inboxRes, subRes, wsRes, govRes].every(r => r.status === 'rejected');
  if (allRejected) {
    const firstErr = profRes.reason;
    if (firstErr?.status === 401) {
      changeSession(null);
      siceState.syncStatus = '登录已过期，请重新登录';
      renderSicePage();
    }
    return;
  }
  if (profRes.status === 'fulfilled' && profRes.value?.profile) {
    userProfile = normalizeProfile(profRes.value.profile);
    writeProfile(storage, userProfile);
    if (profRes.value.feedback) siceState.feedback = profRes.value.feedback;
  }
  if (inboxRes.status === 'fulfilled' && Array.isArray(inboxRes.value?.items)) {
    siceState.inbox = inboxRes.value.items;
  }
  if (subRes.status === 'fulfilled' && Array.isArray(subRes.value?.subscriptions)) {
    siceState.subscriptions = subRes.value.subscriptions;
  }
  if (wsRes.status === 'fulfilled' && wsRes.value && Number(wsRes.value.revision) >= siceState.serverRevision) {
    const ws = wsRes.value;
    lastPull = Date.now();
    if (Number(ws.revision) > siceState.serverRevision || isBlankWorkspace(snapshot, xieyiState)) absorbServerWorkspace(ws);
    siceState.syncStatus = cloudChoice ? '等你选照哪边来' : '云端已连接';
    workspaceSync.schedule(); // 离线时改的、还没传上去的，补传
  }
  if (govRes?.status === 'fulfilled' && govRes.value) {
    if (govRes.value.governance) {
      userProfile = normalizeProfile({ ...userProfile, governance: govRes.value.governance });
      writeProfile(storage, userProfile);
    }
    if (govRes.value.gate) siceState.governanceGate = govRes.value.gate;
    // 1.31.1 起另有 carryover_threads（上周未竟，契约 3.1）：并进来并标 carried，旧版后端没有这个字段时照旧。
    if (Array.isArray(govRes.value.dropped_threads)) siceState.droppedThreads = [...govRes.value.dropped_threads, ...(Array.isArray(govRes.value.carryover_threads) ? govRes.value.carryover_threads.map(t => ({ ...t, carried: true })) : [])];
  }
  writeLocalSice();
  renderBadges();
  renderSicePage();
  loadReach();
}

/** 信箱里还有意义的消息：已过截止 / 已过时刻的提醒不显示，也不计角标。 */
function liveInbox() { return currentInbox(siceState.inbox, Date.now(), snapshot.tasks); }

function scanLocalDeadlinesToInbox() {
  const nowMs = Date.now();
  const limitMs = nowMs + 48 * 3600000;
  const seenIds = new Set(siceState.inbox.map(i => i.source_key || i.id));
  let added = 0;
  for (const task of snapshot.tasks || []) {
    if (task.status !== 'active' || !task.deadline_at) continue;
    const dlMs = Date.parse(task.deadline_at);
    if (!Number.isFinite(dlMs) || dlMs > limitMs || dlMs < nowMs) continue; // 已过截止不进消息
    const sourceKey = `local-dl:${task.id}`;
    if (seenIds.has(sourceKey)) continue;
    seenIds.add(sourceKey);
    siceState.inbox.unshift({
      id: `inb-local-${task.id}`,
      kind: 'deadline_alert',
      title: `48 小时内截止 · ${task.title}`,
      summary: `截止时间：${readable(task.deadline_at)}。建议前往「研墨 / 日历」确认安排。`,
      status: 'unread',
      source_key: sourceKey,
      created_at: new Date(nowMs + OFFSET).toISOString().slice(0, 10),
    });
    added += 1;
  }
  return added;
}

async function onAccountClick(event) {
  event._siceKeepPopover = true;
  if (event.target.closest('[data-sice-auth-toggle]')) {
    if (!authSession?.token) { showEnter(); return; }
    siceState.authPanelOpen = !siceState.authPanelOpen;
    renderHeaderAccount();
    return;
  }
  if (event.target.closest('[data-sice-sync="now"]')) {
    await syncWorkspaceToCloud({ silent: false });
    return;
  }
  if (event.target.closest('[data-sice-pw-toggle]')) {
    siceState.pwPanelOpen = !siceState.pwPanelOpen;
    renderHeaderAccount();
    return;
  }
  if (event.target.closest('[data-sice-logout]')) {
    if (authSession?.token) {
      request('/api/v3/auth/logout', {}, apiBase, 8000).catch(() => {});
    }
    changeSession(null);
    siceState.syncStatus = '';
    siceState.authPanelOpen = false;
    siceState.pwPanelOpen = false;
    siceState.reach = null;
    siceState.reachTest = null;
    renderSicePage();
    tell('已退出云端账号，本机数据保留不变。');
  }
}
$('headerAccount')?.addEventListener('click', onAccountClick);
$('accountLayer')?.addEventListener('click', onAccountClick);

/** 登录或注册：换会话、拉云端清单，云端是空的就把本机的送上去。出错时抛出，由页面去说。 */
async function authenticate({ mode, email, password, displayName = '' }) {
  if (siceState.authBusy) throw new Error('上一次还没完，稍等。');
  siceState.authBusy = true;
  try {
    const res = await request(mode === 'register' ? '/api/v3/auth/register' : '/api/v3/auth/login', { email, password, ...(displayName ? { display_name: displayName } : {}) }, apiBase, 20000);
    changeSession({ token: res.token, user: res.user });
    const current = workspaceSync.guard();
    siceState.authPanelOpen = false;
    siceState.syncStatus = '云端已连接';
    renderHeaderAccount();
    void (async () => {
      const ws = await request('/api/v3/workspace', undefined, apiBase, 12000).catch(() => null);
      if (!current()) return;
      if (ws && Number(ws.revision) === 0) {
        await request('/api/v3/agent/profile', { profile: userProfile }, apiBase, 12000).catch(() => {});
        if (!current()) return;
        await syncWorkspaceToCloud({ silent: true });
        if (!current()) return;
      }
      await refreshCloudAgentState();
      checkBackup();
    })().catch(error => tell(error.message || '已登录，但云端清单还没拉下来，稍后会再试。', 'warning'));
    return res.user;
  } finally { siceState.authBusy = false; }
}

// ---- 登录页 ----
let cameFrom = 'today';
const enterPage = $('enter') ? createEnter({
  host: $('enter'), calm: () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches), submit: authenticate,
  onDone() { window.SixuRouter?.go(cameFrom); tell(`已登录${authSession?.user?.display_name ? `，${authSession.user.display_name}` : ''}。之后每次改动都会存到云端。`); },
}) : null;
function showEnter() { siceState.authPanelOpen = false; window.SixuRouter?.go('enter'); }
function syncEnter(route) {
  if (route !== 'enter') { enterPage?.close(); if (route && route !== 'home') cameFrom = route; return; }
  if (authSession?.token) { window.SixuRouter?.go(cameFrom); return; }
  enterPage?.open();
}
document.addEventListener('sixu:route', event => syncEnter(event.detail));
queueMicrotask(() => syncEnter(document.documentElement.dataset.current));

async function onAccountSubmit(event) {
  const pwForm = event.target.closest('[data-sice-pw-form]');
  if (pwForm) {
    event.preventDefault();
    if (siceState.pwBusy) return;
    const readForm = form => new (form.ownerDocument.defaultView?.FormData || FormData)(form);
    const data = readForm(pwForm);
    const currentPassword = String(data.get('current_password') || '');
    const newPassword = String(data.get('new_password') || '');
    const confirmPassword = String(data.get('confirm_password') || '');
    if (newPassword.length < 6 || newPassword.length > 128) return tell('新密码长度需在 6 到 128 个字符之间。', 'warning');
    if (newPassword !== confirmPassword) return tell('两次输入的新密码不一致。', 'warning');
    if (newPassword === currentPassword) return tell('新密码不能与当前密码相同。', 'warning');
    siceState.pwBusy = true;
    const submitBtn = pwForm.querySelector('button[type="submit"]');
    const submitLabel = submitBtn?.textContent || '';
    if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = '正在修改…'; }
    try {
      await request('/api/v3/auth/change-password', { current_password: currentPassword, new_password: newPassword }, apiBase, 20000);
      siceState.pwPanelOpen = false;
      renderHeaderAccount();
      tell('密码已修改，其他设备需使用新密码重新登录。');
    } catch (err) {
      tell(err.message || '修改密码失败，请核对当前密码。', 'error');
      if (submitBtn?.isConnected) { submitBtn.disabled = false; submitBtn.textContent = submitLabel; }
    } finally {
      siceState.pwBusy = false;
    }
    return;
  }
}
$('headerAccount')?.addEventListener('submit', onAccountSubmit);
$('accountLayer')?.addEventListener('submit', onAccountSubmit);

document.addEventListener('click', event => {
  if (!siceState.authPanelOpen || event._siceKeepPopover) return;
  if (event.target.closest('#headerAccount') || event.target.closest('#accountLayer') || event.target.closest('[data-sice-open-auth]')) return;
  siceState.authPanelOpen = false;
  siceState.pwPanelOpen = false;
  renderHeaderAccount();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && siceState.authPanelOpen) {
    siceState.authPanelOpen = false;
    siceState.pwPanelOpen = false;
    renderHeaderAccount();
  }
});

$('siceView')?.addEventListener('change', event => {
  const toggle = event.target.closest('[data-reach-toggle]');
  if (toggle) saveReach({ [toggle.dataset.reachToggle]: toggle.checked }, 'toggle', '');
});
/** 名帖表单里现在写着的（还没收好）；换头像要重画表单，别把刚写的字冲掉。 */
function cardDraft() {
  const form = $('siceAbout').querySelector('[data-card-form]'); if (!form) return { ...xieyiState.card };
  const { name, motto, birthday, lunar, place } = form.elements;
  return { name: name.value, motto: motto.value, birthday: birthday.value, lunar: lunar.checked, place: place.value, avatar: cardUi?.draft?.avatar || '' };
}
$('siceView')?.addEventListener('change', async event => {
  if (!event.target.matches('[data-card-file]')) return;
  const [file] = event.target.files || []; if (!file) return;
  cardUi = { editing: true, redraw: true, busy: true, draft: cardDraft() }; renderAbout();
  let avatar = ''; let error = '';
  try { avatar = await shrinkAvatar(file); } catch (reason) { error = reason.message; }
  if (!cardUi) return; // 裁图的时候点了“算了”
  const draft = cardDraft(); cardUi = { editing: true, redraw: true, error, draft: { ...draft, avatar: avatar || draft.avatar } }; renderAbout();
});
$('siceView')?.addEventListener('submit', event => {
  if (!event.target.matches('[data-card-form]')) return;
  event.preventDefault();
  const card = normalizeCard(cardDraft()); cardUi = undefined;
  commitXieyi({ ...xieyiState, card }); renderHeaderAccount(); renderAbout();
  tell('名帖收好了。');
});
$('siceView')?.addEventListener('click', async event => {
  if (event.target.closest('[data-card-edit]')) { cardUi = { editing: true, draft: { ...xieyiState.card } }; renderAbout(); $('siceAbout').querySelector('.nc [name="name"]')?.focus(); return; }
  if (event.target.closest('[data-card-cancel]')) { cardUi = undefined; renderAbout(); $('siceAbout').querySelector('.nc-edit')?.focus(); return; }
  if (event.target.closest('[data-card-pick]')) { $('siceAbout').querySelector('[data-card-file]')?.click(); return; }
  if (event.target.closest('[data-card-noface]')) { cardUi = { editing: true, redraw: true, draft: { ...cardDraft(), avatar: '' } }; renderAbout(); return; }
  const copyBtn = event.target.closest('[data-reach-copy]');
  if (copyBtn) {
    try { await navigator.clipboard.writeText(copyBtn.dataset.reachCopy); tell('订阅地址已复制。它是你的私人地址，别发到群里。'); }
    catch { tell('浏览器没有给剪贴板权限，请长按地址手动复制。', 'error'); }
    return;
  }
  if (event.target.closest('[data-reach-rotate]')) {
    if (!window.confirm('换一个订阅地址后，已经订阅的旧地址会立即失效，需要在手机日历里重新订阅。继续吗？')) return;
    await saveReach({ rotate_feed: true }, 'rotate', '已换成新的订阅地址，旧地址已失效。');
    return;
  }
  if (event.target.closest('[data-reach-clear]')) {
    await saveReach({ webhook_url: '' }, 'save', '已停用手机推送。');
    return;
  }
  if (event.target.closest('[data-reach-reload]')) { loadReach(); return; }
  if (event.target.closest('[data-reach-ics-once]')) { $('exportIcsBtn')?.click(); return; }
  if (event.target.closest('[data-reach-test]')) {
    siceState.reachBusy = 'test';
    siceState.reachTest = null;
    renderSicePage();
    try {
      siceState.reachTest = await request('/api/v3/reach/test', { channel: 'webhook' }, apiBase, 20000);
    } catch (err) {
      siceState.reachTest = { ok: false, error: err.message };
    } finally {
      siceState.reachBusy = '';
      renderSicePage();
    }
    return;
  }
  if (event.target.closest('[data-reach-webpush-test]')) {
    siceState.reachBusy = 'test';
    siceState.reachTest = null;
    renderSicePage();
    try {
      siceState.reachTest = await request('/api/v3/reach/test', { channel: 'web_push' }, apiBase, 20000);
    } catch (err) {
      siceState.reachTest = { ok: false, kind: 'web_push', error: err.message };
    } finally {
      siceState.reachBusy = '';
      renderSicePage();
    }
    return;
  }
  if (event.target.closest('[data-reach-webpush-enable]')) {
    const pubKey = siceState.reach?.web_push?.public_key;
    if (!pubKey) { tell('云端还没返回推送公钥，请先点重新获取。', 'error'); return; }
    siceState.reachBusy = 'webpush';
    siceState.reachTest = null;
    renderSicePage();
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') throw new Error('浏览器通知权限没有放行，请在手机设置或浏览器里允许「司序」发送通知。');
      const reg = swRegistration || await navigator.serviceWorker.register('./sw.js');
      swRegistration = reg;
      await navigator.serviceWorker.ready;
      const existing = await reg.pushManager.getSubscription();
      const sub = existing || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(pubKey) });
      const json = sub.toJSON();
      siceState.reach = await request('/api/v3/reach/web-push/subscribe', { endpoint: json.endpoint, keys: json.keys, label: deviceLabel() }, apiBase, 15000);
      await refreshWebPushEnv();
      tell('已开启本机锁屏推送，可点「试发锁屏推送」体验效果。');
    } catch (err) {
      tell(`开启锁屏推送失败：${err.message || err}`, 'error');
    } finally {
      siceState.reachBusy = '';
      renderSicePage();
    }
    return;
  }
  if (event.target.closest('[data-reach-webpush-disable]')) {
    siceState.reachBusy = 'webpush';
    siceState.reachTest = null;
    renderSicePage();
    try {
      const reg = swRegistration || await navigator.serviceWorker.getRegistration('./sw.js');
      const sub = await reg?.pushManager?.getSubscription?.();
      const endpoint = sub?.endpoint || siceState.webPush.endpoint;
      if (sub) await sub.unsubscribe().catch(() => {});
      if (endpoint) {
        siceState.reach = await request('/api/v3/reach/web-push/unsubscribe', { endpoint }, apiBase, 15000);
      }
      await refreshWebPushEnv();
      tell('已关闭本机锁屏推送。');
    } catch (err) {
      tell(`关闭锁屏推送失败：${err.message || err}`, 'error');
    } finally {
      siceState.reachBusy = '';
      renderSicePage();
    }
    return;
  }
  if (event.target.closest('[data-sice-open-auth]')) {
    showEnter();
    return;
  }
  const factDelBtn = event.target.closest('[data-sice-fact-del]');
  if (factDelBtn) {
    const id = factDelBtn.dataset.siceFactDel;
    userProfile = normalizeProfile({
      ...userProfile,
      memory_facts: (userProfile.memory_facts || []).filter(f => f.id !== id),
    });
    writeProfile(storage, userProfile);
    renderSicePage();
    if (authSession?.token) {
      request('/api/v3/agent/profile', { profile: userProfile }, apiBase, 12000).catch(() => {});
    }
    return;
  }
  if (event.target.closest('[data-sice-run-now]')) {
    if (authSession?.token) {
      siceState.loading = 'run-now';
      renderSicePage();
      try {
        const res = await request('/api/v3/agent/run-now', { job: 'all' }, apiBase, 25000);
        await refreshCloudAgentState();
        tell(`巡检完成：新增机会 ${res.opportunities || 0} 条、截止预警 ${res.alerts || 0} 条。`);
      } catch (err) {
        const localAlerts = scanLocalDeadlinesToInbox();
        writeLocalSice();
        tell(localAlerts ? `云端暂不可达，已本地扫描出 ${localAlerts} 条截止提醒。` : (err.message || '巡检失败。'), localAlerts ? '' : 'error');
      } finally {
        siceState.loading = '';
        renderBadges();
        renderSicePage();
      }
    } else {
      const added = scanLocalDeadlinesToInbox();
      writeLocalSice();
      renderBadges();
      renderSicePage();
      tell(added ? `本地巡检完成：发现 ${added} 条 48 小时内/逾期截止事项。` : '本地巡检完成：近期 48 小时内暂无紧急截止风险。');
    }
    return;
  }
  if (event.target.closest('[data-sice-weekly-report]')) {
    siceState.loading = 'report';
    renderSicePage();
    let rep = null;
    if (authSession?.token || serviceClient.online) {
      try {
        rep = await request('/api/v3/agent/weekly-report', {
          snapshot,
          xieyi: xieyiState,
          calibration: readCalibration(storage),
          save_to_inbox: Boolean(authSession?.token),
          now: planNow(),
        }, apiBase, 20000);
      } catch { rep = null; }
    }
    if (!rep) {
      const fb = computeLocalFeedback({ snapshot, xieyiState, calibration: readCalibration(storage), profile: userProfile, moves: lifePanel?.moves() || [], now: Date.now() });
      rep = localWeeklyReport({ xieyiState, feedback: fb, start: shownWeek(), now: Date.now(), rhythm: currentRhythm() });
      const key = `local-weekly:${rep.title}`;
      if (!siceState.inbox.some(i => i.source_key === key)) {
        siceState.inbox.unshift({
          id: `inb-rep-${Date.now()}`,
          kind: 'weekly_report',
          title: rep.title,
          summary: (rep.highlights || []).slice(0, 2).join(' · '),
          payload: { markdown: rep.markdown },
          status: 'unread',
          source_key: key,
          created_at: localDate(Date.now()),
        });
      }
    } else if (authSession?.token) {
      await refreshCloudAgentState();
    }
    siceState.report = rep;
    siceState.loading = '';
    writeLocalSice();
    renderBadges();
    renderSicePage();
    tell('已生成本周复盘周报。');
    return;
  }
  if (event.target.closest('[data-sice-copy-report]')) {
    const md = siceState.report?.markdown || '';
    if (!md) return;
    try {
      await navigator.clipboard?.writeText(md);
      tell('已复制周报 Markdown 到剪贴板。');
    } catch {
      tell('浏览器未授予剪贴板权限，请手动全选复制。', 'error');
    }
    return;
  }
  const subDelBtn = event.target.closest('[data-sice-sub-del]');
  if (subDelBtn) {
    const subId = subDelBtn.dataset.siceSubDel;
    if (authSession?.token && subId) {
      try {
        await request(`/api/v3/agent/subscriptions/${encodeURIComponent(subId)}`, undefined, apiBase, 12000, {}, 'DELETE');
      } catch (err) {
        tell(err.message || '删除订阅源失败', 'error');
        return;
      }
    }
    siceState.subscriptions = siceState.subscriptions.filter(s => s.id !== subId);
    writeLocalSice();
    renderSicePage();
    tell('已移除通知订阅源。');
    return;
  }
  const acceptBtn = event.target.closest('[data-sice-inbox-accept]');
  if (acceptBtn) {
    const id = acceptBtn.dataset.siceInboxAccept;
    const item = siceState.inbox.find(i => i.id === id);
    if (!item) return;
    if (authSession?.token) {
      request(`/api/v3/agent/inbox/${encodeURIComponent(id)}/resolve`, { action: 'accept' }, apiBase, 12000).catch(() => {});
    }
    item.status = 'accepted';
    const today = localDate(Date.now());
    const nextSnap = addPersonalTask(snapshot, { title: item.title, day: today, slot: 'bu', estimate_minutes: 45 });
    const created = nextSnap.tasks[nextSnap.tasks.length - 1];
    commit(nextSnap);
    if (created?.id) commitXieyi(setTaskSlot(xieyiState, created.id, 'bu'));
    writeLocalSice();
    renderBadges();
    renderSicePage();
    tell(`已将「${item.title}」记进当日事。`);
    return;
  }
  const dismissBtn = event.target.closest('[data-sice-inbox-dismiss]');
  if (dismissBtn) {
    const id = dismissBtn.dataset.siceInboxDismiss;
    const item = siceState.inbox.find(i => i.id === id);
    if (!item) return;
    if (authSession?.token) {
      request(`/api/v3/agent/inbox/${encodeURIComponent(id)}/resolve`, { action: 'dismiss' }, apiBase, 12000).catch(() => {});
    }
    item.status = 'dismissed';
    writeLocalSice();
    renderBadges();
    renderSicePage();
    return;
  }
  const quietBtn = event.target.closest('[data-gov-quiet]');
  if (quietBtn) {
    const mode = quietBtn.dataset.govQuiet;
    const gov = normalizeGovernance(userProfile.governance);
    gov.quiet_mode = mode;
    userProfile = normalizeProfile({ ...userProfile, governance: gov });
    writeProfile(storage, userProfile);
    renderSicePage();
    if (authSession?.token) {
      request('/api/v3/agent/governance/feedback', { action: 'set_quiet_mode', mode }, apiBase, 12000)
        .then(ov => {
          if (ov?.governance) {
            userProfile = normalizeProfile({ ...userProfile, governance: ov.governance });
            writeProfile(storage, userProfile);
            siceState.governanceGate = ov.gate || siceState.governanceGate;
            renderSicePage();
          }
        })
        .catch(() => {});
    }
    tell(`已切换为「${mode === 'strict' ? '严格静默' : mode === 'open' ? '及时触达' : '平衡'}」门控档位。`);
    return;
  }
  const rescueBtn = event.target.closest('[data-gov-rescue]');
  if (rescueBtn) {
    const auditId = rescueBtn.dataset.govRescue;
    const gov = normalizeGovernance(userProfile.governance);
    const hit = gov.filtered_audit.find(a => a.id === auditId);
    gov.filtered_audit = gov.filtered_audit.filter(a => a.id !== auditId);
    userProfile = normalizeProfile({ ...userProfile, governance: gov });
    writeProfile(storage, userProfile);
    if (hit && !authSession?.token) {
      siceState.inbox.unshift({
        id: `inb-res-${Date.now()}`,
        kind: 'opportunity',
        title: hit.title,
        summary: `手动放行 · 来自「${hit.source_name || '订阅源'}」`,
        payload: { url: hit.url, source_name: hit.source_name, matched: [], reasons: ['由你在静默过滤审计中手动放行'], suggested_task: { title: hit.title, deadline_at: null, estimate_minutes: 60, location: hit.url } },
        status: 'unread',
        created_at: localDate(Date.now()),
      });
      writeLocalSice();
    }
    renderBadges();
    renderSicePage();
    if (authSession?.token) {
      request('/api/v3/agent/governance/feedback', { action: 'rescue', audit_id: auditId }, apiBase, 15000)
        .then(() => refreshCloudAgentState())
        .catch(() => {});
    }
    tell('已将该条消息放行到「研墨 · 待收」。');
    return;
  }
  const unmuteBtn = event.target.closest('[data-gov-unmute]');
  if (unmuteBtn) {
    const kw = unmuteBtn.dataset.govUnmute;
    const gov = normalizeGovernance(userProfile.governance);
    gov.muted_keywords = gov.muted_keywords.filter(k => k.toLowerCase() !== String(kw).toLowerCase());
    userProfile = normalizeProfile({ ...userProfile, governance: gov });
    writeProfile(storage, userProfile);
    renderSicePage();
    if (authSession?.token) {
      request('/api/v3/agent/governance/feedback', { action: 'unmute', keyword: kw }, apiBase, 12000).catch(() => {});
    }
    tell(`已恢复接收包含「${kw}」的通知。`);
    return;
  }
  const trustBtn = event.target.closest('[data-gov-trust-level]');
  if (trustBtn) {
    const [cat, lvlStr] = String(trustBtn.dataset.govTrustLevel || '').split(':');
    const level = Number(lvlStr) === 2 ? 2 : 1;
    userProfile = normalizeProfile({
      ...userProfile,
      governance: setTrustLevelLocal(userProfile.governance, cat, level),
    });
    writeProfile(storage, userProfile);
    renderSicePage();
    if (authSession?.token) {
      request('/api/v3/agent/governance/trust', { action: 'set_level', category: cat, level }, apiBase, 12000)
        .then(res => { if (res?.governance) { userProfile = normalizeProfile({ ...userProfile, governance: res.governance }); writeProfile(storage, userProfile); renderSicePage(); } })
        .catch(err => tell(err.message || '信任等级更新失败', 'error'));
    }
    tell(level === 2 ? '已解锁 L2 熟手信任档位，仍保留一键撤回与红线锁。' : '已降回 L1 见习确认档位。');
    return;
  }
  const threadBtn = event.target.closest('[data-gov-thread-act]');
  if (threadBtn) {
    const act = threadBtn.dataset.govThreadAct;
    const refId = threadBtn.dataset.govRef;
    const tomorrow = localDate(Date.now() + DAY);
    siceState.droppedThreads = null;
    const task = (snapshot.tasks || []).find(t => t.id === refId);
    if (act === 'defer_tomorrow') {
      if (task) {
        commit(setPersonalDay(snapshot, refId, tomorrow, xieyiState.slots?.[refId] || null));
        renderSicePage();
      } else {
        commitXieyi({
          ...xieyiState,
          notes: (xieyiState.notes || []).map(n => (n.id === refId ? { ...n, date: tomorrow } : n)),
        });
      }
      tell('已顺延到明天。');
      return;
    }
    if (act === 'complete_note') {
      if (task) {
        commit(updateTask(snapshot, refId, { status: 'completed' }));
        renderSicePage();
      } else {
        commitXieyi(toggleNote(xieyiState, refId));
      }
      tell('当日事已标记完成。');
      return;
    }
    if (act === 'drop_note') {
      if (task) {
        commit(removeItem(snapshot, 'tasks', refId));
        renderSicePage();
      } else {
        commitXieyi(removeNote(xieyiState, refId));
      }
      tell('已放下这条当日事。');
      return;
    }
    if (act === 'schedule_wish') {
      const wish = (xieyiState.wishes || []).find(w => w.id === refId);
      if (!wish) return;
      let nextSnap = addPersonalTask(snapshot, { title: wish.title, day: tomorrow, slot: 'bu', estimate_minutes: 60 });
      const created = nextSnap.tasks[nextSnap.tasks.length - 1];
      let nextXieyi = created?.id ? setTaskSlot(xieyiState, created.id, 'bu') : xieyiState;
      nextXieyi = updateWish(nextXieyi, refId, { status: 'started', linkId: created?.id || null });
      commit(nextSnap);
      commitXieyi(nextXieyi);
      tell(`已将「${wish.title}」记进明天下午。`);
      return;
    }
    if (act === 'done_wish') {
      commitXieyi(updateWish(xieyiState, refId, { status: 'done' }));
      tell('已了却这条锦囊心愿。');
      return;
    }
    if (act === 'open_item') {
      const card = $(`item-${refId}`);
      if (card) showOnPage(card);
      else window.SixuRouter?.go('items');
      return;
    }
    if (act === 'catch_in') {
      const item = resolveCaught(refId, 'accept');
      if (item && $('noticeText')) {
        $('noticeText').value = catchText(item);
        $('noticeText').dispatchEvent(new ($('noticeText').ownerDocument.defaultView?.Event || Event)('input', { bubbles: true }));
      }
      inkPanel.open();
      tell('已收到研墨输入区，核对后点「导入」即可排期。');
      return;
    }
    if (act === 'dismiss_catch') {
      resolveCaught(refId, 'dismiss');
      tell('已忽略这条待收机会。');
    }
  }
  if (event.target.closest('[data-sice-rhythm-clear]')) {
    const nextFocus = { ...setCommonWindows(focusSettings, { weekday: null, weekend: null, low: null }), states: [] };
    userProfile = normalizeProfile({ ...userProfile, preferred_focus_slots: [], rhythm_customized: false, constraints: '' });
    writeProfile(storage, userProfile);
    // 只清节律记忆；起居的作息范围决定留白，留着（.145：从前一并清掉，日历整周变成「留白未设定」）
    saveFocus(nextFocus);
    renderDayGrid();
    renderFocusPage();
    renderSicePage();
    if (authSession?.token) {
      request('/api/v3/agent/profile', { profile: userProfile }, apiBase, 12000).catch(() => {});
      syncWorkspaceToCloud({ silent: true }).catch(() => {});
    }
    tell('已清空专注、易倦与底线；起居没动，留白照旧。');
  }
});

$('siceView')?.addEventListener('submit', async event => {
  const readForm = form => new (form.ownerDocument.defaultView?.FormData || FormData)(form);

  const rhythmForm = event.target.closest('[data-sice-rhythm-form]');
  if (rhythmForm) {
    event.preventDefault();
    const data = readForm(rhythmForm);
    const span = (on, s, e) => (on ? { start: String(s || ''), end: String(e || '') } : null);
    try {
      const nextFocus = setCommonWindows(focusSettings, {
        weekday: span(Boolean(data.get('wd_on')), data.get('wd_start'), data.get('wd_end')),
        weekend: span(Boolean(data.get('we_on')), data.get('we_start'), data.get('we_end')),
        low: span(Boolean(data.get('low_on')), data.get('low_start'), data.get('low_end')),
      });
      // 起居就是起居里的作息范围。没动过的那一行不写回去，免得把各天不同的细设抹平
      const wasOn = name => rhythmForm.elements[name].defaultChecked; const same = name => rhythmForm.elements[name].value === rhythmForm.elements[name].defaultValue;
      const homes = [['hw', [0, 1, 2, 3, 4]], ['hh', [5, 6]]].filter(([key]) => rhythmForm.elements[`${key}_on`].checked !== wasOn(`${key}_on`) || (rhythmForm.elements[`${key}_on`].checked && !(same(`${key}_start`) && same(`${key}_end`))));
      let windows = snapshot.daily_window ? [...snapshot.daily_window] : Array(7).fill(null);
      for (const [key, days] of homes) for (const day of days) windows[day] = span(rhythmForm.elements[`${key}_on`].checked, data.get(`${key}_start`), data.get(`${key}_end`));
      if (windows.every(window => window === null)) windows = null;
      const nextSnapshot = homes.length ? setDailyWindow(snapshot, windows) : null;
      const slots = data.getAll('preferred_focus_slots').map(s => String(s)).filter(Boolean);
      const constraints = String(data.get('constraints') || '').trim();
      userProfile = normalizeProfile({
        ...userProfile,
        preferred_focus_slots: slots,
        rhythm_customized: slots.length > 0,
        constraints,
      });
      writeProfile(storage, userProfile);
      saveFocus(nextFocus);
      if (nextSnapshot) commit(nextSnapshot);
      renderInkRhythmBar();
      const edit = rhythmForm.closest('details'); if (edit) edit.open = false;
      renderSicePage();
      if (authSession?.token) {
        request('/api/v3/agent/profile', { profile: userProfile }, apiBase, 12000).catch(() => {});
        syncWorkspaceToCloud({ silent: true }).catch(() => {});
      }
      const keptAny = Boolean(nextFocus.windows.length || (nextFocus.lowWindows || []).length || slots.length || constraints || snapshot.daily_window);
      tell(keptAny ? '已记住你的作息与节律，研墨、日历、观澜与知己已同步更新。' : '已清空作息节律记忆，不设也不影响排期与日历。');
    } catch (err) {
      tell(err.message || '作息时间范围填写有误，结束需晚于开始。', 'warning');
    }
    return;
  }

  const profileForm = event.target.closest('[data-sice-profile-form]');
  if (profileForm) {
    event.preventDefault();
    const data = readForm(profileForm);
    const splitTags = raw => String(raw || '').split(/[,，]/).map(s => s.trim()).filter(Boolean);
    userProfile = normalizeProfile({
      ...userProfile,
      major: String(data.get('major') || '').trim(),
      grade: String(data.get('grade') || '').trim(),
      stage: String(data.get('stage') || '').trim(),
      primary_goals: splitTags(data.get('primary_goals')),
      interests: splitTags(data.get('interests')),
    });
    writeProfile(storage, userProfile);
    if (authSession?.token) {
      request('/api/v3/agent/profile', { profile: userProfile }, apiBase, 12000)
        .then(res => { if (res?.feedback) { siceState.feedback = res.feedback; renderSicePage(); } })
        .catch(() => {});
    }
    const edit = profileForm.closest('details'); if (edit) edit.open = false;
    renderSicePage();
    tell('已保存个人画像与长期记忆，后续对话与推演会自动参照。');
    return;
  }

  const factForm = event.target.closest('[data-sice-fact-form]');
  if (factForm) {
    event.preventDefault();
    const data = readForm(factForm);
    const text = String(data.get('text') || '').trim();
    if (!text) return;
    userProfile = normalizeProfile({
      ...userProfile,
      memory_facts: [...(userProfile.memory_facts || []), { id: `mf-${Date.now()}`, text: text.slice(0, 140), source: 'manual' }],
    });
    writeProfile(storage, userProfile);
    factForm.reset();
    if (authSession?.token) {
      request('/api/v3/agent/profile', { profile: userProfile }, apiBase, 12000).catch(() => {});
    }
    renderSicePage();
    tell('已记住这条长期偏好。');
    return;
  }

  const pushForm = event.target.closest('[data-reach-push-form]');
  if (pushForm) {
    event.preventDefault();
    const url = String(readForm(pushForm).get('webhook_url') || '').trim();
    if (!url) { tell('先贴上推送地址。', 'warning'); return; }
    await saveReach({ webhook_url: url }, 'save', '推送地址已保存，点「试发一条」看看手机有没有收到。');
    return;
  }

  const subForm = event.target.closest('[data-sice-sub-form]');
  if (subForm) {
    event.preventDefault();
    if (!authSession?.token) {
      tell('请先登录云端账号后再添加定时订阅源。', 'error');
      return;
    }
    const data = readForm(subForm);
    const name = String(data.get('name') || '').trim();
    const url = String(data.get('url') || '').trim();
    const kind = String(data.get('kind') || 'rss');
    const keywords = String(data.get('keywords') || '').split(/[,，]/).map(s => s.trim()).filter(Boolean);
    try {
      const created = await request('/api/v3/agent/subscriptions', { name, url, kind, keywords }, apiBase, 15000);
      siceState.subscriptions.unshift(created);
      writeLocalSice();
      subForm.reset();
      renderSicePage();
      tell(`已订阅「${created.name}」，后台将定时筛选匹配机会。`);
    } catch (err) {
      tell(err.message || '订阅添加失败', 'error');
    }
  }
});

document.addEventListener('sixu:route', event => {
  if (event.detail === 'agent') {
    renderSicePage();
    if (authSession) refreshCloudAgentState();
  }
});
if (document.documentElement.dataset.current === 'agent') renderSicePage();
if (authSession) refreshCloudAgentState();
// ---- 今日与六司（v4）------------------------------------------------------------------------
setDayMarks(day => daysOn(xieyiState.days || [], day));
createDaysPanel({ xieyi: () => xieyiState, commitXieyi, tell, exams: () => examsAhead(snapshot, Date.now()), list: () => dayList({ days: xieyiState.days, card: xieyiState.card, people: lifePanel?.people?.() || [] }) });
lifePanel = createLifePanel({
  storage, tell,
  session: () => authSession,
  request: (path, body) => request(path, body, apiBase, 60000),
  async calendar(from, to) {
    await ensureHealth(apiBase);
    const now = currentMinuteISO();
    const current = { ...snapshot, reference_time: new Date(Math.max(Date.parse(snapshot.reference_time), Date.parse(now))).toISOString() };
    return request('/api/v3/calendar', { snapshot: current, range: { from: localDate(from), to: localDate(to - DAY) }, now }, apiBase);
  },
  snapshot: () => snapshot, commitSnapshot: next => commit(next),
  xieyi: () => xieyiState, commitXieyi,
  wakeClock() { const start = snapshot.daily_window?.[(new Date(Date.now() + OFFSET).getUTCDay() + 6) % 7]?.start; return start ? Number(start.slice(0, 2)) + Number(start.slice(3)) / 60 - 0.5 : null; },
  useDefaultWindow() { commit(setDailyWindow(snapshot, DEFAULT_WINDOW)); tell('先按这个作息算空闲，随时可以在起居里改。'); },
  openDay: day => { showWeek(weekStart(Date.parse(`${day}T00:00:00+08:00`))); },
  openFocus: () => window.SixuRouter?.go('study'),
  lifeChanged: showMoves,
  openInk, say: sayFromToday,
});
showMoves(); // 观澜和四时在它接好之前就画过一遍
// 今日的落笔框要先画出来，抽屉才认得出那个入口。
inkPanel = createInkPanel({ onRail: setRail });
createYanmo();
$('inkHello')?.addEventListener('click', event => { const chip = event.target.closest('[data-say]'); if (chip && !$('parseNotice').disabled) { $('noticeText').value = chip.dataset.say; $('noticeForm').requestSubmit(); } });
answerCaller();
