// Static manifest checks only: no browser, layout engine, HTTP or cache emulation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
for (const base of ['http://127.0.0.1:8873/', 'https://sageramo.github.io/campus-action-agent/']) {
  test(`all workbench assets share a version including transitive module imports at ${base}`, () => {
    const dom = new JSDOM(html, { url: base });
    try {
      const doc = dom.window.document;
      const version = doc.querySelector('meta[name="sixu-ui-version"]').content;
      assert.match(version, /^\d{4}\.\d{2}\.\d{2}\.\d+$/);
      assert.ok(doc.getElementById('uiVersion').textContent.includes(version));
      for (const node of doc.querySelectorAll('link[rel="stylesheet"],script[src]')) {
        const target = new URL(node.getAttribute('href') || node.getAttribute('src'), base);
        assert.equal(target.searchParams.get('v'), version);
        const filename = target.pathname.slice(new URL(base).pathname.length);
        assert.ok(readFileSync(new URL(`../${filename}`, import.meta.url)).length);
      }
      const imports = JSON.parse(doc.querySelector('script[type="importmap"]').textContent).imports;
      const visited = new Set();
      const entry = doc.querySelector('script[type="module"][src]').getAttribute('src');
      const inspect = path => {
        if (visited.has(path)) return;
        visited.add(path);
        const source = readFileSync(new URL(`../${path.replace(/^\.\//, '')}`, import.meta.url), 'utf8');
        for (const [, specifier] of source.matchAll(/from\s+['"]([.][/]([^'"]+)[.]js)['"]/g)) {
          assert.ok(Object.hasOwn(imports, specifier), `missing import-map entry for ${specifier}`);
          const mapped = new URL(imports[specifier], base);
          assert.equal(mapped.searchParams.get('v'), version);
          assert.equal(mapped.origin + mapped.pathname, new URL(specifier, base).href);
          inspect(specifier);
        }
      };
      inspect(entry.split('?')[0]);
      assert.deepEqual([...visited].sort(), ['./about-view.js', './academic-import.js', './academic-panel.js', './academic-progress.js', './academic-store.js', './academic-sync.js', './academic-view.js', './agenda.js', './agent.js', './almanac.js', './bell-toggle.js', './calendar-drag.js', './calendar-parts.js', './calendar-refresh.js', './calendar.js', './card.js', './chat-actions.js', './cloud-merge.js', './companion.js', './council-view.js', './council.js', './date-picker.js', './day-plan.js', './day-voice.js', './days.js', './enter-view.js', './estimate-memory.js', './exams.js', './focus.js', './governance.js', './ink-fluid.js', './ink-input.js', './ink-panel.js', './item-meta.js', './items-view.js', './jw-timetable.js', './lake.js', './life-core.js', './life-panel.js', './life-parse.js', './life-scene.js', './life-state.js', './life-sync.js', './notebook-core.js', './notebook-panel.js', './notebook-store.js', './notebook-view.js', './notice-extraction.js', './papers.js', './peaks.js', './plan-core.js', './plan-page.js', './plan-view.js', './portal-tasks.js', './reminders.js', './screenshot-ocr.js', './service-client.js', './shanshui.js', './shell.js', './sice-agent.js', './sky.js', './snapshot-store.js', './steward-view.js', './study-core.js', './study-mate.js', './study-sound.js', './task-state.js', './time-state.js', './time-view.js', './today-view.js', './vault-import.js', './vault.js', './wendao.js', './workspace-sync.js', './woyou.js', './yanmo.js', './xieyi-scroll.js']);
    } finally { dom.window.close(); }
  });
}

// 第一阶段稳定性修复 · P3：首页“云端提醒”文案写明前提（登录、开通提醒、允许通知），不再暗示无条件提醒。
test('the landing reminder promise states its conditions', () => {
  const copy = new JSDOM(html).window.document.querySelector('.hero-desc').textContent;
  assert.doesNotMatch(copy, /^.*存在云端，网页关着也会提醒你/m);
  assert.match(copy, /登录/);
  assert.match(copy, /开通提醒/);
  assert.match(copy, /允许.*通知/);
});

// 首页 755×761 中段：标题先归位、文字后出现；按钮看得见就点得了（布局与点击另有浏览器实测，见交接文档）。
test('landing separates the title settle from the words, and the start button is clickable as soon as it shows', () => {
  const js = readFileSync(new URL('../landing.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../agent.css', import.meta.url), 'utf8');
  assert.match(js, /--settle/);
  const settleEnd = Number(js.match(/const settle = .*\(p - ([\d.]+)\) \/ ([\d.]+)/).slice(1).reduce((a, b) => Number(a) + Number(b)));
  const wordsStart = Number(js.match(/const words = .*\(p - ([\d.]+)\)/)[1]);
  assert.ok(wordsStart >= settleEnd - 1e-9, `说明文字（${wordsStart}）不早于标题归位（${settleEnd}）`);
  assert.match(js, /is-words', words > 0\.0\d/);
  assert.match(css, /var\(--settle, var\(--words\)\)/);
});

// P3 屏宽：知己在 390 宽时曾横向溢出 36px（网格列下限是 auto）、黄金时段勾选框被全局 input 规则撑成 42px 方块。
test('知己 settings never force a horizontal scroll on a phone and keep checkboxes small', () => {
  const css = readFileSync(new URL('../agent.css', import.meta.url), 'utf8');
  assert.match(css, /\.sc-main \{[^}]*grid-template-columns: minmax\(0, 1fr\)/);
  assert.match(css, /\.sc-side \{[^}]*grid-template-columns: minmax\(0, 1fr\)/);
  assert.match(css, /\.sc-body-cols \{ grid-template-columns: minmax\(0, 1fr\); \}/);
  assert.match(css, /\.sc-rhythm-row \{[^}]*minmax\(92px, auto\) minmax\(0, 1fr\) auto minmax\(0, 1fr\)/);
  assert.match(css, /\.sc-slot-chk input\[type="checkbox"\][^{]*\{[^}]*width: auto; min-height: 0/);
  assert.match(css, /@media \(max-width: 480px\) \{\s*\.sc-rhythm-row \{ grid-template-columns: minmax\(0, 1fr\) auto minmax\(0, 1fr\)/);
});
