/* The admin area (אדמין, מנהל פדגוגי): overview, cycles, master notebooks,
   levels, feedback. Every action goes through the learn API, which checks
   the role again. */
import { api } from './api.js';
import { h, fmtDate, alertBox, metaLine } from './dom.js';
import { renderNotebook } from './notebook.js';

const MANAGERS = ['אדמין', 'מנהל פדגוגי'];
const STATUS = { planned: 'מתוכנן', running: 'פעיל', archived: 'בארכיון', held: 'התקיים', cancelled: 'בוטל' };
const KIND = { cycle: 'סייקל', corporate: 'קורס לארגון', course: 'קורס מחוץ לסייקלים' };
const TABS = [['', 'סקירה'], ['/cycles', 'סייקלים'], ['/templates', 'מחברות'], ['/levels', 'רמות'], ['/feedback', 'משובים']];

function nav(path) {
  const top = '/' + (path.split('/')[1] || '');
  return h('nav', { class: 'tabs', 'aria-label': 'ניהול' }, TABS.map(([p, label]) =>
    h('a', { href: '#/admin' + p, 'aria-current': (p || '/') === top ? 'page' : null, text: label })));
}
const status = () => h('p', { class: 'status', role: 'status', 'aria-live': 'polite' });
function field(label, control) { control.id = control.id || 'f-' + Math.random().toString(36).slice(2, 8); return h('div', { class: 'field' }, h('label', { for: control.id, text: label }), control); }
const select = (opts, value) => h('select', {}, opts.map(([v, t]) => h('option', { value: v, selected: v === value, text: t })));

export async function adminView(view, { path }, me) {
  if (MANAGERS.indexOf(me.role) < 0) {
    view.replaceChildren(h('h1', { text: 'אין הרשאה' }), h('p', { text: 'אזור הניהול שמור להנהלה הפדגוגית.' }), h('p', {}, h('a', { href: '#/', text: 'לדף הבית שלי' })));
    return;
  }
  const [clean] = (path || '/').split('?');
  const parts = clean.split('/').filter(Boolean);
  const body = h('div');
  view.replaceChildren(nav(clean), body);
  if (!parts.length) return overview(body);
  if (parts[0] === 'cycles' && parts[1] === 'new') return newCycle(body);
  if (parts[0] === 'cycles' && parts[1]) return cyclePage(body, parts[1]);
  if (parts[0] === 'cycles') return cyclesList(body, (path.split('?')[1] || '').replace('tab=', ''));
  if (parts[0] === 'templates' && parts[1]) return templatePage(body, parts[1]);
  if (parts[0] === 'templates') return templatesList(body);
  if (parts[0] === 'levels') return levelsPage(body);
  if (parts[0] === 'feedback') return feedbackPage(body);
  body.append(h('h1', { text: 'הדף לא נמצא' }));
}

async function overview(body) {
  const r = await api('/api/learn/overview');
  if (!r.ok) return body.append(alertBox(r.body.error || 'לא ניתן לטעון.'));
  const { cycles, totals } = r.body;
  body.append(h('h1', { text: 'סקירה' }),
    h('div', { class: 'stats' },
      h('div', { class: 'stat' }, h('b', { text: String(totals.running) }), h('span', { text: 'סייקלים וקורסים פעילים' })),
      h('div', { class: 'stat' }, h('b', { text: String(totals.held) }), h('span', { text: 'מפגשים שהתקיימו' })),
      h('div', { class: 'stat' }, h('b', { text: String(totals.students) }), h('span', { text: 'שיבוצי תלמידים' })),
      h('div', { class: 'stat' }, h('b', { text: String(totals.openFlags) }), h('a', { href: '#/admin/templates', text: 'בעיות פתוחות בחומר' }))),
    h('h2', { class: 'section-title', text: 'סייקלים שלא בארכיון' }),
    cycles.length ? h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, ['סייקל', 'מורה', 'מפגשים שהתקיימו', 'נוכחות', 'משוב אחרון', 'בעיות בחומר'].map(t => h('th', { scope: 'col', text: t })))),
      h('tbody', {}, cycles.map(c => h('tr', {},
        h('td', {}, h('a', { href: '#/admin/cycles/' + c.id, dir: 'auto', text: c.title }), ' ', h('span', { class: 'tag', text: STATUS[c.status] }), c.kind !== 'cycle' ? h('span', { class: 'tag', text: KIND[c.kind] }) : null),
        h('td', { text: c.teacher }), h('td', { text: c.held + ' / ' + c.planned }),
        h('td', { text: c.attendancePct == null ? '—' : c.attendancePct + '%' }),
        h('td', { text: c.lastFeedbackAt ? new Date(c.lastFeedbackAt).toLocaleDateString('he-IL') : '—' }),
        h('td', { text: String(c.openFlags) }))))))
      : h('p', { class: 'empty', text: 'אין עדיין סייקלים. ', }, h('a', { href: '#/admin/cycles/new', text: 'פתיחת סייקל ראשון' })));
}

async function cyclesList(body, tab) {
  const tabs = [['', 'סייקלים פעילים'], ['outside', 'קורסים מחוץ לסייקלים'], ['archive', 'ארכיון']];
  const r = await api('/api/learn/cycles');
  if (!r.ok) return body.append(alertBox(r.body.error || 'לא ניתן לטעון.'));
  const list = r.body.cycles.filter(c => tab === 'archive' ? c.status === 'archived'
    : c.status !== 'archived' && (tab === 'outside' ? c.kind !== 'cycle' : c.kind === 'cycle'));
  body.append(h('h1', { text: 'סייקלים' }),
    h('div', { class: 'toolbar' }, h('a', { class: 'btn', href: '#/admin/cycles/new', text: 'סייקל חדש' })),
    h('nav', { class: 'tabs', 'aria-label': 'סוג' }, tabs.map(([t, label]) => h('a', { href: '#/admin/cycles' + (t ? '?tab=' + t : ''), 'aria-current': t === tab ? 'page' : null, text: label }))),
    list.length ? h('ul', { class: 'rows' }, list.map(c => h('li', {},
      h('a', { href: '#/admin/cycles/' + c.id, dir: 'auto', text: c.title }),
      metaLine([KIND[c.kind], STATUS[c.status], c.teacherName, c.startDate && fmtDate(c.startDate)]))))
      : h('p', { class: 'empty', text: 'אין כאן כלום עדיין.' }));
}

async function newCycle(body) {
  const [lv, tp, tc] = await Promise.all([api('/api/learn/levels'), api('/api/learn/templates'), api('/api/learn/teachers')]);
  if (!lv.ok || !tp.ok || !tc.ok) return body.append(alertBox('לא ניתן לטעון את הנתונים לטופס.'));
  const published = tp.body.templates.filter(t => t.everPublished);
  const kind = select(Object.entries(KIND), 'cycle');
  const level = select([['', '— בלי רמה —'], ...lv.body.levels.map(l => [l.id, l.title + ' (' + l.slug + ')'])], '');
  const tpl = select([['', '— בחרו מחברת —'], ...published.map(t => [t.id, t.title])], '');
  const teacher = select([['', '— בחרו מורה —'], ...tc.body.teachers.map(t => [t.id, t.role === 'מורה' ? t.name : t.name + ' (' + t.role + ')'])], '');
  const title = h('input', { type: 'text', maxlength: 200, dir: 'auto' }), client = h('input', { type: 'text', maxlength: 200 });
  const start = h('input', { type: 'date' }), end = h('input', { type: 'date' });
  const st = status();
  const form = h('form', {},
    field('סוג', kind), field('רמה', level), field('מחברת', tpl), field('מורה', teacher),
    h('p', { class: 'login-hint', style: 'text-align:start;margin-top:-8px' }, 'המורה לא ברשימה? ', h('a', { href: '/dashboard', text: 'יצירת חשבון מורה בחדר המורים' }), ' (משתמשים ← משתמש חדש, תפקיד מורה).'),
    field('שם הסייקל', title),
    field('לקוח (לקורס לארגון)', client), field('תאריך התחלה', start), field('תאריך סיום', end),
    h('button', { type: 'submit', class: 'btn', text: 'פתיחת הסייקל' }), st);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    st.textContent = 'פותח…';
    const r = await api('/api/learn/cycles', { method: 'POST', body: { kind: kind.value, levelId: level.value || null, templateId: tpl.value, teacherId: teacher.value, title: title.value, client: client.value, startDate: start.value, endDate: end.value } });
    if (!r.ok) { st.textContent = r.body.error || 'לא נפתח.'; return; }
    location.hash = '#/admin/cycles/' + r.body.cycle.id;
  });
  body.append(h('h1', { text: 'סייקל חדש' }));
  if (!published.length) body.append(alertBox('אין עדיין מחברת שפורסמה. קודם מייבאים ומפרסמים מחברת.'));
  body.append(form);
}

async function cyclePage(body, id, flash = '') {
  const r = await api('/api/learn/cycles/' + encodeURIComponent(id));
  if (!r.ok) return body.append(alertBox(r.body.error || 'הסייקל לא נמצא.'));
  const c = r.body.cycle;
  const st = status();
  st.textContent = flash;
  const setStatus = async (s) => {
    const x = await api('/api/learn/cycles/' + c.id, { method: 'PATCH', body: { status: s } });
    if (!x.ok) { st.textContent = x.body.error || 'לא נשמר'; return; }
    body.replaceChildren();
    cyclePage(body, id, 'נשמר. מצב הסייקל: ' + STATUS[s]);
  };
  const names = h('textarea', { rows: 4, dir: 'auto' });
  const codes = h('div');
  const addForm = h('form', {}, field('שמות תלמידים חדשים (שם בכל שורה)', names), h('button', { type: 'submit', class: 'btn secondary', text: 'הוספת תלמידים' }));
  addForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const list = names.value.split('\n').map(s => s.trim()).filter(Boolean);
    if (!list.length) return;
    const x = await api('/api/learn/cycles/' + c.id + '/students', { method: 'POST', body: { newNames: list } });
    if (!x.ok) { st.textContent = x.body.error || 'לא נוסף.'; return; }
    names.value = '';
    codes.replaceChildren(h('div', { class: 'card codes', role: 'status' },
      h('h3', { text: 'קודי כניסה — מוצגים פעם אחת, העבירו אותם לתלמידים' }),
      h('ul', { class: 'rows' }, x.body.created.map(s => h('li', {}, h('span', { text: s.name }), h('code', { dir: 'ltr', text: s.code || 'אין קוד — הגדירו STUDENT_CODE_PEPPER' }))))));
    studentsList.replaceChildren(...[...c.students, ...x.body.created].map(s => h('li', { text: s.name })));
    c.students.push(...x.body.created);
  });
  const studentsList = h('ul', { class: 'rows' }, c.students.map(s => h('li', { text: s.name })));
  const date = h('input', { type: 'date' });
  const sessForm = h('form', { class: 'toolbar' }, field('תאריך מפגש חדש', date), h('button', { type: 'submit', class: 'btn secondary', text: 'הוספת מפגש' }));
  const sessList = h('ol', { class: 'rows' }, c.sessions.map(sessRow));
  function sessRow(s) {
    return h('li', { 'data-session-row': s.id }, h('span', {}, h('b', { text: 'מפגש ' + s.n }), ' ', h('span', { text: fmtDate(s.date) || 'בלי תאריך' }), s.unitTitle ? h('span', { dir: 'auto', text: ', ' + s.unitTitle }) : null),
      h('span', { class: 'meta-line' }, STATUS[s.status] + (s.unitId ? ' · ' : ''), s.unitId ? h('a', { href: '#/session/' + s.id, text: 'מחברת' }) : null));
  }
  sessForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const x = await api('/api/learn/cycles/' + c.id + '/sessions', { method: 'POST', body: { date: date.value } });
    if (!x.ok) { st.textContent = x.body.error || 'לא נוסף.'; return; }
    sessList.append(sessRow(x.body.session));
    st.textContent = 'המפגש נוסף';
  });
  body.append(
    h('p', { class: 'crumbs' }, h('a', { href: '#/admin/cycles', text: 'כל הסייקלים' })),
    h('h1', { dir: 'auto', text: c.title }),
    metaLine([KIND[c.kind], STATUS[c.status], c.teacherName, c.client, c.startDate && fmtDate(c.startDate) + '–' + fmtDate(c.endDate)]),
    h('div', { class: 'toolbar' },
      c.status === 'planned' ? h('button', { type: 'button', class: 'btn', text: 'הפעלת הסייקל', onclick: () => setStatus('running') }) : null,
      c.status !== 'archived' ? h('button', { type: 'button', class: 'btn secondary', text: 'העברה לארכיון', onclick: () => setStatus('archived') })
        : h('button', { type: 'button', class: 'btn secondary', text: 'פתיחה מחדש', onclick: () => setStatus('running') }),
      h('a', { href: '#/cycle/' + c.id, text: 'נוכחות, יחידות ומשוב' })),
    st,
    h('div', { class: 'cards' },
      h('section', { class: 'card', 'aria-labelledby': 'st-h' }, h('h2', { id: 'st-h', text: 'תלמידים (' + c.students.length + ')' }), studentsList, c.status !== 'archived' ? addForm : null, codes),
      h('section', { class: 'card', 'aria-labelledby': 'ss-h' }, h('h2', { id: 'ss-h', text: 'מפגשים' }), sessList, c.status !== 'archived' ? sessForm : null)));
}

async function templatesList(body) {
  const [r, f] = await Promise.all([api('/api/learn/templates'), api('/api/learn/flags')]);
  if (!r.ok) return body.append(alertBox(r.body.error || 'לא ניתן לטעון.'));
  const open = (f.body.flags || []).filter(x => x.status === 'open');
  body.append(h('h1', { text: 'מחברות־אם' }),
    h('p', { class: 'meta-line', text: 'ייבוא מחברת חדשה נעשה עם scripts/import-notebook.mjs (ראו LEARN.md). כאן בודקים, מפרסמים ומטפלים בבעיות.' }),
    r.body.templates.length ? h('ul', { class: 'rows' }, r.body.templates.map(t => h('li', { 'data-template-id': t.id },
      h('a', { href: '#/admin/templates/' + t.id, dir: 'auto', text: t.title }),
      metaLine([t.languageCode, 'גרסה ' + t.rev, t.everPublished ? 'פורסמה גרסה ' + t.publishedRev : 'לא פורסם', t.dirty && t.everPublished ? 'יש שינויים שלא פורסמו' : '',
        open.filter(x => x.templateId === t.id).length + ' בעיות פתוחות']))))
      : h('p', { class: 'empty', text: 'עוד לא יובאו מחברות.' }));
}

async function templatePage(body, id) {
  const [r, lg] = await Promise.all([api('/api/learn/templates/' + encodeURIComponent(id)), api('/api/learn/languages')]);
  if (!r.ok) return body.append(alertBox(r.body.error || 'המחברת לא נמצאה.'));
  const t = r.body.template, flags = r.body.flags;
  const lang = (lg.body.languages || []).find(l => l.code === t.languageCode) || { code: t.languageCode, dir: 'ltr' };
  const st = status();
  const units = t.draft.units || [];
  const unitSel = select(units.map(u => [u.id, u.n + '. ' + u.title]), units[0] && units[0].id);
  const preview = h('div');
  const show = () => { const u = units.find(x => x.id === unitSel.value); if (u) renderNotebook(preview, { unit: u, entries: [], canWrite: false, language: { code: lang.code, dir: lang.dir } }); };
  unitSel.addEventListener('change', show);
  const pub = h('button', { type: 'button', class: 'btn', text: 'פרסום', disabled: !t.dirty && t.everPublished });
  pub.addEventListener('click', async () => {
    const x = await api('/api/learn/templates/' + t.id + '/publish', { method: 'POST', body: { rev: t.rev } });
    st.textContent = x.ok ? 'פורסם — סייקלים חדשים ייפתחו מהגרסה הזו' : (x.body.error || 'לא פורסם');
    if (x.ok) pub.disabled = true;
  });
  const flagList = h('ul', { class: 'rows' }, flags.map(f => {
    const btn = f.status === 'open' ? h('button', { type: 'button', class: 'link', text: 'סימון כטופל' }) : null;
    if (btn) btn.addEventListener('click', async () => { const x = await api('/api/learn/flags/' + f.id, { method: 'PATCH', body: { status: 'resolved' } }); if (x.ok) { btn.replaceWith(h('span', { class: 'tag', text: 'טופל' })); } });
    return h('li', {}, h('span', { dir: 'auto' }, (f.blockId ? f.blockId + ' · ' : '') + f.note), h('span', { class: 'meta-line' }, f.byName + ' · ', btn || h('span', { class: 'tag', text: 'טופל' })));
  }));
  body.append(h('p', { class: 'crumbs' }, h('a', { href: '#/admin/templates', text: 'כל המחברות' })),
    h('h1', { dir: 'auto', text: t.title }),
    metaLine(['גרסה ' + t.rev, t.everPublished ? 'פורסמה גרסה ' + t.publishedRev : 'לא פורסם', t.source.drive_id ? 'מקור: Drive ' + t.source.drive_id : '']),
    h('div', { class: 'toolbar' }, pub), st,
    h('section', { class: 'card', 'aria-labelledby': 'fl-h' }, h('h2', { id: 'fl-h', text: 'בעיות בחומר (' + flags.filter(f => f.status === 'open').length + ' פתוחות)' }), flags.length ? flagList : h('p', { class: 'empty', text: 'אין דיווחים.' })),
    h('h2', { class: 'section-title', text: 'תצוגה מקדימה (כפי שהמורה רואה)' }), field('יחידה', unitSel), preview);
  show();
}

async function levelsPage(body) {
  const [lv, lg] = await Promise.all([api('/api/learn/levels'), api('/api/learn/languages')]);
  if (!lv.ok) return body.append(alertBox(lv.body.error || 'לא ניתן לטעון.'));
  const names = new Map(lg.body.languages.map(l => [l.code, l.nameHe]));
  const list = h('ul', { class: 'rows' }, lv.body.levels.map(l => h('li', {}, h('span', { dir: 'auto', text: l.title }), metaLine([names.get(l.languageCode), l.slug, l.cefr]))));
  const lang = select(lg.body.languages.map(l => [l.code, l.nameHe]), 'es');
  const slug = h('input', { type: 'text', pattern: '[a-z0-9-]+', dir: 'ltr', placeholder: 'es-1' });
  const title = h('input', { type: 'text', dir: 'auto' }), cefr = h('input', { type: 'text', dir: 'ltr', placeholder: 'A1' });
  const st = status();
  const form = h('form', {}, field('שפה', lang), field('קוד רמה', slug), field('שם הרמה', title), field('רמת CEFR (לא חובה)', cefr), h('button', { type: 'submit', class: 'btn', text: 'יצירת רמה' }), st);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const x = await api('/api/learn/levels', { method: 'POST', body: { languageCode: lang.value, slug: slug.value, title: title.value, cefr: cefr.value } });
    st.textContent = x.ok ? 'הרמה נוצרה' : (x.body.error || 'לא נוצרה');
    if (x.ok) { list.append(h('li', {}, h('span', { text: x.body.level.title }), metaLine([names.get(x.body.level.languageCode), x.body.level.slug]))); form.reset(); }
  });
  body.append(h('h1', { text: 'שפות ורמות' }), list.children.length ? list : h('p', { class: 'empty', text: 'עוד אין רמות.' }), h('h2', { class: 'section-title', text: 'רמה חדשה' }), form);
  if (!list.isConnected) body.insertBefore(list, body.querySelector('.section-title'));
}

async function feedbackPage(body) {
  const r = await api('/api/learn/feedback');
  if (!r.ok) return body.append(alertBox(r.body.error || 'לא ניתן לטעון.'));
  body.append(h('h1', { text: 'משובים ממורים' }),
    r.body.feedback.length ? h('ul', { class: 'cards', role: 'list' }, r.body.feedback.map(f => h('li', { class: 'card' },
      h('p', { class: 'meta-line' }, h('a', { href: '#/admin/cycles/' + f.cycleId, dir: 'auto', text: f.cycleTitle }), h('span', { text: 'מפגש ' + f.sessionN }), h('span', { text: fmtDate(f.date) }), h('span', { text: f.teacherName })),
      f.materialIssue ? h('span', { class: 'tag teacher', text: 'בעיה בחומר' }) : null,
      h('p', { dir: 'auto', text: f.howItWent }),
      f.materialIssue && f.materialNote ? h('p', { dir: 'auto' }, h('b', { text: 'בחומר: ' }), f.materialNote) : null,
      f.studentNotes.length ? h('ul', {}, f.studentNotes.map(n => h('li', { dir: 'auto', text: n.name + ': ' + n.note }))) : null)))
      : h('p', { class: 'empty', text: 'עוד אין משובים.' }));
}
