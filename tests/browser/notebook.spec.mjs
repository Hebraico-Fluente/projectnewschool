/* The live notebook: teacher typing with autosave, surviving a dropped
   connection, the student's read-only view, direction, accessibility. */

const slot = (page, blockId, slotId) => page.locator(`textarea[data-slot="${blockId}|${slotId}"]`);
const saved = (page) => page.locator('#save-status').filter({ hasText: 'נשמר' }).waitFor({ timeout: 10000 });

export default async function ({ browser, base, data, ok, as, axe }) {
  const teacher = await as(browser, { user: 'yoav', pass: 'yoav-pass-1' }, { viewport: { width: 390, height: 844 } });
  let page = await teacher.newPage();
  const url = base + '/app/#/session/' + data.sessions.es1.id;
  await page.goto(url);
  await slot(page, 'u01-s02-b01', 's1').waitFor({ timeout: 10000 });
  ok('the teacher sees a labelled field for each answer', await slot(page, 'u01-s02-b01', 's1').getAttribute('aria-label') !== null ||
    await page.locator('label[for]').count() > 0);
  await slot(page, 'u01-s02-b01', 's1').fill('Hola, soy Dana');
  await saved(page);
  ok('typing is saved without pressing anything', true);
  await page.reload();
  await slot(page, 'u01-s02-b01', 's1').waitFor();
  ok('after a reload the text is still there', await slot(page, 'u01-s02-b01', 's1').inputValue() === 'Hola, soy Dana');
  ok('teacher-only material is shown to the teacher, marked', await page.locator('[data-block-id="u01-s03-b03"][data-audience="teacher"]').count() === 1);

  await teacher.setOffline(true);
  await slot(page, 'u01-s02-b01', 's2').fill('sin red');
  await page.locator('#save-status').filter({ hasText: 'לא נשמר' }).waitFor({ timeout: 10000 });
  ok('a dropped connection is shown, not hidden', true);
  const pending = await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('ns-learn-pending:')).length);
  ok('what was typed offline is kept in the browser', pending === 1);
  /* Close the tab while still offline, reconnect, open it again: the queue
     kept in the browser is replayed. */
  await page.close();
  await teacher.setOffline(false);
  const page2 = await teacher.newPage();
  await page2.goto(url);
  await saved(page2);
  ok('reopening the page sends what was typed offline', await slot(page2, 'u01-s02-b01', 's2').inputValue() === 'sin red');
  const rj = await page2.evaluate(async (id) => (await fetch('/api/learn/sessions/' + id + '/notebook')).json(), data.sessions.es1.id);
  const e = (rj.entries || []).find(x => x.blockId === 'u01-s02-b01' && x.slotId === 's2');
  ok('it reaches the server once the connection is back', e && e.value === 'sin red');

  page = page2;
  for (const [w, h] of [[390, 844], [1280, 800]]) {
    await page.setViewportSize({ width: w, height: h });
    const v = await axe(page);
    ok(`no serious accessibility problems on the notebook (${w}px)`, v.length === 0, v.map(x => x.id + ': ' + x.nodes.length + ' ' + x.nodes.slice(0, 2).map(n => n.target.join(' ') + ' ' + (n.any[0] && n.any[0].message || '').slice(0, 120)).join(' | ')).join(', '));
  }
  ok('the Spanish notebook runs left-to-right', await page.locator('article.notebook').getAttribute('dir') === 'ltr');
  ok('a mixed Hebrew/Spanish line finds its own direction', await page.locator('[data-block-id="u01-s04-b01"] [dir="auto"], [data-block-id="u01-s04-b01"][dir="auto"]').count() > 0);

  await page.goto(base + '/app/#/session/' + data.sessions.ar1.id);
  await page.locator('article.notebook').waitFor();
  ok('the Arabic notebook runs right-to-left', await page.locator('article.notebook').getAttribute('dir') === 'rtl');
  await teacher.close();

  const student = await as(browser, { code: data.students[0].code });
  const sp = await student.newPage();
  await sp.goto(url);
  await sp.locator('article.notebook').waitFor({ timeout: 10000 });
  ok('a student who attended sees the lesson with no fields to type in', await sp.locator('textarea').count() === 0);
  ok('and sees what the class wrote', (await sp.locator('article.notebook').innerText()).includes('Hola, soy Dana'));
  ok('but no teacher-only material', await sp.locator('[data-block-id="u01-s03-b03"]').count() === 0);
  await student.close();

  const absent = await as(browser, { code: data.students[1].code });
  const ap = await absent.newPage();
  await ap.goto(url);
  await ap.locator('[role="alert"]').waitFor({ timeout: 10000 });
  ok('a student who was absent gets a clear message, not a blank page', (await ap.locator('[role="alert"]').innerText()).length > 0);
  await absent.close();
}
