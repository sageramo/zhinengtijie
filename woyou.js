/**
 * 草堂拾遗（画卷第四卷，.122 起名卧游，.124 改名）：还没定哪天的一切——没写完的作业、想上的课、想打的比赛、想做的项目、
 * 想去的地方、一闪的灵感与笔记，以及别处记下、还没定哪天的待办（点墨 · 待办）。不占时间、也还不算承诺。每一条都可以往三处去：
 *   加截止 → 时序山水（落笔 · 截止之事）；排进手札 → 手札烟水（定哪天的晨午晡暮）；定目标 → 青云之志（点墨 · 目标）。
 * 灵感与笔记是「第二大脑」：自动归类、和清单里的事建立关联，安排相关的事时把它们推到手边（见 relatedWishes）。
 * 纯函数与 HTML 片段，不碰 DOM 与存储；条目存在 xieyi 状态的 wishes 里，随云端同步。
 */
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const newId = () => `wy-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export const WISH_KINDS = [
  { key: 'homework', name: '作业', seal: '业', hint: '没写完的作业、报告' },
  { key: 'course', name: '课程', seal: '课', hint: '想上的课、想学的东西' },
  { key: 'contest', name: '比赛', seal: '赛', hint: '想打的比赛' },
  { key: 'project', name: '项目', seal: '作', hint: '想做的项目' },
  { key: 'place', name: '去处', seal: '游', hint: '想去的地方' },
  { key: 'note', name: '灵感', seal: '思', hint: '灵感、笔记、摘录、报错' },
  { key: 'other', name: '其他', seal: '杂', hint: '还说不清是什么' },
];
const KIND_KEYS = new Set(WISH_KINDS.map(k => k.key));
const KIND_OF = Object.fromEntries(WISH_KINDS.map(k => [k.key, k]));
const STATUS = new Set(['open', 'scheduled', 'started', 'goaled', 'done']);

// 自动归类：先认灵感 / 笔记（「论文灵感」不是作业），再认比赛、作业、课程、项目、去处。
const KIND_RULES = [
  ['note', /灵感|想法|点子|idea|笔记|摘录|摘抄|书摘|金句|易错|错题|报错|bug|踩坑|启发|心得|思路|备忘：/i],
  ['contest', /比赛|竞赛|大赛|挑战赛|杯赛|[^酒水茶]杯|hackathon|黑客松|建模|ACM|ICPC|蓝桥|kaggle/i],
  ['homework', /作业|习题|练习册|实验报告|课程报告|论文(?:初稿|终稿)?$|大作业|ddl|DDL|没交|要交|待交/],
  ['course', /课程?|慕课|MOOC|网课|公开课|教程|想学|学一下|入门|训练营|讲座课/i],
  ['project', /项目|做个|做一个|写个|写一个|开发|大创|开源|demo|app|小程序|网站|插件|机器人/i],
  ['place', /去|旅行|旅游|打卡|看展|爬山|海边|博物馆|演唱会|音乐节|景点|古镇|夜市|露营/],
];
export function inferWishKind(text) {
  const raw = String(text || '');
  return KIND_RULES.find(([, pattern]) => pattern.test(raw))?.[0] || 'other';
}

export function normalizeWishes(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(w => w && typeof w.title === 'string' && w.title.trim())
    .slice(-300)
    .map(w => ({
      id: String(w.id || newId()),
      kind: KIND_KEYS.has(w.kind) ? w.kind : inferWishKind(w.title),
      title: w.title.trim().slice(0, 120),
      detail: typeof w.detail === 'string' ? w.detail.trim().slice(0, 1200) : '',
      status: STATUS.has(w.status) ? w.status : 'open',
      linkId: w.linkId ? String(w.linkId) : null,
      createdAt: Number.isFinite(Number(w.createdAt)) ? Number(w.createdAt) : Date.now(),
    }));
}

export function addWish(state, { title, kind = '', detail = '', now = Date.now() } = {}) {
  const clean = String(title || '').trim();
  if (!clean) throw new Error('先写下想做的事。');
  const wish = { id: newId(), kind: KIND_KEYS.has(kind) ? kind : inferWishKind(`${clean} ${detail}`), title: clean.slice(0, 120), detail: String(detail || '').trim().slice(0, 1200), status: 'open', linkId: null, createdAt: now };
  return { ...state, wishes: [...(state.wishes || []), wish] };
}
export function updateWish(state, id, patch) {
  return { ...state, wishes: (state.wishes || []).map(w => (w.id === id ? { ...w, ...patch } : w)) };
}
export function removeWish(state, id) {
  return { ...state, wishes: (state.wishes || []).filter(w => w.id !== id) };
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

/** 和一句话（任务标题、目标、刚导入的通知）相关的卧游条目，最相关的在前；灵感与笔记优先推到手边。 */
export function relatedWishes(text, wishes, { limit = 3, excludeId = null, min = 2 } = {}) {
  return (wishes || [])
    .filter(w => w.id !== excludeId && w.status !== 'done')
    .map(w => ({ wish: w, score: relatedness(text, `${w.title} ${w.detail}`) + (w.kind === 'note' ? 0.5 : 0) }))
    .filter(entry => entry.score >= min)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(entry => entry.wish);
}

/** 一条卧游条目和清单里哪些事、哪朵云相关（含它自己落成的那一件）。 */
function linksOf(wish, snapshot, goals) {
  const out = [];
  const tasks = (snapshot?.tasks || []).filter(t => t.status !== 'cancelled');
  const own = wish.linkId ? tasks.find(t => t.id === wish.linkId) || (goals || []).find(g => g.id === wish.linkId) : null;
  if (own) out.push({ kind: own.horizon ? 'goal' : 'task', title: own.title, own: true });
  const text = `${wish.title} ${wish.detail}`;
  for (const t of tasks) if (t.id !== wish.linkId && relatedness(text, t.title) >= 2) out.push({ kind: 'task', title: t.title });
  for (const g of goals || []) if (g.id !== wish.linkId && relatedness(text, g.title) >= 2) out.push({ kind: 'goal', title: g.title });
  return out.slice(0, 3);
}

const STATUS_TEXT = { scheduled: '已落进时序山水', started: '已排进手札烟水', goaled: '已立在青云之志', done: '已了却' };
const SLOTS = [['chen', '晨 · 上午'], ['wu', '午 · 中午'], ['bu', '晡 · 下午'], ['mu', '暮 · 晚间']];

function actionForm(wish, open, todayYmd, target = 'wish') {
  const t = target === 'task' ? ' data-wy-target="task"' : '';
  if (open === 'deadline') {
    const due = `${todayYmd}T23:59`;
    return `<form class="wy-act-form" data-wy-form="deadline" data-wy-id="${escapeHTML(wish.id)}"${t}>
      <label>截止<input name="deadline" type="datetime-local" value="${due}" required></label>
      <label>预计用时<select name="estimate"><option value="">先不填</option><option value="30">30 分钟</option><option value="60">1 小时</option><option value="120">2 小时</option><option value="180">3 小时</option><option value="300">5 小时</option></select></label>
      <button type="submit" class="primary-button">落进时序山水</button><button type="button" class="text-button" data-wy-close>算了</button>
    </form>`;
  }
  if (open === 'start') {
    return `<form class="wy-act-form" data-wy-form="start" data-wy-id="${escapeHTML(wish.id)}"${t}>
      <label>哪天<input name="day" type="date" value="${todayYmd}" min="${todayYmd}" required></label>
      <label>时段<select name="slot">${SLOTS.map(([k, n]) => `<option value="${k}"${k === 'bu' ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      <button type="submit" class="primary-button">排进手札烟水</button><button type="button" class="text-button" data-wy-close>算了</button>
    </form>`;
  }
  if (open === 'goal') {
    const horizon = wish.kind === 'course' || wish.kind === 'contest' || wish.kind === 'project' ? 'term' : 'month';
    return `<form class="wy-act-form" data-wy-form="goal" data-wy-id="${escapeHTML(wish.id)}">
      <label>立成<select name="horizon"><option value="week">周志</option><option value="month"${horizon === 'month' ? ' selected' : ''}>月志</option><option value="term"${horizon === 'term' ? ' selected' : ''}>学期志</option></select></label>
      <button type="submit" class="primary-button">立在青云之志</button><button type="button" class="text-button" data-wy-close>算了</button>
    </form>`;
  }
  return '';
}

function wishCard(wish, { snapshot, goals, open, todayYmd }) {
  const kind = KIND_OF[wish.kind] || KIND_OF.other;
  const links = linksOf(wish, snapshot, goals);
  const linkLine = links.length
    ? `<p class="wy-links">${links.map(l => `<span class="is-${l.kind}${l.own ? ' is-own' : ''}">${l.kind === 'goal' ? '青云' : '清单'} · ${escapeHTML(l.title)}</span>`).join('')}</p>`
    : '';
  const settled = wish.status !== 'open';
  const ops = settled
    ? `<div class="wy-ops"><em class="wy-status">${STATUS_TEXT[wish.status] || ''}</em>${wish.status !== 'done' ? `<button type="button" class="text-button" data-wy-done="${escapeHTML(wish.id)}">了却</button>` : `<button type="button" class="text-button" data-wy-reopen="${escapeHTML(wish.id)}">放回来</button>`}<button type="button" class="xy-del" data-wy-del="${escapeHTML(wish.id)}" aria-label="删掉这条">×</button></div>`
    : `<div class="wy-ops">
        <button type="button" data-wy-open="${escapeHTML(wish.id)}:deadline" title="有截止：落进时序山水">加截止<small>时序</small></button>
        <button type="button" data-wy-open="${escapeHTML(wish.id)}:start" title="定了哪天哪个时段：排进手札烟水">排哪天<small>手札</small></button>
        <button type="button" data-wy-open="${escapeHTML(wish.id)}:goal" title="定下目标：立在青云之志">定目标<small>行云</small></button>
        <button type="button" class="xy-del" data-wy-del="${escapeHTML(wish.id)}" aria-label="删掉这条">×</button>
      </div>`;
  return `<article class="wy-card is-${wish.kind}${settled ? ` is-${wish.status}` : ''}" data-wy-card="${escapeHTML(wish.id)}">
    <header><i class="wy-seal" aria-hidden="true">${kind.seal}</i><strong>${escapeHTML(wish.title)}</strong><span class="wy-kind">${kind.name}</span></header>
    ${wish.detail ? `<details class="wy-detail"${wish.kind === 'note' ? ' open' : ''}><summary>${wish.kind === 'note' ? '笔记' : '备注'}</summary><p>${escapeHTML(wish.detail).replace(/\n/g, '<br>')}</p></details>` : ''}
    ${linkLine}
    ${ops}
    ${open && !settled ? actionForm(wish, open, todayYmd) : ''}
  </article>`;
}

/** 别处记下、还没定哪天的待办（点墨 · 待办）也挂在这里：排哪天 → 手札烟水，加截止 → 时序山水，做完、删掉。 */
function todoCard(task, { open, todayYmd }) {
  const id = escapeHTML(task.id);
  return `<article class="wy-card is-todo" data-wy-task-card="${id}">
    <header><i class="wy-seal" aria-hidden="true">待</i><strong>${escapeHTML(task.title)}</strong><span class="wy-kind">待办</span></header>
    <div class="wy-ops">
      <button type="button" data-wy-open="${id}:start" title="定了哪天哪个时段：排进手札烟水">排哪天<small>手札</small></button>
      <button type="button" data-wy-open="${id}:deadline" title="有截止：落进时序山水">加截止<small>时序</small></button>
      <button type="button" class="text-button" data-wy-task-done="${id}">做完了</button>
      <button type="button" class="xy-del" data-wy-task-del="${id}" aria-label="删掉这件待办">×</button>
    </div>
    ${open ? actionForm(task, open, todayYmd, 'task') : ''}
  </article>`;
}

/** 第四卷展开后的版面：一条随手记的输入、按类筛选、条目卡片（每张卡三个去向）、已了却的折叠在下。 */
export function woyouBoardMarkup({ state, snapshot = null, now = Date.now(), filter = 'all', open = '', draftKind = '', todos = [] } = {}) {
  const wishes = normalizeWishes(state?.wishes);
  const goals = state?.goals || [];
  const todayYmd = new Date(now + 8 * 3600000).toISOString().slice(0, 10);
  const [openId, openWhat] = String(open || '').split(':');
  const live = wishes.filter(w => w.status !== 'done');
  const done = wishes.filter(w => w.status === 'done');
  const counts = Object.fromEntries(WISH_KINDS.map(k => [k.key, live.filter(w => w.kind === k.key).length]));
  const shown = (filter === 'all' ? live : live.filter(w => w.kind === filter)).slice().reverse();
  const todoList = filter === 'all' || filter === 'todo' ? todos.slice().reverse() : [];
  const chips = [`<button type="button" class="wy-chip" data-wy-filter="all" aria-pressed="${filter === 'all'}">全部<b>${live.length + todos.length}</b></button>`,
    ...(todos.length || filter === 'todo' ? [`<button type="button" class="wy-chip is-todo" data-wy-filter="todo" aria-pressed="${filter === 'todo'}">待办<b>${todos.length}</b></button>`] : []),
    ...WISH_KINDS.filter(k => counts[k.key] || filter === k.key).map(k => `<button type="button" class="wy-chip is-${k.key}" data-wy-filter="${k.key}" aria-pressed="${filter === k.key}">${k.name}<b>${counts[k.key]}</b></button>`)].join('');
  const items = [...todoList.map(t => todoCard(t, { open: t.id === openId ? openWhat : '', todayYmd })), ...shown.map(w => wishCard(w, { snapshot, goals, open: w.id === openId ? openWhat : '', todayYmd }))];
  const cards = items.length
    ? items.join('')
    : `<p class="xy-empty-hint">${filter === 'all' ? '这里还空着。没定哪天的作业、想上的课、想打的比赛、想做的项目、想去的地方、一闪而过的灵感，先随手记下，不用急着安排。' : '这一类还没有。'}</p>`;
  return `<section class="wy-board" aria-label="草堂拾遗 · 备忘随记">
    <header class="wy-head">
      <div><p class="wy-eyebrow">草 堂 拾 遗 · 备 忘 随 记</p><h2>还没定哪天的，先放在这里</h2><p class="wy-sub">不占时间，也还不算承诺。定了哪天哪个时段，就排进手札烟水；有了截止，就落进时序山水；想长远做，就立在青云之志。</p></div>
    </header>
    <form class="wy-add" data-wy-add>
      <label class="sr-only" for="wyTitle">随手记一条</label>
      <input id="wyTitle" name="title" type="text" maxlength="120" required placeholder="随手记一条：没定哪天的作业、想上的课、想打的比赛、想做的项目、想去的地方、一闪的灵感……">
      <select name="kind" aria-label="归类"><option value="">自动归类</option>${WISH_KINDS.map(k => `<option value="${k.key}"${draftKind === k.key ? ' selected' : ''}>${k.name}</option>`).join('')}</select>
      <button type="submit" class="primary-button">记下</button>
      <details class="wy-add-more"><summary>加一段笔记</summary><textarea name="detail" rows="3" maxlength="1200" placeholder="课堂笔记、论文灵感、报错和解法、书里的一句话……安排相关的事时，司序会把它推到你手边。"></textarea></details>
    </form>
    <div class="wy-chips" role="group" aria-label="按类看">${chips}</div>
    <div class="wy-grid">${cards}</div>
    ${done.length ? `<details class="wy-done"><summary>已了却 ${done.length} 条</summary><div class="wy-grid">${done.slice().reverse().map(w => wishCard(w, { snapshot, goals, open: '', todayYmd })).join('')}</div></details>` : ''}
  </section>`;
}

/** 封面上的画：临水草堂，卧榻上半卷山水，远山小舟（卧游：宗炳老来不能远行，挂画于室，卧以游之）。
 * 右侧留白里一根丝绳，每条心愿挂成一纸竖写的题签：签头是类别小印，落了去处的盖一枚朱印（排 / 札 / 志 / 成）。
 * 签的高低、长短与微斜由条目自身决定，所以每次打开都是同一幅，加一条就多挂一纸。 */
const SETTLED_SEAL = { scheduled: '排', started: '札', goaled: '志', done: '成' };
function hashOf(text) {
  let h = 2166136261;
  for (const ch of String(text)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return h;
}
export function woyouSceneMarkup({ state, max = 14, todos = [] } = {}) {
  const all = [...normalizeWishes(state?.wishes), ...(todos || []).map(t => ({ id: t.id, kind: 'todo', title: String(t.title || ''), status: 'open', createdAt: 0 }))];
  const live = all.filter(w => w.status !== 'done');
  const settledDone = all.filter(w => w.status === 'done');
  // 先挂没了却的（新的在前），了却的排在后面、淡一些；挂不下的写「另有 N 纸」
  const hung = [...live.slice().reverse(), ...settledDone.slice().reverse()].slice(0, max);
  const more = live.length + settledDone.length - hung.length;
  const n = hung.length;
  const slips = hung.map((w, i) => {
    const kind = w.kind === 'todo' ? { name: '待办', seal: '待' } : KIND_OF[w.kind] || KIND_OF.other;
    const h = hashOf(w.id + w.title);
    const left = n === 1 ? 64 : 40 + (i * 52) / Math.max(1, n - 1);  // 散布在画面右侧 40%–92%
    const drop = 6 + (h % 9);                                         // 绳下垂的长度，%
    const tilt = ((h >> 5) % 7) - 3;                                   // −3°–3°
    const text = w.title.replace(/\s+/g, '').slice(0, 8);
    const seal = SETTLED_SEAL[w.status];
    return `<li class="wy-slip is-${w.kind}${w.status !== 'open' ? ` is-${w.status}` : ''}" style="left:${left.toFixed(1)}%;--drop:${drop}%;--tilt:${tilt}deg" title="${escapeHTML(`${kind.name} · ${w.title}${seal ? ` · ${STATUS_TEXT[w.status]}` : ''}`)}">
      <i class="wy-slip-cord" aria-hidden="true"></i>
      <span class="wy-slip-paper"><b class="wy-slip-kind">${kind.seal}</b><span class="wy-slip-text">${escapeHTML(text)}${w.title.replace(/\s+/g, '').length > 8 ? '…' : ''}</span>${seal ? `<em class="wy-slip-seal">${seal}</em>` : ''}</span>
    </li>`;
  }).join('');
  const label = n ? `草堂拾遗：挂着 ${live.length} 条还没定哪天的事${settledDone.length ? `，已了却 ${settledDone.length} 条` : ''}` : '草堂拾遗：还空着';
  return `<div class="wy-scene" role="img" aria-label="${escapeHTML(label)}">
    <div class="wy-scene-art" aria-hidden="true"></div>
    ${n ? `<i class="wy-scene-line" aria-hidden="true"></i><ul class="wy-slips" aria-hidden="true">${slips}</ul>${more > 0 ? `<p class="wy-slips-more">另有 ${more} 纸</p>` : ''}` : '<p class="wy-scene-empty">一榻一卷，没定哪天的事先挂在这里</p>'}
  </div>`;
}
export const woyouCoverMeta = (state, todos = []) => {
  const n = normalizeWishes(state?.wishes).filter(w => w.status === 'open').length + (todos || []).length; // 待定 = 还没有去处的
  return n ? `${n} 条待定` : '';
};

/** 研墨与笔墨里「推到手边」的一小段：和刚安排的事相关的卧游条目。 */
export function relatedTurnMarkup(titles, wishes) {
  const seen = new Set();
  const hits = [];
  for (const title of titles || []) {
    for (const w of relatedWishes(title, wishes, { limit: 2 })) {
      if (!seen.has(w.id)) { seen.add(w.id); hits.push(w); }
    }
  }
  if (!hits.length) return '';
  return `<section class="wy-handy" aria-label="草堂拾遗里相关的笔记"><h4>草堂拾遗里有相关的<small>安排这件事时顺手看看</small></h4><ul>${hits.slice(0, 4).map(w => `<li><i>${(KIND_OF[w.kind] || KIND_OF.other).seal}</i><strong>${escapeHTML(w.title)}</strong>${w.detail ? `<p>${escapeHTML(w.detail.slice(0, 140))}${w.detail.length > 140 ? '…' : ''}</p>` : ''}</li>`).join('')}</ul><a href="#/calendar" data-goto-scroll="woyou">去草堂拾遗看</a></section>`;
}
