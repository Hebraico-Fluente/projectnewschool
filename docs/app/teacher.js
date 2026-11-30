/* The teacher's area: my cycles and today's lessons; a cycle page with
   each session's unit, attendance and the feedback asked for once a lesson
   was held. Also opened by managers (same API, wider rights). */
import { api } from './api.js';
import { h, fmtDate, alertBox, metaLine } from './dom.js';

const sessionLine = (s) => 'מפגש ' + s.n + (s.date ? ', ' + fmtDate(s.date) : '') + (s.unitTitle ? ': ' + s.unitTitle : '');
const STATUS = { planned: 'מתוכנן', held: 'התקיים', cancelled: 'בוטל', running: 'פעיל', archived: 'בארכיון' };

export async function teacherHome(view) {
  const r = await api('/api/learn/me/teaching');
  if (!r.ok) { view.replaceChildren(alertBox(r.body.error || 'לא ניתן לטעון.')); return; }
  const { today, awaitingFeedback, cycles } = r.body;
  view.replaceChildren(
    h('h1', { text: 'הסייקלים שלי' }),
    today.length ? h('section', { class: 'card', 'aria-labelledby': 'today-h' },
      h('h2', { id: 'today-h', text: 'היום' }),
      h('ul', { class: 'rows' }, today.map(s => h('li', {},
        h('span', { dir: 'auto', text: s.cycleTitle + ', ' + sessionLine(s) }),
        h('span', { class: 'toolbar' }, h('a', { class: 'btn', href: '#/session/' + s.id, text: 'פתיחת המחברת' }), h('a', { href: '#/cycle/' + s.cycleId, text: 'נוכחות ומשוב' })))))) : null,
    awaitingFeedback.length ? h('section', { class: 'card', 'aria-labelledby': 'fb-h' },
      h('h2', { id: 'fb-h', text: 'מחכים למשוב שלך' }),
      h('ul', { class: 'rows' }, awaitingFeedback.map(s => h('li', {}, h('a', { href: '#/cycle/' + s.cycleId, dir: 'auto', text: s.cycleTitle + ', ' + sessionLine(s) }))))) : null,
    cycles.length ? h('ul', { class: 'cards', role: 'list' }, cycles.map(c => h('li', { class: 'card' },
      h('h2', {}, h('a', { href: '#/cycle/' + c.id, dir: 'auto', text: c.title })),
      metaLine([STATUS[c.status], c.startDate && fmtDate(c.startDate) + '–' + fmtDate(c.endDate)]))))
      : h('p', { class: 'empty', text: 'עוד אין לך סייקלים. כשתשובץ/י, הם יופיעו כאן.' }));
}

function attendanceSheet(session, statusEl) {
  const box = h('fieldset', { class: 'attendance' }, h('legend', { text: 'נוכחות · מפגש ' + session.n }), h('p', { class: 'loading', text: 'טוען…' }));
  api('/api/learn/sessions/' + session.id + '/attendance').then(r => {
    box.querySelector('.loading').remove();
    if (!r.ok) { box.append(alertBox(r.body.error || 'לא ניתן לטעון נוכחות.')); return; }
    if (!r.body.sheet.length) box.append(h('p', { class: 'empty', text: 'אין תלמידים רשומים לסייקל.' }));
    for (const st of r.body.sheet) {
      const id = 'att-' + session.id + '-' + st.userId;
      const cb = h('input', { type: 'checkbox', id, checked: st.present === true });
      cb.addEventListener('change', async () => {
        statusEl.textContent = 'שומר…';
        const s = await api('/api/learn/sessions/' + session.id + '/attendance', { method: 'PUT', body: { marks: [{ userId: st.userId, present: cb.checked }] } });
        statusEl.textContent = s.ok ? 'הנוכחות נשמרה' : 'לא נשמר — ' + (s.body.error || 'נסו שוב');
      });
      box.append(h('div', { class: 'toggle' }, cb, h('label', { for: id, text: st.name })));
    }
  });
  return box;
}

function feedbackForm(session, statusEl) {
  const fid = 'fb-' + session.id;
  const how = h('textarea', { id: fid + '-how', rows: 3, dir: 'auto', required: true });
  const issue = h('input', { type: 'checkbox', id: fid + '-issue' });
  const note = h('textarea', { id: fid + '-note', rows: 2, dir: 'auto' });
  const noteField = h('div', { class: 'field', hidden: true }, h('label', { for: note.id, text: 'מה הבעיה ואיפה?' }), note);
  issue.addEventListener('change', () => { noteField.hidden = !issue.checked; });
  const form = h('form', { class: 'feedback', 'aria-label': 'משוב על מפגש ' + session.n },
    h('div', { class: 'field' }, h('label', { for: how.id, text: 'איך השיעור הלך?' }), how),
    h('div', { class: 'toggle' }, issue, h('label', { for: issue.id, text: 'יש בעיה בחומר' })), noteField,
    h('button', { type: 'submit', class: 'btn', text: 'שליחת משוב' }));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!how.value.trim()) { statusEl.textContent = 'כתבו כמה מילים על השיעור.'; how.focus(); return; }
    statusEl.textContent = 'שולח…';
    const r = await api('/api/learn/sessions/' + session.id + '/feedback', { method: 'POST', body: { howItWent: how.value, materialIssue: issue.checked, materialNote: note.value } });
    statusEl.textContent = r.ok ? 'המשוב נשמר. תודה!' : 'לא נשלח — ' + (r.body.error || 'נסו שוב');
  });
  return form;
}

function sessionCard(cycle, s, canEdit) {
  const statusEl = h('p', { class: 'status', role: 'status', 'aria-live': 'polite' });
  const panel = h('div');
  const sel = h('select', { id: 'unit-' + s.id, disabled: !canEdit },
    h('option', { value: '', text: '— לא נבחרה —' }),
    cycle.units.map(u => h('option', { value: u.id, selected: u.id === s.unitId, text: u.n + '. ' + u.title })));
  sel.addEventListener('change', async () => {
    const r = await api('/api/learn/sessions/' + s.id, { method: 'PATCH', body: { unitId: sel.value || null } });
    statusEl.textContent = r.ok ? 'היחידה נשמרה' : 'לא נשמר — ' + (r.body.error || '');
    if (r.ok) Object.assign(s, r.body.session);
  });
  const held = h('button', { type: 'button', class: 'btn secondary', text: 'השיעור התקיים', disabled: !canEdit || s.status === 'held' });
  held.addEventListener('click', async () => {
    const r = await api('/api/learn/sessions/' + s.id, { method: 'PATCH', body: { status: 'held' } });
    if (!r.ok) { statusEl.textContent = 'לא נשמר — ' + (r.body.error || ''); return; }
    s.status = 'held'; held.disabled = true; stateTag.textContent = STATUS.held;
    panel.replaceChildren(feedbackForm(s, statusEl));
    panel.querySelector('textarea').focus();
  });
  const att = h('button', { type: 'button', class: 'btn secondary', text: 'נוכחות', 'aria-expanded': 'false' });
  att.addEventListener('click', () => {
    const open = att.getAttribute('aria-expanded') === 'true';
    att.setAttribute('aria-expanded', String(!open));
    panel.replaceChildren(open ? '' : attendanceSheet(s, statusEl));
  });
  const fbBtn = h('button', { type: 'button', class: 'link', text: 'משוב על השיעור' });
  const hwBtn = h('button', { type: 'button', class: 'link', text: 'תוצאות שיעורי בית' });
  hwBtn.addEventListener('click', async () => {
    const x = await api('/api/learn/sessions/' + s.id + '/homework/results');
    if (!x.ok) { panel.replaceChildren(alertBox(x.body.error || 'לא ניתן לטעון.')); return; }
    panel.replaceChildren(h('div', { class: 'hw-results' },
      h('h4', { text: 'מי עשה (' + x.body.total + ' שאלות)' }),
      x.body.students.length ? h('ul', { class: 'rows' }, x.body.students.map(p => h('li', {}, h('span', { text: p.name }), h('span', { class: 'meta-line', text: p.correct + ' נכונות מתוך ' + p.answered + ' שנענו' })))) : h('p', { class: 'empty', text: 'עוד אף אחד לא התחיל.' }),
      x.body.mistakes.length ? h('h4', { text: 'הטעויות הנפוצות בכיתה' }) : null,
      x.body.mistakes.length ? h('ul', { class: 'rows' }, x.body.mistakes.map(m => h('li', {}, h('span', { dir: 'auto', text: m.prompt + ' → ' + m.answer }), h('span', { class: 'tag teacher', text: m.wrong + ' טעויות' })))) : null));
  });
  fbBtn.addEventListener('click', () => panel.replaceChildren(feedbackForm(s, statusEl)));
  const stateTag = h('span', { class: 'tag', text: STATUS[s.status] || s.status });
  return h('li', { class: 'card', 'data-session-id': s.id },
    h('h3', {}, 'מפגש ' + s.n, s.date ? h('span', { class: 'tag', text: fmtDate(s.date) }) : null, stateTag),
    h('div', { class: 'field' }, h('label', { for: sel.id, text: 'יחידה למפגש ' + s.n }), sel),
    h('div', { class: 'toolbar' },
      s.unitId ? h('a', { class: 'btn', href: '#/session/' + s.id, text: 'פתיחת המחברת' }) : null,
      canEdit ? att : null, canEdit ? held : null, canEdit && s.status === 'held' ? fbBtn : null, s.status === 'held' && s.unitId ? hwBtn : null),
    panel, statusEl);
}

export async function cycleView(view, { id }, me) {
  const r = await api('/api/learn/cycles/' + encodeURIComponent(id));
  if (!r.ok) { view.replaceChildren(h('h1', { text: 'סייקל' }), alertBox(r.body.error || 'לא ניתן לפתוח את הסייקל.')); return; }
  const c = r.body.cycle;
  const manager = me.role === 'אדמין' || me.role === 'מנהל פדגוגי';
  const canEditFor = (s) => c.status !== 'archived' && (manager || c.teacherId === me.id || s.teacherId === me.id);
  view.replaceChildren(
    h('p', { class: 'crumbs' }, h('a', { href: manager ? '#/admin/cycles' : '#/', text: manager ? 'כל הסייקלים' : 'הסייקלים שלי' })),
    h('h1', { dir: 'auto', text: c.title }),
    metaLine([STATUS[c.status], c.teacherName, c.startDate && fmtDate(c.startDate) + '–' + fmtDate(c.endDate), c.students.length + ' תלמידים']),
    c.sessions.length ? h('ol', { class: 'cards', role: 'list' }, c.sessions.map(s => sessionCard(c, s, canEditFor(s))))
      : h('p', { class: 'empty', text: 'עוד לא נקבעו מפגשים לסייקל הזה.' }));
}
