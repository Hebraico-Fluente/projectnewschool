/* #/session/:id — one lesson's notebook. Teachers write in it (autosaved);
   students who attended read it. */
import { api } from './api.js';
import { h, fmtDate, alertBox, metaLine } from './dom.js';
import { renderNotebook } from './notebook.js';
import { createAutosave } from './autosave.js';

export async function sessionView(view, { id }, me) {
  const r = await api('/api/learn/sessions/' + encodeURIComponent(id) + '/notebook');
  if (!r.ok) {
    view.replaceChildren(h('h1', { text: 'השיעור' }), alertBox(r.body.error || 'לא ניתן לפתוח את השיעור.'), h('p', {}, h('a', { href: '#/', text: 'חזרה לדף הבית' })));
    return;
  }
  const { cycle, session, unit, entries, canWrite } = r.body;
  const isStaff = me.role !== 'תלמיד';
  const statusEl = h('p', { id: 'save-status', class: 'status', role: 'status', 'aria-live': 'polite' });
  const back = isStaff ? '#/cycle/' + cycle.id : '#/';
  const bar = h('div', { class: 'sessionbar' },
    h('div', {},
      h('p', { class: 'crumbs' }, h('a', { href: back, text: cycle.title })),
      metaLine(['מפגש ' + session.n, session.date && fmtDate(session.date), cycle.status === 'archived' && 'בארכיון'])),
    h('div', { class: 'toolbar' },
      isStaff && unit ? h('button', { type: 'button', class: 'btn secondary', id: 'present-btn', text: 'מצב הצגה' }) : null,
      !isStaff && unit ? h('a', { class: 'btn', href: '#/homework/' + session.id, text: 'שיעורי בית' }) : null,
      canWrite ? statusEl : null));
  const holder = h('div');
  view.replaceChildren(bar, holder);
  if (!unit) {
    holder.append(h('p', { class: 'empty', text: 'עוד לא נבחרה יחידה לשיעור הזה.' }));
    return;
  }

  let saver = null;
  const revs = new Map(entries.map(e => [e.blockId + '|' + e.slotId, e.rev]));
  if (canWrite) {
    saver = createAutosave({ sessionId: session.id, api, revs });
    /* What is still queued from an earlier visit wins over the server copy
       in the fields — it is newer, and it is about to be sent. */
    const queued = saver.pendingValues();
    for (const e of entries) if (queued.has(e.blockId + '|' + e.slotId)) e.value = queued.get(e.blockId + '|' + e.slotId);
    for (const [k, v] of queued) if (!entries.find(e => e.blockId + '|' + e.slotId === k)) { const [blockId, slotId] = k.split('|'); entries.push({ blockId, slotId, value: v }); }
    saver.onStatus((state, text) => { statusEl.textContent = text; statusEl.className = 'status' + (state === 'error' ? ' bad' : state === 'saved' ? ' ok' : ''); });
    saver.onConflict((server, mine) => {
      const ta = holder.querySelector(`textarea[data-slot="${CSS.escape(server.blockId + '|' + server.slotId)}"]`);
      if (!ta) {
        /* The field is not on this page (the unit changed): never drop the
           text silently — show it so it can be copied. */
        holder.prepend(h('div', { class: 'conflict', role: 'alert' },
          h('p', { text: 'לא ניתן היה לשמור טקסט שכתבת, כי השדה כבר לא קיים בשיעור הזה. העתיקו אותו מכאן:' }),
          h('p', { class: 'answer', dir: 'auto', text: mine })));
        return;
      }
      const box = h('div', { class: 'conflict', role: 'alert' },
        h('p', { text: 'מישהו אחר שמר כאן גרסה אחרת בינתיים:' }),
        h('p', { class: 'answer', dir: 'auto', text: server.value || '(ריק)' }),
        h('div', { class: 'actions' },
          h('button', { type: 'button', class: 'btn secondary', text: 'להשאיר את מה שאני כתבתי', onclick: () => { saver.keepMine(server.blockId, server.slotId, mine); box.remove(); } }),
          h('button', { type: 'button', class: 'btn secondary', text: 'לקחת את הגרסה השמורה', onclick: () => { ta.value = server.value; box.remove(); } })));
      ta.after(box);
    });
  }
  const nb = renderNotebook(holder, {
    unit, entries, canWrite, language: cycle.language,
    onInput: saver ? (b, s, v) => saver.change(b, s, v) : null,
    onBlur: saver ? () => saver.flush() : null
  });
  const presentBtn = view.querySelector('#present-btn');
  if (presentBtn) presentBtn.addEventListener('click', async () => (await import('./present.js')).present(nb, cycle.language));
  return () => saver && saver.destroy();
}
