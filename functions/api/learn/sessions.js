/* One session's notebook: what the teacher writes during class, who was
   there, and what each student may read afterwards.

   The rule for students, enforced here and nowhere else: enrolled in the
   cycle, marked present, and the session was held. They get the unit with
   teacher material removed and only the entries meant for the class. */

import { json } from '../../_shared.js';
import { readJson } from '../../_staff.js';
import { parseJson, str } from '../../_training.js';
import { requireSignedIn, isTeacherOf, bad, notFound, STUDENT_ROLE } from '../../_learn.js';
import { findUnit, unitForStudent, entriesForStudent, slotVisibility } from '../../_content.js';
import { loadCycle, loadSession, publicSession } from './cycles.js';

export const MAX_ENTRY = 4000;
const MAX_BATCH = 50;

const publicEntry = (e) => ({ blockId: e.block_id, slotId: e.slot_id, value: e.value, rev: e.rev, updatedAt: e.updated_at });

async function languageOf(env, c) {
  const row = await env.DB.prepare(
    `SELECT l.code, l.name_he, l.dir, l.font_stack FROM templates t JOIN languages l ON l.code = t.language_code WHERE t.id = ?`
  ).bind(c.template_id).first();
  return row ? { code: row.code, nameHe: row.name_he, dir: row.dir, fontStack: row.font_stack } : { code: '', nameHe: '', dir: 'ltr', fontStack: '' };
}

async function studentMayRead(env, user, c, s) {
  if (user.role !== STUDENT_ROLE || s.status !== 'held') return false;
  const row = await env.DB.prepare(
    `SELECT a.present FROM cycle_students cs JOIN cycle_attendance a ON a.user_id = cs.user_id AND a.session_id = ?
      WHERE cs.cycle_id = ? AND cs.user_id = ?`
  ).bind(s.id, c.id, user.id).first();
  return !!(row && row.present);
}

async function load(env, id) {
  const s = await loadSession(env, id);
  if (!s) return {};
  return { s, c: await loadCycle(env, s.cycle_id) };
}

export async function getNotebook({ request, env, params }) {
  const g = await requireSignedIn(request, env); if (g.res) return g.res;
  const { s, c } = await load(env, params[0]);
  if (!s) return notFound('המפגש');
  const staff = isTeacherOf(g.user, c, s);
  if (!staff && !await studentMayRead(env, g.user, c, s)) return bad('אין לך גישה לשיעור הזה.', 403);
  const content = parseJson(c.content, { units: [] });
  const unit = s.unit_id ? findUnit(content, s.unit_id) : null;
  const { results } = await env.DB.prepare('SELECT * FROM cycle_entries WHERE session_id = ?').bind(s.id).all();
  let entries = results.map(publicEntry);
  if (!staff) entries = entriesForStudent(content, entries);
  return json({
    ok: true,
    cycle: { id: c.id, title: c.title, status: c.status, kind: c.kind, language: await languageOf(env, c) },
    session: publicSession(s, content),
    unit: unit ? (staff ? unit : unitForStudent(unit)) : null,
    entries,
    canWrite: staff && c.status === 'running'
  });
}

export async function putEntries({ request, env, params }) {
  const g = await requireSignedIn(request, env); if (g.res) return g.res;
  const { s, c } = await load(env, params[0]);
  if (!s) return notFound('המפגש');
  if (!isTeacherOf(g.user, c, s)) return bad('רק המורה של המפגש יכול/ה לכתוב במחברת.', 403);
  if (c.status === 'archived') return bad('הסייקל בארכיון — המחברת לקריאה בלבד.', 403);
  if (c.status !== 'running') return bad('הסייקל עוד לא הופעל — אפשר לכתוב במחברת אחרי שההנהלה מפעילה אותו.', 403);
  if (!s.unit_id) return bad('עוד לא נבחרה יחידה למפגש הזה.', 422);
  const b = await readJson(request) || {};
  const list = Array.isArray(b.entries) ? b.entries : [];
  if (!list.length || list.length > MAX_BATCH) return bad('צריך בין 1 ל־' + MAX_BATCH + ' שדות בכל שמירה.', 422);
  const content = parseJson(c.content, { units: [] });
  const prefix = s.unit_id + '-';
  const clean = [];
  for (const e of list) {
    const blockId = str(e.blockId, 80), slotId = str(e.slotId, 40);
    const value = String(e.value == null ? '' : e.value).replace(/\u0000/g, '');
    if (!blockId.startsWith(prefix) || slotVisibility(content, blockId, slotId) === null) return bad('שדה לא מוכר: ' + blockId + '/' + slotId, 422);
    if (value.length > MAX_ENTRY) return bad('הטקסט ארוך מדי (עד ' + MAX_ENTRY + ' תווים בשדה).', 422);
    clean.push({ blockId, slotId, value, rev: Number(e.rev) || 0 });
  }
  const saved = [], conflicts = [];
  const now = Date.now();
  for (const e of clean) {
    const cur = await env.DB.prepare('SELECT * FROM cycle_entries WHERE session_id = ? AND block_id = ? AND slot_id = ?').bind(s.id, e.blockId, e.slotId).first();
    const curRev = cur ? cur.rev : 0;
    if (e.rev !== curRev) { conflicts.push(cur ? publicEntry(cur) : { blockId: e.blockId, slotId: e.slotId, value: '', rev: 0, updatedAt: 0 }); continue; }
    /* The WHERE on rev makes the check-and-write atomic against a racing save. */
    const r = cur
      ? await env.DB.prepare('UPDATE cycle_entries SET value=?, rev=rev+1, updated_by=?, updated_at=? WHERE session_id=? AND block_id=? AND slot_id=? AND rev=?')
          .bind(e.value, g.user.id, now, s.id, e.blockId, e.slotId, curRev).run()
      : await env.DB.prepare('INSERT OR IGNORE INTO cycle_entries (session_id, block_id, slot_id, value, rev, updated_by, updated_at) VALUES (?,?,?,?,1,?,?)')
          .bind(s.id, e.blockId, e.slotId, e.value, g.user.id, now).run();
    if (!r.meta.changes) {
      const now2 = await env.DB.prepare('SELECT * FROM cycle_entries WHERE session_id = ? AND block_id = ? AND slot_id = ?').bind(s.id, e.blockId, e.slotId).first();
      conflicts.push(publicEntry(now2));
      continue;
    }
    saved.push({ blockId: e.blockId, slotId: e.slotId, rev: curRev + 1, updatedAt: now });
  }
  return json({ ok: saved.length > 0, saved, conflicts, error: saved.length ? undefined : 'השדה השתנה בינתיים במקום אחר.' }, saved.length ? 200 : 409);
}

async function sheet(env, c, s) {
  const { results } = await env.DB.prepare(
    `SELECT u.id, u.name, a.present FROM cycle_students cs JOIN staff_users u ON u.id = cs.user_id
       LEFT JOIN cycle_attendance a ON a.session_id = ? AND a.user_id = u.id
      WHERE cs.cycle_id = ? ORDER BY u.name`
  ).bind(s.id, c.id).all();
  return results.map(r => ({ userId: r.id, name: r.name, present: r.present == null ? null : !!r.present }));
}

export async function getAttendance({ request, env, params }) {
  const g = await requireSignedIn(request, env); if (g.res) return g.res;
  const { s, c } = await load(env, params[0]);
  if (!s) return notFound('המפגש');
  if (!isTeacherOf(g.user, c, s)) return bad('זה לא מפגש שלך.', 403);
  return json({ ok: true, sheet: await sheet(env, c, s) });
}

export async function putAttendance({ request, env, params }) {
  const g = await requireSignedIn(request, env); if (g.res) return g.res;
  const { s, c } = await load(env, params[0]);
  if (!s) return notFound('המפגש');
  if (!isTeacherOf(g.user, c, s)) return bad('זה לא מפגש שלך.', 403);
  if (c.status === 'archived') return bad('הסייקל בארכיון.', 403);
  const b = await readJson(request) || {};
  const marks = Array.isArray(b.marks) ? b.marks.slice(0, 200) : [];
  const { results } = await env.DB.prepare('SELECT user_id FROM cycle_students WHERE cycle_id = ?').bind(c.id).all();
  const enrolled = new Set(results.map(r => r.user_id));
  for (const m of marks) if (!enrolled.has(str(m.userId, 64))) return bad('התלמיד/ה לא רשום/ה לסייקל הזה.', 422);
  const now = Date.now();
  for (const m of marks) {
    await env.DB.prepare(`INSERT INTO cycle_attendance (session_id, user_id, present, marked_by, marked_at) VALUES (?,?,?,?,?)
      ON CONFLICT (session_id, user_id) DO UPDATE SET present=excluded.present, marked_by=excluded.marked_by, marked_at=excluded.marked_at`)
      .bind(s.id, str(m.userId, 64), m.present ? 1 : 0, g.user.id, now).run();
  }
  return json({ ok: true, sheet: await sheet(env, c, s) });
}
