// 倒数日两头都数；名帖；旧页面丢掉的新字段不算删除
import test from 'node:test';
import assert from 'node:assert/strict';
import { countdown, dayList, daysLine, daysModal, parseCountdown, saveDay } from '../days.js';
import { cardMarkup, emptyCard, normalizeCard } from '../card.js';
import { mergeWithBase } from '../cloud-merge.js';
import { normalizeXieyiState } from '../xieyi-scroll.js';

const NOW = Date.parse('2026-12-23T12:00:00+08:00');
const day = (id, title, date, more = {}) => ({ id, title, date, repeat: 'none', lunar: false, ...more });
const count = days => countdown({ exams: [], list: dayList({ days, card: null, people: [] }), now: NOW });

test('没到的数还有几天，过去的数已经多少天', () => {
  const { ahead, past } = count([day('a', '虚构出分', '2027-02-27'), day('b', '虚构开始练琴', '2025-09-01'), day('c', '虚构今天', '2026-12-23')]);
  assert.deepEqual(ahead.map(item => [item.title, item.left]), [['虚构今天', 0], ['虚构出分', 66]]);
  assert.deepEqual(past.map(item => [item.title, item.left]), [['虚构开始练琴', -478]]);
});

test('画里只占一行；完整的两根绳在小窗里，标题原样转义', () => {
  const both = count([day('a', '虚构<i>出分', '2027-02-27'), day('b', '虚构练琴', '2025-09-01')]); const line = daysLine(both);
  assert.match(line, /离虚构&lt;i&gt;出分还有 <b>66<\/b> 天/); assert.match(line, /虚构练琴已经 <b>478<\/b> 天/); assert.doesNotMatch(line, /<ol|<li/);
  assert.match(daysLine({}), /记一个倒数日/);
  const box = daysModal({ list: dayList({ days: [day('b', '虚构练琴', '2025-09-01')], card: null, people: [] }), exams: [], now: NOW });
  assert.match(box, />已经</); assert.match(box, /data-days-edit="b"/); assert.match(box, /data-days-form/);
});

test('一句话也能记：以后的、从前的', () => {
  assert.equal(parseCountdown('倒数日：虚构出分 2027年2月27日', NOW)?.date, '2027-02-27');
  assert.equal(parseCountdown('明天下午三点开会', NOW), null);
  assert.equal(saveDay({ days: [] }, { title: '虚构', date: '2025-09-01' }).days.length, 1);
  assert.throws(() => saveDay({ days: [] }, { title: '', date: '2025-09-01' }));
});

test('名帖：没填时也能认得出，填了的都转义；头像只收图片数据', () => {
  assert.equal(normalizeCard({ name: '虚构'.repeat(40), avatar: 'javascript:alert(1)' }).avatar, '');
  const html = cardMarkup({ card: normalizeCard({ name: '<b>虚构', motto: '虚构个签', birthday: '2005-01-20' }), now: NOW });
  assert.doesNotMatch(html, /<b>虚构/); assert.match(html, /虚构个签/); assert.match(html, /1月20日/);
});

test('旧页面不认识的字段整个丢了，不当成删除；真删一条照样删', () => {
  const full = normalizeXieyiState({ days: [day('a', '虚构甲', '2027-02-27'), day('b', '虚构乙', '2025-09-01')], card: { ...emptyCard(), name: '虚构' }, goals: [{ id: 'g', horizon: 'week', periodKey: 'k', title: '虚构志向', steps: [{ id: 's', title: '虚构步骤' }], hours: 3 }] });
  const { days: _d, card: _c, ...old } = full; const older = { ...old, goals: full.goals.map(({ steps: _s, hours: _h, ...goal }) => goal) };
  const space = xieyi => ({ snapshot: null, xieyi });
  const merged = mergeWithBase(space(full), space(full), space(older)).xieyi;
  assert.equal(merged.days.length, 2); assert.equal(merged.card.name, '虚构'); assert.equal(merged.goals[0].steps.length, 1); assert.equal(merged.goals[0].hours, 3);
  assert.deepEqual(mergeWithBase(space(full), space({ ...full, days: [full.days[0]] }), space(full)).xieyi.days.map(item => item.id), ['a']);
  const fresh = mergeWithBase(space(older), space(normalizeXieyiState(older)), space(full)).xieyi;
  assert.equal(fresh.card.name, '虚构', '新设备的空名帖不盖掉云端的');
});
