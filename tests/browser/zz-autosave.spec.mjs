/* I1: text typed after the session expired must stay queued, not vanish. */
export default async function ({ browser, base, data, ok, as }) {
  const ctx = await as(browser, { user: 'yoav', pass: 'yoav-pass-1' });
  const p = await ctx.newPage();
  await p.goto(base + '/app/#/session/' + data.sessions.es1.id);
  const ta = p.locator('textarea[data-slot="u01-s02-b01|s2"]');
  await ta.waitFor({ timeout: 10000 });
  await ctx.clearCookies();                       /* the session is gone mid-class */
  await ta.fill('escrito sin sesión');
  await p.locator('#save-status').filter({ hasText: 'להתחבר' }).waitFor({ timeout: 10000 });
  ok('an expired login is shown as such', true);
  const kept = await p.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith('ns-learn-pending:')).map(([, v]) => v).join());
  ok('and what was typed stays queued in the browser', kept.includes('escrito sin sesión'), kept);
  await ctx.close();
}
