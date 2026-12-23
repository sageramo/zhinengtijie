// 伴读的页面：真的 DOM、假的钟和假的声音。计时、记账、追问、多标签页都在这里对。
import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { STUDY_KEY, createStudyMate } from '../study-mate.js';

const MIN = 60000; const T0 = Date.parse('2026-12-23T14:00:00+08:00');

function room(t, { shared = null, at = T0, width = 1200, suggestion = { kind: 'open', minutes: 45, reason: '' } } = {}) {
  const { window: win } = new JSDOM('<!doctype html><meta name="sixu-ui-version" content="9"><title>今日 · 司序</title><div data-app><button id="from">开</button></div><div id="stage" hidden></div>', { url: 'http://localhost/', pretendToBeVisual: true });
  win.HTMLMediaElement.prototype.play = () => Promise.resolve(); win.HTMLMediaElement.prototype.pause = () => {}; win.HTMLCanvasElement.prototype.getContext = () => null;
  win.matchMedia = query => ({ matches: query.includes('max-width: 760px') && width <= 760 });
  const box = shared || { data: new Map(), logs: [] }; const time = { now: at }; const ticks = new Map(); let ids = 0; const said = []; const heard = []; const done = []; const jots = []; const notices = [];
  win.setInterval = (callback, ms) => { ids += 1; if (ms === 1000) ticks.set(ids, callback); return ids; }; win.clearInterval = id => ticks.delete(id);
  let desk = [{ name: '今天', tasks: [{ id: 'a', title: '写综述', note: '90 分' }, { id: 'b', title: '洗衣服', note: '' }] }, { name: '拾遗', tasks: [] }];
  const sound = { supported: () => true, levels: () => ({}), set() {}, play: levels => heard.push(['play', { ...levels }]), hush: () => heard.push(['hush']), chime: times => heard.push(['chime', times]), close() {} };
  const host = {
    storage: { getItem: key => box.data.get(key) ?? null, setItem: (key, value) => box.data.set(key, String(value)) },
    tasks: () => desk, log: entry => box.logs.push({ ...entry, source: 'focus', date: '2026-12-23' }), logs: () => box.logs, today: () => '2026-12-23',
    finishTask(id) { done.push(id); desk = desk.map(group => ({ ...group, tasks: group.tasks.filter(task => task.id !== id) })); }, jot: text => jots.push(text), suggestion: () => suggestion, next: () => null, note: () => said.push('note'), tell: text => said.push(text), notify: (...words) => notices.push(words),
  };
  const stage = win.document.getElementById('stage'); const mate = createStudyMate({ win, stage, host, clock: () => time.now, sound });
  t.after(() => win.close());
  const find = selector => win.document.querySelector(selector); const click = selector => { assert.ok(find(selector), selector); find(selector).click(); };
  const pass = (minutes, step = 1) => { for (let gone = 0; gone < minutes * 60; gone += step) { time.now += step * 1000; for (const tick of [...ticks.values()]) tick(); } };
  const submit = (selector, text) => { const form = find(selector); form.querySelector('input').value = text; form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true })); };
  return { win, box, time, ticks, said, heard, done, jots, notices, stage, mate, find, click, pass, submit, kept: () => JSON.parse(box.data.get(STUDY_KEY)) };
}

test('坐下、过半、到点：记一炷，送一张笺，她去捧茶；歇完等人坐下，不替人开下一炷', t => {
  const app = room(t); app.mate.show(); assert.equal(app.stage.hidden, false); assert.equal(app.find('.sm').dataset.pose, 'look'); assert.equal(app.find('.sm').dataset.light, 'day');
  app.click('[data-sm="seat"][data-id="light"]'); app.click('[data-sm="begin"]'); assert.equal(app.find('#smTime').textContent, '25:00'); assert.equal(app.find('.sm').dataset.pose, 'write');
  app.pass(10); assert.equal(app.find('#smTime').textContent, '15:00'); assert.equal(app.box.logs.length, 0);
  app.pass(15); assert.deepEqual(app.box.logs.map(log => [log.kind, log.minutes, log.taskId]), [['study', 25, null]]); assert.equal(app.find('.sm').dataset.pose, 'tea'); assert.equal(app.find('#smSlip').hidden, false); assert.match(app.find('#smSlip').textContent, /第 1 张笺/);
  app.pass(5); assert.equal(app.mate.sitting().phase, 'focus'); assert.equal(app.mate.sitting().running, false); assert.equal(app.ticks.size, 0, '等人的时候没有空转的定时器'); assert.match(app.find('#smClock').textContent, /第 2 轮，共 2 轮/); assert.equal(app.find('[data-sm="wrap"]'), null);
  app.time.now += 50 * MIN; assert.equal(app.box.logs.filter(log => log.kind === 'study').length, 1, '人没回来，一分钟也不多记');
  app.click('[data-sm="resume"]'); app.pass(25); assert.equal(app.mate.sitting().phase, 'done'); assert.match(app.find('#smClock').textContent, /坐满了 · 今天一起 50 分钟/); assert.deepEqual(app.heard.filter(([kind]) => kind === 'chime').at(-1), ['chime', 2]);
});

test('桌上的事：挑一件就记在它头上，单子上没有的自己写；划掉就是做完；想起别的先放下', t => {
  const app = room(t); app.mate.show(); app.click('[data-sm="drawer"][data-id="desk"]'); assert.deepEqual([...app.stage.querySelectorAll('.sm-pick span')].map(node => node.textContent), ['写综述', '洗衣服']);
  app.click('.sm-pick[data-id="a"]'); app.click('[data-sm="begin"]'); assert.match(app.find('.sm-phase').textContent, /写综述/); assert.equal(app.find('#smDrawer').hidden, true);
  app.click('[data-sm="wrap"]'); assert.match(app.said.at(-1), /还不到一分钟/); assert.equal(app.box.logs.length, 0);
  app.submit('[data-sm-form="jot"]', '回导师邮件'); assert.deepEqual(app.jots, ['回导师邮件']); assert.equal(app.find('#smJot').value, '');
  app.pass(7); app.click('[data-sm="wrap"]'); assert.deepEqual([app.box.logs[0].title, app.box.logs[0].taskId, app.box.logs[0].minutes], ['写综述', 'a', 7]);
  app.click('[data-sm="drawer"][data-id="desk"]'); app.click('.sm-tick[data-id="a"]'); assert.deepEqual(app.done, ['a']); assert.equal(app.mate.picked(), ''); assert.equal(app.stage.querySelectorAll('.sm-pick').length, 1);
  app.click('[data-sm="leave"]'); app.submit('[data-sm-form="own"]', '<b>背单词</b>'); assert.match(app.find('.sm-phase').innerHTML, /&lt;b&gt;背单词/); assert.equal(app.stage.querySelector('.sm-phase b'), null);
});

test('停一下就不走了；起身把已经坐的记上；收起来还在计时，角上有一枚小的', t => {
  const app = room(t); app.find('#from').focus(); app.mate.show(); app.click('[data-sm="begin"]'); app.pass(12); app.click('[data-sm="pause"]'); app.time.now += 30 * MIN; assert.equal(app.ticks.size, 0); app.click('[data-sm="resume"]'); assert.equal(app.find('#smTime').textContent, '33:00');
  assert.equal(app.find('[data-app]').hasAttribute('inert'), true, '后面的页面不接 Tab 键'); app.click('[data-sm="close"]'); assert.equal(app.find('[data-app]').hasAttribute('inert'), false); assert.equal(app.stage.hidden, true); assert.equal(app.win.document.activeElement.id, 'from', '焦点回到打开它的地方'); assert.equal(app.find('#studyChip').hidden, false); app.pass(3); assert.match(app.find('#studyChip').textContent, /伴读中30:00/); assert.notEqual(app.heard.at(-1)[0], 'hush', '收起后声音还在');
  app.click('#studyChip'); app.click('[data-sm="leave"]'); assert.equal(app.box.logs[0].minutes, 15); assert.equal(app.mate.sitting().phase, 'idle'); app.click('[data-sm="close"]'); assert.equal(app.find('#studyChip').hidden, true);
  app.mate.show(); app.win.document.dispatchEvent(new app.win.KeyboardEvent('keydown', { key: 'Escape' })); assert.equal(app.mate.isOpen(), false);
});

test('刷新接着走；到点时人不在，就问一句，刷新了也还在问，不自己记', t => {
  const first = room(t); first.mate.show(); first.click('[data-sm="begin"]'); first.pass(5);
  const second = room(t, { shared: first.box, at: T0 + 20 * MIN }); assert.equal(second.mate.sitting().running, true); second.mate.show(); assert.equal(second.find('#smTime').textContent, '25:00');
  const third = room(t, { shared: first.box, at: T0 + 80 * MIN }); assert.match(third.find('#studyChip').textContent, /有一炷没记/); assert.equal(first.box.logs.length, 0);
  const fourth = room(t, { shared: first.box, at: T0 + 81 * MIN }); fourth.mate.show(); assert.match(fourth.find('#smClock').textContent, /45 分钟已经烧完了。要记上吗/); fourth.click('[data-sm="ask-yes"]'); assert.deepEqual(first.box.logs.map(log => log.minutes), [45]); assert.equal(fourth.mate.sitting().phase, 'rest');
  const fifth = room(t); fifth.mate.show(); fifth.click('[data-sm="begin"]'); fifth.time.now += 50 * MIN; fifth.pass(0.02); assert.match(fifth.find('#smClock').textContent, /你离开了一阵/); fifth.click('[data-sm="ask-no"]'); assert.equal(fifth.box.logs.length, 0, '电脑睡过去的一炷也先问');
});

test('同一坐开着两个标签页，到点只记一次；管事的那页关了，另一页接手', t => {
  const one = room(t); one.mate.show(); one.click('[data-sm="begin"]'); one.pass(10);
  const two = room(t, { shared: one.box, at: one.time.now }); assert.equal(two.mate.sitting().running, true);
  for (let i = 0; i < 40 * 60; i += 1) { one.pass(1 / 60); two.pass(1 / 60); }
  assert.deepEqual(one.box.logs.filter(log => log.kind === 'study').map(log => log.minutes), [45]); assert.equal(one.mate.sitting().phase, 'rest'); assert.equal(two.mate.sitting().phase, 'rest');
  const box = { data: new Map(), logs: [] }; const gone = room(t, { shared: box }); const left = room(t, { shared: box }); gone.mate.show(); gone.click('[data-sm="begin"]');
  left.win.dispatchEvent(new left.win.StorageEvent('storage', { key: STUDY_KEY, newValue: box.data.get(STUDY_KEY) })); assert.equal(left.mate.sitting().running, true, '另一页跟着坐下');
  left.pass(45); assert.equal(box.logs.length, 0); left.pass(0.1); assert.deepEqual(box.logs.map(log => log.minutes), [45]);
});

test('依隙定香、自定坐法和天光都会记住；存着的坏数据不碍事', t => {
  const app = room(t, { suggestion: { kind: 'before_fixed', minutes: 35, reason: '16:00 有课，', taskId: 'a' } }); app.mate.show(); assert.match(app.find('.sm-fit').textContent, /16:00 有课/);
  app.click('[data-sm="custom"]'); app.click('[data-key="rest"][data-by="1"]'); assert.equal(app.kept().plan.rest, 11); app.click('[data-sm="drawer"][data-id="light"]'); app.click('[data-sm="light"][data-id="night"]'); assert.equal(app.find('.sm').dataset.light, 'night');
  app.click('[data-sm="drawer"][data-id="sound"]'); const rain = app.find('[data-sm-voice="rain"]'); rain.value = '40'; rain.dispatchEvent(new app.win.Event('input', { bubbles: true })); assert.equal(app.kept().levels.rain, 0.4); assert.equal(app.find('[data-sm-voice="rain"]'), rain, '拖的时候不重画');
  app.click('[data-sm="fit"]'); assert.equal(app.find('#smTime').textContent, '35:00'); assert.equal(app.mate.picked(), 'a');
  const broken = room(t, { shared: { data: new Map([[STUDY_KEY, '{oops']]), logs: [] } }); broken.mate.show(); assert.equal(broken.mate.sitting().phase, 'idle'); assert.equal(broken.find('[data-sm="seat"][aria-pressed="true"]').dataset.id, 'even');
});

test('手机上按返回先收起伴读；换页也收起；减弱动效时不放影片', async t => {
  const app = room(t, { width: 390 }); const before = app.win.history.length; app.mate.show(); assert.equal(app.win.history.length, before + 1); app.win.history.back(); await new Promise(resolve => setTimeout(resolve, 60)); assert.equal(app.mate.isOpen(), false);
  app.mate.show(); app.win.document.dispatchEvent(new app.win.CustomEvent('sixu:route', { detail: 'today' })); assert.equal(app.mate.isOpen(), false);
  const calm = room(t); calm.win.matchMedia = query => ({ matches: query.includes('reduce') }); calm.mate.show(); assert.equal(calm.find('.sm-film video'), null); assert.match(calm.find('.sm-still img').src, /mate-look-day\.webp\?v=9$/); assert.ok(calm.find('#smSay').textContent.length > 3, '话直接给全');
  const moving = room(t); moving.mate.show(); assert.match(moving.find('.sm-film video').src, /mate-look-day\.mp4\?v=9$/); assert.equal(moving.find('.sm-film video').muted, true);
});

test('盖在人身上的点击层压得过全站按钮的悬停底色，不会一碰就成一块白板', () => {
  const rule = /([^{}]*\.sm-her)\s*\{([^}]*position: absolute[^}]*)\}/.exec(readFileSync(new URL('../study.css', import.meta.url), 'utf8').replace(/\/\*[^]*?\*\//g, ''));
  assert.match(rule[2], /background: none/);
  assert.ok(rule[1].match(/\./g).length >= 2, 'button:hover 是一个标签加一个伪类，只写一个类压不过它');
});
