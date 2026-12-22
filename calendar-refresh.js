// A single owner for pending calculations and the last usable result of each week lately seen.
// No DOM or storage access. A reset is a new workspace, even within the same week.
const WEEKS = 8;
export function createCalendarRefresh({ context, ensureHealth, calculate, loading, success, failure, timers = globalThis }) {
  let sequence = 0;
  let timer;
  const kept = new Map(); // 每周各记一份：翻走再翻回来，连不上时还有得看

  function cancel() {
    timers.clearTimeout(timer);
    sequence++;
  }
  function reset() {
    cancel();
    kept.clear();
    loading(false);
  }
  function schedule() {
    cancel();
    timer = timers.setTimeout(run, 250);
  }
  async function run() {
    cancel();
    const ticket = sequence;
    const { base, account, week, revision } = context();
    const key = `${base}|${account || ''}|${week}`;
    const sameScope = other => other.base === base && other.account === account && other.week === week;
    const current = () => {
      const now = context();
      return ticket === sequence && sameScope(now) && now.revision === revision;
    };
    loading(true);
    try {
      await ensureHealth(base);
      if (!current()) return;
      const result = await calculate(base, week);
      if (!current()) return;
      kept.delete(key); kept.set(key, { revision, result, at: Date.now() });
      if (kept.size > WEEKS) kept.delete(kept.keys().next().value);
      success(result, week);
    } catch (error) {
      if (!current()) return;
      const keep = kept.get(key);
      failure(error, keep?.result ?? null, keep ? { at: keep.at, behind: keep.revision !== revision } : null);
    } finally {
      if (ticket === sequence) loading(false);
    }
  }
  return { schedule, run, reset };
}
