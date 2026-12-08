# Sprint 5 rollback drill plan

**Status:** Preparation only. The controlled health fault is implemented and
tested on the local-only `sara/rollback-drill-failure` branch. It has not been
pushed or deployed. Do not deploy or reassign the staging alias until the team
approves and the Vercel owner authorizes the drill.

## Known-good staging baseline

The latest verified staging build inspected for this plan is
[`9b6f962a0f0ea1fc682c61adb5f46cd660a82bab`](https://github.com/draw-n/beli-for-vandy/commit/9b6f962a0f0ea1fc682c61adb5f46cd660a82bab),
merged by [PR #137](https://github.com/draw-n/beli-for-vandy/pull/137). Its
successful pipeline evidence is:

- [Deploy to staging workflow](https://github.com/draw-n/beli-for-vandy/actions/runs/47956509808)
- [Preview deployment and initial health/database check](https://github.com/draw-n/beli-for-vandy/actions/runs/47956509808/job/147107730930)
- [Staging smoke tests](https://github.com/draw-n/beli-for-vandy/actions/runs/47956509808/job/147108148966): all five tests passed (health, API reachability, login, bad-credential rejection, and review journey).
- [Health verification after smoke tests](https://github.com/draw-n/beli-for-vandy/actions/runs/47956509808/job/147108270988)

The successful health output identifies the full commit SHA and a reachable
database. The deployment URL recorded in the log is
`https://beli-for-vandy-9qkzvkb78-helen-wus-projects.vercel.app`; the staging
alias is `https://beli-for-vandy-staging.vercel.app`. The log does not expose a
Vercel deployment ID. Docker Images is a separate workflow; staging is deployed
by Vercel from source, so a published Docker image is not evidence of the
artifact serving that URL.

The staging workflow deploys a Vercel **Preview** deployment and assigns the
staging custom alias. Production uses a separate production deployment and
domain. The workflow's `vercel alias set <deployment-url> <staging-domain>`
pattern changes the alias assigned to that custom domain only. The staging
alias can therefore be restored independently of the Production domain; the
Vercel owner must confirm the domain mapping and authorization in the project
dashboard before the drill. Production must not be listed in or affected by the
alias operation.

Vercel Instant Rollback is for deployments previously aliased to a Production
domain. Most Preview deployments are not eligible. This staging drill should
restore the known-good Preview deployment by reassigning the staging alias, not
by invoking Production rollback. See Vercel's [Instant Rollback eligibility](https://vercel.com/docs/instant-rollback#eligible-deployments)
and [`vercel alias set`](https://vercel.com/docs/cli/alias#usage) documentation.

## Controlled failure

The local-only code change is limited to `backend/routes/health.py` and focused
health tests. It returns HTTP 503 with `status: degraded` only when both
`ROLLBACK_DRILL_MODE=1` and Vercel's system `VERCEL_ENV=preview` are present.
The flag is disabled by default; a missing or different `VERCEL_ENV` cannot
activate it. Production reports normal health even if the custom flag were
mistakenly present. The endpoint still performs its database ping and never
writes or deletes data. Existing health and smoke-test assertions remain
unchanged; the existing smoke test should fail because it receives HTTP 503.

The project sets `APP_ENVIRONMENT=production` for Preview as well as Production,
so that setting is not a safe way to distinguish the environments. The guard
uses Vercel's `VERCEL_ENV` system value instead. Before enabling the custom flag,
the owner must verify that Vercel system environment variables are available
and report `preview` for the staging deployment and `production` for Production.

Pass the flag with Vercel CLI's deployment-scoped runtime `--env` option on the
single bad Preview deployment. Do not add it to the project's Preview
environment variables, which could affect unrelated Preview deployments. Vercel
deployments are immutable; restoring the previously captured known-good URL to
the staging alias restores its earlier code and deployment-time environment.
The bad deployment retains its flag at its unique URL but must remain unaliased
after recovery. The owner can remove that deployment after capturing evidence.
Do not rely on separately toggling a project variable to make rollback appear
successful.

## Approved staging procedure

Run this only after team approval and Vercel owner authorization. The deployment
is a Preview build on the existing Vercel project, attached temporarily to the
existing staging alias. It must never use `--prod` or the Production domain.
The normal GitHub staging workflow only deploys `main`, so do not dispatch it
from the drill branch. Use the owner's approved Vercel CLI session linked to
the existing project. The failure branch is intentionally not pushed because a
push could trigger an external deployment.

1. In Vercel, confirm the project and exact staging custom domain, confirm the
   Production domain is separate, verify a staging-only database, and check
   Preview/Production `VERCEL_ENV` values. Save the known-good URL and SHA
   above. Confirm the baseline still returns healthy status and a reachable
   database.
2. Record the failure branch SHA after the team authorizes it to be made
   available for deployment. Deploy that source to Preview using the owner's
   linked project and approved CLI credentials. Pass the flag only to this
   deployment with `--env`; do not change project-wide Preview or Production
   variables. A safe command shape is:

   ```bash
   vercel deploy --yes --environment=preview \
     --meta githubDeployment=1 \
     --meta githubCommitRef=sara/rollback-drill-failure \
     --env "GIT_SHA=$BAD_SHA" \
     --env "ROLLBACK_DRILL_MODE=1"
   ```

   Capture the returned unique Preview URL. Do not assign the staging alias
   until the team confirms the build succeeded and the owner verifies that the
   target deployment is Preview. Then assign only the staging domain:

   ```bash
   vercel alias set "$BAD_PREVIEW_URL" "beli-for-vandy-staging.vercel.app"
   ```

   The owner should verify the alias listing and affected domain before
   confirming the operation. If the team does not approve temporarily changing
   the shared staging alias, stop here; use a separate isolated project instead.
3. Run the existing health check against the staging API with the expected bad
   SHA. It should fail on the non-200 status or degraded health. Then run the
   existing focused smoke test with the staging-only test credentials and
   approved Vercel protection bypass, if protection requires it:

   ```bash
   bash scripts/deploy/check-health.sh \
     "https://beli-for-vandy-staging.vercel.app/api" "$BAD_SHA"

   STAGING_API_URL="https://beli-for-vandy-staging.vercel.app/api" \
   STAGING_TEST_USERNAME="$STAGING_TEST_USERNAME" \
   STAGING_TEST_PASSWORD="$STAGING_TEST_PASSWORD" \
   .venv/bin/python -m pytest smoke-tests/smoke_test.py \
     -k test_health_endpoint -v
   ```

   Supply secrets through the approved secure environment, never shell history,
   screenshots, or repository files. Record the first failed health/smoke
   result timestamp in UTC. The current GitHub staging workflow will not run
   for this branch because it is guarded to `main`.
4. In the Vercel dashboard, open Deployments for the same project. Confirm the
   saved known-good Preview URL and SHA, then have the owner (or authorized
   project member) reassign the staging alias to that deployment. The equivalent
   CLI operation is:

   ```bash
   vercel alias set \
     "https://beli-for-vandy-9qkzvkb78-helen-wus-projects.vercel.app" \
     "beli-for-vandy-staging.vercel.app"
   ```

   This is a staging custom-alias reassignment, not Vercel Instant Rollback.
   Confirm the dashboard lists only the staging domain as affected before
   confirming. Do not use `vercel rollback`, `vercel promote`, `--prod`, or
   select the Production domain.
5. Verify recovery with the existing health script and the complete existing
   staging smoke suite. Confirm the health response reports the known-good full
   SHA, `status: ok`, and `database: reachable`; confirm health, API, login,
   rejected bad credentials, and review journey pass. Verify the frontend loads
   on the staging alias and Production remains unchanged. Capture passing
   outputs and the completion timestamp in UTC. Afterward, keep the bad
   deployment unaliased and have the owner remove it if appropriate. Confirm no
   project-wide environment variables or Production settings were changed.

## Recovery-time measurement

Start at the UTC timestamp of the first failed health/smoke result. Stop only
after the staging alias points at the saved known-good deployment and both its
health check and smoke suite pass for the expected SHA with a reachable
database. Report the elapsed interval as detection-to-verified-recovery time;
do not include later code cleanup.

## Responsibilities

### Preparation without Vercel owner permissions

- Review the successful staging run and prepare the known-good SHA and links.
- Keep the failure branch local; run its tests and build checks without
  deploying or pushing it.
- Prepare commands, recording outline, expected failure and recovery evidence.
- Once the owner authorizes the operation, observe checks and record UTC
  timestamps without handling or disclosing project secrets.

### Vercel owner or authorized project administrator

- Confirm the team has approved temporary use of the shared staging alias and
  verify the Preview and Production domains are distinct.
- Confirm the Preview and Production databases are isolated and the application
  cannot reach shared/Production data from Preview.
- Confirm `VERCEL_ENV` is present and is `preview` / `production` in the
  respective runtime. Approve passing the fault flag only through this bad
  deployment's `--env` option, not project-wide settings.
- Make the local failure branch available through the owner's approved process,
  deploy it to Preview without `--prod`, and verify the unique Preview URL.
- Assign and restore only the staging alias; check the affected domain before
  every confirmation. Confirm that the role/plan allows this alias operation.
- Supply an approved secure method for the protected health/smoke request and
  remove the bad deployment after evidence capture if appropriate. Do not
  share secrets in the video.

## Final video evidence checklist

- [ ] Known-good staging URL, SHA, healthy status, and reachable database.
- [ ] Successful Preview build for the distinct bad SHA.
- [ ] Vercel dashboard shows only the staging alias attached to the bad Preview.
- [ ] Failed health check or smoke-test output and UTC detection timestamp.
- [ ] Vercel dashboard shows staging alias reassigned to the saved good Preview.
- [ ] Passing post-recovery health and all five smoke tests at the known-good SHA.
- [ ] Production domain and configuration remain unchanged.
- [ ] UTC recovery timestamp and calculated elapsed time.
- [ ] No passwords, tokens, bypass values, or real-user data appear in the video.
