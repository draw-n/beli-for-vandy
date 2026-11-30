# Session authentication deployment

The session-authentication release requires the frontend and backend from the
same commit. The backend accepts only opaque session cookies; legacy bearer JWTs
are not a fallback. Users signed in before cutover must sign in again.

## Request routing

The browser uses the same public origin for the Angular application and `/api`.
The checked-in deployment paths are:

- Docker: the frontend Nginx container proxies `/api/` to `backend:8000` and
  preserves the `/api` prefix. Both containers must share a private network.
- Vercel: `vercel.json` routes `/api/(.*)` to the `backend` service before
  routing other paths to `frontend`. Confirm this service rewrite is active for
  the deployed project.

The backend registers both root and `/api` routes. Proxies must forward request
cookies and response `Set-Cookie` headers unchanged, preserve the request path,
and must not add a `Domain` attribute or rewrite the cookie `Path`. Use HTTPS at
the public edge, redirect HTTP to HTTPS there, and configure HSTS at that
TLS-terminating edge. The backend does not trust forwarded headers to decide
whether its session cookie is secure.

## Backend production settings

Set these values in the production backend service:

```text
APP_ENVIRONMENT=production
SESSION_COOKIE_SECURE=true
CORS_ORIGINS=["https://app.example.com"]
```

Replace the example with the exact browser origin, including scheme and any
non-default port. Do not use `*` or `null`. The public frontend origin must be
included because the backend validates `Origin` on login and unsafe
cookie-authenticated requests. CORS preflight must allow credentials and the
application's configured methods and CSRF headers. The backend rejects an
insecure session cookie setting outside the explicit development environment.

For local Docker Compose, the backend is explicitly configured for
`APP_ENVIRONMENT=development`, an insecure development-only cookie, and the
exact HTTP origins `http://localhost` and `http://127.0.0.1`. Do not copy these
values into production. The development cookie is named `beli_session`; the
production cookie is `__Host-beli_session`.

## Coordinated cutover

1. Build and retain immutable frontend and backend image tags from one commit.
   Do not deploy a frontend that expects JWT responses with a session-only
   backend, or vice versa.
2. Set the production origin and secure-cookie settings before routing traffic.
   Confirm the `/api` rewrite reaches the backend and that the browser receives
   an unchanged `__Host-beli_session` cookie with `Secure`, `HttpOnly`,
   `SameSite=Lax`, `Path=/`, and no `Domain`.
3. Smoke-test login, `GET /api/accounts/me`, one protected mutation with a
   session-bound CSRF token, and logout through the public HTTPS origin. Confirm
   the account response has `Cache-Control: no-store`, the login body contains
   no session credential, and logout revokes only the current session.
4. Announce that existing JWT sessions are invalidated and users must sign in
   again. Do not migrate old JWTs or retain bearer-token acceptance.

## Rollback

Keep the last known-good session-capable frontend/backend pair available as an
immutable release. Roll back both services to that compatible pair, not to a
pre-session backend that accepts bearer JWTs. Before completing rollback, force
reauthentication by incrementing `security_version` for all users in the
database selected by `MONGODB_URI`:

```javascript
db.users.updateMany({}, { $inc: { security_version: 1 } })
```

Do not restore an older user-database snapshot after this invalidation. If a
database restore is unavoidable, repeat the version increment after the restore
and before sending traffic to the application. This keeps revoked session
records unusable even if a snapshot restores them. A pre-session backend is not
a supported rollback target because it can re-enable bearer authentication;
use a forward fix or a session-capable release instead.

The local proxy configuration and backend time-controlled expiry checks are
covered by repository tests. The live Vercel rewrite, deployed HTTPS/TLS edge,
and browser cookie behavior must also be smoke-tested against the production
deployment during release; local tests cannot establish those external facts.
