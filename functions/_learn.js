/* Shared guards and helpers for /api/learn/*. Same session as the rest of
   the portal; every handler checks the caller's role itself. */

import { json } from './_shared.js';
import { currentStaff } from './_staff.js';
import { MANAGER_ROLES, isManager } from './_training.js';

export { isManager, MANAGER_ROLES };
export const TEACHER_ROLE = 'מורה';
export const STUDENT_ROLE = 'תלמיד';
/* Reception (מנהלת קבלה) has no business in course content. */
const LEARN_ROLES = [...MANAGER_ROLES, TEACHER_ROLE, STUDENT_ROLE];

export const bad = (error, status = 400) => json({ ok: false, error }, status);
export const notFound = (what) => bad(what + ' לא נמצא/ה.', 404);

export async function requireSignedIn(request, env) {
  const user = await currentStaff(request, env);
  if (!user) return { res: bad('נדרשת התחברות.', 401) };
  if (LEARN_ROLES.indexOf(user.role) < 0) return { res: bad('אין לך גישה לאזור הזה.', 403) };
  return { user };
}

export async function requireManager(request, env) {
  const g = await requireSignedIn(request, env);
  if (g.res) return g;
  if (!isManager(g.user)) return { res: bad('הפעולה הזו שמורה להנהלה הפדגוגית.', 403) };
  return g;
}

export async function requireStaff(request, env) {
  const g = await requireSignedIn(request, env);
  if (g.res) return g;
  if (g.user.role === STUDENT_ROLE) return { res: bad('הפעולה הזו שמורה לצוות.', 403) };
  return g;
}

/* The cycle's teacher, the session's substitute, or a manager. */
export function isTeacherOf(user, cycle, session) {
  if (!user || !cycle) return false;
  if (isManager(user)) return true;
  if (user.role !== TEACHER_ROLE) return false;
  if (session && session.teacher_id) return session.teacher_id === user.id || cycle.teacher_id === user.id;
  return cycle.teacher_id === user.id;
}

/* Writes from another origin are refused. The cookie is SameSite=Lax
   already; this is the second lock. A missing Origin (curl, tests) passes. */
export function checkOrigin(request) {
  const origin = request.headers.get('Origin');
  if (!origin) return null;
  if (origin !== new URL(request.url).origin) return bad('בקשה ממקור לא מורשה.', 403);
  return null;
}
