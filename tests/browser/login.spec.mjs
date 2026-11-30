/* The way in: "/" opens the app, the app has its own sign-in for staff and
   students, and it can be installed (manifest + service worker). */
export default async function ({ browser, base, data, ok, axe }) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'he-IL' });
  const p = await ctx.newPage();
  await p.goto(base + '/');
  await p.waitForURL(/\/app\/?(#.*)?$/, { timeout: 10000 });
  ok('the bare address opens the app, not a landing page', true);
  await p.getByRole('heading', { name: 'כניסה' }).waitFor({ timeout: 10000 });
  ok('signed out, the app shows its own sign-in', true);
  const v = await axe(p);
  ok('sign-in: no serious accessibility problems', v.length === 0, v.map(x => x.id).join(','));

  await p.getByLabel('שם משתמש או אימייל').fill('yoav');
  await p.getByLabel('סיסמה').fill('wrong-pass');
  await p.getByRole('button', { name: 'כניסה' }).click();
  await p.locator('[role="alert"]').waitFor({ timeout: 10000 });
  ok('a wrong password says so', (await p.locator('[role="alert"]').innerText()).length > 0);
  await p.getByLabel('סיסמה').fill('yoav-pass-1');
  await p.getByRole('button', { name: 'כניסה' }).click();
  await p.getByRole('heading', { name: 'הסייקלים שלי' }).waitFor({ timeout: 10000 });
  ok('a teacher signs in and lands on their cycles', true);
  await p.getByRole('button', { name: 'יציאה' }).click();
  await p.getByRole('heading', { name: 'כניסה' }).waitFor({ timeout: 10000 });
  ok('signing out returns to the sign-in', true);

  await p.getByRole('tab', { name: 'תלמידים' }).click();
  await p.getByLabel('קוד כניסה').fill(data.students[0].code);
  await p.getByRole('button', { name: 'כניסה' }).click();
  await p.getByRole('heading', { name: 'הלמידה שלי' }).waitFor({ timeout: 10000 });
  ok('a student signs in with their code', true);

  const man = await p.evaluate(async () => { const l = document.querySelector('link[rel="manifest"]'); if (!l) return null; return (await fetch(l.href)).json(); });
  ok('the app has a manifest with a name, icons and standalone display', man && man.name && man.icons && man.icons.length >= 2 && man.display === 'standalone', JSON.stringify(man).slice(0, 200));
  const sw = await p.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration('/app/'); return !!r; });
  ok('a service worker is registered for the app', sw);
  ok('the mobile bottom navigation is present', await p.locator('nav.bottom-nav').isVisible());
  const c2 = await browser.newContext();
  const p2 = await c2.newPage();
  await p2.goto(base + '/dashboard');
  await p2.waitForURL(/\/app\/?(#.*)?$/, { timeout: 10000 });
  ok('signed out, the old dashboard address leads to the same sign-in', true);
  const resp = await p2.goto(base + '/dashboard?reset=abc');
  ok('a password-reset link still opens the dashboard', /\/dashboard/.test(p2.url()), p2.url());
  await c2.close();
  await ctx.close();
}
