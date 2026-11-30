/* Hash routes. The signed-in user decides the home screen; every screen
   still gets its data from an API that checks the role itself. */
import { api } from './api.js';
import { h, alertBox } from './dom.js';

const view = document.getElementById('view');
const ROUTES = [
  [/^#\/session\/([\w-]+)$/, (m) => import('./session.js').then(x => (v, me) => x.sessionView(v, { id: m[1] }, me))],
  [/^#\/cycle\/([\w-]+)$/, (m) => import('./teacher.js').then(x => (v, me) => x.cycleView(v, { id: m[1] }, me))],
  [/^#\/admin(\/.*)?$/, (m) => import('./admin.js').then(x => (v, me) => x.adminView(v, { path: m[1] || '/' }, me))],
  [/^#?\/?$/, () => homeFor]
];

let me = null, cleanup = null;

async function homeFor(v, user) {
  if (user.role === 'תלמיד') return (await import('./student.js')).studentHome(v, user);
  if (user.role === 'מורה') return (await import('./teacher.js')).teacherHome(v, user);
  return (await import('./admin.js')).adminView(v, { path: '/' }, user);
}

async function render() {
  if (cleanup) { try { cleanup(); } catch { } cleanup = null; }
  const hash = location.hash || '#/';
  const route = ROUTES.find(([re]) => re.test(hash));
  view.replaceChildren(h('p', { class: 'loading', text: 'טוען…' }));
  if (!route) { view.replaceChildren(h('h1', { text: 'הדף לא נמצא' }), h('p', {}, h('a', { href: '#/', text: 'לדף הבית' }))); return; }
  try {
    const fn = await route[1](route[0].exec(hash));
    cleanup = await fn(view, me) || null;
  } catch (e) {
    console.error(e);
    view.replaceChildren(alertBox('משהו השתבש בטעינת הדף. נסו לרענן.'));
  }
  view.focus({ preventScroll: true });
}

(async () => {
  const r = await api('/api/staff/auth/me');
  if (!r.ok || !r.body.user) { location.replace('/dashboard'); return; }
  me = r.body.user;
  document.getElementById('who-name').textContent = me.name + ' · ' + (me.label || me.role);
  document.getElementById('sign-out').addEventListener('click', async () => {
    await api('/api/staff/auth/logout', { method: 'POST' });
    location.replace('/dashboard');
  });
  addEventListener('hashchange', render);
  render();
})();
