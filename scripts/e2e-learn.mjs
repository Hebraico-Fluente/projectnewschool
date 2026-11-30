/* Learn area — cycles, master notebooks, live session notebooks.
   Runs against the same local Worker as the rest of the suite. Every fixture
   is synthetic: real course content never enters the repository. */

import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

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
  ok('reception cannot be a cycle\'s teacher', (await mkCycle({ ...base, templateId: tplId, teacherId: recep.id })).status === 422);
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
  r = await call(L + '/sessions/' + sA.id + '/entries', { method: 'PUT', cookie: teach.cookie, body: { entries: [{ blockId: 'u01-s02-b01', slotId: 's1', value: 'x', rev: 0 }] } });
  ok('a cycle that has not started yet cannot be written in', r.status === 403, String(r.status));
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

  console.log('\nLearn · attendance and the live notebook');
  /* The auth suite above deliberately throttles code entry shut; reopen it. */
  const reset = spawnSync('npx', ['wrangler', 'd1', 'execute', 'teacher-room', '--local', '--command', 'DELETE FROM code_attempts'], { encoding: 'utf8' });
  ok('code throttle reset for this suite', reset.status === 0, (reset.stderr || '').slice(0, 200));
  const signIn = async (code) => (await call('/api/staff/auth/code', { method: 'POST', body: { code } })).cookie;
  const c1 = await signIn(codes[0]), c2 = await signIn(codes[1]);
  ok('the new students can sign in with their codes', !!c1 && !!c2);
  const other = (await call(L + '/cycles/' + corp.body.cycle.id + '/students', { method: 'POST', cookie: ped.cookie, body: { newNames: ['זר מקבוצה אחרת'] } })).body.created[0];
  const cOther = await signIn(other.code);
  const att = (sid, marks, cookie = teach.cookie) => call(L + '/sessions/' + sid + '/attendance', { method: 'PUT', cookie, body: { marks } });
  r = await att(sA.id, [{ userId: s1, present: true }, { userId: s2, present: false }, { userId: me.body.user.id, present: true }]);
  ok('the teacher marks attendance', r.body.ok && r.body.sheet.filter(x => x.present).length === 2, JSON.stringify(r.body).slice(0, 200));
  ok('a student outside the cycle cannot be marked', (await att(sA.id, [{ userId: other.id, present: true }])).status === 422);
  ok('another teacher cannot mark attendance', (await att(sA.id, [{ userId: s1, present: true }], teach2.cookie)).status === 403);
  r = await call(L + '/sessions/' + sA.id + '/attendance', { cookie: teach.cookie });
  ok('the sheet lists every student', r.body.ok && r.body.sheet.length === 3);

  const put = (sid, entries, cookie = teach.cookie) => call(L + '/sessions/' + sid + '/entries', { method: 'PUT', cookie, body: { entries } });
  r = await put(sA.id, [
    { blockId: 'u01-s02-b01', slotId: 's1', value: 'Me llamo Dana', rev: 0 },
    { blockId: 'u01-s03-notes', slotId: 'class', value: 'Trabajamos en parejas', rev: 0 },
    { blockId: 'u01-s03-notes', slotId: 'private', value: 'דנה צריכה עזרה עם ser/estar', rev: 0 },
    { blockId: 'u01-s08-notes', slotId: 'class', value: 'תשובות שנבדקו', rev: 0 }
  ]);
  ok('the teacher writes in the notebook', r.body.ok && r.body.saved.length === 4 && r.body.saved[0].rev === 1, JSON.stringify(r.body).slice(0, 300));
  r = await put(sA.id, [{ blockId: 'u01-s02-b01', slotId: 's1', value: 'Me llamo Ana', rev: 0 }], ped.cookie);
  ok('a stale save is not written and returns the current value', r.status === 409 && r.body.conflicts[0].value === 'Me llamo Dana' && r.body.conflicts[0].rev === 1);
  r = await put(sA.id, [{ blockId: 'u01-s02-b01', slotId: 's1', value: 'Me llamo Dana Cohen', rev: 1 }, { blockId: 'u01-s02-b01', slotId: 's2', value: 'x', rev: 5 }], ped.cookie);
  ok('a mixed batch saves what it can and reports the rest', r.status === 200 && r.body.saved.length === 1 && r.body.conflicts.length === 1);
  ok('an unknown field is refused', (await put(sA.id, [{ blockId: 'u01-s02-b99', slotId: 's1', value: 'x', rev: 0 }])).status === 422);
  ok('a field from another unit is refused', (await put(sA.id, [{ blockId: 'u02-s01-b01', slotId: 's1', value: 'x', rev: 0 }])).status === 422);
  ok('an over-long value is refused', (await put(sA.id, [{ blockId: 'u01-s02-b01', slotId: 's2', value: 'x'.repeat(4001), rev: 0 }])).status === 422);
  ok('another teacher cannot write', (await put(sA.id, [{ blockId: 'u01-s02-b01', slotId: 's2', value: 'x', rev: 0 }], teach2.cookie)).status === 403);
  ok('a student cannot write', (await put(sA.id, [{ blockId: 'u01-s02-b01', slotId: 's2', value: 'x', rev: 0 }], c1)).status === 403);

  const nb = (sid, cookie) => call(L + '/sessions/' + sid + '/notebook', { cookie });
  ok('a student cannot open a lesson that has not been held', (await nb(sA.id, c1)).status === 403);
  await call(L + '/sessions/' + sA.id, { method: 'PATCH', cookie: teach.cookie, body: { status: 'held' } });
  r = await nb(sA.id, teach.cookie);
  ok('the teacher sees the whole unit and every entry', r.body.ok && r.body.canWrite === true && r.body.entries.length === 4 &&
    JSON.stringify(r.body.unit).includes('u01-s03-b03'));
  ok('the notebook carries the language direction', r.body.cycle.language.code === 'es' && r.body.cycle.language.dir === 'ltr');
  r = await nb(sA.id, c1);
  const sj = JSON.stringify(r.body);
  ok('a student who attended opens the lesson', r.body.ok && r.body.canWrite === false && r.body.unit.id === 'u01');
  ok('and sees the class\'s answers and class notes', r.body.entries.map(e => e.value).sort().join('|') === 'Me llamo Dana Cohen|Trabajamos en parejas', JSON.stringify(r.body.entries));
  ok('but no private note, teacher box or answers section', !sj.includes('ser/estar') && !sj.includes('u01-s03-b03') && !sj.includes('תשובות שנבדקו') && !sj.includes('"answers"'));
  ok('a student who was absent cannot open it', (await nb(sA.id, c2)).status === 403);
  ok('a student of another group cannot open it', (await nb(sA.id, cOther)).status === 403);
  ok('signed out → 401', (await nb(sA.id)).status === 401);

  r = await call(L + '/sessions/' + sB.id, { method: 'PATCH', cookie: ped.cookie, body: { teacherId: teach2.id } });
  ok('a substitute is set for one session', r.body.ok && r.body.session.teacherId === teach2.id);
  ok('the substitute writes in that session', (await put(sB.id, [{ blockId: 'u02-s01-b01', slotId: 's1', value: 'Vivo con mi familia', rev: 0 }], teach2.cookie)).body.ok === true);
  ok('but not in another one', (await put(sA.id, [{ blockId: 'u01-s02-b01', slotId: 's3', value: 'x', rev: 0 }], teach2.cookie)).status === 403);
  ok('the substitute now sees the cycle in their list', (await call(L + '/cycles', { cookie: teach2.cookie })).body.cycles.length === 1);
  const sNo = (await call(L + '/cycles/' + cycleId + '/sessions', { method: 'POST', cookie: ped.cookie, body: { date: '2026-09-20' } })).body.session;
  ok('a session without a unit opens with no unit', (await nb(sNo.id, teach.cookie)).body.unit === null);
  ok('and refuses writing', (await put(sNo.id, [{ blockId: 'u02-s01-b01', slotId: 's1', value: 'x', rev: 0 }])).status === 422);
  await call(L + '/sessions/' + sNo.id, { method: 'PATCH', cookie: ped.cookie, body: { status: 'cancelled' } });

  await call(L + '/cycles/' + cycleId, { method: 'PATCH', cookie: ped.cookie, body: { status: 'archived' } });
  ok('an archived notebook is read-only', (await put(sA.id, [{ blockId: 'u01-s02-b01', slotId: 's2', value: 'x', rev: 0 }])).status === 403);
  r = await nb(sA.id, c1);
  ok('and stays readable for the students who were there', r.body.ok === true && r.body.cycle.status === 'archived');
  ok('the teacher sees it as read-only', (await nb(sA.id, teach.cookie)).body.canWrite === false);
  await call(L + '/cycles/' + cycleId, { method: 'PATCH', cookie: ped.cookie, body: { status: 'running' } });

  r = await call(L + '/sessions/' + sA.id, { method: 'PATCH', cookie: teach.cookie, body: { unitId: 'u02' } });
  ok('the unit of a session with notes cannot be swapped (the notes would vanish)', r.status === 409, String(r.status));
  ok('and the session keeps its unit', (await nb(sA.id, teach.cookie)).body.unit.id === 'u01');

  console.log('\nLearn · feedback, summaries, overview');
  const fb = (sid, body, cookie = teach.cookie) => call(L + '/sessions/' + sid + '/feedback', { method: 'POST', cookie, body });
  ok('only the session\'s teacher leaves feedback', (await fb(sA.id, { howItWent: 'x' }, teach2.cookie)).status === 403);
  ok('feedback needs a few words', (await fb(sA.id, { howItWent: '' })).status === 422);
  const flagsBefore = (await call(L + '/flags?templateId=' + tplId, { cookie: ped.cookie })).body.flags.length;
  r = await fb(sA.id, { howItWent: 'שיעור טוב, הקבוצה פעילה', materialIssue: true, materialNote: 'השאלה מנוסחת בגוף שלישי', blockId: 'u01-s02-b01',
    studentNotes: [{ userId: s2, note: 'נעדרה, לשלוח סיכום' }] });
  ok('the teacher leaves feedback', r.body.ok === true, JSON.stringify(r.body));
  r = await call(L + '/flags?templateId=' + tplId, { cookie: ped.cookie });
  ok('a material issue becomes a flag on the master notebook', r.body.flags.length === flagsBefore + 1 && r.body.flags[0].origin === 'teacher' && r.body.flags[0].blockId === 'u01-s02-b01');
  await fb(sA.id, { howItWent: 'שיעור טוב, הקבוצה פעילה', materialIssue: true, materialNote: 'השאלה מנוסחת בגוף שלישי', blockId: 'u01-s02-b01' });
  ok('re-sending the same issue does not open a second flag', (await call(L + '/flags?templateId=' + tplId, { cookie: ped.cookie })).body.flags.length === flagsBefore + 1);
  r = await fb(sA.id, { howItWent: 'שיעור טוב מאוד', materialIssue: false });
  ok('sending again updates the same feedback', r.body.ok && (await call(L + '/feedback', { cookie: ped.cookie })).body.feedback.length === 1);
  r = await call(L + '/feedback', { cookie: ped.cookie });
  const f0 = r.body.feedback[0];
  ok('the inbox shows cycle, session and teacher', f0.cycleTitle.startsWith('ספרדית 1') && f0.sessionN === 1 && f0.teacherName === 'יואב מורה' && f0.howItWent === 'שיעור טוב מאוד');
  ok('the inbox can show only reports with issues', (await call(L + '/feedback?issues=1', { cookie: ped.cookie })).body.feedback.length === 0);
  ok('a teacher has no inbox', (await call(L + '/feedback', { cookie: teach.cookie })).status === 403);

  await call(L + '/sessions/' + sB.id, { method: 'PATCH', cookie: ped.cookie, body: { status: 'held' } });
  await att(sB.id, [{ userId: s1, present: false }], ped.cookie);
  r = await call(L + '/me/learning', { cookie: c1 });
  const cur = r.body.current && r.body.current[0];
  ok('a student sees how many lessons they attended', cur && cur.held === 2 && cur.attended === 1, JSON.stringify(r.body).slice(0, 300));
  ok('and only the lessons they were in', cur && cur.sessions.length === 1 && cur.sessions[0].id === sA.id && cur.sessions[0].unitTitle === 'Saludos');
  r = await call(L + '/me/learning', { cookie: c2 });
  ok('an absent student has attended none', r.body.current[0].attended === 0 && r.body.current[0].sessions.length === 0);
  await call(L + '/cycles/' + corp.body.cycle.id, { method: 'PATCH', cookie: ped.cookie, body: { status: 'archived' } });
  r = await call(L + '/me/learning', { cookie: cOther });
  ok('an archived cycle moves to the archive', r.body.archived.length === 1 && r.body.current.length === 0);
  ok('staff have no student summary', (await call(L + '/me/learning', { cookie: teach.cookie })).status === 403);

  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
  const sT = (await call(L + '/cycles/' + cycleId + '/sessions', { method: 'POST', cookie: ped.cookie, body: { date: today, unitId: 'u01' } })).body.session;
  r = await call(L + '/me/teaching', { cookie: teach.cookie });
  ok('the teacher\'s home shows today\'s session', r.body.ok && r.body.today.length === 1 && r.body.today[0].id === sT.id, JSON.stringify(r.body).slice(0, 300));
  ok('and sessions waiting for feedback', r.body.awaitingFeedback.some(x => x.id === sB.id) && !r.body.awaitingFeedback.some(x => x.id === sA.id));
  ok('and their current cycles (the archived course is not listed)', r.body.cycles.length === 1 && r.body.cycles[0].id === cycleId);
  ok('a student has no teaching home', (await call(L + '/me/teaching', { cookie: c1 })).status === 403);

  r = await call(L + '/overview', { cookie: ped.cookie });
  const row = r.body.ok && r.body.cycles.find(x => x.id === cycleId);
  ok('the overview counts sessions', row && row.planned === 3 && row.held === 2, JSON.stringify(row));
  ok('and attendance', row && row.attendancePct === 50);
  ok('and open flags and the last feedback', row && row.openFlags === 2 && row.lastFeedbackAt > 0);
  ok('the archived course is not in the running list', !r.body.cycles.some(x => x.id === corp.body.cycle.id));
  ok('a teacher cannot open the overview', (await call(L + '/overview', { cookie: teach.cookie })).status === 403);

  console.log('\nLearn · homework');
  const HW = (sid) => L + '/sessions/' + sid + '/homework';
  r = await call(HW(sA.id), { cookie: c1 });
  ok('a student who attended gets homework built from the unit', r.body.ok && r.body.items.length >= 4, JSON.stringify(r.body).slice(0, 200));
  ok('the homework carries no answers', !/"answer"|"accept"/.test(JSON.stringify(r.body)));
  const items = r.body.items || [];
  ok('an absent student gets none', (await call(HW(sA.id), { cookie: c2 })).status === 403);
  ok('a student of another group gets none', (await call(HW(sA.id), { cookie: cOther })).status === 403);
  const ch = items.find(i => i.kind === 'choice');
  const ans = (itemId, answer, cookie = c1) => call(HW(sA.id) + '/answer', { method: 'POST', cookie, body: { itemId, answer } });
  r = await ans(ch.id, 'zzz-not-an-option');
  ok('a wrong answer is explained, with the right one', r.body.ok && r.body.result === 'wrong' && !!r.body.expected && !!r.body.explain);
  r = await ans(ch.id, r.body.expected);
  ok('and can be tried again', r.body.result === 'correct');
  ok('an unknown item is refused', (await ans('nope:1:type:t', 'x')).status === 422);
  ok('staff cannot answer as a student', (await ans(ch.id, 'x', teach.cookie)).status === 403);
  const card = items.find(i => i.kind === 'card');
  r = await call(HW(sA.id) + '/answer', { method: 'POST', cookie: c1, body: { itemId: card.id, reveal: true } });
  ok('a flashcard can be turned over without counting as an answer', r.body.ok && !!r.body.expected && !r.body.result);
  r = await call(HW(sA.id) + '/answer', { method: 'POST', cookie: c1, body: { itemId: card.id, self: 'knew' } });
  ok('and the student says whether they knew it', r.body.result === 'correct');
  r = await call(HW(sA.id), { cookie: c1 });
  ok('progress is kept per item', r.body.progress && r.body.progress[ch.id] === 'correct');
  r = await call(HW(sA.id) + '/results', { cookie: teach.cookie });
  const mine = r.body.ok && r.body.students.find(s => s.userId === s1);
  ok('the teacher sees who did the homework', mine && mine.answered === 2 && mine.correct === 2, JSON.stringify(r.body).slice(0, 300));
  ok('and the class\'s common mistakes', r.body.mistakes.length === 1 && r.body.mistakes[0].wrong === 1 && !!r.body.mistakes[0].prompt);
  ok('a student cannot see class results', (await call(HW(sA.id) + '/results', { cookie: c1 })).status === 403);

  const own = await mkCycle({ ...base, title: 'מנהלת מלמדת', templateId: tplId, teacherId: ped.id });
  ok('a manager can teach a cycle themselves', own.status === 201, JSON.stringify(own.body).slice(0, 150));

  console.log('\nLearn · people pickers');
  r = await call(L + '/teachers', { cookie: ped.cookie });
  ok('the teacher list includes teachers and managers, not reception', r.body.ok && r.body.teachers.some(t => t.id === teach.id) && r.body.teachers.some(t => t.id === ped.id) && !r.body.teachers.some(t => t.id === recep.id));
  ok('the list carries no emails', !JSON.stringify(r.body).includes('@'));
  r = await call(L + '/students?q=' + encodeURIComponent('דנה'), { cookie: ped.cookie });
  ok('students can be searched by name', r.body.ok && r.body.students.some(x => x.id === s1));
  ok('a teacher cannot list students', (await call(L + '/students', { cookie: teach.cookie })).status === 403);

  return { mk, ped, teach, teach2, levelId, tplId, small, cycleId, corpId: corp.body.cycle.id, sA, sB, s1, s2, c1, c2, cOther, studentId: me.body.user.id };
}
