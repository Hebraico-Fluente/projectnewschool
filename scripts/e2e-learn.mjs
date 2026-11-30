/* Learn area — cycles, master notebooks, live session notebooks.
   Runs against the same local Worker as the rest of the suite. Every fixture
   is synthetic: real course content never enters the repository. */

export async function learnSuite({ call, ok, admin, student }) {
  const L = '/api/learn';
  let r;

  const mk = async (name, user, role) => {
    const c = await call('/api/staff/users', { method: 'POST', cookie: admin, body: { name, user, email: user + '@newschool.co.il', role } });
    const login = await call('/api/staff/auth/login', { method: 'POST', body: { user, pass: c.body.tempPassword } });
    return { id: c.body.user && c.body.user.id, cookie: login.cookie };
  };

  console.log('\nLearn · access');
  ok('signed out → 401', (await call(L + '/languages')).status === 401);
  r = await call(L + '/languages', { cookie: student });
  ok('a student can list languages', r.status === 200 && r.body.languages && r.body.languages.length === 6, JSON.stringify(r.body).slice(0, 200));
  ok('arabic is right-to-left', !!(r.body.languages || []).find(l => l.code === 'ar' && l.dir === 'rtl'));
  ok('unknown learn route 404s', (await call(L + '/nope', { cookie: admin })).status === 404);
  const recep = await mk('ליאת קבלה', 'liat', 'מנהלת קבלה');
  ok('reception has no learn area', (await call(L + '/languages', { cookie: recep.cookie })).status === 403);

  return { mk };
}
