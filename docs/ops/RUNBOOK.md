# Beli for Vanderbilt – Operations Runbook

## System overview

| Component | Technology | URL / Host |
|-----------|-----------|-----------|
| Frontend | Angular (Docker on Vercel) | https://beli-for-vandy-sigma.vercel.app |
| Backend API | FastAPI (Docker on Vercel) | https://beli-for-vandy-sigma.vercel.app/api |
| Database | MongoDB Atlas (M0 free tier) | Atlas dashboard (project owner access) |
| Container registry | GitHub Container Registry | `ghcr.io/draw-n/beli-for-vandy` |
| CI / CD | GitHub Actions | `.github/workflows/` |
| Error tracking | Sentry (sentry-sdk 3.0.2) | https://sentry.io → **draw-n / beli-for-vandy** project |

**Who has access:** Vercel project is owned by the `draw-n` GitHub organization; Atlas cluster is managed by the project owner. All team members should have read access to GitHub Actions logs.

**Health endpoint:** `GET /api/health` returns JSON with `status`, `version`, `commit_sha`, and `database` fields. `status: "ok"` means the API and database are both reachable.
It does not check the frontend container; also open the deployed frontend after a
deployment and confirm the page loads.

---

## Deploy to staging

Staging and production share a single Vercel project; every push to `main` triggers a Vercel auto-deploy.

1. Merge a PR into `main`. Vercel starts building automatically.
2. The **Deploy to staging** GitHub Actions workflow (`deploy-staging.yml`) triggers automatically after the **Docker CI/CD** workflow completes successfully on `main`. It:
   - Polls `GET /api/health` up to 30 times (10 s apart, ~5 min total) until `200 OK`.
   - Runs the full smoke-test suite (`smoke-tests.yml`) against staging once healthy.
3. Watch progress in **Actions → Deploy to staging** on GitHub. A green check means staging is live and smoke tests passed.

**Expected duration:** Vercel build ~2–4 min; health poll + smoke tests ~1–3 min extra.

The smoke tests use the origin of `STAGING_API_URL` as the frontend origin.
If the frontend uses a different origin, set the GitHub Actions repository
variable `STAGING_FRONTEND_ORIGIN` to its exact origin (scheme, host, and
non-default port, with no path). That origin must also be listed in the
staging backend's `CORS_ORIGINS`. The tests use the session cookie and CSRF
token and log out when finished.

---

## Promote to production

Production uses the same Vercel project (auto-deploy is off for non-`main` branches). The deploy is triggered manually via a Vercel deploy hook protected behind a GitHub Environment approval gate.

### Steps

1. Confirm the **Deploy to staging** workflow is green for the commit you want to promote.
2. Create and push a release tag, or trigger the workflow manually:

   ```bash
   # Option A – tag-based release
   git tag v1.2.3
   git push origin v1.2.3
   ```

   ```
   # Option B – manual dispatch
   GitHub → Actions → "Deploy to production" → Run workflow
   ```

3. GitHub opens a **required reviewer** prompt for the `production` environment. A project owner must approve before the deploy step runs.
4. After approval the workflow:
   - Calls the Vercel deploy hook (`VERCEL_PRODUCTION_DEPLOY_HOOK_URL` secret).
   - Polls `GET /api/health` (same 30-attempt loop as staging).
5. Verify the production health endpoint manually:

   ```
   curl https://beli-for-vandy-sigma.vercel.app/api/health
   ```

   Confirm `"status": "ok"` and that `commit_sha` matches the expected Git SHA.

---

## Roll back

Vercel keeps a full history of past deployments.

1. Open the [Vercel dashboard](https://vercel.com) → **draw-n** org → **beli-for-vandy** project → **Deployments**.
2. Find the last known-good deployment (look for the deployment just before the bad one).
3. Click **⋮ → Promote to Production** on that deployment.
4. Vercel instantly routes production traffic to the old build — no rebuild required.
5. Confirm rollback by polling `/api/health` and checking that `commit_sha` reflects the older commit.

If the bad deployment corrupted database documents, restore from an Atlas point-in-time snapshot (Atlas → Cluster → **Backup** tab).

---

## Where to look

| Signal | Where |
|--------|-------|
| Application logs (stdout/stderr) | Vercel dashboard → **beli-for-vandy** project → **Logs** tab (filter by service: `backend`). Logs are structured JSON — filter by `level` or `event` fields. |
| Thrown exceptions / errors | Sentry → **draw-n / beli-for-vandy** project → **Issues**. Sentry captures unhandled exceptions automatically. |
| CI pipeline failures | GitHub → **Actions** tab; each workflow run has step-level logs |
| Smoke test results | **Actions → Deploy to staging → Post-deploy smoke tests** job |
| Database metrics / alerts | MongoDB Atlas → Cluster → **Metrics** tab |
| Vercel build errors | Vercel dashboard → deployment detail page |

---

## Known failure modes

### Cold start / first request slow
Vercel container services sleep after inactivity on free-tier plans. The first request after a cold start may take 5–15 s. The health-poll loops in both deploy workflows allow for this.

### Frontend unavailable while the API is healthy
Check Vercel logs for the `frontend` service. An Nginx error about an unresolved
`backend` hostname means the local Compose proxy configuration was deployed
instead of the static frontend configuration. Vercel routes `/api/*` using
`vercel.json`; the frontend container must not depend on Compose DNS.

### MongoDB Atlas M0 free-tier limits
The free cluster caps connections and storage. If the backend logs `MongoNetworkError` or `ServerSelectionTimeoutError`, check Atlas metrics for connection pool exhaustion or disk usage. No automatic scaling is available on M0; free up space or upgrade the cluster tier.

### Expired or rotated secrets
If the **Deploy to production** workflow fails with a `curl` error on the deploy-hook step, the `VERCEL_PRODUCTION_DEPLOY_HOOK_URL` secret may have been rotated. Regenerate the hook in the Vercel dashboard (Settings → Git → Deploy Hooks) and update the GitHub secret.

If smoke tests fail with `401` on login, check that `STAGING_TEST_USERNAME` / `STAGING_TEST_PASSWORD` still match a valid account on staging.

If login fails with `403` for an untrusted origin, check that the smoke-test
frontend origin exactly matches an entry in the staging backend's `CORS_ORIGINS`.

### Vercel deployment blocked
Vercel rejects pushes from GitHub accounts that are not members of the Vercel project. Add any new contributor's GitHub account to the Vercel project (Settings → Members) or use a service-account commit author.

### CI quality gate failures
The `quality-gate` job enforces 70 % test coverage. A drop below the threshold blocks merges. Run `python -m pytest --cov=. --cov-fail-under=70` locally to debug before pushing.

### Database schema change fails mid-rollout
MongoDB is schemaless, so there is no migration tool. Schema changes are applied by deploying new backend code that reads both the old and new document shapes simultaneously. If a rollout introduces a breaking shape change and old documents cause 500 errors:

1. **Roll back immediately** using the Vercel Deployments UI (see [Roll back](#roll-back) above). Old code handles old documents safely.
2. Identify which documents were written in the new shape (Atlas → Cluster → **Collections** → query by the new field).
3. If any documents were written in the new shape before the rollback, manually backfill or revert them via an Atlas Data Explorer query or a one-off script run against the cluster.
4. Fix the backend to handle both document shapes before re-deploying, or write a migration script that transforms all existing documents and run it atomically before the new code goes live.

---

## Rollback drill log

| Date | Bad version | Detection method | Time to detection | Time to recovery | Notes |
|------|-------------|-----------------|-------------------|-----------------|-------|
| _(fill in after drill)_ | | | | | |
