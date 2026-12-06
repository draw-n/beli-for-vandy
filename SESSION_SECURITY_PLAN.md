# Secure login and browser sessions

## Goal

Allow users to sign in with their username and password and remain signed in
across browser restarts for at least 24 hours. Successful logins on different
devices must create independent sessions. Store the session credential in a
cookie, not in JavaScript-accessible browser storage.

This is an implementation plan, not a description of the current behavior.

## Current state

- `POST /accounts/login` verifies credentials and returns a JWT that expires
  after 15 minutes. The frontend stores it and account details in
  `sessionStorage`.
- The frontend also sets a `mockAuth` cookie containing the account UUID; that
  cookie is not the backend's authentication credential.
- The backend logout endpoint invalidates all tokens for an account, while
  the frontend logout controls currently only clear local state.
- Protected routes resolve bearer tokens against the current user, account
  status, and `security_version`. The application already uses Argon2 password
  hashing, generic login errors, and a login rate limiter.

## Target design

- Generate a new, cryptographically random opaque token after each successful
  login. Store only a one-way hash of the token in an asynchronous MongoDB
  session collection, alongside the user UUID, creation and expiration times,
  and the account's security version. Never log the token or store passwords.
- Set a persistent, host-only `__Host-` session cookie in production with
  `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`, and no `Domain`. Give it a
  fixed seven-day lifetime from login, with the same server-side expiration.
  Do not extend the lifetime on activity. This is longer than the required
  24 hours, while limiting the lifetime of a stolen credential.
- Resolve each authenticated request from the cookie, rejecting missing,
  invalid, revoked, or expired sessions and inactive or deleted accounts.
  Compare the stored security version with the current account version so
  existing account-wide security changes invalidate all sessions. Enforce
  expiration on every request; a MongoDB TTL index is cleanup only.
- Different browsers/devices receive independent session records. Ordinary
  logout revokes only the current record and expires its cookie; other sessions
  continue to work. A copied cookie is still a bearer credential: this design
  does not claim cryptographic device binding.
- Use server-enforced CSRF protection for cookie-authenticated unsafe methods.
  Validate trusted request origins, and require a CSRF token bound to the
  current session in a custom header. Protect login separately from login CSRF:
  reject untrusted or missing browser origins and require JSON plus a custom
  header with strictly configured CORS. Test the actual browser and deployment
  behavior rather than relying on `SameSite` or CORS alone.
- Prefer a same-origin `/api` reverse proxy over cross-origin cookies. Configure
  HTTPS for deployed environments; use an explicitly development-only cookie
  configuration for local HTTP where necessary. Never weaken production cookie
  flags based on untrusted forwarded headers.
- `HttpOnly` prevents JavaScript from reading the session cookie but does not
  prevent injected scripts from making authenticated requests. Preserve Angular
  escaping and existing security headers, and treat XSS prevention as important.

## Implementation phases

### 1. Session persistence and authentication

- [x] Add a session model and controller, using the existing asynchronous
  database patterns. Generate high-entropy tokens with a cryptographically
  secure random generator; index the token hash uniquely and expiration with
  a TTL index. Store UTC timestamps.
- [x] Create, look up, expire, and revoke individual sessions. Validate
  expiration in queries or controller logic, regardless of TTL cleanup timing.
- [x] Replace bearer-token resolution in `backend/controllers/auth.py` with
  cookie-backed session resolution while preserving active-account, role, and
  security-version checks for required and optional authentication.
- [x] Keep account-wide invalidation for role changes, suspensions, and other
  security-version changes; ensure account deletion also makes all sessions
  unusable. Do not rely solely on physical deletion of session records.
- [x] Register indexes during application startup and handle database errors
  explicitly, without treating failed writes or lookups as successful logins.

### 2. API and browser security

- [x] Update `POST /accounts/login` to verify credentials with the existing
  limiter, issue a fresh session only after successful verification, set the
  cookie, and return account information without the token. Failed login must
  not create a session or invalidate an existing valid one.
- [x] Add `GET /accounts/me` to restore the current account from the cookie,
  returning `401` when the session is invalid. Return session-bound CSRF
  material through a documented, non-cacheable response or endpoint.
- [x] Update `POST /accounts/logout` to require CSRF protection, revoke the
  current session, and clear the cookie with matching scope and attributes.
  Return an error if server-side revocation fails rather than claiming success.
- [x] Implement and document the CSRF protocol for login and authenticated
  mutations, including allowed origins, missing or `null` origins, CSRF token
  issuance and validation, session replacement, and cross-origin preflight.
  Reject unsafe requests before executing their side effects.
- [x] Set `Cache-Control: no-store` on login and authenticated account/session
  responses; keep credentials, cookie values, and CSRF tokens out of logs.
- [x] Document all changed endpoints, cookie behavior, errors, and any local
  environment settings in `backend/routes/README.md` and safe examples only.

### 3. Frontend integration

- [x] Replace JWT and `mockAuth` handling in the login flow, `AuthService`, and
  HTTP interceptor with cookie-backed requests and centralized CSRF handling.
  Send credentials only to the configured API origin; do not attach auth or
  CSRF headers to unrelated requests.
- [x] Restore account state via `/accounts/me` on application initialization,
  before guards or pages decide whether the user is signed in. Support the
  existing server-rendering setup without accessing browser globals on the
  server. Do not treat cached account data as proof of authentication.
- [x] Replace direct `sessionStorage` access throughout API services, stores,
  and components with the shared authentication state. Preserve review, photo,
  favorite, ranking, follow, profile, and moderator behavior.
- [x] Route every logout control through the server logout endpoint. Clear
  local display state only after confirmed revocation, with an explicit error
  and retry path if logout fails. Handle expired sessions consistently without
  confusing an incorrect password with an expired session.
- [x] Keep multiple tabs consistent after login/logout, for example by
  notifying other tabs to recheck `/accounts/me`; do not share credentials via
  browser storage or trust cross-tab messages as authentication.

### 4. Deployment, migration, and documentation

- [x] Configure and verify the checked-in Vercel and Docker proxy paths, cookie
  forwarding, exact origin allowlist, and CORS behavior. The local Compose HTTP
  exception is explicitly development-only and production settings reject
  insecure cookies. See `docs/security/session-deployment.md`.
- [ ] Before production rollout, smoke-test the live Vercel route, HTTPS/TLS
  termination, cookie forwarding and flags, exact deployed origin, and browser
  behavior. This requires access to the actual deployment.
- [x] Document coordinated frontend/backend deployment as one migration. Existing
  JWT sessions will be signed out and users must log in again. Remove legacy
  JWT acceptance and client storage as part of the cutover; do not leave a
  bearer-token fallback that bypasses CSRF or revocation controls.
- [x] Define a rollback procedure for the separately deployed containers:
  restore a compatible frontend/backend pair and require reauthentication.
  Verify that rollback cannot inadvertently reactivate revoked credentials.
- [x] Update `AGENTS.md` to document the new session architecture and remove
  the now-outdated restriction against login/session functionality. Update
  related frontend and security documentation to match the implemented API.
- [x] Commit notable implementation features in logical increments, following
  repository guidance; verify the branch before any push.

### 5. Verification

- [x] Backend tests: valid and invalid login; generic errors and rate limiting;
  unique sessions and hashed token storage; cookie flags and lifetime; expiry
  enforced even before TTL cleanup; missing, malformed, revoked, or expired
  sessions; and inactive/deleted users and security-version changes.
- [x] CSRF tests: valid token and origin succeed; absent, forged, mismatched,
  or cross-session tokens fail; untrusted and missing origins fail as specified;
  login CSRF and preflight paths are covered. Verify rejected requests do not
  mutate data.
- [x] Multi-device tests: two successful logins remain independently usable;
  logout in one browser immediately invalidates its copied cookie without
  logging out the other. Account-wide invalidation rejects both.
- [x] Frontend tests: login, startup restore, guards, API credential scoping,
  error handling, logout, multiple tabs, and existing authenticated features.
  Confirm no authentication token or mock cookie remains in JavaScript storage.
- [x] Browser integration tests: restore a persisted session cookie in a new
  browser context and verify the cookie lifetime exceeds 24 hours; controlled
  backend time verifies continued validity after 24 hours and rejection at
  seven days. Production HTTPS/proxy behavior remains the release smoke test
  above.
- [x] Run targeted backend tests and frontend unit tests, typecheck, lint, and
  build; run cross-stack Playwright coverage for the completed login flow.

## Acceptance criteria

1. A successful login persists for at least 24 hours in the same browser,
   including after a browser restart, unless the user logs out, clears cookies,
   or the account/session is revoked for security reasons.
2. A second device can log in independently; logging out on either device does
   not log out the other.
3. Session credentials are absent from API response bodies, `localStorage`,
   `sessionStorage`, and logs; production cookies have the specified flags.
4. Expired and revoked sessions fail immediately, account-wide security changes
   invalidate all sessions, and cookie-authenticated mutations reject CSRF.
5. Existing authorization checks and account deletion remain effective, and
   documented frontend, backend, and integration tests pass.

## Separate follow-up

The existing three-character minimum password is weak. Improve the password
policy and compromised-password checks as a separately scoped change, with a
transition that does not unexpectedly lock out existing accounts.
