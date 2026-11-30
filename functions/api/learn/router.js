/* /api/learn/* — master notebooks, cycles and live session notebooks.
   Its own router, like training.js, so src/worker.js stays short. */

import { json } from '../../_shared.js';
import { requireSignedIn, bad, checkOrigin } from '../../_learn.js';
import * as T from './templates.js';
import * as C from './cycles.js';
import * as S from './sessions.js';
import * as I from './insights.js';
import * as HW from './homework.js';

export const PREFIX = '/api/learn';
const ID = '([A-Za-z0-9_-]{1,64})';

async function listLanguages({ request, env }) {
  const g = await requireSignedIn(request, env);
  if (g.res) return g.res;
  const { results } = await env.DB.prepare(
    'SELECT code, name_he AS nameHe, dir, font_stack AS fontStack, explain_lang AS explainLang, mori_url AS moriUrl FROM languages ORDER BY sort'
  ).all();
  return json({ ok: true, languages: results });
}

async function listLevels({ request, env }) {
  const g = await requireSignedIn(request, env);
  if (g.res) return g.res;
  const { results } = await env.DB.prepare(
    'SELECT id, language_code AS languageCode, slug, title, cefr, sort FROM levels ORDER BY language_code, sort'
  ).all();
  return json({ ok: true, levels: results });
}

/* [method, pattern, handler]. Patterns are matched against the path after
   PREFIX; capture groups become params.id, params.sub … in order. */
const ROUTES = [
  ['GET', /^\/languages$/, listLanguages],
  ['GET', /^\/levels$/, listLevels],
  ['POST', /^\/levels$/, T.createLevel],
  ['POST', /^\/templates\/import$/, T.importTemplate],
  ['GET', /^\/templates$/, T.listTemplates],
  ['GET', new RegExp('^/templates/' + ID + '$'), T.getTemplate],
  ['POST', new RegExp('^/templates/' + ID + '/publish$'), T.publishTemplate],
  ['GET', new RegExp('^/templates/' + ID + '/versions$'), T.listVersions],
  ['POST', new RegExp('^/templates/' + ID + '/restore$'), T.restoreVersion],
  ['GET', /^\/flags$/, T.listFlags],
  ['POST', /^\/flags$/, T.createFlag],
  ['PATCH', new RegExp('^/flags/' + ID + '$'), T.updateFlag],
  ['GET', /^\/teachers$/, C.listTeachers],
  ['GET', /^\/students$/, C.listStudents],
  ['POST', /^\/cycles$/, C.createCycle],
  ['GET', /^\/cycles$/, C.listCycles],
  ['GET', new RegExp('^/cycles/' + ID + '$'), C.getCycle],
  ['PATCH', new RegExp('^/cycles/' + ID + '$'), C.updateCycle],
  ['POST', new RegExp('^/cycles/' + ID + '/students$'), C.addStudents],
  ['DELETE', new RegExp('^/cycles/' + ID + '/students/' + ID + '$'), C.removeStudent],
  ['POST', new RegExp('^/cycles/' + ID + '/sessions$'), C.addSession],
  ['PATCH', new RegExp('^/sessions/' + ID + '$'), C.updateSession],
  ['GET', new RegExp('^/sessions/' + ID + '/notebook$'), S.getNotebook],
  ['PUT', new RegExp('^/sessions/' + ID + '/entries$'), S.putEntries],
  ['GET', new RegExp('^/sessions/' + ID + '/attendance$'), S.getAttendance],
  ['PUT', new RegExp('^/sessions/' + ID + '/attendance$'), S.putAttendance],
  ['POST', new RegExp('^/sessions/' + ID + '/feedback$'), I.postFeedback],
  ['GET', /^\/feedback$/, I.listFeedback],
  ['GET', /^\/me\/learning$/, I.myLearning],
  ['GET', /^\/me\/teaching$/, I.myTeaching],
  ['GET', /^\/overview$/, I.overview],
  ['GET', new RegExp('^/sessions/' + ID + '/homework$'), HW.getHomework],
  ['POST', new RegExp('^/sessions/' + ID + '/homework/answer$'), HW.answerHomework],
  ['GET', new RegExp('^/sessions/' + ID + '/homework/results$'), HW.homeworkResults]
];

export function addRoutes(list) { ROUTES.push(...list); }

export async function handle(request, env, path) {
  const rest = path.slice(PREFIX.length) || '/';
  for (const [method, re, fn] of ROUTES) {
    if (method !== request.method) continue;
    const m = re.exec(rest);
    if (!m) continue;
    if (method !== 'GET') { const refused = checkOrigin(request); if (refused) return refused; }
    return fn({ request, env, params: m.slice(1) });
  }
  return bad('not found', 404);
}
