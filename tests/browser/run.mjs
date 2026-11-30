#!/usr/bin/env node
/* Browser checks for the learn area: boots a local Worker + D1 (like
   scripts/e2e.mjs, on its own port), seeds it through the API with synthetic
   fixtures, then drives Chromium through the pages.
     npm run test:browser            all specs
     npm run test:browser notebook   specs whose file name contains "notebook" */

import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, rmSync, existsSync, renameSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const PORT = 8974, BASE = `http://127.0.0.1:${PORT}`;
const BOOT = 'browser-bootstrap', PEPPER = 'browser-pepper';
const fixture = (n) => JSON.parse(readFileSync(new URL('../fixtures/' + n, import.meta.url), 'utf8'));

let passed = 0, failed = 0;
const ok = (name, cond, extra = '') => { if (cond) { passed++; console.log('  ✓ ' + name); } else { failed++; console.log('  ✗ ' + name + ' ' + extra); } };

async function call(path, { method = 'GET', body, cookie } = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (cookie) headers.cookie = cookie;
  const r = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  let j = {}; try { j = await r.json(); } catch { }
  return { status: r.status, body: j, cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
}

async function waitUp() {
  for (let i = 0; i < 120; i++) {
    try { const r = await fetch(BASE + '/', { signal: AbortSignal.timeout(3000) }); if (r.status < 500) return true; } catch { }
    await new Promise(r => setTimeout(r, 1000));
  }
  return false;
}

async function seed() {
  const L = '/api/learn';
  const boot = await call('/api/staff/bootstrap', { method: 'POST', body: { token: BOOT, name: 'אדמין', user: 'office', email: 'office@newschool.co.il', pass: 'admin-pass-1' } });
  if (boot.status !== 201) throw new Error('seed: bootstrap ' + boot.status + ' ' + JSON.stringify(boot.body));
  const admin = (await call('/api/staff/auth/login', { method: 'POST', body: { user: 'office', pass: 'admin-pass-1' } })).cookie;
  const mk = async (name, user, role) => {
    const c = await call('/api/staff/users', { method: 'POST', cookie: admin, body: { name, user, email: user + '@newschool.co.il', role, pass: user + '-pass-1' } });
    if (!c.body.user) throw new Error('seed: user create failed ' + c.status + ' ' + JSON.stringify(c.body) + ' admin=' + !!admin);
    return { id: c.body.user.id, user, pass: user + '-pass-1' };
  };
  const teacher = await mk('יואב מורה', 'yoav', 'מורה');
  const lvl = async (languageCode, slug, title) => (await call(L + '/levels', { method: 'POST', cookie: admin, body: { languageCode, slug, title } })).body.level.id;
  const publish = async (levelId, languageCode, doc, title) => {
    const t = (await call(L + '/templates/import', { method: 'POST', cookie: admin, body: { levelId, languageCode, kind: 'main', title, doc } })).body.template;
    await call(L + '/templates/' + t.id + '/publish', { method: 'POST', cookie: admin, body: { rev: t.rev } });
    return t.id;
  };
  const open = async (templateId, levelId, title) => {
    const c = (await call(L + '/cycles', { method: 'POST', cookie: admin, body: { kind: 'cycle', templateId, levelId, title, teacherId: teacher.id, startDate: '2026-09-01', endDate: '2026-10-31' } })).body.cycle;
    await call(L + '/cycles/' + c.id, { method: 'PATCH', cookie: admin, body: { status: 'running' } });
    return c.id;
  };
  const esLevel = await lvl('es', 'es-1', 'Nivel 1');
  const esTpl = await publish(esLevel, 'es', fixture('template-small.json'), 'Español 1');
  const esCycle = await open(esTpl, esLevel, 'ספרדית 1 · שלישי');
  const st = (await call(L + '/cycles/' + esCycle + '/students', { method: 'POST', cookie: admin, body: { newNames: ['דנה כהן', 'אורי לוי'] } })).body.created;
  const s1 = (await call(L + '/cycles/' + esCycle + '/sessions', { method: 'POST', cookie: admin, body: { date: '2026-09-01', unitId: 'u01' } })).body.session;
  const s2 = (await call(L + '/cycles/' + esCycle + '/sessions', { method: 'POST', cookie: admin, body: { date: '2026-09-08', unitId: 'u02' } })).body.session;
  await call(L + '/sessions/' + s1.id + '/attendance', { method: 'PUT', cookie: admin, body: { marks: [{ userId: st[0].id, present: true }, { userId: st[1].id, present: false }] } });
  await call(L + '/sessions/' + s1.id, { method: 'PATCH', cookie: admin, body: { status: 'held' } });
  const arLevel = await lvl('ar', 'ar-1', 'ערבית 1');
  const arTpl = await publish(arLevel, 'ar', fixture('template-rtl.json'), 'ערבית 1');
  const arCycle = await open(arTpl, arLevel, 'ערבית 1 · רביעי');
  const a1 = (await call(L + '/cycles/' + arCycle + '/sessions', { method: 'POST', cookie: admin, body: { date: '2026-09-02', unitId: 'u01' } })).body.session;
  const lone = (await call('/api/staff/users', { method: 'POST', cookie: admin, body: { name: 'תלמיד בלי קבוצה', user: 'lonely', role: 'תלמיד' } })).body;
  return { admin, teacher, loneCode: lone.code, adminUser: { user: 'office', pass: 'admin-pass-1' }, esLevel, esTpl, esCycle, arCycle, sessions: { es1: s1, es2: s2, ar1: a1 }, students: st };
}

/* A signed-in browser context. Login goes through the context's own request
   API so the session cookie lands in the browser. */
async function as(browser, who, opts = {}) {
  const ctx = await browser.newContext({ locale: 'he-IL', ...opts });
  const r = who.code
    ? await ctx.request.post(BASE + '/api/staff/auth/code', { data: { code: who.code } })
    : await ctx.request.post(BASE + '/api/staff/auth/login', { data: { user: who.user, pass: who.pass } });
  if (!r.ok()) throw new Error('sign-in failed for ' + (who.user || 'code') + ': ' + r.status());
  return ctx;
}

async function axe(page) {
  /* Measure the settled page, not a frame of its entry animation. */
  await page.evaluate(() => Promise.all(document.getAnimations().map(a => a.finished.catch(() => { }))));
  await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
  const res = await page.evaluate(async () => await window.axe.run(document, { resultTypes: ['violations'] }));
  return res.violations.filter(v => v.impact === 'serious' || v.impact === 'critical');
}

(async () => {
  spawnSync('pkill', ['-9', '-f', `wrangler-dist/cli.js dev --port ${PORT}`]);
  spawnSync('pkill', ['-9', '-x', 'workerd']);  /* by name: -f would match any command line that mentions it */
  await new Promise(r => setTimeout(r, 1500));
  console.error('[browser] cleaned');
  rmSync('.wrangler/state', { recursive: true, force: true });
  const hadDevVars = existsSync('.dev.vars');
  if (hadDevVars) renameSync('.dev.vars', '.dev.vars.browser-backup');
  const s = spawnSync('npx', ['wrangler', 'd1', 'execute', 'teacher-room', '--local', '--file=schema.sql'], { encoding: 'utf8' });
  if (s.status !== 0) { console.error('schema failed', s.stderr.slice(0, 300)); process.exit(1); }
  console.error('[browser] schema applied');
  const dev = spawn('npx', ['wrangler', 'dev', '--port', String(PORT), '--var', `STAFF_BOOTSTRAP_TOKEN:${BOOT}`, '--var', `STUDENT_CODE_PEPPER:${PEPPER}`], { stdio: 'ignore', env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' } });
  let browser;
  const done = (code) => { try { browser && browser.close(); } catch { } try { dev.kill(); } catch { } if (hadDevVars) try { renameSync('.dev.vars.browser-backup', '.dev.vars'); } catch { } process.exit(code); };
  if (!await waitUp()) { console.error('wrangler dev never came up'); done(1); }
  console.error('[browser] worker up');
  try {
    const data = await seed();
    console.error('[browser] seeded');
    browser = await chromium.launch();
    const filter = process.argv[2] || '';
    const specs = readdirSync(new URL('.', import.meta.url)).filter(f => f.endsWith('.spec.mjs') && f.includes(filter)).sort();
    for (const f of specs) {
      console.log('\n' + f);
      const mod = await import(new URL(f, import.meta.url));
      await mod.default({ browser, base: BASE, data, ok, as, axe, call });
    }
  } catch (e) { failed++; console.log('  ✗ threw: ' + (e && e.stack || e)); }
  console.log(`\n${passed} passed, ${failed} failed`);
  done(failed ? 1 : 0);
})();
