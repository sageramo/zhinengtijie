// One client per workspace. Read live credentials and metadata only when dispatching.
import { snapshotForService } from './item-meta.js';

export function normalizeApiBase(value) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('请填写不含账号、查询参数或片段的HTTP/HTTPS服务地址。');
  return url.href.replace(/\/$/, '');
}

export function createServiceClient({ storage, getBase, getToken, getMeta, tell, connected, askAccessCode, fetch = globalThis.fetch }) {
  let healthBase = null;
  let health = null;
  let epoch = 0;
  function resetHealth() {
    epoch++;
    healthBase = null;
    health = null;
  }
  // 请求计时（第一阶段稳定性修复）：每次请求记下前端总耗时、后端 Server-Timing 与 X-Request-Id，保留最近 40 条，
  // 供定位“30 秒超时”到底慢在网络、冷启动还是计算（window.__sixuTraces；与后端日志用 X-Request-Id 对上）。
  const requestTraces = [];
  function traceRequest(entry) {
    requestTraces.push(entry);
    if (requestTraces.length > 40) requestTraces.shift();
  }

  async function request(path, body, base, timeoutMs = 30000, extraHeaders = {}, method = null) {
    // 快照里的创建时间字段只发给声明了 task_created_at_v1 的后端；旧后端会因 additionalProperties 拒收整单。
    if (body && typeof body === 'object' && body.snapshot && Array.isArray(body.snapshot.tasks)) {
      const supports = healthBase === base && Boolean(health?.capabilities?.includes('task_created_at_v1'));
      body = { ...body, snapshot: snapshotForService(body.snapshot, body.xieyi?.itemMeta ?? getMeta(), supports) };
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    const started = Date.now();
    const trace = { path: path.split('?')[0].replace(/(\/(?:inbox|subscriptions)\/)[^/]+/, '$1:id'), at: new Date(started).toISOString(), ms: null, server: '', request_id: '', status: 0, outcome: 'pending' };
    traceRequest(trace);
    try {
      const token = getToken();
      const authHeader = token && !extraHeaders.Authorization ? { Authorization: `Bearer ${token}` } : {};
      const headers = body === undefined ? { ...authHeader, ...extraHeaders } : { 'Content-Type': 'application/json', ...authHeader, ...extraHeaders };
      const fetchMethod = method || (body === undefined ? 'GET' : 'POST');
      const response = await fetch(`${base}${path}`, { method: fetchMethod, headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'omit', referrerPolicy: 'no-referrer', signal: controller.signal });
      const text = await response.text();
      trace.status = response.status;
      trace.request_id = response.headers?.get?.('X-Request-Id') || '';
      trace.server = response.headers?.get?.('Server-Timing') || '';
      let data;
      try { data = JSON.parse(text); } catch { throw new Error(`服务没有返回可读取的数据（HTTP ${response.status}），请检查服务地址。`); }
      if (!response.ok) throw Object.assign(new Error(data.error || `服务返回HTTP ${response.status}`), { code: data.code, status: response.status, serverWorkspace: data.server_workspace });
      trace.outcome = 'ok';
      return data;
    } catch (error) {
      trace.outcome = error.name === 'AbortError' ? 'timeout' : error instanceof TypeError ? 'network' : 'error';
      if (error.name === 'AbortError') throw new Error(`连接超时（等了 ${Math.round(timeoutMs / 1000)} 秒），请稍后重试；当前清单仍保留。`);
      // fetch rejects with a bare TypeError ("Failed to fetch", "Load failed") when the service cannot be reached.
      if (error instanceof TypeError) throw new Error('连不上计算服务，请检查网络后重试；线上服务闲置后需要约半分钟醒来。当前清单仍保留。');
      throw error;
    } finally { clearTimeout(timeout); trace.ms = Date.now() - started; }
  }
  // Model calls from the public site need the access code the author set on the server. It is asked
  // for once, kept in this browser, and sent only with model calls; a wrong one is asked again.
  const ACCESS_KEY = 'sixu.model-access';
  function savedAccessCode() { try { return storage?.getItem(ACCESS_KEY) || ''; } catch { return ''; } }
  async function modelRequest(path, body, base, timeoutMs) {
    let code = savedAccessCode();
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return await request(path, body, base, timeoutMs, code ? { 'X-Sixu-Access': code } : {});
      } catch (error) {
        if (!['access_code_required', 'access_code_invalid'].includes(error.code)) throw error;
        if (error.code === 'access_code_invalid') { try { storage?.removeItem(ACCESS_KEY); } catch { /* nothing kept */ } }
        if (attempt === 2) throw error;
        code = await askAccessCode(error.code === 'access_code_invalid');
        if (!code) throw new Error('没有输入访问口令，可以切回默认模式。');
        try { storage?.setItem(ACCESS_KEY, code); } catch { /* kept for this call only */ }
      }
    }
    throw new Error('访问口令不对，模型功能未调用。');
  }
  async function ensureHealth(base, { fresh = false } = {}) {
    if (!fresh && healthBase === base) return health;
    // The free server sleeps when idle; waking it takes about half a minute, so wait and say so.
    const generation = epoch;
    const current = () => generation === epoch && base === getBase();
    const slow = setTimeout(() => current() && tell('计算服务正在醒来（免费服务器闲置后第一次要等半分钟左右），请稍候…'), 4000);
    let result;
    try { result = await request('/api/health', undefined, base, 90000); } finally { clearTimeout(slow); }
    if (!Array.isArray(result.capabilities) || !result.capabilities.includes('time_layers_v3')) throw new Error('计算服务还不是四层时间版本（需要后端1.12或更新），请重启本地服务后再试。');
    if (current()) { healthBase = base; health = result; connected(result.version); }
    return result;
  }
  return { request, modelRequest, ensureHealth, resetHealth, traces: requestTraces, get online() { return Boolean(health?.ok); } };
}
