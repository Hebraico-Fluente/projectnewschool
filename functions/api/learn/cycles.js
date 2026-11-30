/* Cycles (and courses outside the cycles), their students and sessions.
   Managers run them; a cycle's teacher reads it and picks the unit for each
   session; students reach their cycles through /me/learning instead. */

import { json } from '../../_shared.js';
import {
  randomId, randomToken, readJson, packPassword, initialsOf,
  codeConfigured, issueStudentCode, formatCode
} from '../../_staff.js';
import { parseJson, str, isoDate } from '../../_training.js';
import {
  requireManager, requireStaff, isManager, isTeacherOf, bad, notFound,
  TEACHER_ROLE, STUDENT_ROLE
} from '../../_learn.js';
import { ensureSectionNotes, findUnit } from '../../_content.js';

const KINDS = ['cycle', 'corporate', 'course'];
const STATUSES = ['planned', 'running', 'archived'];
const SESSION_STATUSES = ['planned', 'held', 'cancelled'];

export const loadCycle = (env, id) => env.DB.prepare('SELECT * FROM cycles WHERE id = ?').bind(id).first();
export const loadSession = (env, id) => env.DB.prepare('SELECT * FROM cycle_sessions WHERE id = ?').bind(id).first();

export function publicCycle(c, teacherName) {
  return {
    id: c.id, kind: c.kind, levelId: c.level_id || null, templateId: c.template_id, templateRev: c.template_rev,
    title: c.title, client: c.client, teacherId: c.teacher_id, teacherName: teacherName || '',
    startDate: c.start_date, endDate: c.end_date, status: c.status, updatedAt: c.updated_at
  };
}

export function publicSession(s, content) {
  const u = content && s.unit_id ? findUnit(content, s.unit_id) : null;
  return {
    id: s.id, cycleId: s.cycle_id, n: s.n, date: s.date, unitId: s.unit_id || null,
    unitTitle: u ? u.title : '', teacherId: s.teacher_id || null, status: s.status
  };
}

/* A teacher may see a cycle they lead, or one where they cover a session. */
async function canSeeCycle(env, user, c) {
  if (isTeacherOf(user, c)) return true;
  if (user.role !== TEACHER_ROLE) return false;
  return !!await env.DB.prepare('SELECT 1 FROM cycle_sessions WHERE cycle_id = ? AND teacher_id = ? LIMIT 1').bind(c.id, user.id).first();
}

/* Who can teach a cycle: a teacher, or a manager who teaches it themselves
   (in a small school the owner often does). Reception and students cannot. */
const TEACHING_ROLES = [TEACHER_ROLE, 'מנהל פדגוגי', 'אדמין'];
async function teacherOk(env, id) {
  return env.DB.prepare(`SELECT id, name FROM staff_users WHERE id = ? AND active = 1 AND role IN (${TEACHING_ROLES.map(() => '?').join(',')})`).bind(id, ...TEACHING_ROLES).first();
}

export async function createCycle({ request, env }) {
  const g = await requireManager(request, env); if (g.res) return g.res;
  const b = await readJson(request) || {};
  const kind = KINDS.indexOf(b.kind) > -1 ? b.kind : 'cycle';
  const title = str(b.title, 200);
  if (!title) return bad('לסייקל צריך שם.', 422);
  const t = await env.DB.prepare('SELECT * FROM templates WHERE id = ?').bind(str(b.templateId, 64)).first();
  if (!t) return bad('המחברת לא נמצאה.', 422);
  if (t.published == null) return bad('אפשר לפתוח סייקל רק ממחברת שפורסמה.', 422);
  /* A cycle runs a level; a course outside the cycles has one only if given. */
  const levelId = b.levelId ? str(b.levelId, 64) : (kind === 'cycle' ? t.level_id || null : null);
  if (kind === 'cycle' && !levelId) return bad('לסייקל צריך רמה.', 422);
  const teacher = await teacherOk(env, str(b.teacherId, 64));
  if (!teacher) return bad('המורה לא נמצא/ה (צריך חשבון פעיל של מורה או של ההנהלה).', 422);
  const now = Date.now();
  const c = {
    id: randomId('cy'), kind, level_id: levelId, template_id: t.id, template_rev: t.published_rev,
    content: JSON.stringify(ensureSectionNotes(parseJson(t.published, { units: [] }))),
    title, client: str(b.client, 200), teacher_id: teacher.id,
    start_date: isoDate(b.startDate), end_date: isoDate(b.endDate), status: 'planned', created_at: now, updated_at: now
  };
  await env.DB.prepare(`INSERT INTO cycles (id, kind, level_id, template_id, template_rev, content, title, client, teacher_id, start_date, end_date, status, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(c.id, c.kind, c.level_id, c.template_id, c.template_rev, c.content, c.title, c.client,
    c.teacher_id, c.start_date, c.end_date, c.status, c.created_at, c.updated_at).run();
  return json({ ok: true, cycle: publicCycle(c, teacher.name) }, 201);
}

export async function listCycles({ request, env }) {
  const g = await requireStaff(request, env); if (g.res) return g.res;
  const url = new URL(request.url);
  const where = [], args = [];
  const kind = url.searchParams.get('kind'), status = url.searchParams.get('status');
  if (KINDS.indexOf(kind) > -1) { where.push('c.kind = ?'); args.push(kind); }
  if (STATUSES.indexOf(status) > -1) { where.push('c.status = ?'); args.push(status); }
  if (!isManager(g.user)) {
    where.push('(c.teacher_id = ? OR EXISTS (SELECT 1 FROM cycle_sessions s WHERE s.cycle_id = c.id AND s.teacher_id = ?))');
    args.push(g.user.id, g.user.id);
  }
  const { results } = await env.DB.prepare(
    `SELECT c.id, c.kind, c.level_id, c.template_id, c.template_rev, c.title, c.client, c.teacher_id, c.start_date, c.end_date, c.status, c.updated_at,
            u.name AS teacher_name
       FROM cycles c LEFT JOIN staff_users u ON u.id = c.teacher_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY c.start_date DESC, c.title`
  ).bind(...args).all();
  return json({ ok: true, cycles: results.map(c => publicCycle(c, c.teacher_name)) });
}

export async function cycleDetail(env, c) {
  const content = parseJson(c.content, { units: [], intro: [] });
  const teacher = await env.DB.prepare('SELECT name FROM staff_users WHERE id = ?').bind(c.teacher_id).first();
  const { results: sessions } = await env.DB.prepare('SELECT * FROM cycle_sessions WHERE cycle_id = ? ORDER BY n').bind(c.id).all();
  const { results: students } = await env.DB.prepare(
    `SELECT u.id, u.name, u.active FROM cycle_students cs JOIN staff_users u ON u.id = cs.user_id WHERE cs.cycle_id = ? ORDER BY u.name`
  ).bind(c.id).all();
  return {
    ...publicCycle(c, teacher && teacher.name),
    intro: content.intro || [],
    units: (content.units || []).map(u => ({ id: u.id, n: u.n, title: u.title, titleHe: u.title_he || '', skills: u.skills || [] })),
    sessions: sessions.map(s => publicSession(s, content)),
    students: students.map(s => ({ id: s.id, name: s.name, active: !!s.active }))
  };
}

export async function getCycle({ request, env, params }) {
  const g = await requireStaff(request, env); if (g.res) return g.res;
  const c = await loadCycle(env, params[0]);
  if (!c) return notFound('הסייקל');
  if (!await canSeeCycle(env, g.user, c)) return bad('זה לא סייקל שלך.', 403);
  return json({ ok: true, cycle: await cycleDetail(env, c) });
}

export async function updateCycle({ request, env, params }) {
  const g = await requireManager(request, env); if (g.res) return g.res;
  const c = await loadCycle(env, params[0]);
  if (!c) return notFound('הסייקל');
  const b = await readJson(request) || {};
  const next = { ...c };
  if (b.title !== undefined) { next.title = str(b.title, 200); if (!next.title) return bad('לסייקל צריך שם.', 422); }
  if (b.client !== undefined) next.client = str(b.client, 200);
  if (b.startDate !== undefined) next.start_date = isoDate(b.startDate);
  if (b.endDate !== undefined) next.end_date = isoDate(b.endDate);
  if (b.status !== undefined) { if (STATUSES.indexOf(b.status) < 0) return bad('סטטוס לא חוקי.', 422); next.status = b.status; }
  if (b.teacherId !== undefined) {
    const t = await teacherOk(env, str(b.teacherId, 64));
    if (!t) return bad('המורה לא נמצא/ה.', 422);
    next.teacher_id = t.id;
  }
  next.updated_at = Date.now();
  await env.DB.prepare('UPDATE cycles SET title=?, client=?, start_date=?, end_date=?, status=?, teacher_id=?, updated_at=? WHERE id=?')
    .bind(next.title, next.client, next.start_date, next.end_date, next.status, next.teacher_id, next.updated_at, c.id).run();
  return json({ ok: true, cycle: await cycleDetail(env, next) });
}

export async function addStudents({ request, env, params }) {
  const g = await requireManager(request, env); if (g.res) return g.res;
  const c = await loadCycle(env, params[0]);
  if (!c) return notFound('הסייקל');
  const b = await readJson(request) || {};
  const ids = Array.isArray(b.userIds) ? b.userIds.slice(0, 200).map(x => str(x, 64)) : [];
  const names = Array.isArray(b.newNames) ? b.newNames.slice(0, 200).map(x => str(x, 120)).filter(Boolean) : [];
  const now = Date.now();
  let added = 0;
  const refused = [], created = [];
  for (const id of ids) {
    const u = await env.DB.prepare('SELECT id FROM staff_users WHERE id = ? AND role = ?').bind(id, STUDENT_ROLE).first();
    if (!u) { refused.push(id); continue; }
    const r = await env.DB.prepare('INSERT OR IGNORE INTO cycle_students (cycle_id, user_id, added_at) VALUES (?,?,?)').bind(c.id, id, now).run();
    added += r.meta.changes || 0;
  }
  for (const name of names) {
    const id = randomId();
    /* A student never uses a password (login refuses the role), so the row
       carries an unusable random one; the way in is the code below. */
    await env.DB.prepare(`INSERT INTO staff_users (id, email, username, pass_hash, role, name, initials, active, must_change, screens, student_id, failed_attempts, locked_until, created_at)
      VALUES (?,?,NULL,?,?,?,?,1,0,NULL,NULL,0,0,?)`).bind(id, 'student-' + id + '@students.invalid', await packPassword(randomToken()), STUDENT_ROLE, name, initialsOf(name), now).run();
    await env.DB.prepare('INSERT INTO cycle_students (cycle_id, user_id, added_at) VALUES (?,?,?)').bind(c.id, id, now).run();
    const code = codeConfigured(env) ? formatCode(await issueStudentCode(env, id, g.user.id)) : '';
    created.push({ id, name, code });
    added++;
  }
  return json({ ok: true, added, created, refused });
}

export async function removeStudent({ request, env, params }) {
  const g = await requireManager(request, env); if (g.res) return g.res;
  await env.DB.prepare('DELETE FROM cycle_students WHERE cycle_id = ? AND user_id = ?').bind(params[0], params[1]).run();
  return json({ ok: true });
}

export async function addSession({ request, env, params }) {
  const g = await requireManager(request, env); if (g.res) return g.res;
  const c = await loadCycle(env, params[0]);
  if (!c) return notFound('הסייקל');
  const b = await readJson(request) || {};
  const content = parseJson(c.content, { units: [] });
  const unitId = b.unitId ? str(b.unitId, 16) : null;
  if (unitId && !findUnit(content, unitId)) return bad('היחידה לא קיימת במחברת של הסייקל.', 422);
  let teacherId = null;
  if (b.teacherId) { const t = await teacherOk(env, str(b.teacherId, 64)); if (!t) return bad('המורה המחליף/ה לא נמצא/ה.', 422); teacherId = t.id; }
  const last = await env.DB.prepare('SELECT MAX(n) AS n FROM cycle_sessions WHERE cycle_id = ?').bind(c.id).first();
  const s = { id: randomId('ss'), cycle_id: c.id, n: (last && last.n || 0) + 1, date: isoDate(b.date), unit_id: unitId, teacher_id: teacherId, status: 'planned', updated_at: Date.now() };
  await env.DB.prepare('INSERT INTO cycle_sessions (id, cycle_id, n, date, unit_id, teacher_id, status, updated_at) VALUES (?,?,?,?,?,?,?,?)')
    .bind(s.id, s.cycle_id, s.n, s.date, s.unit_id, s.teacher_id, s.status, s.updated_at).run();
  return json({ ok: true, session: publicSession(s, content) }, 201);
}

export async function updateSession({ request, env, params }) {
  const g = await requireStaff(request, env); if (g.res) return g.res;
  const s = await loadSession(env, params[0]);
  if (!s) return notFound('המפגש');
  const c = await loadCycle(env, s.cycle_id);
  if (!isTeacherOf(g.user, c, s)) return bad('זה לא מפגש שלך.', 403);
  const b = await readJson(request) || {};
  const manager = isManager(g.user);
  if (!manager && (b.date !== undefined || b.teacherId !== undefined)) return bad('שינוי תאריך או מורה מחליף שמור להנהלה.', 403);
  const content = parseJson(c.content, { units: [] });
  const next = { ...s };
  if (b.unitId !== undefined) {
    next.unit_id = b.unitId ? str(b.unitId, 16) : null;
    if (next.unit_id && !findUnit(content, next.unit_id)) return bad('היחידה לא קיימת במחברת של הסייקל.', 422);
    /* What was written belongs to the unit it was written in: swapping the
       unit would hide it. */
    if (next.unit_id !== s.unit_id && await env.DB.prepare("SELECT 1 FROM cycle_entries WHERE session_id = ? AND value != '' LIMIT 1").bind(s.id).first()) {
      return bad('כבר נכתבו הערות במחברת של המפגש הזה, ולכן אי אפשר להחליף את היחידה. אפשר להוסיף מפגש חדש ליחידה האחרת.', 409);
    }
  }
  if (b.status !== undefined) { if (SESSION_STATUSES.indexOf(b.status) < 0) return bad('סטטוס לא חוקי.', 422); next.status = b.status; }
  if (b.date !== undefined) next.date = isoDate(b.date);
  if (b.teacherId !== undefined) {
    if (!b.teacherId) next.teacher_id = null;
    else { const t = await teacherOk(env, str(b.teacherId, 64)); if (!t) return bad('המורה המחליף/ה לא נמצא/ה.', 422); next.teacher_id = t.id; }
  }
  next.updated_at = Date.now();
  await env.DB.prepare('UPDATE cycle_sessions SET unit_id=?, status=?, date=?, teacher_id=?, updated_at=? WHERE id=?')
    .bind(next.unit_id, next.status, next.date, next.teacher_id, next.updated_at, s.id).run();
  return json({ ok: true, session: publicSession(next, content) });
}

/* Pickers for the admin screens. A pedagogical manager has no access to the
   account list (/api/staff/users is admin-only), so these return just names. */
export async function listTeachers({ request, env }) {
  const g = await requireManager(request, env); if (g.res) return g.res;
  const { results } = await env.DB.prepare(`SELECT id, name, role FROM staff_users WHERE active = 1 AND role IN (${TEACHING_ROLES.map(() => '?').join(',')}) ORDER BY role != ?, name`).bind(...TEACHING_ROLES, TEACHER_ROLE).all();
  return json({ ok: true, teachers: results.map(t => ({ id: t.id, name: t.name, role: t.role })) });
}

export async function listStudents({ request, env }) {
  const g = await requireManager(request, env); if (g.res) return g.res;
  const q = str(new URL(request.url).searchParams.get('q'), 60);
  const { results } = await env.DB.prepare(
    `SELECT id, name, active FROM staff_users WHERE role = ? ${q ? 'AND name LIKE ?' : ''} ORDER BY name LIMIT 50`
  ).bind(...(q ? [STUDENT_ROLE, '%' + q.replace(/[%_]/g, '') + '%'] : [STUDENT_ROLE])).all();
  return json({ ok: true, students: results.map(s => ({ id: s.id, name: s.name, active: !!s.active })) });
}
