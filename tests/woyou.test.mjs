import test from 'node:test';
import assert from 'node:assert/strict';
import { addWish, inferWishKind, normalizeWishes, relatedWishes, relatedTurnMarkup, reorderWishes, woyouBoardMarkup } from '../woyou.js';

test('卧游 sorts a line into a kind by itself (灵感 before 作业, 比赛, 课程, 项目, 去处)', () => {
  assert.equal(inferWishKind('论文灵感：用图神经网络做群体协同'), 'note');
  assert.equal(inferWishKind('电路实验报告还没交'), 'homework');
  assert.equal(inferWishKind('想打一次数学建模比赛'), 'contest');
  assert.equal(inferWishKind('想学 CS231n 这门课'), 'course');
  assert.equal(inferWishKind('做个记账小程序'), 'project');
  assert.equal(inferWishKind('想去西湖看雪'), 'place');
  assert.equal(inferWishKind('买一盆绿萝'), 'other');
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
  assert.match(relatedTurnMarkup(['复习高数'], state.wishes), /拾遗里有相关的/);
  assert.equal(relatedTurnMarkup(['交物理实验报告'], state.wishes), '');
});

test('the board offers three ways out for every open line and folds the settled ones', () => {
  const wishes = normalizeWishes([
    { id: 'w1', title: '想打数学建模', kind: 'contest', status: 'open' },
    { id: 'w2', title: '电路报告', kind: 'homework', status: 'scheduled', linkId: 't1' },
    { id: 'w3', title: '想去西湖', kind: 'place', status: 'done' },
  ]);
  const html = woyouBoardMarkup({ state: { wishes, goals: [] }, snapshot: { tasks: [{ id: 't1', title: '电路报告', status: 'active' }] }, open: 'w1:goal' });
  assert.match(html, /data-wy-open="w1:deadline"/);
  assert.match(html, /data-wy-open="w1:start"/);
  assert.match(html, /data-wy-form="goal" data-wy-id="w1"/);
  assert.match(html, /<option value="term" selected>学期志/, 'a contest defaults to a 学期志');
  assert.match(html, /<details class="wy-done"><summary>已有去处的 2 条<\/summary>[\s\S]*data-wy-card="w3"[\s\S]*data-wy-card="w2"/, 'whatever has somewhere to be leaves the open lines');
  assert.doesNotMatch(html, /清单 ·/, 'no 清单 chips (.136)');
  assert.equal((html.match(/class="wy-ways"[\s\S]*?<\/div>/)[0].match(/data-wy-open=/g) || []).length, 3, 'the three ways live only in the picked line\'s window');
  assert.doesNotMatch(woyouBoardMarkup({ state: { wishes, goals: [] } }), /wy-ways|wy-modal/, 'nothing picked, no window');
  assert.ok(html.indexOf('data-wy-card="w1"') < html.indexOf('class="wy-done"'));
  assert.equal((html.match(/data-wy-put="w1" data-wy-days="[01]"/g) || []).length, 2, '今天、明天 are one click away');
});

test('the 拾遗 painting hangs one vertical slip per line, seals the done ones, and never more than it can hold (.123)', async () => {
  const { woyouSceneMarkup } = await import('../woyou.js');
  const wishes = [
    { id: 'a', title: '电路实验报告还没交', kind: 'homework', status: 'open' },
    { id: 'b', title: '想去杭州西湖看雪', kind: 'place', status: 'goaled' },
    { id: 'c', title: '想学 CS231n', kind: 'course', status: 'done' },
  ];
  const html = woyouSceneMarkup({ state: { wishes } });
  assert.equal((html.match(/<li class="wy-slip /g) || []).length, 2, 'one already on 青云 no longer hangs here');
  assert.doesNotMatch(html, /杭州西湖/);
  assert.match(html, /wy-slip-text">电路实验报告还没…</, 'long titles keep to one column of eight');
  assert.match(html, /is-done[\s\S]*?wy-slip-seal">/);
  assert.match(html, /aria-label="拾遗：挂着 1 条还没定哪天的事，已了却 1 条"/);
  assert.equal(woyouSceneMarkup({ state: { wishes } }), html, 'the same lines always hang the same way');
  const many = Array.from({ length: 20 }, (_, i) => ({ id: `w${i}`, title: `心愿${i}`, kind: 'other' }));
  assert.match(woyouSceneMarkup({ state: { wishes: many } }), /另有 6 纸/);
  assert.match(woyouSceneMarkup({ state: { wishes: many }, max: 9 }), /另有 11 纸/);
  assert.match(woyouSceneMarkup({ state: { wishes: [] } }), /没定哪天的事先挂在这里/);
});

test('reorderWishes updates wishOrder and woyouBoardMarkup preserves dragged order', () => {
  const wishes = normalizeWishes([
    { id: 'w1', title: '第一件', kind: 'homework', status: 'open' },
    { id: 'w2', title: '第二件', kind: 'project', status: 'open' },
    { id: 'w3', title: '第三件', kind: 'contest', status: 'open' },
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
