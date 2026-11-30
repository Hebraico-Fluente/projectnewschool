/* The student's home: where am I, what's next, how far have I come. */
import { api } from './api.js';
import { h, fmtDate, alertBox } from './dom.js';

function lessons(c) {
  if (!c.sessions.length) return h('p', { class: 'empty', text: 'עוד אין שיעורים שהשתתפת בהם בסייקל הזה.' });
  return h('ul', { class: 'rows' }, c.sessions.map(s => h('li', {},
    h('a', { href: '#/session/' + s.id, dir: 'auto' }, 'מפגש ' + s.n + (s.unitTitle ? ' · ' + s.unitTitle : '')),
    h('span', { class: 'meta-line', text: fmtDate(s.date) }))));
}

function card(c) {
  return h('section', { class: 'card', 'aria-labelledby': 'c-' + c.id },
    h('p', { class: 'kind', text: c.language.nameHe || '' }),
    h('h2', { id: 'c-' + c.id, dir: 'auto', text: c.title }),
    h('p', {}, h('span', { class: 'big-number', text: c.attended + ' מתוך ' + c.held }), ' שיעורים שהשתתפת בהם'),
    c.next ? h('p', { class: 'meta-line' }, 'המפגש הבא: ' + fmtDate(c.next.date) + (c.next.unitTitle ? ' · ' + c.next.unitTitle : '')) : null,
    h('h3', { text: 'השיעורים שלי' }), lessons(c));
}

export async function studentHome(view) {
  const r = await api('/api/learn/me/learning');
  if (!r.ok) { view.replaceChildren(alertBox(r.body.error || 'לא ניתן לטעון את הלמידה שלך.')); return; }
  const { current, archived } = r.body;
  view.replaceChildren(
    h('h1', { text: 'הלמידה שלי' }),
    current.length ? h('div', { class: 'cards' }, current.map(card))
      : h('p', { class: 'empty', text: 'עוד לא שובצת לסייקל. כשהמורה יצרף/תצרף אותך, השיעורים שלך יופיעו כאן.' }),
    h('h2', { class: 'section-title', text: 'ארכיון' }),
    archived.length ? h('div', { class: 'cards' }, archived.map(card))
      : h('p', { class: 'empty', text: 'סייקלים שהסתיימו יישמרו כאן, עם כל השיעורים שהיית בהם.' }));
}
