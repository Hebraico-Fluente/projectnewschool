/* Same-origin JSON calls. Never throws on an HTTP error: callers branch on
   ok/status. status 0 means the network itself failed (offline). */
export async function api(path, { method = 'GET', body } = {}) {
  try {
    const r = await fetch(path, {
      method, credentials: 'same-origin',
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    let j = {};
    try { j = await r.json(); } catch { }
    return { ok: r.ok && j.ok !== false, status: r.status, body: j };
  } catch {
    return { ok: false, status: 0, body: { error: 'אין חיבור לאינטרנט.' } };
  }
}
