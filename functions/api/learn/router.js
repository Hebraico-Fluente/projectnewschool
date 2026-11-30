/* /api/learn/* — master notebooks, cycles and live session notebooks.
   Its own router, like training.js, so src/worker.js stays short. */

import { json } from '../../_shared.js';
import { requireSignedIn, bad, checkOrigin } from '../../_learn.js';
import * as T from './templates.js';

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
  ['PATCH', new RegExp('^/flags/' + ID + '$'), T.updateFlag]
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
