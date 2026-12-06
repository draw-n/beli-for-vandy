# Operations and releases

## Current state

Production is documented at https://beli-for-vandy-sigma.vercel.app; verify the
actual Production domain before releasing. The staging deployment, smoke tests,
and final health check succeeded for commit `9537f01900a3d13465a13d8385699b9bd4afb8bb`
in [run 47681995025](https://github.com/draw-n/beli-for-vandy/actions/runs/47681995025)
on December 6, 2026. This is historical evidence, not proof of the current
deployment: check the latest run and health before each release. The staging
hostname is configured through `STAGING_DOMAIN`; do not treat Production as
staging.

Vercel builds the frontend and backend container services from the same commit
twice: once with Preview settings and once with Production settings. The staging
and Production databases must be separate. **The Production image is a rebuild,
not the identical image tested on staging.** This is the chosen Vercel tradeoff:
[promoting a Preview deployment rebuilds it](https://vercel.com/docs/deployments/promoting-a-deployment)
with Production settings, while promoting a staged Production deployment
without rebuilding keeps its Production configuration. Therefore this setup
does not satisfy a strict build-once/deploy-many image requirement.

## One-time setup

An owner must verify these settings before releasing, or complete them when
setting up an environment:

1. In Vercel, use the existing project and disable Git-triggered automatic
   deployments, so a `main` merge cannot
   automatically overwrite Production. Git deployments are also disabled in
   `vercel.json`; GitHub Actions explicitly deploys using the Vercel CLI. Do
   not enable another deploy hook or automatic Production deployment. Use the
   existing project with a prior deployment: Vercel treats the first deployment
   of a new project as Production even when Preview is requested.
2. Add a dedicated staging hostname to the project, for example
   `staging.example.com`, and configure DNS as Vercel instructs. The hostname
   must be distinct from the Production domain. Reserve and verify it before
   using it. In GitHub repository variables, set `STAGING_DOMAIN` to the
   hostname only, without `https://` or a path. Set repository secret
   `STAGING_API_URL` to `https://<staging-hostname>/api`.
3. In Vercel project settings, set Preview variables for staging, including a
   staging-only `MONGODB_URI` with an explicit database name, `CORS_ORIGINS`
   containing the exact staging HTTPS origin, `APP_ENVIRONMENT=production`, and
   `SESSION_COOKIE_SECURE=true`. Set the corresponding Production variables
   independently, using a **different** MongoDB database and the exact
   Production origin. Never copy Production data or credentials into staging.
   See `backend/.env.example` and `docs/security/session-deployment.md`.
4. Create only the necessary dining-location data and dedicated grader accounts
   in Production. Share grader credentials privately. Create the staging
   smoke-test account and test data separately; configure GitHub repository
   secrets `STAGING_TEST_USERNAME` and `STAGING_TEST_PASSWORD`. The seed
   utilities delete and replace their target collections; the user seed also
   uses a known demo password. **Never run the seed utilities against
   Production**, including the combined `backend/seed.py`.
5. Create a Vercel token with access to this project. Configure GitHub secrets
   `VERCEL_TOKEN`, `VERCEL_ORG_ID`, and `VERCEL_PROJECT_ID`; the latter two
   can be found in the local `.vercel/project.json` after linking the project.
   Set `PRODUCTION_API_URL` to `https://beli-for-vandy-sigma.vercel.app/api`
   after confirming the actual Production URL. Do not commit tokens or IDs.
6. Configure a GitHub environment named `production` with at least one required
   reviewer, prevent self-approval if available, and restrict allowed refs
   appropriately for release tags and manual runs from `main`. Without these
   external settings, the workflow's `environment` declaration alone does not
   provide an approval gate. Confirm branch protection still requires an
   approving teammate and both `Quality gate` and `Security gate`.
7. If Vercel Deployment Protection is enabled, create a
   [Protection Bypass for Automation](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation)
   secret for the project and store it as the GitHub repository secret
   `VERCEL_AUTOMATION_BYPASS_SECRET`. Smoke and health checks send it in the
   `x-vercel-protection-bypass` header; interactive access remains protected.
   The secret grants bypass access to all deployments in the project, so
   restrict access and rotate it if exposed. If protection is disabled, leave
   the GitHub secret unset.
8. Watch **Deploy to staging** and verify that the staging URL is distinct
   from Production and loads, `/api/health` reports `status: ok`, the expected
   `commit_sha`, and a reachable staging database, and all smoke tests pass.
   Verify Production did not change.

If staging and its frontend have different origins, set GitHub variable
`STAGING_FRONTEND_ORIGIN` to the exact trusted origin and include it in the
staging backend's `CORS_ORIGINS`. The standard setup uses one origin.
The smoke workflow is reusable, not manually dispatchable, and reads
`STAGING_API_URL` from repository secrets; it has no URL input. Staging
deployment verifies that this URL is exactly `https://<STAGING_DOMAIN>/api`.

## Staging and release procedure

Every push to `main` deploys a Preview build and runs the authenticated smoke
suite against the staging domain. It checks the health response's full commit
SHA and database status before and after the suite. A newer deployment can
replace staging, so the release checks require the release commit to still be
the one served by staging. Only the latest staging run for that commit is used.
The branch-protection quality and security checks remain the merge gate.
Staging and Production jobs share a concurrency group to avoid changing staging
during promotion. GitHub may replace an older pending run when a newer run is
queued, so confirm the intended commit's staging run succeeded before tagging.

1. At feature freeze, review and merge only bug fixes, tests, or documentation.
   Prepare the relevant `## [1.0.0-rc1]` or `## [1.0.0]` section in
   `CHANGELOG.md`, including features, known issues, and how graders receive
   access. Change its `Planned` marker to the actual release date only when
   appropriate; do not put passwords in release notes.
2. Merge that change to `main` with teammate approval and green CI, then wait
   for **Deploy to staging** to pass for that exact merge commit.
3. Fetch `main` and tags, then create an annotated tag on the full commit SHA
   from the successful staging run. For example, in PowerShell, substitute the
   verified SHA and an unused version:

   ```powershell
   git fetch origin main --tags
   git tag -a v1.0.0 <verified-commit-sha> -m "v1.0.0"
   git push origin v1.0.0
   ```

   The tag is separate from the protected branch; never push commits directly
   to `main`. For an RC, use an unused tag such as `v1.0.0-rc1` instead.
4. The RC workflow publishes a GitHub **prerelease** after the matching staging
   checks. It does not deploy to Production. Stable tags such as `v1.0.0`
   require an approved `production` environment, rebuild the tested commit
   with Production variables without assigning the domain, check its health,
   recheck staging, promote, check Production health, and publish the GitHub
   Release. Approval and database separation are external prerequisites. The
   workflow checks health and commit identity, not browser journeys; after
   promotion, check the frontend and smoke-test login, session restore, a
   protected mutation, and logout over the public HTTPS origin.
5. If a tag-triggered run fails, fix the cause and use **Release and deploy →
   Run workflow** on `main` with the existing tag. Do not move an existing
   release tag. If staging has moved to another commit, redeploy and retest the
   desired commit through an approved process before retrying; the normal
   manual staging workflow deploys the current `main` commit only.

The tag must point to a commit on `main`, and the matching changelog section
must be nonempty. RC and stable versions are limited to
`vMAJOR.MINOR.PATCH[-rcN]`. Tagging alone does not override the approval gate.
The health endpoint verifies the commit and database connectivity, not image
identity or all user journeys. CI and staging are separate workflows: a green
CI run alone is not a successful staging run or a Production deployment.

## Rollback and troubleshooting

Use Vercel's Production deployment history and its rollback operation to return
to a previously served, session-capable Production deployment. Follow the
session invalidation and compatible-pair requirements in
[`session-deployment.md`](../security/session-deployment.md#rollback), then
verify the public frontend and `/api/health`. Rollback does not restore database
contents; use a verified Atlas backup if data restoration is needed.

If health fails, check Vercel build/runtime logs, MongoDB connectivity, the
environment-specific configuration, deployment protection, and the reported
commit SHA. The endpoint can return HTTP 200 with a degraded database; the
workflow checks the JSON body rather than HTTP status alone. If login fails,
verify the staging test account and exact CORS origin. If a release fails,
inspect its staging run and approval status before retrying.

If Vercel reports that the backend did not listen on `PORT`, check the preceding
runtime logs. The backend already listens on Vercel's `PORT`, but it waits for
MongoDB connectivity and index setup before opening the port. In the affected
Vercel environment, set **`MONGODB_URI`** (not `MONGO_URI`) to that
environment's MongoDB connection string with an explicit database name, then
redeploy. Without `MONGODB_URI`, the backend falls back to local MongoDB, which
is not available in the Vercel container. If startup still fails, check Atlas
network access, credentials, database permissions, and index errors without
sharing the connection string.
