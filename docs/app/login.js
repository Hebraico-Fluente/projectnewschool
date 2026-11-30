/* Sign-in, drawn as the cover of an exercise book: the ink-blue cover with a
   white name label, and the label is the form. Staff sign in with a user
   name and password, students with the code their teacher gave them. */
import { api } from './api.js';
import { h } from './dom.js';

export function loginView(view, onSignedIn) {
  document.body.classList.add('signed-out');
  const err = h('p', { class: 'login-error', role: 'alert' });
  const field = (label, input) => { input.id = input.id || 'l-' + Math.random().toString(36).slice(2, 7); return h('div', { class: 'label-line' }, h('label', { for: input.id, text: label }), input); };

  const user = h('input', { type: 'text', autocomplete: 'username', dir: 'ltr', required: true, autocapitalize: 'none', spellcheck: 'false' });
  const pass = h('input', { type: 'password', autocomplete: 'current-password', dir: 'ltr', required: true });
  const staffForm = h('form', { id: 'panel-staff', role: 'tabpanel', 'aria-labelledby': 'tab-staff' },
    field('שם משתמש או אימייל', user), field('סיסמה', pass),
    h('button', { type: 'submit', class: 'btn', text: 'כניסה' }),
    h('p', { class: 'login-hint' }, 'שכחת סיסמה? ', h('a', { href: '/dashboard', text: 'לאיפוס בחדר המורים' })));

  const code = h('input', { type: 'text', autocomplete: 'one-time-code', dir: 'ltr', inputmode: 'text', autocapitalize: 'characters', spellcheck: 'false', placeholder: 'ABCD-1234', required: true });
  const studentForm = h('form', { id: 'panel-student', role: 'tabpanel', 'aria-labelledby': 'tab-student', hidden: true },
    field('קוד כניסה', code),
    h('button', { type: 'submit', class: 'btn', text: 'כניסה' }),
    h('p', { class: 'login-hint', text: 'את הקוד מקבלים מהמורה או מהמשרד.' }));

  const tab = (id, label, panel, selected) => h('button', { type: 'button', role: 'tab', id, 'aria-selected': String(selected), 'aria-controls': panel.id, tabindex: selected ? '0' : '-1', text: label });
  const tStaff = tab('tab-staff', 'צוות ומורים', staffForm, true), tStudent = tab('tab-student', 'תלמידים', studentForm, false);
  const select = (which) => {
    const st = which === 'staff';
    tStaff.setAttribute('aria-selected', String(st)); tStudent.setAttribute('aria-selected', String(!st));
    tStaff.tabIndex = st ? 0 : -1; tStudent.tabIndex = st ? -1 : 0;
    staffForm.hidden = !st; studentForm.hidden = st; err.textContent = '';
    (st ? user : code).focus();
  };
  tStaff.addEventListener('click', () => select('staff'));
  tStudent.addEventListener('click', () => select('student'));
  const tabs = h('div', { class: 'label-tabs', role: 'tablist', 'aria-label': 'סוג כניסה' }, tStaff, tStudent);
  tabs.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') select(tStaff.getAttribute('aria-selected') === 'true' ? 'student' : 'staff'); });

  const go = async (path, body, btn) => {
    err.textContent = ''; btn.disabled = true; btn.textContent = 'נכנס…';
    const r = await api(path, { method: 'POST', body });
    btn.disabled = false; btn.textContent = 'כניסה';
    if (!r.ok) { err.textContent = r.status === 429 ? 'יותר מדי ניסיונות. נסו שוב בעוד כמה דקות.' : (r.body.error || 'הכניסה לא הצליחה.'); return; }
    document.body.classList.remove('signed-out');
    onSignedIn();
  };
  staffForm.addEventListener('submit', (e) => { e.preventDefault(); go('/api/staff/auth/login', { user: user.value.trim(), pass: pass.value }, staffForm.querySelector('button[type=submit]')); });
  studentForm.addEventListener('submit', (e) => { e.preventDefault(); go('/api/staff/auth/code', { code: code.value }, studentForm.querySelector('button[type=submit]')); });

  view.replaceChildren(h('section', { class: 'cover', 'aria-labelledby': 'login-h' },
    h('div', { class: 'cover-label' },
      h('p', { class: 'cover-school', text: 'New School' }),
      h('h1', { id: 'login-h', text: 'כניסה' }),
      h('p', { class: 'cover-sub', text: 'המחברות, השיעורים והסייקלים — במקום אחד.' }),
      tabs, staffForm, studentForm, err)));
  user.focus();
}
