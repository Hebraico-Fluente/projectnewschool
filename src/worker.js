/* Worker entry — runs before static assets on every request
   (run_worker_first in wrangler.toml). Routes /api/staff/*, sends the bare
   domain to the dashboard, and lets everything else fall through to the
   static assets in public/.

   There is no asset-level gate here, and that is deliberate: the dashboard
   HTML *is* the login screen, so it has to be reachable while signed out.
   The boundary is the API — every endpoint that returns school data checks
   the session itself. */

import * as login from '../functions/api/staff/auth/login.js';
import * as code from '../functions/api/staff/auth/code.js';
import * as logout from '../functions/api/staff/auth/logout.js';
import * as me from '../functions/api/staff/auth/me.js';
import * as signup from '../functions/api/staff/auth/signup.js';
import * as resetRequest from '../functions/api/staff/auth/reset-request.js';
import * as resetComplete from '../functions/api/staff/auth/reset-complete.js';
import * as users from '../functions/api/staff/users.js';
import * as user from '../functions/api/staff/user.js';
import * as bootstrap from '../functions/api/staff/bootstrap.js';
import * as rooms from '../functions/api/staff/rooms.js';
import * as room from '../functions/api/staff/room.js';
import * as bookings from '../functions/api/staff/bookings.js';
import * as booking from '../functions/api/staff/booking.js';
import * as training from '../functions/api/staff/training.js';
import * as learn from '../functions/api/learn/router.js';
import { currentStaff } from '../functions/_staff.js';

const ROUTES = {
  'POST /api/staff/auth/login': login.onRequestPost,
  'POST /api/staff/auth/code': code.onRequestPost,
  'POST /api/staff/auth/logout': logout.onRequestPost,
  'GET /api/staff/auth/me': me.onRequestGet,
  'POST /api/staff/auth/signup': signup.onRequestPost,
  'POST /api/staff/auth/reset-request': resetRequest.onRequestPost,
  'POST /api/staff/auth/reset-complete': resetComplete.onRequestPost,
  'GET /api/staff/users': users.onRequestGet,
  'POST /api/staff/users': users.onRequestPost,
  'POST /api/staff/bootstrap': bootstrap.onRequestPost,
  'GET /api/staff/bootstrap': bootstrap.onRequestGet,
  'GET /api/staff/rooms': rooms.onRequestGet,
  'POST /api/staff/rooms': rooms.onRequestPost,
  'GET /api/staff/bookings': bookings.onRequestGet,
  'POST /api/staff/bookings': bookings.onRequestPost
};

/* /api/staff/users/<id>, …/reset and …/code — the one route shape with a
   variable in it, so it is matched rather than looked up. */
const USER_RE = /^\/api\/staff\/users\/([A-Za-z0-9_-]{1,64})(\/reset|\/code)?$/;

function userRoute(method, path) {
  const m = USER_RE.exec(path);
  if (!m) return null;
  const [, id, sub] = m;
  if (sub) {
    if (method !== 'POST') return null;
    return { fn: sub === '/code' ? user.onRequestPostCode : user.onRequestPost, id };
  }
  if (method === 'PATCH') return { fn: user.onRequestPatch, id };
  if (method === 'DELETE') return { fn: user.onRequestDelete, id };
  return null;
}

/* Rooms and bookings share the collection/:id shape, and PATCH+DELETE on both,
   so one matcher covers them rather than two near-identical ones. */
const ITEM_RE = /^\/api\/staff\/(rooms|bookings)\/([A-Za-z0-9_-]{1,64})$/;
const ITEM_HANDLERS = {
  rooms: { PATCH: room.onRequestPatch, DELETE: room.onRequestDelete },
  bookings: { PATCH: booking.onRequestPatch, DELETE: booking.onRequestDelete }
};

function itemRoute(method, path) {
  const m = ITEM_RE.exec(path);
  if (!m) return null;
  const fn = ITEM_HANDLERS[m[1]][method];
  return fn ? { fn, id: m[2] } : null;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    /* The bare address opens the app (it has its own sign-in); the old
       landing page is gone. */
    if (path === '/' && request.method === 'GET') return Response.redirect(url.origin + '/app/', 302);
    /* Signed out, the dashboard pages send people to the same sign-in. A
       password-reset link carries ?reset= and still opens the dashboard. */
    if ((path === '/dashboard' || path === '/mobile') && request.method === 'GET' && !url.searchParams.has('reset')
        && !(await currentStaff(request, env))) {
      return Response.redirect(url.origin + '/app/', 302);
    }

    const handler = ROUTES[request.method + ' ' + path];
    if (handler) return handler({ request, env });

    /* Teacher onboarding has its own router — some forty routes that would
       otherwise crowd this table. Same session, same guards. */
    if (path.startsWith(training.PREFIX)) return training.handle(request, env, path);
    if (path.startsWith(learn.PREFIX)) return learn.handle(request, env, path);

    const byId = userRoute(request.method, path) || itemRoute(request.method, path);
    if (byId) return byId.fn({ request, env, params: { id: byId.id } });

    if (path.startsWith('/api/')) {
      return new Response(JSON.stringify({ error: 'not found' }), {
        status: 404, headers: { 'Content-Type': 'application/json' }
      });
    }

    /* Everything else is a static asset from docs/ — the self-contained pages
       build-standalone.js generates. They inline React, so the app boots with
       no CDN round-trip, and serving docs/ rather than the repo root keeps
       uploads/, functions/ and src/ off the public web.

       The bare domain is deliberately NOT rewritten: the asset server already
       serves index.html at '/', and it 307s any '*.html' request to the
       extensionless form — so rewriting '/' to '/index.html' bounces the
       browser straight back to '/', forever. */
    return env.ASSETS.fetch(request);
  }
};
