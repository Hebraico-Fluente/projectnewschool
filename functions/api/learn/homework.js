/* Homework for a lesson: built from the unit's vocabulary, answered by
   students who attended, checked on the server, summarised for the teacher. */

import { json } from '../../_shared.js';
import { randomId, readJson } from '../../_staff.js';
import { parseJson, str } from '../../_training.js';
import { requireSignedIn, isTeacherOf, bad, notFound, STUDENT_ROLE } from '../../_learn.js';
import { findUnit } from '../../_content.js';
import { buildHomework, publicItem, checkAnswer } from '../../_homework.js';
import { loadCycle, loadSession } from './cycles.js';

async function context(request, env, id) {
  const g = await requireSignedIn(request, env); if (g.res) return g;
  const s = await loadSession(env, id);
  if (!s) return { res: notFound('המפגש') };
  const c = await loadCycle(env, s.cycle_id);
  const unit = s.unit_id ? findUnit(parseJson(c.content, { units: [] }), s.unit_id) : null;
  return { user: g.user, s, c, unit, items: unit ? buildHomework(unit, s.id) : [] };
}

async function attended(env, user, c, s) {
  if (user.role !== STUDENT_ROLE || s.status !== 'held') return false;
  const row = await env.DB.prepare(
    `SELECT a.present FROM cycle_students cs JOIN cycle_attendance a ON a.user_id = cs.user_id AND a.session_id = ? WHERE cs.cycle_id = ? AND cs.user_id = ?`
  ).bind(s.id, c.id, user.id).first();
  return !!(row && row.present);
}

export async function getHomework({ request, env, params }) {
  const x = await context(request, env, params[0]); if (x.res) return x.res;
  const staff = isTeacherOf(x.user, x.c, x.s);
  if (!staff && !await attended(env, x.user, x.c, x.s)) return bad('שיעורי הבית פתוחים לתלמידים שהיו בשיעור.', 403);
  const progress = {};
  if (!staff) {
    const { results } = await env.DB.prepare('SELECT item_id, result FROM homework_attempts WHERE session_id = ? AND user_id = ? ORDER BY created_at').bind(x.s.id, x.user.id).all();
    for (const r of results) progress[r.item_id] = r.result;   /* the latest attempt counts */
  }
  return json({ ok: true, unitTitle: x.unit ? x.unit.title : '', items: x.items.map(publicItem), progress });
}

export async function answerHomework({ request, env, params }) {
  const x = await context(request, env, params[0]); if (x.res) return x.res;
  if (!await attended(env, x.user, x.c, x.s)) return bad('רק תלמידים שהיו בשיעור עונים על שיעורי הבית.', 403);
  const b = await readJson(request) || {};
  const item = x.items.find(i => i.id === str(b.itemId, 120));
  if (!item) return bad('השאלה לא קיימת בשיעורי הבית של השיעור הזה.', 422);
  /* Flashcards are self-assessed: turning one over shows the answer and
     records nothing; then the student says whether they knew it. */
  if (b.reveal) return json({ ok: true, expected: item.answer });
  let given, r;
  if (b.self === 'knew' || b.self === 'not') {
    given = b.self === 'knew' ? item.answer : '';
    r = { result: b.self === 'knew' ? 'correct' : 'wrong', expected: item.answer };
  } else {
    given = str(b.answer, 200);
    r = checkAnswer(item, given);
  }
  await env.DB.prepare('INSERT INTO homework_attempts (id, session_id, user_id, item_id, answer, result, created_at) VALUES (?,?,?,?,?,?,?)')
    .bind(randomId('hw'), x.s.id, x.user.id, item.id, given, r.result, Date.now()).run();
  return json({ ok: true, ...r });
}

export async function homeworkResults({ request, env, params }) {
  const x = await context(request, env, params[0]); if (x.res) return x.res;
  if (!isTeacherOf(x.user, x.c, x.s)) return bad('התוצאות פתוחות למורה של המפגש.', 403);
  const { results } = await env.DB.prepare(
    `SELECT h.user_id, h.item_id, h.result, h.created_at, u.name FROM homework_attempts h LEFT JOIN staff_users u ON u.id = h.user_id
      WHERE h.session_id = ? ORDER BY h.created_at`
  ).bind(x.s.id).all();
  const latest = new Map(), wrongs = new Map();
  for (const r of results) {
    latest.set(r.user_id + '|' + r.item_id, r);
    if (r.result === 'wrong') wrongs.set(r.item_id, (wrongs.get(r.item_id) || 0) + 1);
  }
  const per = new Map();
  for (const r of latest.values()) {
    const p = per.get(r.user_id) || { userId: r.user_id, name: r.name || '(חשבון נמחק)', answered: 0, correct: 0 };
    p.answered++; if (r.result !== 'wrong') p.correct++;
    per.set(r.user_id, p);
  }
  const byId = new Map(x.items.map(i => [i.id, i]));
  const mistakes = [...wrongs].filter(([id]) => byId.has(id)).sort((a, b) => b[1] - a[1]).slice(0, 10)
    .map(([id, n]) => ({ itemId: id, prompt: byId.get(id).prompt, answer: byId.get(id).answer, wrong: n }));
  return json({ ok: true, total: x.items.length, students: [...per.values()], mistakes });
}
