/* Homework: a student who attended practises the lesson's words, gets
   feedback on every answer, a summary, and a round on their mistakes; the
   teacher sees the class's results. */
export default async function ({ browser, base, data, ok, as, axe }) {
  const s1 = data.sessions.es1;
  const sctx = await as(browser, { code: data.students[0].code }, { viewport: { width: 390, height: 844 } });
  const p = await sctx.newPage();
  await p.goto(base + '/app/');
  await p.locator(`a[href="#/homework/${s1.id}"]`).click({ timeout: 10000 });
  await p.getByRole('heading', { name: /שיעורי בית/ }).waitFor({ timeout: 10000 });
  ok('the lesson has homework the student can open from home', true);

  let rounds = 0, sawFeedback = false;
  while (rounds++ < 20) {
    if (await p.getByRole('heading', { name: 'סיכום' }).count()) break;
    const card = p.getByRole('button', { name: 'הפיכת הכרטיס' });
    if (await card.count()) { await card.click(); await p.getByRole('button', { name: 'עוד לא' }).click(); }
    else if (await p.locator('.hw-options button').count()) { await p.locator('.hw-options button').first().click(); }
    else { await p.getByLabel('התשובה שלך').fill('xyz'); await p.getByRole('button', { name: 'בדיקה' }).click(); }
    await p.locator('.hw-feedback').waitFor({ timeout: 10000 });
    sawFeedback = sawFeedback || (await p.locator('.hw-feedback').innerText()).length > 0;
    await p.getByRole('button', { name: /הבא|לסיכום/ }).click();
  }
  ok('every answer gets feedback', sawFeedback);
  ok('the round ends with a summary', await p.getByRole('heading', { name: 'סיכום' }).count() === 1);
  ok('the summary lists what to practise', (await p.locator('main').innerText()).includes('כדאי לתרגל'));
  const v = await axe(p);
  ok('homework: no serious accessibility problems', v.length === 0, v.map(x => x.id).join(','));
  await p.getByRole('button', { name: 'תרגול הטעויות' }).click();
  ok('the mistakes can be practised again', await p.locator('.hw-item').count() === 1);
  await sctx.close();

  const tctx = await as(browser, { user: 'yoav', pass: 'yoav-pass-1' });
  const t = await tctx.newPage();
  await t.goto(base + '/app/#/cycle/' + data.esCycle);
  const card1 = t.locator(`[data-session-id="${s1.id}"]`);
  await card1.getByRole('button', { name: 'תוצאות שיעורי בית' }).click({ timeout: 10000 });
  await card1.locator('.hw-results').waitFor({ timeout: 10000 });
  ok('the teacher sees who did the homework', (await card1.locator('.hw-results').innerText()).includes(data.students[0].name));
  await tctx.close();
}
