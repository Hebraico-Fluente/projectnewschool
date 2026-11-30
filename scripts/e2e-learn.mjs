/* Learn area — cycles, master notebooks, live session notebooks.
   Runs against the same local Worker as the rest of the suite. Every fixture
   is synthetic: real course content never enters the repository. */

import { readFileSync } from 'node:fs';

const fixture = (name) => JSON.parse(readFileSync(new URL('../tests/fixtures/' + name, import.meta.url), 'utf8'));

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

  const ped = await mk('נועה פדגוגית', 'noa', 'מנהל פדגוגי');
  const teach = await mk('יואב מורה', 'yoav', 'מורה');
  const teach2 = await mk('רות מורה', 'ruth', 'מורה');

  console.log('\nLearn · levels and templates');
  r = await call(L + '/levels', { method: 'POST', cookie: teach.cookie, body: { languageCode: 'es', slug: 'es-t', title: 'x' } });
  ok('a teacher cannot create levels', r.status === 403);
  r = await call(L + '/levels', { method: 'POST', cookie: ped.cookie, body: { languageCode: 'es', slug: 'es-1', title: 'Nivel 1 · Fundamentos', cefr: 'A1' } });
  ok('the pedagogical manager creates a level', r.status === 201 && !!r.body.level.id, JSON.stringify(r.body));
  const levelId = r.body.level && r.body.level.id;
  ok('a duplicate level slug is refused', (await call(L + '/levels', { method: 'POST', cookie: ped.cookie, body: { languageCode: 'es', slug: 'es-1', title: 'y' } })).status === 409);
  ok('an unknown language is refused', (await call(L + '/levels', { method: 'POST', cookie: ped.cookie, body: { languageCode: 'xx', slug: 'xx-1', title: 'y' } })).status === 422);

  const small = fixture('template-small.json');
  const imp = (body, cookie = ped.cookie) => call(L + '/templates/import', { method: 'POST', cookie, body });
  ok('a teacher cannot import', (await imp({ levelId, languageCode: 'es', kind: 'main', title: 'T', doc: small }, teach.cookie)).status === 403);
  r = await imp({ levelId, languageCode: 'es', kind: 'main', title: 'T', doc: { units: [{ id: 'u1' }] } });
  ok('an invalid document is refused with its problems', r.status === 422 && Array.isArray(r.body.problems) && r.body.problems.length > 0);
  r = await imp({ levelId, languageCode: 'es', kind: 'main', title: 'Español 1', doc: small,
    report: { suspects: [{ blockId: 'u01-s01-b01', note: 'inglés en español' }] } });
  ok('import creates a template at rev 1', r.status === 201 && r.body.template.rev === 1 && r.body.template.publishedRev === 0, JSON.stringify(r.body).slice(0, 200));
  const tplId = r.body.template && r.body.template.id;
  r = await call(L + '/templates/' + tplId, { cookie: ped.cookie });
  ok('the template shows its draft and the importer\'s flag', r.body.ok && r.body.template.draft.units.length === 2 &&
    r.body.flags.length === 1 && r.body.flags[0].origin === 'import');
  ok('a teacher cannot read a draft', (await call(L + '/templates/' + tplId, { cookie: teach.cookie })).status === 403);
  r = await call(L + '/templates', { cookie: teach.cookie });
  ok('a teacher can list templates, without contents', r.body.ok && r.body.templates.length === 1 && !('draft' in r.body.templates[0]));
  ok('a student cannot list templates', (await call(L + '/templates', { cookie: student })).status === 403);
  ok('publish with a stale rev is refused', (await call(L + '/templates/' + tplId + '/publish', { method: 'POST', cookie: ped.cookie, body: { rev: 7 } })).status === 409);
  r = await call(L + '/templates/' + tplId + '/publish', { method: 'POST', cookie: ped.cookie, body: { rev: 1 } });
  ok('publish', r.body.ok && r.body.template.publishedRev === 1);
  const changed = JSON.parse(JSON.stringify(small)); changed.units[0].title = 'Saludos y despedidas';
  r = await imp({ templateId: tplId, languageCode: 'es', kind: 'main', title: 'Español 1', doc: changed });
  ok('a re-import is a new draft; the published version stays', r.status === 200 && r.body.template.rev === 2 && r.body.template.publishedRev === 1);
  r = await call(L + '/templates/' + tplId + '/versions', { cookie: ped.cookie });
  ok('versions: import, publish, import', r.body.ok && r.body.versions.map(v => v.kind).join(',') === 'import,publish,import', JSON.stringify(r.body.versions && r.body.versions.map(v => v.kind)));
  const v1 = r.body.versions[0].id;
  r = await call(L + '/templates/' + tplId + '/restore', { method: 'POST', cookie: ped.cookie, body: { versionId: v1 } });
  ok('restore makes a new draft rev', r.body.ok && r.body.template.rev === 3);
  r = await call(L + '/templates/' + tplId, { cookie: ped.cookie });
  ok('the restored draft is the first version', r.body.template.draft.units[0].title === 'Saludos');

  r = await call(L + '/flags', { method: 'POST', cookie: teach.cookie, body: { templateId: tplId, blockId: 'u01-s02-b01', note: 'הפנייה לא אחידה' } });
  ok('a teacher can report a problem in the material', r.status === 201 && r.body.flag.origin === 'teacher');
  const flagId = r.body.flag && r.body.flag.id;
  ok('a teacher cannot resolve it', (await call(L + '/flags/' + flagId, { method: 'PATCH', cookie: teach.cookie, body: { status: 'resolved' } })).status === 403);
  r = await call(L + '/flags/' + flagId, { method: 'PATCH', cookie: ped.cookie, body: { status: 'resolved' } });
  ok('a manager resolves it', r.body.ok && r.body.flag.status === 'resolved');
  r = await call(L + '/flags?templateId=' + tplId, { cookie: ped.cookie });
  ok('flags list for the template', r.body.ok && r.body.flags.length === 2);
  ok('a student cannot report flags', (await call(L + '/flags', { method: 'POST', cookie: student, body: { templateId: tplId, note: 'x' } })).status === 403);

  return { mk, ped, teach, teach2, levelId, tplId, small };
}
