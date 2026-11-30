/* Saves what the teacher types, without a save button.
   - Changes are debounced and sent in one batch.
   - Every pending change is written to localStorage first, so a dropped
     connection or a closed tab loses nothing; on the next load the queue is
     replayed.
   - Each field carries the rev it was edited from. A save that lost a race
     comes back as a conflict, and the page asks the teacher which to keep. */

const KEY = (id) => 'ns-learn-pending:' + id;
const RETRY_MS = 5000;

export function createAutosave({ sessionId, api, storage = localStorage, delay = 1500, revs = new Map() }) {
  let pending = load();
  let timer = null, retry = null, inFlight = false;
  const statusFns = [], conflictFns = [];

  function load() {
    try { return new Map(Object.entries(JSON.parse(storage.getItem(KEY(sessionId)) || '{}'))); } catch { return new Map(); }
  }
  function persist() {
    if (pending.size) storage.setItem(KEY(sessionId), JSON.stringify(Object.fromEntries(pending)));
    else storage.removeItem(KEY(sessionId));
  }
  const status = (state, text) => statusFns.forEach(f => f(state, text));
  const time = () => new Intl.DateTimeFormat('he-IL', { hour: '2-digit', minute: '2-digit' }).format(new Date());

  function schedule(ms = delay) { clearTimeout(timer); timer = setTimeout(flush, ms); }

  function change(blockId, slotId, value) {
    const k = blockId + '|' + slotId;
    const prev = pending.get(k);
    pending.set(k, { blockId, slotId, value, rev: prev ? prev.rev : (revs.get(k) || 0) });
    persist();
    status('dirty', 'שינויים לא שמורים…');
    schedule();
  }

  async function flush() {
    clearTimeout(timer);
    if (inFlight || !pending.size) return;
    inFlight = true;
    const batch = [...pending.values()].slice(0, 50);
    status('saving', 'שומר…');
    const r = await api('/api/learn/sessions/' + sessionId + '/entries', { method: 'PUT', body: { entries: batch } });
    inFlight = false;
    if (r.status === 0 || r.status >= 500) {
      status('error', 'לא נשמר — מנסה שוב');
      clearTimeout(retry); retry = setTimeout(flush, RETRY_MS);
      return;
    }
    if (r.status === 401) {
      /* Signed out mid-class: keep everything queued, keep trying, and say
         so. Signing in again (another tab) lets the next retry through. */
      status('error', 'לא נשמר — צריך להתחבר מחדש (מה שכתבת שמור בדפדפן)');
      clearTimeout(retry); retry = setTimeout(flush, RETRY_MS);
      return;
    }
    if (r.status !== 200 && r.status !== 409) {
      /* Refused (archived, no permission, a field the server no longer
         knows): stop retrying but never throw the text away — it stays
         queued in the browser and in the field. */
      status('error', 'לא נשמר — ' + (r.body.error || 'שגיאה') + ' (מה שכתבת שמור בדפדפן)');
      return;
    }
    for (const s of r.body.saved || []) {
      const k = s.blockId + '|' + s.slotId;
      revs.set(k, s.rev);
      const p = pending.get(k);
      /* Typed again while this batch was in the air: keep the newer value, rebased. */
      if (p && batch.find(b => b.blockId === s.blockId && b.slotId === s.slotId && b.value === p.value)) pending.delete(k);
      else if (p) p.rev = s.rev;
    }
    for (const c of r.body.conflicts || []) {
      const k = c.blockId + '|' + c.slotId;
      const mine = pending.get(k);
      pending.delete(k);
      revs.set(k, c.rev);
      conflictFns.forEach(f => f(c, mine ? mine.value : ''));
    }
    persist();
    if (pending.size) schedule(200);
    else status('saved', 'נשמר · ' + time());
  }

  /* Keep my version after a conflict: resend it on top of the server's rev. */
  function keepMine(blockId, slotId, value) { change(blockId, slotId, value); }

  const onOnline = () => { if (pending.size) flush(); };
  const onHide = () => { if (document.visibilityState === 'hidden' && pending.size) flush(); };
  addEventListener('online', onOnline);
  document.addEventListener('visibilitychange', onHide);
  if (pending.size) setTimeout(flush, 0);

  return {
    change, flush, keepMine,
    hasPending: () => pending.size > 0,
    pendingValues: () => new Map([...pending].map(([k, v]) => [k, v.value])),
    onStatus(fn) { statusFns.push(fn); }, onConflict(fn) { conflictFns.push(fn); },
    destroy() { clearTimeout(timer); clearTimeout(retry); removeEventListener('online', onOnline); document.removeEventListener('visibilitychange', onHide); }
  };
}
