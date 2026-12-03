#!/usr/bin/env node
/**
 * Local-only bridge between `cuc-cli` (https://github.com/acgurl/cuc-cli) and Sixu Marshal.
 *
 * Security & compliance boundary:
 *   - Runs ONLY on the user's own computer against their local `~/.cuc-cli` session.
 *   - Never touches or uploads any CUC password, CAS ticket or session Cookie.
 *   - Outputs either a desensitized local JSON bundle (`--out`) or syncs merged schedule items
 *     to the user's Sixu account via `/api/v3/workspace/sync` (`--push`).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { mergeCucCliIntoSnapshot, parseCucCliPayload } from '../cuc-import.js';

const DEFAULT_API = 'https://campus-action-agent-back.onrender.com';

function usage() {
  console.log(`司序 · cuc-cli 本地同步桥（零密码 / 零中转）

用法:
  node scripts/cuc_sync_bridge.mjs [选项]

选项:
  --cuc-bin <path>     指定 cuc 可执行文件或 bin/cuc.js（默认 "cuc"）
  --from-file <path>   从已有导出 JSON 读取而不调用本机 cuc 命令
  --out <path>         将合并后的 cuc-cli 包存成 JSON，供「铺纸 → 导入 cuc-cli」上传
  --push               直接合并进你的司序云账号工作区（支持 409 自动重合并）
  --dry-run            只拉取并试算件数，不写文件也不推云端
  --api <url>          司序后端地址（默认 $SIXU_API 或 Render 公网地址）
  --email <email>      司序账号邮箱（默认 $SIXU_EMAIL）
  --password <pwd>     司序账号密码（默认 $SIXU_PASSWORD）
  --token <token>      已有司序登录 Bearer Token（默认 $SIXU_TOKEN）
  --skip-tt            跳过教务课表（仅同步畅课作业与考试）
  --skip-lms           跳过畅课待办与考试（仅同步课表）
  -h, --help           显示此帮助
`);
}

function parseArgs(argv) {
  const opts = { cucBin: 'cuc', api: process.env.SIXU_API || DEFAULT_API };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') { usage(); process.exit(0); }
    else if (arg === '--push') opts.push = true;
    else if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--skip-tt') opts.skipTt = true;
    else if (arg === '--skip-lms') opts.skipLms = true;
    else if (arg === '--cuc-bin') opts.cucBin = argv[++i];
    else if (arg === '--from-file') opts.fromFile = argv[++i];
    else if (arg === '--out') opts.out = argv[++i];
    else if (arg === '--api') opts.api = argv[++i];
    else if (arg === '--email') opts.email = argv[++i];
    else if (arg === '--password') opts.password = argv[++i];
    else if (arg === '--token') opts.token = argv[++i];
    else throw new Error(`未知参数: ${arg}`);
  }
  return opts;
}

function runCucJson(cucBin, args) {
  const fullArgs = cucBin.endsWith('.js') ? [cucBin, ...args, '--json'] : [...args, '--json'];
  const cmd = cucBin.endsWith('.js') ? process.execPath : cucBin;
  const stdout = execFileSync(cmd, fullArgs, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 45000 });
  return JSON.parse(stdout);
}

function collectFromCuc(opts) {
  const bundle = {};
  if (!opts.skipTt) {
    try { bundle.current = runCucJson(opts.cucBin, ['tt', 'current']); } catch (err) { console.error('[警告] cuc tt current 跳过:', err.message); }
    try { bundle.timetable = runCucJson(opts.cucBin, ['tt', 'week', '--all']); } catch (err) {
      console.error('[提示] 读取整学期课表失败，若提示会话过期请先在本机运行 `cuc login`：', err.message);
    }
  }
  if (!opts.skipLms) {
    try { bundle.todos = runCucJson(opts.cucBin, ['lms', 'todo']); } catch (err) { console.error('[警告] cuc lms todo 跳过:', err.message); }
    try { bundle.exams = runCucJson(opts.cucBin, ['lms', 'exams']); } catch (err) { console.error('[警告] cuc lms exams 跳过:', err.message); }
  }
  return bundle;
}

async function apiJson(baseUrl, pathname, { method = 'GET', token = null, body = null } = {}) {
  const url = `${baseUrl.replace(/\/$/, '')}${pathname}`;
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const resp = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await resp.json().catch(() => ({}));
  return { status: resp.status, ok: resp.ok, data };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const bundle = opts.fromFile ? JSON.parse(fs.readFileSync(path.resolve(opts.fromFile), 'utf8')) : collectFromCuc(opts);
  const parsed = parseCucCliPayload(bundle);
  console.log(`解析完成：课表底色 ${parsed.summary.routines} 段 · 畅课作业 ${parsed.summary.tasks} 项 · 考试 ${parsed.summary.events} 场`
    + (parsed.summary.skipped.length ? `（跳过 ${parsed.summary.skipped.length} 项：${parsed.summary.skipped.slice(0, 3).join('、')}）` : ''));

  if (opts.out) {
    const outPath = path.resolve(opts.out);
    fs.writeFileSync(outPath, JSON.stringify(bundle, null, 2), 'utf8');
    console.log(`已写出脱敏合并包：${outPath}（可在司序「铺纸 → 导入 cuc-cli 课表与畅课」直接导入）`);
  }

  if (opts.dryRun || !opts.push) {
    if (!opts.out && !opts.dryRun) {
      const fallbackOut = path.resolve('cuc-bundle.json');
      fs.writeFileSync(fallbackOut, JSON.stringify(bundle, null, 2), 'utf8');
      console.log(`已默认保存到：${fallbackOut}；如需直接同步云端请加 --push`);
    }
    return;
  }

  let token = opts.token || process.env.SIXU_TOKEN || '';
  if (!token) {
    const email = opts.email || process.env.SIXU_EMAIL;
    const password = opts.password || process.env.SIXU_PASSWORD;
    if (!email || !password) {
      throw new Error('使用 --push 需提供 --token 或 --email + --password（也可设环境变量 SIXU_EMAIL / SIXU_PASSWORD）');
    }
    const login = await apiJson(opts.api, '/api/v3/auth/login', { method: 'POST', body: { email, password } });
    if (!login.ok || !login.data?.token) throw new Error(login.data?.error || '登录司序失败');
    token = login.data.token;
  }

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const ws = await apiJson(opts.api, '/api/v3/workspace', { token });
    if (!ws.ok) throw new Error(ws.data?.error || '读取司序云工作区失败');
    const currentSnap = ws.data.snapshot || {
      schema_version: 3, revision: 0, timezone: 'Asia/Shanghai',
      reference_time: new Date().toISOString(), sources: [],
      daily_window: null, routines_confirmed: false, routines: [],
      free_adjustments: [], events: [], tasks: [],
    };
    const { snapshot: mergedSnap, stats } = mergeCucCliIntoSnapshot(currentSnap, parsed);
    const sync = await apiJson(opts.api, '/api/v3/workspace/sync', {
      method: 'POST',
      token,
      body: { base_revision: ws.data.revision, snapshot: mergedSnap },
    });
    if (sync.status === 409) continue;
    if (!sync.ok) throw new Error(sync.data?.error || `同步失败（HTTP ${sync.status}）`);
    console.log(`云端同步成功（revision=${sync.data.revision}）：新增 ${stats.added.routines} 课/${stats.added.tasks} 作业/${stats.added.events} 考试，更新 ${stats.updated.routines} 课/${stats.updated.tasks} 作业`);
    return;
  }
  throw new Error('云端并发版本冲突次数过多，请稍后重试');
}

main().catch(err => {
  console.error('错误:', err.message || err);
  process.exit(1);
});
