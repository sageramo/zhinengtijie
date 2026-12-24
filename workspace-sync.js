// Serialise reads and writes per signed-in session. Re-read local state at dispatch and after a merge.
// clean(): nothing here differs from the cloud copy last seen, so a silent push would only bump the revision.
// paths: which record this channel carries (the workspace by default; academic-sync.js brings its own).
// held(): the user still has to say which copy to keep; nothing is sent until then.
export function createWorkspaceSync({ session, payload, request, merge, saved, failed, clean = () => false, held = () => false, settled = () => {}, timers = globalThis, paths = { read: '/api/v3/workspace', write: '/api/v3/workspace/sync' } }) {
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
        if (held()) return;
        if ((silent || attempt) && clean()) return settled(silent);
        const body = { ...payload(), merge_strategy: 'strict' };
        let result;
        try {
          result = await request(paths.write, body, base, 20000);
        } catch (error) {
          if (!current()) return;
          if (error.status !== 409 || attempt) return failed(error, silent);
          const remote = error.serverWorkspace || await request(paths.read, undefined, base, 15000).catch(() => null);
          if (!current()) return;
          if (!remote || !Number.isInteger(remote.revision) || remote.revision < payload().base_revision) {
            return failed(error, silent);
          }
          merge(remote, silent);
          timers.clearTimeout(timer);
          continue;
        }
        if (current()) saved(result, silent, body);
        return;
      }
    }
    tail = tail.then(send, send);
    return tail;
  }
  /** Look at the cloud copy and merge it if it moved on; then send whatever is still only here. */
  function pull() {
    const { token, base } = session();
    if (!token) return Promise.resolve();
    const current = guard();
    async function look() {
      if (!current() || held()) return;
      const remote = await request(paths.read, undefined, base, 15000).catch(() => null);
      if (!current() || held() || !remote || !Number.isInteger(remote.revision)) return;
      if (remote.revision > payload().base_revision) merge(remote, true);
      if (!held() && !clean()) schedule();
    }
    tail = tail.then(look, look);
    return tail;
  }
  return { guard, reset, schedule, sync, pull };
}
