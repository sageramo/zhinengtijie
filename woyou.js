/**
 * 锦囊（v4.4 重理）：还没定哪天的一切，只分三处，一条只在一处：
 *   要办 —— 迟早得做，只差定个日子（没定日子的作业、复习、跑腿）；定了日子就进日历，从这里消失。
 *   想做 —— 不急，先挂着（想打的比赛、想学的课、想去的地方、想做的项目），挂在画里的绳上；想清楚了就定日子或立志。
 *   记着 —— 不用做，别忘就好（灵感、摘录、报错、易错点）；安排相关的事时会推到手边（relatedWishes），也能写成一篇笔记。
 * 从前按作业、课程、比赛、项目、去处、灵感、其他分七类，类别是内容，分不出下一步该做什么；现在按「接下来怎么办」分。
 * 纯函数与 HTML 片段，不碰 DOM 与存储；条目存在 xieyi 状态的 wishes 里，随云端同步。
 */
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const newId = () => `wy-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export const WISH_BINS = [
  { key: 'todo', name: '要办', hint: '迟早得做，只差定个日子' },
  { key: 'want', name: '想做', hint: '不急，先挂着' },
  { key: 'note', name: '记着', hint: '不用做，别忘就好' },
];
const BIN_OF = Object.fromEntries(WISH_BINS.map(bin => [bin.key, bin]));
const STATUS = new Set(['open', 'scheduled', 'started', 'goaled', 'done']);

const NOTE = /灵感|想法|点子|idea|笔记|摘录|摘抄|书摘|金句|易错|错题|报错|bug|踩坑|启发|心得|思路|备忘：/i;
const WISHING = /^(?:有空|以后|哪天|将来|什么时候|毕业前?|寒假|暑假|周末)?(?:我|也|还|就|很|好|特别|一直)*(?:想|希望|打算|计划着)/; // 「思想道德期末复习」不是想做
const BIG = /比赛|竞赛|大赛|挑战赛|杯赛|[^酒水茶]杯|hackathon|黑客松|建模|ACM|ICPC|蓝桥|kaggle|慕课|MOOC|网课|公开课|教程|学一下|入门|训练营|项目|做个|做一个|写个|写一个|开发|大创|开源|demo|app|小程序|网站|插件|机器人|旅行|旅游|打卡|看展|爬山|海边|博物馆|演唱会|音乐节|景点|古镇|夜市|露营/i;
const DUE = /作业|习题|练习册|报告|论文(?:初稿|终稿)?$|ddl|没交|要交|待交|补交|提交|复习|预习|期末|期中|考试|背|报名|缴|盖章|材料|答辩|汇报|PPT/i;
/** 一句话归到哪一处：先认要记着的，再认「想……」，再认有交代的，最后看是不是一件大事；都不是就当要办。 */
export function inferWishKind(text) {
  const raw = String(text || '').trim();
  if (NOTE.test(raw)) return 'note';
  if (WISHING.test(raw)) return 'want';
  if (DUE.test(raw)) return 'todo';
  return BIG.test(raw) ? 'want' : 'todo';
}
/** 旧的七类换算成三处。作业一定是要办；课程里有「想学的课」也有「期末复习」，看它写的是什么。 */
function binOf(kind, title) {
  if (BIN_OF[kind]) return kind;
  if (kind === 'homework') return 'todo';
  if (['course', 'contest', 'project', 'place'].includes(kind)) return DUE.test(title) && !WISHING.test(title) ? 'todo' : 'want';
  return inferWishKind(title);
}

export function normalizeWishes(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(w => w && typeof w.title === 'string' && w.title.trim())
    .slice(-300)
    .map(w => ({
      id: String(w.id || newId()),
      kind: binOf(w.kind, w.title),
      title: w.title.trim().slice(0, 120),
      detail: typeof w.detail === 'string' ? w.detail.trim().slice(0, 1200) : '',
      status: STATUS.has(w.status) ? w.status : 'open',
      linkId: w.linkId ? String(w.linkId) : null,
      createdAt: Number.isFinite(Number(w.createdAt)) ? Number(w.createdAt) : Date.now(),
    }));
}

export function addWish(state, { title, kind = '', detail = '', now = Date.now() } = {}) {
  const clean = String(title || '').trim();
  if (!clean) throw new Error('先写一句。');
  const wish = { id: newId(), kind: BIN_OF[kind] ? kind : inferWishKind(clean), title: clean.slice(0, 120), detail: String(detail || '').trim().slice(0, 1200), status: 'open', linkId: null, createdAt: now };
  const wishOrder = Array.isArray(state.wishOrder) ? [wish.id, ...state.wishOrder.filter(id => id !== wish.id)] : [wish.id];
  return { ...state, wishes: [...(state.wishes || []), wish], wishOrder };
}
export function updateWish(state, id, patch) {
  return { ...state, wishes: (state.wishes || []).map(w => (w.id === id ? { ...w, ...patch } : w)) };
}
export function removeWish(state, id) {
  return {
    ...state,
    wishes: (state.wishes || []).filter(w => w.id !== id),
    wishOrder: Array.isArray(state.wishOrder) ? state.wishOrder.filter(x => x !== id) : [],
  };
}

/** 按 wishOrder 排布锦囊条目；未记录进 wishOrder 的新条目自然落在前头。 */
export function orderWoyouItems(items, wishOrder = []) {
  const order = Array.isArray(wishOrder) ? wishOrder : [];
  if (!order.length) return items;
  const rank = new Map(order.map((id, i) => [id, i]));
  return [...items].sort((a, b) => {
    const ra = rank.has(a.id) ? rank.get(a.id) : -1;
    const rb = rank.has(b.id) ? rank.get(b.id) : -1;
    if (ra === -1 && rb === -1) return 0;
    if (ra === -1) return -1;
    if (rb === -1) return 1;
    return ra - rb;
  });
}

/** 将某一张卡（fromId）拖到另一张卡（toId）的位置，写入 wishOrder 并同步 wishes 顺序。 */
export function reorderWishes(state, fromId, toId, { allIds = null } = {}) {
  if (!fromId || !toId || fromId === toId) return state;
  const wishes = normalizeWishes(state?.wishes);
  const live = orderWoyouItems(wishes.filter(w => w.status !== 'done').slice().reverse(), state?.wishOrder);
  const baseIds = Array.isArray(allIds) && allIds.length
    ? [...new Set([...allIds, ...live.map(w => w.id)])]
    : live.map(w => w.id);
  const fromIdx = baseIds.indexOf(fromId);
  const toIdx = baseIds.indexOf(toId);
  if (fromIdx < 0 || toIdx < 0) return state;
  const nextIds = [...baseIds];
  const [moved] = nextIds.splice(fromIdx, 1);
  nextIds.splice(toIdx, 0, moved);
  const liveById = new Map(wishes.filter(w => w.status !== 'done').map(w => [w.id, w]));
  const doneList = wishes.filter(w => w.status === 'done');
  const orderedLive = [];
  for (const id of nextIds) {
    if (liveById.has(id)) {
      orderedLive.push(liveById.get(id));
      liveById.delete(id);
    }
  }
  for (const rest of liveById.values()) orderedLive.push(rest);
  return {
    ...state,
    wishes: [...doneList, ...orderedLive.reverse()],
    wishOrder: nextIds,
  };
}

// ---- 关联：用二字片段的重合度判断两段文字是不是在说同一件事（中文没有空格分词，二字片段最稳） -------------------
const STOP = /[\s，。、；：！？,.!?()（）「」【】《》“”"'·\-—_/]+/g;
const FILLER = new Set(['一个', '一下', '这个', '那个', '想要', '可以', '我们', '自己', '什么', '时候', '之前', '以后', '还有', '一些', '完成', '准备']);
function grams(text) {
  const s = String(text || '').toLowerCase().replace(STOP, '');
  const out = new Set();
  for (let i = 0; i < s.length - 1; i += 1) {
    const g = s.slice(i, i + 2);
    if (!FILLER.has(g)) out.add(g);
  }
  return out;
}
export function relatedness(a, b) {
  const ga = grams(a);
  const gb = grams(b);
  if (!ga.size || !gb.size) return 0;
  let shared = 0;
  for (const g of ga) if (gb.has(g)) shared += 1;
  return shared;
}

/** 和一句话（任务标题、目标、刚导入的通知）相关的卧游条目，最相关的在前；记着的优先推到手边。 */
export function relatedWishes(text, wishes, { limit = 3, excludeId = null, min = 2 } = {}) {
  return (wishes || [])
    .filter(w => w.id !== excludeId && w.status !== 'done')
    .map(w => ({ wish: w, score: relatedness(text, `${w.title} ${w.detail}`) + (w.kind === 'note' ? 0.5 : 0) }))
    .filter(entry => entry.score >= min)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(entry => entry.wish);
}

const STATUS_TEXT = { scheduled: '已记进日历，有截止。', started: '已定在日历上的某一天。', goaled: '已立成志向，在青云里。', done: '已经办完了。' };
const STATUS_SHORT = { scheduled: '已有截止', started: '已定日子', goaled: '已立志', done: '办完了' };
const SLOTS = [['chen', '晨 · 上午'], ['wu', '午 · 中午'], ['bu', '晡 · 下午'], ['mu', '暮 · 晚间']];

function actionForm(wish, open, todayYmd, target = 'wish') {
  const t = target === 'task' ? ' data-wy-target="task"' : '';
  if (open === 'deadline') {
    const due = `${todayYmd}T23:59`;
    return `<form class="wy-act-form" data-wy-form="deadline" data-wy-id="${escapeHTML(wish.id)}"${t}>
      <label>截止<input name="deadline" type="datetime-local" value="${due}" required></label>
      <label>预计用时<select name="estimate"><option value="">先不填</option><option value="30">30 分钟</option><option value="60">1 小时</option><option value="120">2 小时</option><option value="180">3 小时</option><option value="300">5 小时</option></select></label>
      <button type="submit" class="primary-button">记下截止</button><button type="button" class="text-button" data-wy-close>算了</button>
    </form>`;
  }
  if (open === 'start') {
    return `<form class="wy-act-form" data-wy-form="start" data-wy-id="${escapeHTML(wish.id)}"${t}>
      <label>哪天<input name="day" type="date" value="${todayYmd}" min="${todayYmd}" required></label>
      <label>时段<select name="slot">${SLOTS.map(([k, n]) => `<option value="${k}"${k === 'bu' ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      <button type="submit" class="primary-button">定在这天</button><button type="button" class="text-button" data-wy-close>算了</button>
    </form>`;
  }
  if (open === 'goal') {
    const horizon = BIG.test(wish.title) || /学|课/.test(wish.title) ? 'term' : 'month';
    return `<form class="wy-act-form" data-wy-form="goal" data-wy-id="${escapeHTML(wish.id)}">
      <label>立成<select name="horizon"><option value="week">本周的</option><option value="month"${horizon === 'month' ? ' selected' : ''}>本月的</option><option value="term"${horizon === 'term' ? ' selected' : ''}>本学期的</option></select></label>
      <button type="submit" class="primary-button">立成志向</button><button type="button" class="text-button" data-wy-close>算了</button>
    </form>`;
  }
  return '';
}

/** 今天、明天、选日子：一下就能定下来，不用先点开。 */
const putMarkup = id => `<span class="wy-put"><button type="button" data-wy-put="${id}" data-wy-days="0">今天</button><button type="button" data-wy-put="${id}" data-wy-days="1">明天</button><button type="button" data-wy-open="${id}:start">选日子</button></span>`;
const drag = id => `draggable="true" data-wy-drag-id="${id}" aria-roledescription="可拖动排序"`;
/** 要办：一行一件，左边一方空印，办完盖上。清单里没定日子的待办和随手记的混排，用起来是一回事。 */
function todoRow(item, isTask) {
  const id = escapeHTML(item.id);
  return `<li class="wy-row" ${isTask ? 'data-wy-task-card' : 'data-wy-card'}="${id}" ${drag(id)}>
    <button type="button" class="wy-tick" ${isTask ? 'data-wy-task-done' : 'data-wy-done'}="${id}" aria-label="办完了：${escapeHTML(item.title)}"><i></i></button>
    <button type="button" class="wy-row-main" data-wy-pick="${id}"><strong>${escapeHTML(item.title)}</strong>${item.detail ? `<small>${escapeHTML(item.detail.replace(/\s+/g, ' ').slice(0, 60))}</small>` : ''}</button>${putMarkup(id)}</li>`;
}
/** 记着：一张花笺一条，纸色由它自己定，每次打开都一样。 */
function noteCard(wish) {
  const id = escapeHTML(wish.id);
  return `<li class="wy-note is-paper-${hashOf(wish.id) % 3}" data-wy-card="${id}" ${drag(id)}><button type="button" data-wy-pick="${id}"><strong>${escapeHTML(wish.title)}</strong>${wish.detail ? `<span>${escapeHTML(wish.detail)}</span>` : ''}</button></li>`;
}
const settledRow = wish => `<li data-wy-card="${escapeHTML(wish.id)}"><button type="button" data-wy-pick="${escapeHTML(wish.id)}"><strong>${escapeHTML(wish.title)}</strong><small>${STATUS_SHORT[wish.status] || ''}</small></button></li>`;

/** 点开一条：改字、换一处、给它一个去处（选一个，下面才出表单）、办完、删掉。 */
function pickModal(item, { isTask, what, todayYmd }) {
  const id = escapeHTML(item.id);
  const settled = !isTask && item.status !== 'open';
  const ways = [['start', '定哪天', '记在那天'], ['deadline', '加截止', '到点前做完'], ...(isTask ? [] : [['goal', '立成志向', '在青云起一座峰']])];
  const body = settled
    ? `<p class="wy-modal-status">${STATUS_TEXT[item.status] || ''}</p>`
    : `<div class="wy-ways" role="group" aria-label="去处">${ways.map(([k, n, to]) => `<button type="button" data-wy-open="${id}:${k}" aria-pressed="${what === k}">${n}<small>${to}</small></button>`).join('')}</div>
       ${what ? actionForm(item, what, todayYmd, isTask ? 'task' : 'wish') : ''}`;
  const text = isTask || settled
    ? `<header><strong>${escapeHTML(item.title)}</strong><button type="button" class="xy-del" data-wy-close aria-label="关上">×</button></header>${!isTask && item.detail ? `<p class="wy-modal-note">${escapeHTML(item.detail).replace(/\n/g, '<br>')}</p>` : ''}`
    : `<header><div class="wy-bins" role="group" aria-label="放在哪一处">${WISH_BINS.map(bin => `<button type="button" data-wy-move="${id}:${bin.key}" aria-pressed="${bin.key === item.kind}">${bin.name}</button>`).join('')}</div><button type="button" class="xy-del" data-wy-close aria-label="关上">×</button></header>
      <form class="wy-edit" data-wy-edit="${id}"><input name="title" type="text" maxlength="120" required value="${escapeHTML(item.title)}" aria-label="这一条"><textarea name="detail" rows="${Math.min(9, Math.max(2, item.detail.split('\n').length + Math.floor(item.detail.length / 30)))}" maxlength="1200" placeholder="补几句，可以不写" aria-label="补几句">${escapeHTML(item.detail)}</textarea><button type="submit" class="wy-save">改好了</button></form>`;
  const foot = isTask
    ? `<button type="button" class="text-button" data-wy-task-done="${id}">办完了</button><button type="button" class="text-button is-del" data-wy-task-del="${id}">删掉</button>`
    : `${item.status === 'done' ? `<button type="button" class="text-button" data-wy-reopen="${id}">放回来</button>` : item.kind === 'note' && !settled ? `<button type="button" class="text-button" data-wy-write="${id}">写成一篇笔记</button>` : `<button type="button" class="text-button" data-wy-done="${id}">办完了</button>`}<button type="button" class="text-button is-del" data-wy-del="${id}">删掉</button>`;
  return `<div class="wy-veil" data-wy-close></div>
  <div class="wy-modal" role="dialog" aria-modal="true" aria-label="${escapeHTML(item.title)}">${text}
    ${body}
    <footer>${foot}</footer>
  </div>`;
}

/** 页里的两处：随手记（要办、想做、记着）与笔记（学下来的东西）。 */
export const woyouTabs = on => `<div class="wy-tabs" role="group" aria-label="锦囊里的两处">${[['board', '随手记'], ['notes', '笔记']].map(([key, name]) => `<button type="button" data-wy-view="${key}" aria-pressed="${key === on}">${name}</button>`).join('')}</div>`;

const openOf = (state, kind) => orderWoyouItems(normalizeWishes(state?.wishes).filter(w => w.status === 'open' && w.kind === kind).reverse(), state?.wishOrder);
/** 画下面：一行输入（边写边亮出它会归到哪一处，不对就点一下改），左边要办，右边记着，底下折着已有去处的。 */
export function woyouBoardMarkup({ state, now = Date.now(), open = '', todos = [] } = {}) {
  const wishes = normalizeWishes(state?.wishes); const settled = wishes.filter(w => w.status !== 'open').reverse();
  const todayYmd = new Date(now + 8 * 3600000).toISOString().slice(0, 10); const [openId, what] = String(open || '').split(':');
  const due = orderWoyouItems([...todos.slice().reverse(), ...openOf(state, 'todo')], state?.wishOrder); const tasks = new Set(todos.map(task => task.id)); const notes = openOf(state, 'note');
  const pickedTask = openId ? todos.find(t => t.id === openId) : null; const pickedWish = openId && !pickedTask ? wishes.find(w => w.id === openId) : null;
  const modal = pickedTask || pickedWish ? pickModal(pickedTask || pickedWish, { isTask: Boolean(pickedTask), what: what || '', todayYmd }) : '';
  const section = (bin, count, body) => `<section class="wy-bin is-${bin}" data-wy-bin="${bin}" aria-label="${BIN_OF[bin].name}"><header><h3>${BIN_OF[bin].name}</h3>${count ? `<b>${count}</b>` : ''}<p>${BIN_OF[bin].hint}</p></header>${body}</section>`;
  return `<section class="wy-board" aria-label="锦囊">
    <form class="wy-add" data-wy-add>
      <label class="sr-only" for="wyTitle">随手记一条</label>
      <input id="wyTitle" name="title" type="text" maxlength="120" required autocomplete="off" placeholder="想到什么，先投进来">
      <div class="wy-bins" role="radiogroup" aria-label="归到哪一处">${WISH_BINS.map(bin => `<label><input type="radio" name="kind" value="${bin.key}"><span>${bin.name}</span></label>`).join('')}</div>
      <button type="submit" class="primary-button">记下</button>
      <textarea name="detail" rows="2" maxlength="1200" placeholder="补几句，可以不写" aria-label="补几句"></textarea>
    </form>
    <div class="wy-cols">
      ${section('todo', due.length, due.length ? `<ul class="wy-rows">${due.map(item => todoRow(item, tasks.has(item.id))).join('')}</ul>` : '<p class="wy-empty">没有落下的事。</p>')}
      ${section('note', notes.length, notes.length ? `<ul class="wy-notes">${notes.map(noteCard).join('')}</ul>` : '<p class="wy-empty">灵感、易错点、书里的一句话，都可以放这里。安排相关的事时，它会自己递过来。</p>')}
    </div>
    ${settled.length ? `<details class="wy-done"><summary>已有去处的 ${settled.length} 条</summary><ul>${settled.slice(0, 60).map(settledRow).join('')}</ul></details>` : ''}
    ${modal}
  </section>`;
}

/** 页头的画：临水草堂，檐下牵出一根绳，想做的事一条一纸挂在上面，点开就是那一条。签的长短、微斜由它自己定，每次打开都一样。 */
function hashOf(text) {
  let h = 2166136261;
  for (const ch of String(text)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return h;
}
export function woyouSceneMarkup({ state } = {}) {
  const wants = openOf(state, 'want');
  const slips = wants.map(w => {
    const id = escapeHTML(w.id); const h = hashOf(w.id + w.title); const text = w.title.replace(/\s+/g, '').replace(/^(?:我)?想(?:要)?(?=.{2})/, '');
    return `<li class="wy-slip" data-wy-card="${id}" ${drag(id)} style="--drop:${10 + (h % 26)}px;--tilt:${((h >> 5) % 5) - 2}deg"><button type="button" data-wy-pick="${id}" aria-label="${escapeHTML(w.title)}">${escapeHTML(text.slice(0, 9))}${text.length > 9 ? '…' : ''}</button></li>`;
  }).join('');
  return `<section class="wy-scene" data-wy-bin="want" aria-label="想做">
    <div class="wy-scene-art" aria-hidden="true"></div>
    <header><h3>想做</h3>${wants.length ? `<b>${wants.length}</b>` : ''}<p>${BIN_OF.want.hint}</p></header>
    ${wants.length ? `<ul class="wy-slips">${slips}</ul>` : '<p class="wy-scene-empty">想打的比赛、想学的课、想去的地方<br>一条一纸，挂在这根绳上</p>'}
  </section>`;
}

/** 研墨与诸事里「推到手边」的一小段：和刚安排的事相关的卧游条目。 */
export function relatedTurnMarkup(titles, wishes) {
  const seen = new Set();
  const hits = [];
  for (const title of titles || []) {
    for (const w of relatedWishes(title, wishes, { limit: 2 })) {
      if (!seen.has(w.id)) { seen.add(w.id); hits.push(w); }
    }
  }
  if (!hits.length) return '';
  return `<section class="wy-handy" aria-label="锦囊里相关的笔记"><h4>锦囊里有相关的<small>安排这件事时顺手看看</small></h4><ul>${hits.slice(0, 4).map(w => `<li><strong>${escapeHTML(w.title)}</strong>${w.detail ? `<p>${escapeHTML(w.detail.slice(0, 140))}${w.detail.length > 140 ? '…' : ''}</p>` : ''}</li>`).join('')}</ul><a href="#/notes">去锦囊看</a></section>`;
}
