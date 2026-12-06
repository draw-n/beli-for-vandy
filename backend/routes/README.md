# Beli for Vanderbilt API

The backend is a FastAPI service. When running locally with the default settings, its base URL is `http://localhost:8000`. Interactive OpenAPI documentation is available at `/docs`, and the raw schema is available at `/openapi.json`.

To export the generated schema to the repository documentation, install the backend
dependencies and run `python scripts/export_openapi.py` from the repository root. The
export is written to `docs/api/openapi.json` and verified against the committed file in CI.

Deployment configuration is read from environment variables. `MONGODB_URI` selects the
database and `CORS_ORIGINS` is a JSON array of allowed frontend origins, for example
`["https://app.example.com"]`. Safe local placeholders are documented in
`backend/.env.example`; secrets must be supplied by the deployment environment.
The production frontend and API share one public HTTPS origin. Vercel routes
`/api/*` to the backend service, while the Docker frontend Nginx proxy forwards
`/api/` to the backend without stripping the path or changing cookies. The
deployed backend must allow the exact public frontend origin. See
[`session-deployment.md`](../../docs/security/session-deployment.md) for
production settings, cutover, smoke tests, and rollback.
Responses include `X-Content-Type-Options`, frame-protection, CSP framing, and
`Referrer-Policy` headers. HTTPS responses also include HSTS; the deployment proxy
should set HSTS at the public TLS-terminating edge. The backend emits HSTS only
when the ASGI request scheme itself is HTTPS and does not rely on forwarded headers
for cookie security.
Authentication and authorization failures are written to application logs as
sanitized JSON security events; request credentials and tokens are excluded.

Authenticated routes use a random opaque session credential in an HttpOnly cookie.
Only a SHA-256 hash of each credential is stored in the `sessions` collection.
Sessions expire seven days after login, are checked against the account's current
status and `security_version` on every request, and are independently revocable.
Production uses a host-only `__Host-beli_session` cookie with `Secure`, `HttpOnly`,
`SameSite=Lax`, and `Path=/`. Local HTTP development may set
`APP_ENVIRONMENT=development` and `SESSION_COOKIE_SECURE=false`; this selects the
non-`__Host-` `beli_session` cookie. Disabling `Secure` is rejected outside
development. Account deletion makes remaining sessions unusable because the
account lookup fails. Account and session responses use `Cache-Control: no-store`.

The browser must send an exact allowed `Origin` on login and unsafe
cookie-authenticated requests. Missing and `null` origins are rejected. Login
requires `Content-Type: application/json` and an `X-Login-CSRF` header; this
custom-header requirement and the strict CORS allowlist prevent form-based login
CSRF. For authenticated unsafe methods (`POST`, `PUT`, `PATCH`, and `DELETE`),
send `X-CSRF-Token` from the current `/accounts/me` response. The value is bound
to that session, is not a credential, and must not be logged or persisted in
browser storage. Obtain it again after login or session replacement. Missing,
invalid, cross-session, or untrusted-origin requests return `403` before route
side effects. Safe methods do not require a CSRF header. CORS preflight permits
only the configured origins, supported HTTP methods, and `Content-Type`,
`X-CSRF-Token`, or `X-Login-CSRF` request headers. These checks complement rather
than replace `SameSite=Lax`; they do not prevent same-origin script injection.

User records are stored in the MongoDB `users` collection. Passwords are stored as Argon2 hashes and are never included in responses.

## List reviews

`GET /reviews/` returns reviews and accepts optional `location_id` and `user_id` query parameters. When supplied together, both filters apply.

`GET /reviews/friend-feed?page=1` requires a valid session cookie and returns up to ten
visible reviews written by the authenticated user's mutual friends, sorted from
newest to oldest. The response includes `has_more` for requesting the next page.

Review creation and updates accept an optional `favorite_dishes` array of strings.
Omitting it on creation stores an empty array; updates that omit it preserve the
current list. Review responses include `favorite_dishes`.

Review responses preserve stored moderation statuses, including `needs_review` and
`reviewed` as well as `pending`, `approved`, `flagged`, and `rejected`. Visibility
continues to determine whether a review is publicly readable.

## Favorite dishes

Favorite dishes are a private per-account collection. All endpoints require a
valid session cookie and scope reads, additions, and removals to its account.
`GET /favorite-dishes/` lists saved dishes, `POST /favorite-dishes/` accepts
`{"name":"Mac and cheese","location_id":"...","location_name":"Commons"}`, and
`DELETE /favorite-dishes/{dish_id}` removes one. Dish names are whitespace-normalized
and case-insensitive for duplicate detection within a dining hall.

## Review photo references

`POST /reviews/` requires a valid session cookie. The authenticated account UUID
always becomes the review's `user_id`; any client-supplied value is ignored. Each photo must exist,
belong to that account, be unique in the request, and not be referenced by another
review. A review can include at most three photos.

`PUT /reviews/{review_id}` preserves existing photos when `photo_ids` is omitted.
If the field is supplied—including as `[]` or `null`—the request must include a
a valid session cookie for the review owner. A supplied list replaces the current list;
`[]` and `null` clear it. New IDs are subject to the same existence, ownership,
uniqueness, and three-photo checks. Photos already attached to this same review
may remain in its replacement list.

Review updates and deletion require the review owner, moderator, or administrator.
Photo attachments remain limited to the authenticated review owner. Suspended or
deleted accounts cannot mutate application resources.

`GET /accounts` returns account information to administrators only.
Account creation always assigns
`role: "user"`, `status: "active"`, and `security_version: 0`; callers cannot
select privileged values.

At startup, missing role, status, and security-version fields on existing user
documents are backfilled. To bootstrap the first administrator, set
`BOOTSTRAP_ADMIN_IDENTIFIER` to an existing account's email or username in the
backend deployment environment. The promotion runs only when no administrator
exists; remove the setting after bootstrap.

## Administrator privilege management

The following routes require an administrator session and a JSON body
containing the current administrator password:

- `POST /admin/accounts/{user_uuid}/promote-moderator`
- `POST /admin/accounts/{user_uuid}/demote-moderator`
- `POST /admin/accounts/{user_uuid}/promote-admin`
- `POST /admin/accounts/{user_uuid}/demote-admin`

Role changes increment the target account's `security_version`, invalidating
its existing sessions. The final administrator cannot be demoted, and an
invalid confirmation or state transition returns `409 Conflict`.

## Account representation

Successful account creation returns:

```json
{
  "username": "commodore",
  "first_name": "Cornelius",
  "last_name": "Vanderbilt",
  "email": "person@example.com",
  "uuid": "d08f600f-d60e-49b1-b762-f05f42935796",
  "year_graduation": 2027,
  "type": "student",
  "created_at": "2026-09-22T14:30:00Z",
  "home_city": "Nashville",
  "role": "user",
  "status": "active"
}
```

## Stored user document

MongoDB stores each record in the `users` collection with these application fields:

```json
{
  "username": "commodore",
  "first_name": "Cornelius",
  "last_name": "Vanderbilt",
  "email": "person@example.com",
  "password_hash": "<argon2-hash>",
  "uuid": "d08f600f-d60e-49b1-b762-f05f42935796",
  "year_graduation": 2027,
  "type": "student",
  "created_at": "2026-09-22T14:30:00Z",
  "home_city": "Nashville",
  "role": "user",
  "status": "active",
  "security_version": 0
}
```

MongoDB also supplies its internal `_id`. The API never stores the plaintext password or returns `password_hash`.

## Create an account

`POST /accounts`

The username, first name, last name, email, password, type, and home city are required. The email must be valid, the password must contain at least three characters, and `type` must be `student` or `faculty`. `year_graduation` is optional. The server generates `uuid` and `created_at`.

Request:

```json
{
  "username": "commodore",
  "first_name": "Cornelius",
  "last_name": "Vanderbilt",
  "email": "person@example.com",
  "password": "example-password",
  "year_graduation": 2027,
  "type": "student",
  "home_city": "Nashville"
}
```

| Status | Meaning |
| --- | --- |
| `201 Created` | The account was created. Returns the account representation. |
| `409 Conflict` | An account already uses that username or email address. |
| `429 Too Many Requests` | The client exceeded five account-creation requests in 15 minutes. Includes a `Retry-After` header. |
| `422 Unprocessable Entity` | One or more request fields are invalid. |

```bash
curl -X POST http://localhost:8000/accounts \
  -H "Content-Type: application/json" \
  -d '{"username":"commodore","first_name":"Cornelius","last_name":"Vanderbilt","email":"person@example.com","password":"example-password","year_graduation":2027,"type":"student","home_city":"Nashville"}'
```

## Delete an account

`DELETE /accounts`

Permanently deletes the authenticated account after verifying that the session
identity matches the supplied email and that the password is correct. A session
for another account cannot be used to delete this account.

Request:

```json
{
  "email": "person@example.com",
  "password": "example-password"
}
```

| Status | Meaning |
| --- | --- |
| `204 No Content` | The account was deleted. |
| `401 Unauthorized` | The email or password is incorrect. |
| `422 Unprocessable Entity` | The request fields are invalid. |

```bash
curl -X DELETE http://localhost:8000/accounts \
  -H "Content-Type: application/json" \
  -d '{"email":"person@example.com","password":"example-password"}'
```

## Log out

`POST /accounts/logout` requires the current session cookie and revokes only that
session. It clears the cookie with matching path and security attributes and
returns `204 No Content`; other sessions for the account remain valid. If server-side
revocation fails, the endpoint returns `503 Service Unavailable` and does not claim
that logout succeeded.

The endpoint also requires the current session's `X-CSRF-Token` and a trusted
`Origin`; it returns `403 Forbidden` if either check fails and
`401 Unauthorized` when no valid session is present.

## Restore the current account

`GET /accounts/me` requires a valid session cookie and returns the account
representation with a session-bound `csrf_token` field. Fetch this endpoint after
login or application startup to restore display state and obtain the token for
unsafe requests. Invalid, revoked, or expired sessions return `401 Unauthorized`.
The response is marked `Cache-Control: no-store`; a successful response is
`200 OK`.

## Log in

`POST /accounts/login` verifies the username and password, creates an independent
session record, and sets the session cookie. The response contains only the public
account fields; the session credential is never returned in the body. The cookie
and server-side session expire seven days after login and are not extended by
activity.
The request must include an allowed `Origin`, JSON content type, and
`X-Login-CSRF` header. Missing, `null`, and untrusted origins, or non-JSON login
requests, are rejected before credential verification.
Five failed login attempts from a client are allowed per 15-minute window; further
attempts return `429 Too Many Requests` with a `Retry-After` header.

If session persistence is unavailable, the endpoint returns `503 Service Unavailable`
without issuing a cookie. Invalid credentials continue to return `401 Unauthorized`.
Requests with a missing or untrusted origin or missing login CSRF header return
`403 Forbidden`; non-JSON requests return `415 Unsupported Media Type`.

```bash
curl -X POST http://localhost:8000/accounts/login \
  -H "Origin: http://localhost:4200" \
  -H "Content-Type: application/json" \
  -H "X-Login-CSRF: login" \
  -d '{"username":"commodore","password":"example-password"}'
```

## Health check

`GET /`

Returns `200 OK` while the API is running:

```json
{
  "message": "Beli for Vanderbilt API is up and running!"
}
```

## Photos

`POST /photos/` accepts one JPEG, PNG, or WebP file as multipart form field `file`.
It requires the session cookie and stores the authenticated account UUID as GridFS
owner metadata. Uploads remain private and pending until a
saved review references their photo ID. Existing image processing applies the 5 MB
upload limit, decoded-pixel limit, resizing, metadata removal, and optimization.
The complete multipart request is also capped at 5 MB plus 64 KB of multipart
overhead before the request parser can spool file parts. The file itself still has
the independent 5 MB limit. Failed GridFS writes attempt to remove partial chunks;
the existing manual orphan cleanup remains available for older or otherwise
unreferenced completed uploads.
The response is `{"uuid":"<photo-id>"}`. GridFS retains the photo ID, owner UUID,
and upload timestamp for future reference.

`GET /photos/{photo_id}` is public only when a saved review contains that photo ID
and its `user_id` matches the GridFS photo owner. Missing, unreferenced, or
owner-mismatched photos return `404`; pending uploads stay private until referenced
by a saved review.

Moderation metadata is represented on reviews with `visibility` and
`moderation_status`. Visibility is `public` or `hidden`; moderation status is
`needs_review` or `reviewed`. A review edit updates `updated_at` and resets its
moderation status to `needs_review`. Public photo retrieval requires an attached
review whose visibility is not `hidden`.

## Manual orphan-photo cleanup

Run `python scripts/cleanup_orphan_photos.py` from `backend/` for a dry run. The
script reports the configured database and eligible candidate count. It never
deletes by default. Actual deletion requires both `--delete` and
`--confirm-database <exact-database-name>`; `--grace-hours` defaults to 24.
Candidates must be unreferenced by every saved review, have valid owner/status and
age metadata, and be past the grace period. Detached photos age from
`unreferenced_since`; never-attached uploads age from `uploaded_at`. Unknown states
and future moderation states are skipped. Each file is atomically claimed and its
review references are checked again immediately before GridFS deletion.

Review photo-reference changes use the same per-file claim. If a process crashes
while holding a claim, cleanup skips that file indefinitely; inspect and recover
such metadata manually rather than expiring claims automatically. Cleanup is not
scheduled or run on API startup. Never provide deletion confirmation for a shared
Atlas database without explicit operational approval.

Photo-bearing review creation and photo-reference updates check the session
identity, review ownership, and photo ownership. All review mutations require an
active account session, and review authorship is always taken from that account.

### Test through Swagger

1. Open `http://localhost:8000/docs` and use `POST /accounts/login` with a valid
   account. Swagger stores the returned session cookie for subsequent requests.
3. Open `POST /photos/`, choose a JPEG, PNG, or WebP file in the `file` field, and
   execute. A successful response is `201` with a `uuid`.
4. A pending upload intentionally returns `404` from `GET /photos/{photo_id}`.
   To verify public retrieval, create a review through `POST /reviews/` with the
   photo ID in `photo_ids`. Then use GET to retrieve the photo. The server derives
   `user_id` from the session identity.

## Moderation and account controls

Authenticated users can report reviews, photos, or accounts with
`POST /reports`. Moderators can use the following review-management endpoints:

- `GET /moderation/reviews?page=1&page_size=25` returns reviews sorted by
  `updated_at` descending, with `visibility`, `location_id`, and
  `moderation_status` filters and total-count metadata.
- `POST /moderation/reviews/{review_id}/hide` and
  `POST /moderation/reviews/{review_id}/restore` change review visibility.
- `POST /moderation/reviews/{review_id}/mark-reviewed` marks a review as
  reviewed without changing visibility.
- `DELETE /moderation/reviews/{review_id}` permanently deletes a review.
- `DELETE /moderation/reviews/{review_id}/photos/{photo_id}` detaches one photo
  without deleting the review; orphan-photo cleanup handles its stored bytes.

These mutations are recorded in the audit log; hiding a review and marking it as
reviewed do not require a reason. Review changes store `moderated_at` and `moderated_by`.
Moderation photo retrieval is authenticated at `GET /moderation/photos/{photo_id}`
and never exposes pending or unrelated uploads through the public photo route.
Report queue endpoints remain available separately for existing review, photo,
and account reports.

Administrators can suspend or unsuspend accounts, manage email/domain/username
registration blocks, and permanently delete explicitly targeted content:

- `POST /moderation/accounts/{user_id}/suspend`
- `POST /moderation/accounts/{user_id}/unsuspend`
- `POST /moderation/account-blocks`
- `DELETE /moderation/account-blocks/{block_id}`
- `POST /moderation/content/{content_id}/delete?target_type=review|photo|account`

Suspension and privilege changes increment `security_version`, invalidating
existing tokens. The final administrator cannot be suspended or demoted.
`GET /admin/audit-log` is available to moderators and administrators; audit
records are append-only and include the actor, target, action, reason, and time.
Restoring reviews, marking reviews reviewed, removing review images, and account
suspensions require a non-empty reason. Hiding or deleting a review does not
require a reason.
