/* Hash routes. Signed out → the sign-in cover. Signed in, the role decides
   the home screen and the bottom navigation; every screen still gets its
   data from an API that checks the role itself. */
import { api } from './api.js';
import { h, alertBox } from './dom.js';

const view = document.getElementById('view');
const ROUTES = [
  [/^#\/session\/([\w-]+)$/, (m) => import('./session.js').then(x => (v, me) => x.sessionView(v, { id: m[1] }, me))],
  [/^#\/homework\/([\w-]+)$/, (m) => import('./homework.js').then(x => (v, me) => x.homeworkView(v, { id: m[1] }, me))],
  [/^#\/cycle\/([\w-]+)$/, (m) => import('./teacher.js').then(x => (v, me) => x.cycleView(v, { id: m[1] }, me))],
  [/^#\/admin(\/.*)?$/, (m) => import('./admin.js').then(x => (v, me) => x.adminView(v, { path: m[1] || '/' }, me))],
  [/^#?\/?$/, () => homeFor]
];
const MANAGERS = ['אדמין', 'מנהל פדגוגי'];
const NAV = {
  student: [['#/', 'הלמידה שלי', 'book']],
  teacher: [['#/', 'הסייקלים שלי', 'book'], ['/dashboard', 'חדר המורים', 'room']],
  manager: [['#/admin', 'סקירה', 'chart'], ['#/admin/cycles', 'סייקלים', 'book'], ['#/admin/templates', 'מחברות', 'page'], ['#/admin/feedback', 'משובים', 'chat'], ['/dashboard', 'חדר המורים', 'room']]
};
const ICON = {
  book: 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM8 4v13M5 17a3 3 0 0 1 3-3h11',
  room: 'M4 20V9l8-5 8 5v11M9 20v-6h6v6',
  chart: 'M5 19V11M12 19V5M19 19v-8',
  page: 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6',
  chat: 'M4 5h16v11H9l-5 4z'
};

let me = null, cleanup = null;
const roleKey = (u) => u.role === 'תלמיד' ? 'student' : MANAGERS.includes(u.role) ? 'manager' : 'teacher';

async function homeFor(v, user) {
  if (user.role === 'תלמיד') return (await import('./student.js')).studentHome(v, user);
  if (user.role === 'מורה') return (await import('./teacher.js')).teacherHome(v, user);
  return (await import('./admin.js')).adminView(v, { path: '/' }, user);
}

function drawNav() {
  const items = NAV[roleKey(me)];
  const nav = document.querySelector('nav.bottom-nav');
  const hash = location.hash || '#/';
  nav.replaceChildren(...items.map(([href, label, icon]) => {
    const current = href.startsWith('#') && (href === hash || (href !== '#/' && href !== '#/admin' && hash.startsWith(href)) || (href === '#/admin' && hash === '#/admin'));
    return h('a', { href, 'aria-current': current ? 'page' : null },
      Object.assign(document.createElementNS('http://www.w3.org/2000/svg', 'svg'), {}),
      h('span', { text: label }));
  }));
  nav.querySelectorAll('a').forEach((a, i) => {
    const svg = a.querySelector('svg');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', ICON[items[i][2]]); svg.append(p);
  });
}

async function render() {
  if (cleanup) { try { cleanup(); } catch { } cleanup = null; }
  const hash = location.hash || '#/';
  const route = ROUTES.find(([re]) => re.test(hash));
  drawNav();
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

async function start() {
  const r = await api('/api/staff/auth/me');
  if (!r.ok || !r.body.user) {
    (await import('./login.js')).loginView(view, start);
    return;
  }
  me = r.body.user;
  document.body.classList.remove('signed-out');
  document.body.dataset.role = roleKey(me);
  document.getElementById('who-name').textContent = me.name;
  render();
}

document.getElementById('sign-out').addEventListener('click', async () => {
  await api('/api/staff/auth/logout', { method: 'POST' });
  me = null; location.hash = '#/';
  start();
});
addEventListener('hashchange', () => { if (me) render(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => { });
start();
