import test from 'node:test';
import assert from 'node:assert/strict';
import { addWish, inferWishKind, normalizeWishes, relatedWishes, relatedTurnMarkup, woyouBoardMarkup } from '../woyou.js';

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
  assert.match(relatedTurnMarkup(['复习高数'], state.wishes), /卧游里有相关的/);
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
  assert.match(html, /已落进时序山水/);
  assert.match(html, /is-own">清单 · 电路报告/);
  assert.match(html, /已了却 1 条/);
});
