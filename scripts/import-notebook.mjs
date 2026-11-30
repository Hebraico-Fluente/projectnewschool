#!/usr/bin/env node
/* Import one Drive notebook (its Markdown export) as a master template.

     node scripts/import-notebook.mjs <file.md> --language es --level es-1 \
       --title "Cuaderno digital 2026 - Espanol Nivel 1" --drive <driveFileId> \
       [--kind main|practice|course] [--out content/es-1.json] \
       [--push https://<host> --user <admin> --pass <password> [--template <id>]]

   Prints the import report. --out writes the canonical JSON (content/ is
   gitignored: real course content never goes into the repository).
   --push signs in and sends it to POST /api/learn/templates/import as a new
   draft (or a new draft of --template); publishing is a separate, reviewed step. */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseNotebook } from './lib/parse-notebook.mjs';
import { validateTemplate } from '../functions/_content.js';

const args = process.argv.slice(2);
const file = args.find(a => !a.startsWith('--') && !args[args.indexOf(a) - 1]?.startsWith('--'));
const opt = (k, d = '') => { const i = args.indexOf('--' + k); return i > -1 ? args[i + 1] : d; };
if (!file || !opt('language')) {
  console.error('usage: import-notebook.mjs <file.md> --language <code> [--level <slug>] [--title …] [--drive …] [--out …] [--push <base> --user … --pass …]');
  process.exit(2);
}

const { doc, report } = parseNotebook(readFileSync(file, 'utf8'), {
  language: opt('language'), sourceTitle: opt('title'), driveId: opt('drive')
});
const v = validateTemplate(doc);

console.log(`units: ${report.units} · slots: ${report.slots} · images: ${report.images}`);
console.log('sections:', Object.entries(report.sectionsByKind).map(([k, n]) => k + '=' + n).join(' '));
console.log(`unclassified (${report.unclassified.length}):`);
for (const u of report.unclassified) console.log('  ' + u.line + '  ' + u.text);
console.log(`suspects (${report.suspects.length}):`);
for (const s of report.suspects) console.log('  ' + s.blockId + '  ' + s.note);
console.log(v.ok ? 'valid' : 'INVALID:\n  ' + v.problems.join('\n  '));
if (!v.ok) process.exit(1);

const out = opt('out');
if (out) { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, JSON.stringify({ doc, report }, null, 1)); console.log('wrote ' + out); }

const base = opt('push');
if (base) {
  const login = await fetch(base + '/api/staff/auth/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ user: opt('user'), pass: opt('pass') })
  });
  const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
  if (!login.ok || !cookie) { console.error('login failed', login.status); process.exit(1); }
  let levelId;
  if (opt('level')) {
    const lv = await (await fetch(base + '/api/learn/levels', { headers: { cookie } })).json();
    const found = (lv.levels || []).find(l => l.slug === opt('level'));
    if (!found) { console.error('level not found: ' + opt('level') + ' — create it in the admin area first'); process.exit(1); }
    levelId = found.id;
  }
  const r = await fetch(base + '/api/learn/templates/import', {
    method: 'POST', headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({
      templateId: opt('template') || undefined, levelId, languageCode: opt('language'),
      kind: opt('kind', 'main'), title: opt('title') || doc.units[0]?.title || 'notebook', doc, report
    })
  });
  const body = await r.json();
  console.log(r.status, JSON.stringify(body).slice(0, 300));
  if (!r.ok) process.exit(1);
}
