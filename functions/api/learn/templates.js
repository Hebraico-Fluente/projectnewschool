/* Levels, master notebooks (templates), their versions, and content flags.
   Managers edit; teachers can list templates and report problems; students
   reach none of this. */

import { json } from '../../_shared.js';
import { randomId, readJson } from '../../_staff.js';
import { parseJson, str, text } from '../../_training.js';
import { requireManager, requireStaff, isManager, bad, notFound } from '../../_learn.js';
import { validateTemplate, MAX_DOC_BYTES } from '../../_content.js';

const KINDS = ['main', 'practice', 'course'];

function publicTemplate(t, withContent) {
  const out = {
    id: t.id, levelId: t.level_id, languageCode: t.language_code, kind: t.kind, title: t.title,
    source: parseJson(t.source_json, {}), rev: t.rev, publishedRev: t.published_rev,
    publishedAt: t.published_at || 0, updatedAt: t.updated_at, updatedBy: t.updated_by,
    dirty: t.rev !== t.published_rev, everPublished: t.published != null
  };
  if (withContent) {
    out.draft = parseJson(t.draft, {});
    out.published = t.published == null ? null : parseJson(t.published, {});
  }
  return out;
}

const publicFlag = (f) => ({
  id: f.id, templateId: f.template_id, blockId: f.block_id, note: f.note, origin: f.origin,
  status: f.status, byName: f.by_name, createdAt: f.created_at, resolvedAt: f.resolved_at || 0
});

async function snapshot(env, t, kind, byName, doc) {
  await env.DB.prepare(
    'INSERT INTO template_versions (id, template_id, rev, kind, snapshot, by_name, created_at) VALUES (?,?,?,?,?,?,?)'
  ).bind(randomId('tv'), t.id, t.rev, kind, typeof doc === 'string' ? doc : JSON.stringify(doc), byName, Date.now()).run();
}

const loadTemplate = (env, id) => env.DB.prepare('SELECT * FROM templates WHERE id = ?').bind(id).first();

export async function createLevel({ request, env }) {
  const g = await requireManager(request, env); if (g.res) return g.res;
  const b = await readJson(request) || {};
  const languageCode = str(b.languageCode, 8), slug = str(b.slug, 40), title = str(b.title, 200);
  if (!slug || !title || !/^[a-z0-9-]+$/.test(slug)) return bad('נדרשים קוד רמה (אותיות לטיניות קטנות, ספרות ומקף) ושם.', 422);
  const lang = await env.DB.prepare('SELECT code FROM languages WHERE code = ?').bind(languageCode).first();
  if (!lang) return bad('שפה לא מוכרת.', 422);
  if (await env.DB.prepare('SELECT id FROM levels WHERE slug = ?').bind(slug).first()) return bad('כבר קיימת רמה עם הקוד הזה.', 409);
  const level = { id: randomId('lv'), languageCode, slug, title, cefr: str(b.cefr, 8) || null, sort: Number(b.sort) || 0 };
  await env.DB.prepare('INSERT INTO levels (id, language_code, slug, title, cefr, sort, created_at) VALUES (?,?,?,?,?,?,?)')
    .bind(level.id, languageCode, slug, title, level.cefr, level.sort, Date.now()).run();
  return json({ ok: true, level }, 201);
}

export async function importTemplate({ request, env }) {
  const g = await requireManager(request, env); if (g.res) return g.res;
  const raw = await request.text();
  if (raw.length > MAX_DOC_BYTES + 64 * 1024) return bad('הקובץ גדול מדי (מעל 2MB).', 413);
  const b = parseJson(raw, null);
  if (!b || typeof b !== 'object') return bad('גוף הבקשה אינו JSON תקין.');
  const v = validateTemplate(b.doc);
  if (!v.ok) return json({ ok: false, error: 'המחברת לא עברה בדיקת מבנה.', problems: v.problems.slice(0, 50) }, 422);
  const kind = KINDS.indexOf(b.kind) > -1 ? b.kind : 'main';
  const title = str(b.title, 200) || 'מחברת';
  const languageCode = str(b.languageCode, 8);
  if (!await env.DB.prepare('SELECT code FROM languages WHERE code = ?').bind(languageCode).first()) return bad('שפה לא מוכרת.', 422);
  const levelId = b.levelId ? str(b.levelId, 64) : null;
  if (levelId && !await env.DB.prepare('SELECT id FROM levels WHERE id = ?').bind(levelId).first()) return bad('הרמה לא נמצאה.', 422);
  const now = Date.now(), by = g.user.name;
  const source = JSON.stringify(b.doc.source || {});
  const draft = JSON.stringify(b.doc);
  let t, status;
  if (b.templateId) {
    t = await loadTemplate(env, str(b.templateId, 64));
    if (!t) return notFound('המחברת');
    await env.DB.prepare('UPDATE templates SET draft=?, source_json=?, title=?, rev=rev+1, updated_at=?, updated_by=? WHERE id=?')
      .bind(draft, source, title, now, by, t.id).run();
    status = 200;
  } else {
    const id = randomId('tp');
    await env.DB.prepare(`INSERT INTO templates (id, level_id, language_code, kind, title, source_json, draft, rev, published_rev, updated_at, updated_by)
      VALUES (?,?,?,?,?,?,?,1,0,?,?)`).bind(id, levelId, languageCode, kind, title, source, draft, now, by).run();
    t = { id }; status = 201;
  }
  t = await loadTemplate(env, t.id);
  await snapshot(env, t, 'import', by, draft);
  const suspects = (b.report && Array.isArray(b.report.suspects) ? b.report.suspects : []).slice(0, 200);
  for (const s of suspects) {
    await env.DB.prepare(`INSERT INTO content_flags (id, template_id, block_id, note, origin, status, by_name, created_at)
      VALUES (?,?,?,?, 'import', 'open', ?, ?)`).bind(randomId('fl'), t.id, str(s.blockId, 80), text(s.note, 1000), 'ייבוא', now).run();
  }
  return json({ ok: true, template: publicTemplate(t, false) }, status);
}

export async function listTemplates({ request, env }) {
  const g = await requireStaff(request, env); if (g.res) return g.res;
  const { results } = await env.DB.prepare(
    'SELECT id, level_id, language_code, kind, title, source_json, rev, published_rev, published_at, updated_at, updated_by, published IS NOT NULL AS has_pub FROM templates ORDER BY language_code, title'
  ).all();
  return json({ ok: true, templates: results.map(t => publicTemplate({ ...t, published: t.has_pub ? '' : null }, false)) });
}

export async function getTemplate({ request, env, params }) {
  const g = await requireManager(request, env); if (g.res) return g.res;
  const t = await loadTemplate(env, params[0]);
  if (!t) return notFound('המחברת');
  const { results } = await env.DB.prepare('SELECT * FROM content_flags WHERE template_id = ? ORDER BY created_at').bind(t.id).all();
  return json({ ok: true, template: publicTemplate(t, true), flags: results.map(publicFlag) });
}

export async function publishTemplate({ request, env, params }) {
  const g = await requireManager(request, env); if (g.res) return g.res;
  const b = await readJson(request) || {};
  const t = await loadTemplate(env, params[0]);
  if (!t) return notFound('המחברת');
  if (Number(b.rev) !== t.rev) return bad('המחברת השתנתה מאז שנפתחה. רעננו ובדקו שוב לפני פרסום.', 409);
  const now = Date.now();
  await env.DB.prepare('UPDATE templates SET published=draft, published_rev=rev, published_at=? WHERE id=?').bind(now, t.id).run();
  const after = await loadTemplate(env, t.id);
  await snapshot(env, after, 'publish', g.user.name, after.published);
  return json({ ok: true, template: publicTemplate(after, false) });
}

export async function listVersions({ request, env, params }) {
  const g = await requireManager(request, env); if (g.res) return g.res;
  const { results } = await env.DB.prepare(
    'SELECT id, rev, kind, by_name, created_at FROM template_versions WHERE template_id = ? ORDER BY created_at, rowid'
  ).bind(params[0]).all();
  return json({ ok: true, versions: results.map(v => ({ id: v.id, rev: v.rev, kind: v.kind, byName: v.by_name, createdAt: v.created_at })) });
}

export async function restoreVersion({ request, env, params }) {
  const g = await requireManager(request, env); if (g.res) return g.res;
  const b = await readJson(request) || {};
  const t = await loadTemplate(env, params[0]);
  if (!t) return notFound('המחברת');
  const v = await env.DB.prepare('SELECT * FROM template_versions WHERE id = ? AND template_id = ?').bind(str(b.versionId, 64), t.id).first();
  if (!v) return notFound('הגרסה');
  await env.DB.prepare('UPDATE templates SET draft=?, rev=rev+1, updated_at=?, updated_by=? WHERE id=?')
    .bind(v.snapshot, Date.now(), g.user.name, t.id).run();
  const after = await loadTemplate(env, t.id);
  await snapshot(env, after, 'restore', g.user.name, v.snapshot);
  return json({ ok: true, template: publicTemplate(after, false) });
}

export async function listFlags({ request, env }) {
  const g = await requireStaff(request, env); if (g.res) return g.res;
  const url = new URL(request.url);
  const tid = str(url.searchParams.get('templateId'), 64);
  const q = tid
    ? env.DB.prepare('SELECT * FROM content_flags WHERE template_id = ? ORDER BY created_at DESC').bind(tid)
    : env.DB.prepare('SELECT * FROM content_flags ORDER BY created_at DESC LIMIT 500');
  const { results } = await q.all();
  return json({ ok: true, flags: results.map(publicFlag) });
}

export async function createFlag({ request, env }) {
  const g = await requireStaff(request, env); if (g.res) return g.res;
  const b = await readJson(request) || {};
  const t = await loadTemplate(env, str(b.templateId, 64));
  if (!t) return notFound('המחברת');
  const note = text(b.note, 2000);
  if (!note) return bad('כתבו מה הבעיה.', 422);
  const f = {
    id: randomId('fl'), template_id: t.id, block_id: str(b.blockId, 80), note,
    origin: isManager(g.user) ? 'admin' : 'teacher', status: 'open', by_name: g.user.name, created_at: Date.now()
  };
  await env.DB.prepare('INSERT INTO content_flags (id, template_id, block_id, note, origin, status, by_name, created_at) VALUES (?,?,?,?,?,?,?,?)')
    .bind(f.id, f.template_id, f.block_id, f.note, f.origin, f.status, f.by_name, f.created_at).run();
  return json({ ok: true, flag: publicFlag(f) }, 201);
}

export async function updateFlag({ request, env, params }) {
  const g = await requireManager(request, env); if (g.res) return g.res;
  const b = await readJson(request) || {};
  if (['open', 'resolved'].indexOf(b.status) < 0) return bad('סטטוס לא חוקי.', 422);
  const f = await env.DB.prepare('SELECT * FROM content_flags WHERE id = ?').bind(params[0]).first();
  if (!f) return notFound('הדיווח');
  await env.DB.prepare('UPDATE content_flags SET status=?, resolved_at=? WHERE id=?')
    .bind(b.status, b.status === 'resolved' ? Date.now() : null, f.id).run();
  return json({ ok: true, flag: publicFlag(await env.DB.prepare('SELECT * FROM content_flags WHERE id = ?').bind(f.id).first()) });
}

