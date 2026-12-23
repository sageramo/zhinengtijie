import test from 'node:test';
import assert from 'node:assert/strict';
import { examName, examsAhead, isExam } from '../exams.js';
import { dayVoice } from '../day-voice.js';
import { readDate, pickerModel } from '../date-picker.js';
import { seasonOf, sheetOf } from '../papers.js';

const at = text => Date.parse(`${text}:00+08:00`);
const event = (title, start, end) => ({ id: title, title, status: 'active', kind: 'temporary', location: '虚构楼 101', start_at: `${start}:00+08:00`, end_at: `${end}:00+08:00` });
const snapshot = { tasks: [], events: [event('考试 · 虚构代数', '2026-12-28T09:00', '2026-12-28T11:00'), event('考试 · 虚构物理', '2026-12-30T14:00', '2026-12-30T16:00'), event('虚构代数期末复习', '2026-12-27T14:00', '2026-12-27T16:00')] };
const say = when => dayVoice({ now: at(when), exams: examsAhead(snapshot, at(when)) });

test('考试认得出来，复习和报名不算', () => {
  assert.ok(isExam('考试 · 虚构代数')); assert.ok(!isExam('虚构代数期末复习')); assert.ok(!isExam('四级报名'));
  assert.equal(examName('考试 · 虚构代数'), '虚构代数');
  assert.deepEqual(examsAhead(snapshot, at('2026-12-26T10:00')).map(exam => [exam.name, exam.daysLeft]), [['虚构代数', 2], ['虚构物理', 4]]);
});
test('同一天里考前、考中、考后说的话不同', () => {
  assert.match(say('2026-12-27T15:00').text, /明天考试/);
  assert.match(say('2026-12-27T22:00').text, /早点睡/);
  assert.equal(say('2026-12-28T07:00').text, '祝考试顺利');
  assert.match(say('2026-12-28T08:30').more, /还有 30 分钟/);
  assert.match(say('2026-12-28T10:00').text, /慢慢写/);
  assert.match(say('2026-12-28T12:00').more, /虚构物理，还有 2 天/);
  assert.match(say('2026-12-30T17:00').text, /考完了，辛苦了/);
});
test('没有特别的事就不硬说；截止、节日、少睡各说各的', () => {
  const now = at('2026-12-16T10:00');
  assert.equal(dayVoice({ now }), null);
  assert.equal(dayVoice({ now, items: [{ type: 'deadline', title: '虚构作业', start: at('2026-12-16T12:00'), end: at('2026-12-16T12:00') }], festival: '元旦' }).seal, '急');
  assert.equal(dayVoice({ now, festival: '元旦' }).text, '元旦快乐');
  assert.equal(dayVoice({ now, sleptMinutes: 300 }).seal, '歇');
});
test('日期可以直接打，纸跟着季节换', () => {
  const now = at('2026-12-23T10:00');
  assert.ok(Number.isFinite(readDate('4.10', now))); assert.ok(!Number.isFinite(readDate('虚构', now) ?? NaN));
  assert.ok(pickerModel); assert.notEqual(seasonOf(at('2027-04-10T10:00')), seasonOf(now)); assert.ok(sheetOf);
});
