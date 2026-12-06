[![CI](https://github.com/draw-n/beli-for-vandy/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/draw-n/beli-for-vandy/actions/workflows/ci.yml)

# beli-for-vandy

Contributors: Eileen Luo: eileen.luo@vanderbilt.edu, Helen Wu: helen.wu@vanderbilt.edu, Ashley Lai: ashley.lai@vanderbilt.edu, Sara Ota: sara.ota@vanderbilt.edu, Terra Jang: terra.jang@vanderbilt.edu

## About our project
Have you ever felt like you wasted a meal swipe at a Vanderbilt dining hall? Would you like to know what dishes are before you step foot in line? Do you have friends who try the new dining hall foods more often than you do? Introducing Beli for Vanderbilt: an application to see which foods are enjoyed by your friends! Like Beli, this is a reviewing application to allow users to share ratings and reviews of each Vanderbilt dining hall and individual meals. Open to any faculty, staff and student at Vanderbilt University, it is the perfect way to verify another user’s opinion before trying something new.

## Core Features
- Create account
- View list of Vanderbilt dining halls with pictures to explore
- Add/remove new friends
- Be able to check friends' ratings and reviews
- Write dining hall reviews with integer ratings from 1 (lowest) to 10 (highest), and filter by breakfast, lunch, and dinner
- Like and comment on reviews while signed in

### Review reactions API

Signed-in users can like/unlike visible reviews with `PUT /reviews/{review_id}/likes`
and `DELETE /reviews/{review_id}/likes`, and add a comment with
`POST /reviews/{review_id}/comments` using `{"text":"..."}` (1–1000 characters).
Review responses include the like count, whether the signed-in user liked the
review, and its comments. Like and comment actions require a bearer token.

### Rating scale

As a diner, you can rate a dining experience on a whole-number scale from 1
(lowest) to 10 (highest). The review form accepts only integer values in this
range. Dining hall average ratings are calculated as the arithmetic mean of the
available reviews, and the rating distribution groups reviews into 1–2, 3–4,
5–6, 7–8, and 9–10 buckets, showing each bucket's count and share of reviews.

**API validation note:** The backend currently requires ratings to be integers
but does not enforce the 1–10 range. Direct API requests can therefore submit
integer values outside the range enforced by the frontend; this README describes
the user-facing rating requirement, not a backend validation guarantee.

## Technologies
- MongoDB: uses a JSON format which is highly compatible with HTTP requests/responses
- Python: all of us have considerable experience with writing Python
- FastAPI
- Motor: asynchronous MongoDB access for the FastAPI backend; PyMongo is installed as a Motor dependency and supplies shared exceptions.
- Angular.js: This is a framework none of the members have tried previously
- TypeScript: great for ensuring we stick to consistent types, so there’s no unexpected field behavior
- Docker: frontend and backend images are built and published to GitHub Container Registry
- (MongoDB) Atlas: database since it is also free with hobbyist projects

## Project Structure

```text
beli-for-vandy/
├── backend/                          # Python FastAPI service
│   ├── controllers/                  # Business logic
│   │   ├── security.py               # Password hashing helpers
│   │   └── user.py                   # User account operations
│   ├── models/                       # Pydantic app + database models
│   │   └── user.py                   # User-related data models
│   ├── routes/                       # FastAPI HTTP endpoints
│   │   └── user.py                   # User account routes
│   ├── tests/
│   ├── database.py                   # Asynchronous MongoDB connection
│   └── main.py                       # FastAPI application entry point
├── frontend/                         # Angular and TypeScript application
│   ├── public/                       # Static assets
│   ├── src/                          # Frontend source code
│   │   ├── app/                      # Angular components and configuration
│   │   │   ├── api/                  # HTTP clients for the FastAPI backend
│   │   │   ├── placeholder/          # Reusable placeholder page
│   │   │   │   ├── placeholder.component.css
│   │   │   │   ├── placeholder.component.html
│   │   │   │   └── placeholder.component.ts
│   │   │   └── types/                # Shared TypeScript types + interfaces
│   │   └── index.html                 # Browser document shell
│   └── tests/                        # Frontend automated tests
├── AGENTS.md                         # Project development guidance
└── README.md                         # Project overview and setup
```

## Installation

### Backend

Use Python 3.12 and install the pinned development dependencies:

```bash
python -m venv backend/.venv
backend/.venv/bin/python -m pip install -r backend/requirements-dev.txt
```

Copy `backend/.env.example` to `backend/.env` and replace only the local values. Never
commit `.env` files or credentials.

### Frontend

Angular 21 requires a supported Node.js release; CI uses Node 22.23.5.

```bash
cd frontend
npm ci
npm start
```

The frontend uses `http://localhost:8000` in development. A deployment can supply
another absolute or root-relative URL at build time:

```bash
API_BASE_URL=/api npm run build
```

### Docker

The local Compose stack runs three services: the Angular production build served by
unprivileged Nginx, the FastAPI backend, and MongoDB 8 with data persisted in the
`mongo_data` named volume. The frontend reverse-proxies `/api/` requests to the backend;
the database is not published to the host.

For a clean local setup, clone the repository, create the backend environment file from
the safe template, and set a fresh random `AUTH_TOKEN_SECRET` in that file before
starting the stack:

```bash
git clone https://github.com/draw-n/beli-for-vandy.git
cd beli-for-vandy
cp backend/.env.example backend/.env
# Replace the AUTH_TOKEN_SECRET placeholder in backend/.env with a fresh random value.
docker compose up --build
```

On Windows PowerShell, use `Copy-Item backend\.env.example backend\.env` for the copy
step. `backend/.env` is ignored by Git and excluded from the Docker build context; Compose
provides its values to the backend only at runtime. Do not put credentials in Dockerfiles
or build arguments. `docker history --no-trunc` can be used to inspect image build
commands; runtime environment values are not part of the image layers.

Both images use multi-stage builds. The backend installs its pinned production
requirements in a builder stage, then copies only those dependencies and application
modules into a slim Python runtime. It runs as the unprivileged `app` user; development
requirements, tests, seed utilities, and local environment files are excluded. The
frontend is built with Node in the first stage and copied into the small, unprivileged
Nginx runtime image. The production Angular build disables source maps, and the runtime
image contains only the static browser output—not Node, Angular CLI, or test tools.
`frontend/package-lock.json` is committed and `npm ci` makes the build use its locked
dependency graph; backend production dependencies are pinned in
[`backend/requirements.txt`](backend/requirements.txt).

The local stack is defined in [`docker-compose.yml`](docker-compose.yml), with the
frontend and backend build instructions in [`frontend/Dockerfile`](frontend/Dockerfile)
and [`backend/Dockerfile`](backend/Dockerfile). The Docker Images GitHub Actions workflow
builds both images and publishes them to GHCR on pushes to `main`.

Production hosting is also containerized: `vercel.json` defines separate frontend and
backend container services and routes `/api/*` to the backend and other requests to the
frontend. MongoDB Atlas remains the managed production database; only the application
services are containerized. There is no separate non-containerized frontend/backend
hosting split. See [`vercel.json`](vercel.json) for the production routing configuration.

The frontend image serves static files; Vercel routes `/api/*` directly to the
backend using the checked-in service rewrite. Docker Compose mounts a separate
local Nginx configuration that proxies `/api/` to the backend without stripping
the path or changing cookies. Other deployments must provide their own same-origin
`/api/` routing. Production must terminate TLS at the public edge, use an exact
`CORS_ORIGINS` allowlist, and set `APP_ENVIRONMENT=production` with
`SESSION_COOKIE_SECURE=true`; the local Compose exception is development-only.
Session releases must deploy a matching frontend/backend pair. See
[`docs/security/session-deployment.md`](docs/security/session-deployment.md) for
cutover and rollback requirements.

## Continuous integration

The `CI` GitHub Actions workflow runs for every pull request targeting `main` and every
push to `main`. Its `Quality gate` executes these stages in order and stops at the first
failure:

1. Install dependencies from `backend/requirements*.txt` and `frontend/package-lock.json`.
2. Lint Python with Ruff and Angular/TypeScript with ESLint.
3. Type-check the frontend with `tsc --noEmit`.
4. Run backend and frontend unit tests as separately named steps.
5. Run FastAPI route/database integration tests with `mongomock-motor`.
6. Run the review API integration test against a disposable MongoDB service container.
7. Generate coverage reports, enforcing 65% backend coverage and the configured frontend thresholds.
8. Build the production Angular application.

The parallel `Security gate` runs Semgrep SAST, pip-audit, npm audit, and full-history
Gitleaks scanning. It fails on scanner errors and High or Critical findings; pip-audit
fails on any advisory because its CLI does not provide a severity threshold. See
[`docs/security/README.md`](docs/security/README.md) for severity mapping, reproduction
commands, the measured coverage gaps, and required status-check setup.

The backend test layers are currently divided as follows:

- Unit: user models, controller behavior, and account route behavior with a fake controller.
- Integration: review, location, and follow HTTP routes backed by asynchronous fake MongoDB,
  plus a review creation test that traverses the real FastAPI route and controller and then
  verifies the stored document in a disposable MongoDB database.

CI never contacts MongoDB Atlas or another paid service. Its real-database test uses an
isolated `beli_integration_test` database in a MongoDB service container that is discarded
with the job. Future external integrations must use fakes or stubs by default in tests.

Run the same checks locally:

```bash
backend/.venv/bin/ruff check backend
cd frontend && npm run lint && npm run typecheck && cd ..
backend/.venv/bin/python -m pytest \
  backend/tests/test_user_models.py \
  backend/tests/test_user_controller.py \
  backend/tests/test_account_api.py
cd frontend && npm run test:unit && cd ..
backend/.venv/bin/python -m pytest \
  backend/tests/test_reviews.py \
  backend/tests/test_locations.py \
  backend/tests/test_follows.py
REAL_MONGODB_URI=mongodb://localhost:27017/beli_integration_test \
  backend/.venv/bin/python -m pytest backend/tests/test_review_real_database.py
backend/.venv/bin/python -m pytest --cov=backend --cov-config=.coveragerc \
  --cov-report=term-missing --cov-fail-under=65
cd frontend && npm run test:coverage && npm run build
```

### Administrator bootstrap

Set `BOOTSTRAP_ADMIN_IDENTIFIER` in the backend environment to the email address or
username of an already-created account before the first deployment. During startup, the
backend backfills missing role, status, and security-version fields, then promotes the
configured account only when no administrator exists. The setting is intentionally not a
password or a public registration field; remove it after the first administrator is
created. Subsequent role changes are administrator-only, require password re-entry, and
invalidate the changed account's existing sessions.

## Main branch protection

The active `main` ruleset requires pull requests, one approving review, and both the
`Quality gate` and `Security gate` status checks from the `CI` workflow. These are the
exact job check contexts stored by the ruleset. It blocks direct and force pushes,
applies to repository administrators, and has no bypass actors. Beginning October 13,
2026, all Sprint 3 work must reach `main` through this reviewed pull-request path.

For course evidence, retain the CI rollout pull request's failed run and its corrective
commit. The first run exposed genuine pre-existing frontend type/test failures; the follow-up
fix demonstrates the pipeline blocking the change before it became mergeable.


## Usability Testing

Usability testing was conducted with two student testers to evaluate how easily users could navigate the app and complete three common tasks: submitting a dining hall meal review, finding and following another user, and browsing friends' reviews to save a favorite dish.

### Testing Results

Both testers successfully completed all three tasks without assistance. Overall, users were able to navigate the app quickly and found the core features easy to use.

| Task | Tester A | Tester B | Target Time |
|---|---|---|---|
| T1: Submit a meal review | 30 seconds | 30 seconds | 3 minutes |
| T2: Find and follow another user | 1 minute | 30 seconds | 2 minutes |
| T3: Browse friends' reviews and favorite a dish | 30 seconds | 45 seconds | 4 minutes |

All tasks were completed within their target times. Testers also rated the usability of each task between 8 and 10 on a 10-point scale, indicating a positive overall user experience.

### User Feedback and Improvements

Although the testers completed every task successfully, they identified a few areas where the interface could be improved:

- **Following other users:** One tester suggested adding the ability to follow someone directly from their review. This would make connecting with other students more intuitive.
- **Discover page clarity:** Another tester was confused when users they had already followed appeared alongside people they had not yet discovered. The Discover page could better distinguish between existing friends and new users.
- **Favorite section visibility:** One tester suggested adding a border around the favorites section to make it stand out more clearly from regular reviews.

### Planned Improvements

Based on the feedback, we identified the following improvements:

| Improvement | Priority | GitHub Issue |
|---|---|---|
| Improve the ability to follow users directly from their reviews | Low Priority | #78 |
| Clarify the Discover page. | Low Priority | #79 |
| Add a visual border around the favorites section to make it easier to identify. | Low Priority | #80 |

### Conclusion

Overall, usability testing showed that the app's primary features are easy to understand and use. Both testers completed every task significantly faster than the expected completion times, with no major usability issues or points where users gave up. The feedback highlighted a few small interface improvements that could make navigation more intuitive and improve the visibility of important features. These changes will help create a smoother experience for students using the app to discover meals, share reviews, and connect with friends.
