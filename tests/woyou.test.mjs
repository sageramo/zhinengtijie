import test from 'node:test';
import assert from 'node:assert/strict';
import { addWish, inferWishKind, normalizeWishes, relatedWishes, relatedTurnMarkup, reorderWishes, woyouBoardMarkup, woyouSceneMarkup } from '../woyou.js';

test('锦囊 puts a line in one of three places by what to do next, not by what it is about', () => {
  for (const [text, bin] of [['论文灵感：用图神经网络做群体协同', 'note'], ['高数第三章易错点', 'note'], ['电路实验报告还没交', 'todo'], ['信号与系统期末复习', 'todo'], ['思想道德与法治期末复习', 'todo'],
    ['去教务处盖章', 'todo'], ['买一盆绿萝', 'todo'], ['想打一次数学建模比赛', 'want'], ['想学 CS231n 这门课', 'want'], ['做个记账小程序', 'want'], ['寒假想去哈尔滨', 'want']]) assert.equal(inferWishKind(text), bin, text);
});

test('the seven old kinds fold into the three places, and a place picked by hand sticks', () => {
  const kinds = normalizeWishes([['homework', '虚构作业'], ['course', '虚构课期末复习'], ['course', 'CS231n'], ['contest', '虚构大赛'], ['place', '西湖'], ['project', '虚构大赛报名材料'], ['note', '虚构摘录'], ['other', '取快递'], ['want', '虚构课期末复习']]
    .map(([kind, title], i) => ({ id: `k${i}`, kind, title }))).map(w => w.kind);
  assert.deepEqual(kinds, ['todo', 'todo', 'want', 'want', 'want', 'todo', 'note', 'todo', 'want']);
  assert.equal(addWish({ wishes: [] }, { title: '虚构课期末复习', kind: 'want' }).wishes[0].kind, 'want');
});

test('related notes are pushed to the task they belong to, notes first, done ones never', () => {
  let state = { wishes: [] };
  state = addWish(state, { title: '高数第三章易错点', detail: '泰勒展开记得写余项' });
  state = addWish(state, { title: '想去西湖' });
  state = addWish(state, { title: '高数期末复习资料', kind: 'other' });
  const hits = relatedWishes('复习高数第三章', state.wishes);
  assert.equal(hits[0].title, '高数第三章易错点');
  assert.ok(!hits.some(w => w.title === '想去西湖'));
  state.wishes[0].status = 'done';
  assert.ok(!relatedWishes('复习高数第三章', state.wishes).some(w => w.title === '高数第三章易错点'));
  assert.match(relatedTurnMarkup(['复习高数'], state.wishes), /锦囊里有相关的/);
  assert.equal(relatedTurnMarkup(['交物理实验报告'], state.wishes), '');
});

test('every open line shows once: 要办 in rows with a day one click away, 记着 on slips of paper, 想做 on the rope', () => {
  const wishes = normalizeWishes([
    { id: 'w1', title: '虚构报告', kind: 'todo' }, { id: 'w2', title: '想去西湖', kind: 'want' }, { id: 'w3', title: '虚构摘录', kind: 'note', detail: '第一行' },
    { id: 'w4', title: '电路报告', kind: 'todo', status: 'scheduled', linkId: 't1' }, { id: 'w5', title: '虚构心愿', kind: 'want', status: 'done' },
  ]);
  const page = woyouSceneMarkup({ state: { wishes } }) + woyouBoardMarkup({ state: { wishes }, todos: [{ id: 't9', title: '虚构待办' }] });
  for (const id of ['w1', 'w2', 'w3', 'w4', 'w5']) assert.equal((page.match(new RegExp(`data-wy-card="${id}"`, 'g')) || []).length, 1, id);
  assert.match(page, /data-wy-task-card="t9"/);
  assert.equal((page.match(/data-wy-put="w1" data-wy-days="[01]"/g) || []).length, 2);
  assert.doesNotMatch(page, /data-wy-put="w[23]"/, '不急的和不用做的，不催着定日子');
  assert.match(page, /<details class="wy-done"><summary>已有去处的 2 条<\/summary>[\s\S]*data-wy-card="w5"[\s\S]*data-wy-card="w4"/);
  assert.doesNotMatch(page, /wy-ways|wy-modal|<select/, '没点开就没有小窗，也没有下拉框');
  assert.equal(woyouSceneMarkup({ state: { wishes } }), woyouSceneMarkup({ state: { wishes } }), '同样的几条，每次挂得一样');
  assert.match(woyouSceneMarkup({ state: { wishes: [] } }), /挂在这根绳上/);
});

test('the picked line can be reworded, moved to another place, or given somewhere to be', () => {
  const wishes = normalizeWishes([{ id: 'w1', title: '虚构<b>大赛', kind: 'want' }, { id: 'w2', title: '虚构摘录', kind: 'note' }]);
  const html = woyouBoardMarkup({ state: { wishes }, open: 'w1:goal' });
  assert.match(html, /data-wy-edit="w1"><input name="title"[^>]*value="虚构&lt;b&gt;大赛"/);
  assert.match(html, /data-wy-move="w1:want" aria-pressed="true"/);
  assert.equal((html.match(/class="wy-ways"[\s\S]*?<\/div>/)[0].match(/data-wy-open=/g) || []).length, 3);
  assert.match(html, /data-wy-form="goal" data-wy-id="w1"[\s\S]*<option value="term" selected>本学期的/, '比赛默认立成学期志');
  assert.match(woyouBoardMarkup({ state: { wishes }, open: 'w2' }), /data-wy-write="w2">写成一篇笔记/);
  assert.doesNotMatch(woyouBoardMarkup({ state: { wishes }, todos: [{ id: 't1', title: '虚构待办' }], open: 't1' }), /data-wy-move|:goal"/, '清单里的待办不换处、不立志');
});

test('reorderWishes updates wishOrder and woyouBoardMarkup preserves dragged order', () => {
  const wishes = normalizeWishes([
    { id: 'w1', title: '第一件', kind: 'todo', status: 'open' },
    { id: 'w2', title: '第二件', kind: 'todo', status: 'open' },
    { id: 'w3', title: '第三件', kind: 'todo', status: 'open' },
  ]);
  // Visual render order puts newest first (w3, w2, w1). Moving w1 onto w3 places w1 first.
  const reordered = reorderWishes({ wishes, goals: [], wishOrder: [] }, 'w1', 'w3');
  assert.deepEqual(reordered.wishOrder, ['w1', 'w3', 'w2']);
  const movedSecondFirst = reorderWishes(reordered, 'w2', 'w1');
  assert.deepEqual(movedSecondFirst.wishOrder, ['w2', 'w1', 'w3']);
  const html = woyouBoardMarkup({ state: movedSecondFirst, snapshot: { tasks: [] } });
  assert.match(html, /draggable="true" data-wy-drag-id="w2"/);
  const idxW2 = html.indexOf('data-wy-drag-id="w2"');
  const idxW1 = html.indexOf('data-wy-drag-id="w1"');
  const idxW3 = html.indexOf('data-wy-drag-id="w3"');
  assert.ok(idxW2 < idxW1 && idxW1 < idxW3, 'cards render in custom dragged order');
});
