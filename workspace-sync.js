// Serialise writes per signed-in session. Re-read local state at dispatch and after a merge.
export function createWorkspaceSync({ session, payload, request, merge, saved, failed, timers = globalThis }) {
  let tail = Promise.resolve();
  let timer;
  let generation = 0;

  function reset() {
    generation++;
    timers.clearTimeout(timer);
    tail = Promise.resolve();
  }
  function guard() {
    const epoch = generation;
    const { token, base } = session();
    return () => epoch === generation && session().token === token && session().base === base;
  }
  function schedule() {
    if (!session().token) return;
    timers.clearTimeout(timer);
    const current = guard();
    timer = timers.setTimeout(() => { if (current()) sync({ silent: true }); }, 900);
  }
  function sync({ silent = false } = {}) {
    const { token, base } = session();
    if (!token) return Promise.resolve();
    const current = guard();
    timers.clearTimeout(timer);
    async function send() {
      for (let attempt = 0; attempt < 2 && current(); attempt++) {
        let result;
        try {
          result = await request('/api/v3/workspace/sync', { ...payload(), merge_strategy: 'strict' }, base, 20000);
        } catch (error) {
          if (!current()) return;
          if (error.status !== 409 || attempt) return failed(error, silent);
          const remote = error.serverWorkspace || await request('/api/v3/workspace', undefined, base, 15000).catch(() => null);
          if (!current()) return;
          if (!remote || !Number.isInteger(remote.revision) || remote.revision < payload().base_revision) {
            return failed(error, silent);
          }
          merge(remote, silent);
          timers.clearTimeout(timer);
          continue;
        }
        if (current()) saved(result, silent);
        return;
      }
    }
    tail = tail.then(send, send);
    return tail;
  }
  return { guard, reset, schedule, sync };
}
