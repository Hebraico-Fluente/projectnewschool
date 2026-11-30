/* The admin area: levels, master notebooks (preview, publish), cycles from
   creation to archive, the overview and the feedback inbox. Runs first
   (alphabetical); it only adds its own level and cycle. */
import { readFileSync } from 'node:fs';

export default async function ({ browser, base, data, ok, as, axe, call }) {
  const ctx = await as(browser, { user: 'office', pass: 'admin-pass-1' }, { viewport: { width: 1280, height: 860 } });
  const p = await ctx.newPage();
  await p.goto(base + '/app/');
  await p.getByRole('heading', { name: 'סקירה' }).waitFor({ timeout: 10000 });
  ok('the admin lands on the overview', (await p.locator('main').innerText()).includes('ספרדית 1 · שלישי'));
  let v = await axe(p);
  ok('overview: no serious accessibility problems', v.length === 0, v.map(x => x.id).join(','));

  await p.goto(base + '/app/#/admin/levels');
  await p.getByLabel('שפה').selectOption('es');
  await p.getByLabel('קוד רמה').fill('es-2');
  await p.getByLabel('שם הרמה').fill('Nivel 2 · Intermedio');
  await p.getByRole('button', { name: 'יצירת רמה' }).click();
  await p.locator('main').getByText('Nivel 2 · Intermedio').waitFor({ timeout: 10000 });
  ok('a level is created from the screen', true);

  const lv = (await call('/api/learn/levels', { cookie: data.admin })).body.levels.find(l => l.slug === 'es-2');
  const doc = JSON.parse(readFileSync(new URL('../fixtures/template-small.json', import.meta.url), 'utf8'));
  const tpl = (await call('/api/learn/templates/import', { method: 'POST', cookie: data.admin, body: { levelId: lv.id, languageCode: 'es', kind: 'main', title: 'Español 2 · prueba', doc } })).body.template;
  await p.goto(base + '/app/#/admin/templates');
  const row = p.locator(`[data-template-id="${tpl.id}"]`);
  await row.waitFor({ timeout: 10000 });
  ok('an imported notebook shows it is not yet published', (await row.innerText()).includes('לא פורסם'));
  await row.getByRole('link').first().click();
  await p.locator('article.notebook').waitFor({ timeout: 10000 });
  ok('the notebook can be previewed before publishing', (await p.locator('article.notebook').innerText()).includes('Saludos'));
  await p.getByRole('button', { name: 'פרסום' }).click();
  await p.locator('[role="status"]').filter({ hasText: 'פורסם' }).waitFor({ timeout: 10000 });
  ok('and published', true);

  await p.goto(base + '/app/#/admin/cycles/new');
  await p.getByLabel('סוג').selectOption('cycle');
  await p.getByLabel('רמה').selectOption(lv.id);
  await p.getByLabel('מחברת').selectOption(tpl.id);
  await p.getByLabel('מורה').selectOption(data.teacher.id);
  await p.getByLabel('שם הסייקל').fill('ספרדית 2 · נובמבר–דצמבר · ראשון');
  await p.getByLabel('תאריך התחלה').fill('2026-11-01');
  await p.getByLabel('תאריך סיום').fill('2026-12-31');
  await p.getByRole('button', { name: 'פתיחת הסייקל' }).click();
  await p.getByRole('heading', { name: 'ספרדית 2 · נובמבר–דצמבר · ראשון' }).waitFor({ timeout: 10000 });
  ok('a cycle is opened from the screen', /#\/admin\/cycles\/cy/.test(p.url()));
  await p.getByLabel('שמות תלמידים חדשים (שם בכל שורה)').fill('דן אברהם\nמאיה שרון');
  await p.getByRole('button', { name: 'הוספת תלמידים' }).click();
  await p.locator('.codes').waitFor({ timeout: 10000 });
  ok('pasted names become students, with their entry codes shown once', (await p.locator('.codes').innerText()).includes('מאיה שרון'));
  for (const d of ['2026-11-02', '2026-11-09']) {
    await p.getByLabel('תאריך מפגש חדש').fill(d);
    await p.getByRole('button', { name: 'הוספת מפגש' }).click();
    await p.locator('[data-session-row]').nth(d === '2026-11-02' ? 0 : 1).waitFor({ timeout: 10000 });
  }
  ok('two sessions are added', await p.locator('[data-session-row]').count() === 2);
  await p.getByRole('button', { name: 'הפעלת הסייקל' }).click();
  await p.locator('[role="status"]').filter({ hasText: 'נשמר' }).first().waitFor({ timeout: 10000 });
  v = await axe(p);
  ok('admin cycle page: no serious accessibility problems', v.length === 0, v.map(x => x.id).join(','));

  await p.goto(base + '/app/#/admin');
  const ov = p.locator('tr', { hasText: 'ספרדית 2 · נובמבר–דצמבר · ראשון' });
  await ov.waitFor({ timeout: 10000 });
  ok('the overview shows the new cycle with 0 of 2 held', (await ov.innerText()).includes('0 / 2'));

  const tlogin = await call('/api/staff/auth/login', { method: 'POST', body: { user: 'yoav', pass: 'yoav-pass-1' } });
  await call('/api/learn/sessions/' + data.sessions.es1.id + '/feedback', { method: 'POST', cookie: tlogin.cookie,
    body: { howItWent: 'שיעור עם הרבה דיבור', materialIssue: true, materialNote: 'טעות בדוגמה', blockId: 'u01-s01-b01' } });
  await p.goto(base + '/app/#/admin/feedback');
  await p.locator('main').getByText('שיעור עם הרבה דיבור').waitFor({ timeout: 10000 });
  ok('teacher feedback reaches the inbox, with the material issue marked', (await p.locator('main').innerText()).includes('בעיה בחומר'));

  const cycId = p.url();
  await p.goto(base + '/app/#/admin/cycles');
  await p.getByRole('link', { name: 'ספרדית 2 · נובמבר–דצמבר · ראשון' }).click();
  await p.getByRole('button', { name: 'העברה לארכיון' }).click();
  await p.locator('main').getByText('בארכיון').first().waitFor({ timeout: 10000 });
  ok('a cycle can be archived', true);
  await ctx.close();

  const tctx = await as(browser, { user: 'yoav', pass: 'yoav-pass-1' });
  const tp = await tctx.newPage();
  await tp.goto(base + '/app/#/admin');
  await tp.getByRole('heading', { name: 'אין הרשאה' }).waitFor({ timeout: 10000 });
  ok('a teacher who opens the admin area is told it is not theirs', true);
  await tctx.close();
}
