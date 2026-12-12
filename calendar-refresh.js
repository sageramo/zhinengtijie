// A single owner for pending calculations and the last usable result.
// No DOM or storage access. A reset is a new workspace, even within the same week.
export function createCalendarRefresh({ context, ensureHealth, calculate, loading, success, failure, timers = globalThis }) {
  let sequence = 0;
  let timer;
  let last = null;

  function cancel() {
    timers.clearTimeout(timer);
    sequence++;
  }
  function reset() {
    cancel();
    last = null;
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
      last = { base, account, week, revision, result, at: Date.now() };
      success(result, week);
    } catch (error) {
      if (!current()) return;
      const keep = last && sameScope(last) ? last : null;
      failure(error, keep?.result ?? null, keep ? { at: keep.at, behind: keep.revision !== revision } : null);
    } finally {
      if (ticket === sequence) loading(false);
    }
  }
  return { schedule, run, reset };
}
