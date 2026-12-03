import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import {
  buildWorkspaceSyncPayload,
  extractPortalTasksFromDocument,
  extractTimetableFromDocument,
  mergeCampusItemsIntoSnapshot,
} from '../extensions/sixu-campus-bridge/extractors.js';

const EXT_DIR = path.resolve(import.meta.dirname, '..', 'extensions', 'sixu-campus-bridge');

test('MV3 extension manifest is valid, scoped, and never requests cookies permission', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(EXT_DIR, 'manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.ok(!manifest.permissions.includes('cookies'));
  for (const rel of ['content.js', 'popup.html', 'popup.js', 'popup.css', 'extractors.js', 'README.md']) {
    assert.ok(fs.existsSync(path.join(EXT_DIR, rel)), `missing ${rel}`);
  }
  const contentCode = fs.readFileSync(path.join(EXT_DIR, 'content.js'), 'utf8');
  assert.doesNotMatch(contentCode, /document\.cookie/);
  assert.doesNotMatch(contentCode, /^\s*import\s+/m);
});

test('extractPortalTasksFromDocument handles i.cuc.edu.cn tables and flex cards', () => {
  const dom = new JSDOM(`
    <table>
      <tr><td>第一次作业</td><td>复变函数</td><td>2026-12-10 15:59</td></tr>
      <tr><td>ch16</td><td>C++基础与AI辅助编程</td><td>2026-12-07 15:59</td></tr>
    </table>
  `);
  const { tasks } = extractPortalTasksFromDocument(dom.window.document);
  assert.equal(tasks.length, 2);
  assert.equal(tasks[0].title, '复变函数 · 第一次作业');
  assert.equal(tasks[0].deadline_at, '2026-12-10T15:59:00+08:00');
  assert.equal(tasks[1].title, 'C++基础与AI辅助编程 · ch16');
  for (const t of tasks) {
    assert.ok(t.evidence.every(e => e.origin === 'inferred'));
  }
  dom.window.close();
});

test('extractTimetableFromDocument parses wut_table courses and mergeCampusItemsIntoSnapshot is idempotent', () => {
  const dom = new JSDOM(`
    <span id="zkbzc">12</span>
    <table class="wut_table">
      <tr><td data-role="item">
        <div class="mtt_arrange_item">
          <div class="mtt_item_kcmc">2131030028 数据结构D[02]</div>
          <div class="mtt_item_room">1-16周,星期3,10:10-12:00,四教308</div>
        </div>
      </td></tr>
    </table>
  `);
  const { routines, coursesCount, currentWeek } = extractTimetableFromDocument(dom.window.document, { termStart: '2026-09-07' });
  assert.equal(currentWeek, 12);
  assert.equal(coursesCount, 1);
  assert.equal(routines.length, 1);
  assert.equal(routines[0].title, '数据结构D');
  assert.deepEqual(routines[0].weekdays, [3]);
  assert.equal(routines[0].start, '10:10');
  assert.equal(routines[0].end, '12:00');
  assert.equal(routines[0].location, '四教308');

  const taskDom = new JSDOM(`<table><tr><td>ch16</td><td>C++</td><td>2026-12-07 15:59</td></tr></table>`);
  const { tasks } = extractPortalTasksFromDocument(taskDom.window.document);

  const first = mergeCampusItemsIntoSnapshot(null, { tasks, routines });
  assert.equal(first.stats.addedTasks, 1);
  assert.equal(first.stats.addedRoutines, 1);
  assert.equal(first.snapshot.routines_confirmed, true);

  // Mark completed then re-merge: idempotent & preserves completed status
  first.snapshot.tasks[0].status = 'completed';
  const second = mergeCampusItemsIntoSnapshot(first.snapshot, { tasks, routines });
  assert.equal(second.stats.addedTasks, 0);
  assert.equal(second.stats.addedRoutines, 0);
  assert.equal(second.snapshot.tasks[0].status, 'completed');

  dom.window.close();
  taskDom.window.close();
});

test('extension rejects impossible dates, preserves workspace fields, and updates rescheduled tasks in place', () => {
  const badDom = new JSDOM(`
    <table>
      <tr><td>非法二月三十</td><td>课程A</td><td>2027-02-30 15:59</td></tr>
      <tr><td>实验报告</td><td>传播研究</td><td>2026-12-09 18:00</td></tr>
    </table>
  `);
  const firstScan = extractPortalTasksFromDocument(badDom.window.document);
  assert.equal(firstScan.tasks.length, 1);
  assert.equal(firstScan.tasks[0].deadline_at, '2026-12-09T18:00:00+08:00');

  const merged1 = mergeCampusItemsIntoSnapshot(null, { tasks: firstScan.tasks, routines: [] });
  assert.equal(merged1.snapshot.tasks.length, 1);

  const reschedDom = new JSDOM(`
    <table>
      <tr><td>实验报告</td><td>传播研究</td><td>2026-12-11 22:00</td></tr>
    </table>
  `);
  const secondScan = extractPortalTasksFromDocument(reschedDom.window.document);
  const merged2 = mergeCampusItemsIntoSnapshot(merged1.snapshot, { tasks: secondScan.tasks, routines: [] });
  assert.equal(merged2.stats.addedTasks, 0);
  assert.equal(merged2.stats.updatedTasks, 1);
  assert.equal(merged2.snapshot.tasks.length, 1);
  assert.equal(merged2.snapshot.tasks[0].deadline_at, '2026-12-11T22:00:00+08:00');

  const syncBody = buildWorkspaceSyncPayload(
    {
      revision: 4,
      xieyi: { notes: [{ id: 'n1', date: '2026-12-04', slot: 'zhao', title: '复习', done: false }] },
      focus: { marks: [{ id: 'm1', label: '图书馆' }] },
      calibration: [{ category: 'lab', actual_minutes: 90 }],
      memory: { preferred: 'night' },
    },
    merged2.snapshot,
  );
  assert.equal(syncBody.base_revision, 4);
  assert.deepEqual(syncBody.focus, { marks: [{ id: 'm1', label: '图书馆' }] });
  assert.deepEqual(syncBody.calibration, [{ category: 'lab', actual_minutes: 90 }]);
  assert.deepEqual(syncBody.memory, { preferred: 'night' });

  badDom.window.close();
  reschedDom.window.close();
});
