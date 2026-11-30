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

  console.log('\nLearn · cycles');
  const lvl2 = (await call(L + '/levels', { method: 'POST', cookie: ped.cookie, body: { languageCode: 'ar', slug: 'ar-1', title: 'ערבית 1' } })).body.level.id;
  const unpub = (await imp({ levelId: lvl2, languageCode: 'ar', kind: 'main', title: 'ערבית', doc: small })).body.template.id;
  const mkCycle = (body, cookie = ped.cookie) => call(L + '/cycles', { method: 'POST', cookie, body });
  const base = { kind: 'cycle', levelId, title: 'ספרדית 1 · ספטמבר–אוקטובר · שלישי', teacherId: teach.id, startDate: '2026-09-01', endDate: '2026-10-31' };
  ok('a cycle needs a published template', (await mkCycle({ ...base, templateId: unpub })).status === 422);
  ok('a teacher cannot open cycles', (await mkCycle({ ...base, templateId: tplId }, teach.cookie)).status === 403);
  ok('the teacher must be a מורה', (await mkCycle({ ...base, templateId: tplId, teacherId: ped.id })).status === 422);
  /* publish the restored draft (rev 3): its unit 1 title is 'Saludos' */
  await call(L + '/templates/' + tplId + '/publish', { method: 'POST', cookie: ped.cookie, body: { rev: 3 } });
  r = await mkCycle({ ...base, templateId: tplId });
  ok('a cycle is opened from the published template', r.status === 201 && r.body.cycle.status === 'planned' && r.body.cycle.templateRev === 3, JSON.stringify(r.body).slice(0, 200));
  const cycleId = r.body.cycle && r.body.cycle.id;
  r = await call(L + '/cycles/' + cycleId, { cookie: teach.cookie });
  ok('its teacher sees it, with units and notes blocks frozen in', r.body.ok && r.body.cycle.units.length === 2 &&
    r.body.cycle.units[0].title === 'Saludos' && r.body.cycle.intro.length === 1, JSON.stringify(r.body).slice(0, 300));
  ok('the cycle response carries no content blob', !JSON.stringify(r.body).includes('"blocks"'));
  const re = JSON.parse(JSON.stringify(small)); re.units[0].title = 'Cambiado';
  await imp({ templateId: tplId, languageCode: 'es', kind: 'main', title: 'Español 1', doc: re });
  await call(L + '/templates/' + tplId + '/publish', { method: 'POST', cookie: ped.cookie, body: { rev: 4 } });
  r = await call(L + '/cycles/' + cycleId, { cookie: ped.cookie });
  ok('republishing the master does not change an open cycle', r.body.cycle.units[0].title === 'Saludos');
  ok('another teacher cannot open it', (await call(L + '/cycles/' + cycleId, { cookie: teach2.cookie })).status === 403);
  ok('a student cannot open the cycle admin view', (await call(L + '/cycles/' + cycleId, { cookie: student })).status === 403);
  r = await call(L + '/cycles', { cookie: teach2.cookie });
  ok('another teacher does not see it listed', r.body.ok && r.body.cycles.length === 0);
  r = await call(L + '/cycles', { cookie: teach.cookie });
  ok('its teacher sees it listed', r.body.ok && r.body.cycles.length === 1);
  const corp = await mkCycle({ kind: 'corporate', templateId: tplId, title: 'משרד החוץ · ספרדית', client: 'משרד החוץ', teacherId: teach.id, startDate: '2026-11-01', endDate: '2026-12-31' });
  ok('a course outside the cycles needs no level', corp.status === 201 && corp.body.cycle.levelId === null);
  r = await call(L + '/cycles?kind=corporate', { cookie: ped.cookie });
  ok('and is listed separately', r.body.cycles.length === 1 && r.body.cycles[0].kind === 'corporate');

  console.log('\nLearn · students and sessions');
  r = await call(L + '/cycles/' + cycleId + '/students', { method: 'POST', cookie: ped.cookie, body: { newNames: ['דנה כהן', 'אורי לוי'] } });
  ok('pasted names become student accounts with codes', r.status === 200 && r.body.created.length === 2 && !!r.body.created[0].code, JSON.stringify(r.body).slice(0, 200));
  const [s1, s2] = (r.body.created || []).map(c => c.id);
  const codes = (r.body.created || []).map(c => c.code);
  const me = await call('/api/staff/auth/me', { cookie: student });
  r = await call(L + '/cycles/' + cycleId + '/students', { method: 'POST', cookie: ped.cookie, body: { userIds: [me.body.user.id, teach2.id] } });
  ok('existing students are added; non-students are refused', r.body.added === 1 && r.body.refused.length === 1, JSON.stringify(r.body));
  ok('a teacher cannot enrol students', (await call(L + '/cycles/' + cycleId + '/students', { method: 'POST', cookie: teach.cookie, body: { newNames: ['x'] } })).status === 403);
  r = await call(L + '/cycles/' + cycleId, { cookie: ped.cookie });
  ok('the cycle lists 3 students', r.body.cycle.students.length === 3);
  const addS = (body) => call(L + '/cycles/' + cycleId + '/sessions', { method: 'POST', cookie: ped.cookie, body });
  const sA = (await addS({ date: '2026-09-01', unitId: 'u01' })).body.session;
  const sB = (await addS({ date: '2026-09-08' })).body.session;
  ok('sessions are numbered in order', sA && sB && sA.n === 1 && sB.n === 2);
  ok('a unit that is not in the cycle is refused', (await addS({ date: '2026-09-15', unitId: 'u99' })).status === 422);
  r = await call(L + '/sessions/' + sB.id, { method: 'PATCH', cookie: teach.cookie, body: { unitId: 'u02' } });
  ok('the teacher picks the unit for a session', r.body.ok && r.body.session.unitId === 'u02');
  ok('another teacher cannot', (await call(L + '/sessions/' + sB.id, { method: 'PATCH', cookie: teach2.cookie, body: { unitId: 'u01' } })).status === 403);
  ok('a teacher cannot move the date', (await call(L + '/sessions/' + sB.id, { method: 'PATCH', cookie: teach.cookie, body: { date: '2026-09-09' } })).status === 403);
  r = await call(L + '/cycles/' + cycleId, { method: 'PATCH', cookie: ped.cookie, body: { status: 'running' } });
  ok('the cycle starts running', r.body.ok && r.body.cycle.status === 'running');
  r = await call(L + '/cycles/' + corp.body.cycle.id, { method: 'PATCH', cookie: ped.cookie, body: { status: 'archived' } });
  ok('archive', r.body.cycle.status === 'archived');
  r = await call(L + '/cycles/' + corp.body.cycle.id, { method: 'PATCH', cookie: ped.cookie, body: { status: 'running' } });
  ok('and reopen', r.body.cycle.status === 'running');
  ok('reception has no cycles', (await call(L + '/cycles', { cookie: recep.cookie })).status === 403);
  r = await call(L + '/cycles/' + cycleId + '/students/' + s2, { method: 'DELETE', cookie: ped.cookie });
  ok('a student can be removed from a cycle', r.body.ok);
  await call(L + '/cycles/' + cycleId + '/students', { method: 'POST', cookie: ped.cookie, body: { userIds: [s2] } });

  return { mk, ped, teach, teach2, levelId, tplId, small, cycleId, corpId: corp.body.cycle.id, sA, sB, s1, s2, codes, studentId: me.body.user.id };
}
