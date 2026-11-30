/* The teacher's and the student's areas: what they see first, attendance,
   feedback, presentation mode, keyboard use, accessibility. Runs after
   notebook.spec (alphabetical order is areas → notebook, so this spec only
   relies on the seed). */

export default async function ({ browser, base, data, ok, as, axe }) {
  const s1 = data.sessions.es1, s2 = data.sessions.es2;
  const [dana, uri] = data.students;

  /* ── teacher ── */
  const tctx = await as(browser, { user: 'yoav', pass: 'yoav-pass-1' }, { viewport: { width: 390, height: 844 } });
  const t = await tctx.newPage();
  await t.goto(base + '/app/');
  await t.getByRole('heading', { name: 'הסייקלים שלי' }).waitFor({ timeout: 10000 });
  ok('the teacher lands on their cycles', await t.locator(`a[href="#/cycle/${data.esCycle}"]`).count() > 0);
  let reached = false;
  for (let i = 0; i < 20 && !reached; i++) {
    await t.keyboard.press('Tab');
    reached = await t.evaluate(() => (document.activeElement.getAttribute('href') || '').startsWith('#/cycle/'));
  }
  ok('a cycle can be reached with the keyboard alone', reached);
  let v = await axe(t);
  ok('teacher home: no serious accessibility problems', v.length === 0, v.map(x => x.id).join(','));

  await t.goto(base + '/app/#/cycle/' + data.esCycle);
  const card2 = t.locator(`[data-session-id="${s2.id}"]`);
  await card2.waitFor({ timeout: 10000 });
  ok('each session shows its unit', (await card2.locator('select').inputValue()) === 'u02');
  await card2.getByRole('button', { name: 'נוכחות' }).click();
  await card2.getByLabel(dana.name).uncheck();
  await card2.getByLabel(uri.name).check();
  await card2.locator('[role="status"]').filter({ hasText: 'נשמר' }).waitFor({ timeout: 10000 });
  ok('attendance is saved as it is marked', true);
  await card2.getByRole('button', { name: 'השיעור התקיים' }).click();
  await card2.getByLabel('איך השיעור הלך?').waitFor({ timeout: 10000 });
  ok('marking a lesson held asks for feedback', true);
  await card2.getByLabel('איך השיעור הלך?').fill('הקבוצה עבדה יפה בזוגות');
  await card2.getByLabel('יש בעיה בחומר').check();
  await card2.getByLabel('מה הבעיה ואיפה?').fill('שאלה 2 לא ברורה');
  await card2.getByRole('button', { name: 'שליחת משוב' }).click();
  await card2.locator('[role="status"]').filter({ hasText: 'המשוב נשמר' }).waitFor({ timeout: 10000 });
  ok('feedback is sent and acknowledged', true);
  v = await axe(t);
  ok('cycle page: no serious accessibility problems', v.length === 0, v.map(x => x.id).join(','));

  await t.setViewportSize({ width: 1280, height: 800 });
  await t.goto(base + '/app/#/session/' + s1.id);
  await t.getByRole('button', { name: 'מצב הצגה' }).click();
  const pres = t.locator('.present');
  await pres.waitFor();
  const first = await pres.locator('h2').first().innerText();
  await t.keyboard.press('ArrowLeft');
  const second = await pres.locator('h2').first().innerText();
  ok('presentation mode moves to the next section with the arrow key', first !== second);
  await t.keyboard.press('ArrowLeft');  /* section 3: the activity with a PARA EL PROFESOR box */
  ok('teacher-only material is hidden on the big screen by default', await pres.locator('[data-audience="teacher"]').count() === 0);
  await pres.getByLabel('הצגת הערות מורה').check();
  ok('and can be shown on purpose', await pres.locator('[data-audience="teacher"]').count() > 0);
  await t.keyboard.press('Escape');
  ok('Escape leaves presentation mode', await t.locator('.present').count() === 0);
  await tctx.close();

  /* ── student ── */
  const sctx = await as(browser, { code: dana.code });
  const sp = await sctx.newPage();
  await sp.goto(base + '/app/');
  await sp.getByRole('heading', { name: 'הלמידה שלי' }).waitFor({ timeout: 10000 });
  const text = await sp.locator('main').innerText();
  ok('the student sees how many lessons they attended', text.includes('1 מתוך 2'), text.slice(0, 300));
  ok('and only the lesson they were in', await sp.locator(`a[href="#/session/${s1.id}"]`).count() === 1 && await sp.locator(`a[href="#/session/${s2.id}"]`).count() === 0);
  ok('the archive has its own place', await sp.getByRole('heading', { name: 'ארכיון' }).count() === 1);
  v = await axe(sp);
  ok('student home: no serious accessibility problems', v.length === 0, v.map(x => x.id).join(','));
  await sctx.close();

  const lctx = await as(browser, { code: data.loneCode });
  const lp = await lctx.newPage();
  await lp.goto(base + '/app/');
  await lp.getByRole('heading', { name: 'הלמידה שלי' }).waitFor({ timeout: 10000 });
  ok('a student in no cycle gets a friendly empty state', (await lp.locator('main').innerText()).includes('עוד לא שובצת'));
  await lctx.close();
}
