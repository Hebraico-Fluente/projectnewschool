/* What each person needs to see at a glance: the teacher's feedback after a
   session, the student's "where am I", the teacher's day, and the owner's
   overview of every running cycle. Plain counts, no scores. */

import { json } from '../../_shared.js';
import { randomId, readJson } from '../../_staff.js';
import { parseJson, str, text } from '../../_training.js';
import { requireSignedIn, requireManager, requireStaff, isManager, isTeacherOf, bad, notFound, STUDENT_ROLE, TEACHER_ROLE } from '../../_learn.js';
import { findUnit } from '../../_content.js';
import { loadCycle, loadSession, publicSession } from './cycles.js';

export const todayIL = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());

export async function postFeedback({ request, env, params }) {
  const g = await requireStaff(request, env); if (g.res) return g.res;
  const s = await loadSession(env, params[0]);
  if (!s) return notFound('המפגש');
  const c = await loadCycle(env, s.cycle_id);
  if (!isTeacherOf(g.user, c, s)) return bad('רק המורה של המפגש משאיר/ה עליו משוב.', 403);
  const b = await readJson(request) || {};
  const howItWent = text(b.howItWent, 2000);
  if (!howItWent) return bad('כתבו כמה מילים על איך השיעור הלך.', 422);
  const materialIssue = b.materialIssue ? 1 : 0;
  const materialNote = text(b.materialNote, 2000);
  const blockId = str(b.blockId, 80);
  const { results: enrolled } = await env.DB.prepare('SELECT user_id FROM cycle_students WHERE cycle_id = ?').bind(c.id).all();
  const ids = new Set(enrolled.map(r => r.user_id));
  const notes = (Array.isArray(b.studentNotes) ? b.studentNotes : []).slice(0, 100)
    .map(n => ({ userId: str(n.userId, 64), note: text(n.note, 1000) })).filter(n => n.note && ids.has(n.userId));
  const now = Date.now();
  /* A flag is opened when an issue is first reported (or its note changes),
     not every time the same feedback is saved again. */
  const prev = await env.DB.prepare('SELECT material_issue, material_note, block_id FROM session_feedback WHERE session_id = ? AND teacher_id = ?').bind(s.id, g.user.id).first();
  const newIssue = materialIssue && !(prev && prev.material_issue && prev.material_note === materialNote && prev.block_id === blockId);
  await env.DB.prepare(`INSERT INTO session_feedback (session_id, teacher_id, how_it_went, material_issue, material_note, block_id, student_notes, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT (session_id, teacher_id) DO UPDATE SET how_it_went=excluded.how_it_went,
    material_issue=excluded.material_issue, material_note=excluded.material_note, block_id=excluded.block_id,
    student_notes=excluded.student_notes, updated_at=excluded.updated_at`)
    .bind(s.id, g.user.id, howItWent, materialIssue, materialNote, blockId, JSON.stringify(notes), now, now).run();
  if (newIssue) {
    await env.DB.prepare(`INSERT INTO content_flags (id, template_id, block_id, note, origin, status, by_name, created_at)
      VALUES (?,?,?,?, 'teacher', 'open', ?, ?)`)
      .bind(randomId('fl'), c.template_id, blockId, materialNote || howItWent, g.user.name, now).run();
  }
  return json({ ok: true });
}

export async function listFeedback({ request, env }) {
  const g = await requireManager(request, env); if (g.res) return g.res;
  const url = new URL(request.url);
  const where = [], args = [];
  if (url.searchParams.get('teacherId')) { where.push('f.teacher_id = ?'); args.push(str(url.searchParams.get('teacherId'), 64)); }
  if (url.searchParams.get('levelId')) { where.push('c.level_id = ?'); args.push(str(url.searchParams.get('levelId'), 64)); }
  if (url.searchParams.get('issues') === '1') where.push('f.material_issue = 1');
  const { results } = await env.DB.prepare(
    `SELECT f.*, s.n, s.date, s.unit_id, c.id AS cycle_id, c.title AS cycle_title, c.content, u.name AS teacher_name
       FROM session_feedback f JOIN cycle_sessions s ON s.id = f.session_id JOIN cycles c ON c.id = s.cycle_id
       LEFT JOIN staff_users u ON u.id = f.teacher_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY f.updated_at DESC LIMIT 300`
  ).bind(...args).all();
  const names = new Map();
  const nameOf = async (id) => {
    if (!names.has(id)) { const r = await env.DB.prepare('SELECT name FROM staff_users WHERE id = ?').bind(id).first(); names.set(id, r ? r.name : '(חשבון נמחק)'); }
    return names.get(id);
  };
  const feedback = [];
  for (const f of results) {
    const unit = f.unit_id ? findUnit(parseJson(f.content, { units: [] }), f.unit_id) : null;
    const notes = [];
    for (const n of parseJson(f.student_notes, [])) notes.push({ ...n, name: await nameOf(n.userId) });
    feedback.push({
      sessionId: f.session_id, cycleId: f.cycle_id, cycleTitle: f.cycle_title, sessionN: f.n, date: f.date,
      unitTitle: unit ? unit.title : '', teacherId: f.teacher_id, teacherName: f.teacher_name || '(חשבון נמחק)',
      howItWent: f.how_it_went, materialIssue: !!f.material_issue, materialNote: f.material_note, blockId: f.block_id,
      studentNotes: notes, updatedAt: f.updated_at
    });
  }
  return json({ ok: true, feedback });
}

export async function myLearning({ request, env }) {
  const g = await requireSignedIn(request, env); if (g.res) return g.res;
  if (g.user.role !== STUDENT_ROLE) return bad('האזור הזה מיועד לתלמידים.', 403);
  const { results: cycles } = await env.DB.prepare(
    `SELECT c.*, l.code AS lang_code, l.name_he AS lang_name, l.dir AS lang_dir FROM cycle_students cs
       JOIN cycles c ON c.id = cs.cycle_id JOIN templates t ON t.id = c.template_id JOIN languages l ON l.code = t.language_code
      WHERE cs.user_id = ? ORDER BY c.start_date DESC`
  ).bind(g.user.id).all();
  const today = todayIL();
  const current = [], archived = [];
  for (const c of cycles) {
    const content = parseJson(c.content, { units: [] });
    const { results: sessions } = await env.DB.prepare(
      `SELECT s.*, a.present FROM cycle_sessions s LEFT JOIN cycle_attendance a ON a.session_id = s.id AND a.user_id = ?
        WHERE s.cycle_id = ? ORDER BY s.n`
    ).bind(g.user.id, c.id).all();
    const held = sessions.filter(s => s.status === 'held');
    const attendedList = held.filter(s => s.present === 1);
    const next = sessions.filter(s => s.status === 'planned' && s.date && s.date >= today).sort((a, b) => a.date < b.date ? -1 : 1)[0];
    const summary = {
      id: c.id, title: c.title, kind: c.kind, status: c.status,
      language: { code: c.lang_code, nameHe: c.lang_name, dir: c.lang_dir },
      held: held.length, attended: attendedList.length,
      next: next ? { date: next.date, unitTitle: publicSession(next, content).unitTitle } : null,
      sessions: attendedList.map(s => { const p = publicSession(s, content); return { id: p.id, n: p.n, date: p.date, unitTitle: p.unitTitle }; })
    };
    (c.status === 'archived' ? archived : current).push(summary);
  }
  return json({ ok: true, current, archived });
}

export async function myTeaching({ request, env }) {
  const g = await requireStaff(request, env); if (g.res) return g.res;
  if (g.user.role !== TEACHER_ROLE && !isManager(g.user)) return bad('האזור הזה מיועד למורים.', 403);
  const { results: cycles } = await env.DB.prepare(
    `SELECT DISTINCT c.id, c.title, c.kind, c.status, c.teacher_id, c.start_date, c.end_date, c.content FROM cycles c
      WHERE c.status != 'archived' AND (c.teacher_id = ? OR EXISTS (SELECT 1 FROM cycle_sessions s WHERE s.cycle_id = c.id AND s.teacher_id = ?))
      ORDER BY c.start_date DESC`
  ).bind(g.user.id, g.user.id).all();
  const today = todayIL(), todayList = [], awaiting = [];
  for (const c of cycles) {
    const content = parseJson(c.content, { units: [] });
    const { results: sessions } = await env.DB.prepare(
      `SELECT s.*, (SELECT COUNT(*) FROM session_feedback f WHERE f.session_id = s.id) AS fb FROM cycle_sessions s WHERE s.cycle_id = ? ORDER BY s.n`
    ).bind(c.id).all();
    for (const s of sessions) {
      if (!isTeacherOf(g.user, c, s) || (isManager(g.user) && c.teacher_id !== g.user.id && s.teacher_id !== g.user.id)) continue;
      const p = { ...publicSession(s, content), cycleTitle: c.title };
      if (s.date === today && s.status !== 'cancelled') todayList.push(p);
      if (s.status === 'held' && !s.fb) awaiting.push(p);
    }
  }
  return json({
    ok: true, today: todayList, awaitingFeedback: awaiting,
    cycles: cycles.map(c => ({ id: c.id, title: c.title, kind: c.kind, status: c.status, startDate: c.start_date, endDate: c.end_date }))
  });
}

export async function overview({ request, env }) {
  const g = await requireManager(request, env); if (g.res) return g.res;
  const { results } = await env.DB.prepare(
    `SELECT c.id, c.title, c.kind, c.status, c.template_id, c.start_date, c.end_date, u.name AS teacher_name,
       (SELECT COUNT(*) FROM cycle_sessions s WHERE s.cycle_id = c.id AND s.status != 'cancelled') AS planned,
       (SELECT COUNT(*) FROM cycle_sessions s WHERE s.cycle_id = c.id AND s.status = 'held') AS held,
       (SELECT COUNT(*) FROM cycle_attendance a JOIN cycle_sessions s ON s.id = a.session_id WHERE s.cycle_id = c.id AND s.status = 'held') AS marked,
       (SELECT COUNT(*) FROM cycle_attendance a JOIN cycle_sessions s ON s.id = a.session_id WHERE s.cycle_id = c.id AND s.status = 'held' AND a.present = 1) AS present,
       (SELECT COUNT(*) FROM cycle_students cs WHERE cs.cycle_id = c.id) AS students,
       (SELECT MAX(f.updated_at) FROM session_feedback f JOIN cycle_sessions s ON s.id = f.session_id WHERE s.cycle_id = c.id) AS last_fb,
       (SELECT COUNT(*) FROM content_flags fl WHERE fl.template_id = c.template_id AND fl.status = 'open') AS open_flags
     FROM cycles c LEFT JOIN staff_users u ON u.id = c.teacher_id
     WHERE c.status != 'archived' ORDER BY c.kind, c.start_date DESC`
  ).all();
  const cycles = results.map(r => ({
    id: r.id, title: r.title, kind: r.kind, status: r.status, teacher: r.teacher_name || '', startDate: r.start_date, endDate: r.end_date,
    students: r.students, planned: r.planned, held: r.held,
    attendancePct: r.marked ? Math.round(100 * r.present / r.marked) : null,
    lastFeedbackAt: r.last_fb || 0, openFlags: r.open_flags
  }));
  const totals = {
    running: cycles.filter(c => c.status === 'running').length,
    held: cycles.reduce((a, c) => a + c.held, 0),
    students: cycles.reduce((a, c) => a + c.students, 0),
    openFlags: (await env.DB.prepare("SELECT COUNT(*) AS n FROM content_flags WHERE status = 'open'").first()).n
  };
  return json({ ok: true, cycles, totals });
}
