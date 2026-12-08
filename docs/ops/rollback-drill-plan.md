# Sprint 5 rollback drill plan

**Status:** Preparation only. No bad deployment or rollback has been performed.
This plan must not be executed until the Vercel owner has authorized a dedicated
drill project and isolated database.

## Known-good evidence

The latest `origin/main` inspected for this plan is commit
[`3bd53a5094d615e7f5e95f642873b9329bfe5918`](https://github.com/draw-n/beli-for-vandy/commit/3bd53a5094d615e7f5e95f642873b9329bfe5918),
merged by [PR #136](https://github.com/draw-n/beli-for-vandy/pull/136). Its
staging deployment is the latest known-good baseline verified by the repository
pipeline:

- [Deploy to staging workflow run](https://github.com/draw-n/beli-for-vandy/actions/runs/47884286764)
- [Deploy and initial health/database check](https://github.com/draw-n/beli-for-vandy/actions/runs/47884286764/job/146857045633)
- [Staging smoke tests](https://github.com/draw-n/beli-for-vandy/actions/runs/47884286764/job/146858021427): all five tests passed, including health, API reachability, login, rejected bad credentials, and review journey.
- [Health check after smoke tests](https://github.com/draw-n/beli-for-vandy/actions/runs/47884286764/job/146858198795)

The Vercel deployment URL recorded in the staging log is
`https://beli-for-vandy-ackosxfqw-helen-wus-projects.vercel.app`; the workflow
assigned the staging alias `https://beli-for-vandy-staging.vercel.app`. The
workflow log does not provide a Vercel deployment ID. The staging deployment
was built by Vercel from source. The separate [Docker image workflow](https://github.com/draw-n/beli-for-vandy/actions/runs/47884286308)
published images for the same commit, but those images are not evidence of the
artifact serving staging.

This establishes a verified staging baseline, not a verified Production
release. A read-only Production health request during the audit returned
`status: ok` and `database: reachable` for older commit
`3e7ab390e1197907746e05e9ba75b964d3003d46`; no successful production promotion
run or GitHub Release was found. No rollback drill evidence was found in the
repository or GitHub Actions history. Vercel project history still needs an
owner-authorized review.

## Isolation and controlled failure

Use a dedicated Vercel project with a unique drill-only domain and a separate
synthetic database. Do not use the Beli Production or staging projects,
domains, databases, or bypass secret. Keep deployment protection enabled and
use a drill-project-specific approved access method. Confirm the Vercel
dashboard is on the dedicated project before every deployment and rollback.

The proposed bad build is a branch-only change to
`backend/routes/health.py`: when `ROLLBACK_DRILL_MODE=1`, return a degraded
health status while leaving the service process and database check operational.
The control is disabled in the known-good source and in the real application
environments. The bad build should complete successfully and start normally;
the existing health smoke test then fails on the health response contract.
Add a focused test for the drill flag in the temporary drill code change. Do not
merge that change or include it in this documentation PR. Do not create or
deploy the bad build until the Vercel owner authorizes the isolated project and
database.

The existing deployment workflow only targets the `main` staging alias; the
reusable smoke-test workflow is called by that workflow and is not a
branch-targeted drill workflow. Therefore the drill detection command below
runs the existing smoke test locally against the explicitly configured drill
API. Its historical `STAGING_*` variable names are retained by the test file;
set them to drill-only values for this run.

## Procedure after authorization

1. Refresh `origin/main` and record the exact good SHA. Link the Vercel CLI in
   a disposable checkout to the owner-created drill project, not the existing
   Beli project.
2. Deploy the good main commit to the drill project's Production environment,
   with `GIT_SHA` set to that commit. Save the Vercel deployment URL and verify
   `/api/health` reports that SHA, `status: ok`, and a reachable isolated
   database. This deployment must be the immediately preceding Production
   deployment for compatibility with plan limits.
3. Prepare the controlled health fault on a separate, unmerged drill-code
   branch or disposable worktree based on the same main commit. Set
   `ROLLBACK_DRILL_MODE=1` only in the drill project's Production environment.
   Verify the build succeeds, then deploy it only to the drill project's
   Production domain. Save the bad deployment URL and commit SHA.
4. Detect the failure with the existing smoke test, using only the drill API,
   synthetic test account, and drill-project-specific deployment-protection
   access. The expected evidence is a failed `test_health_endpoint` assertion
   because health reports degraded. Record the detection timestamp.
5. In the Vercel dashboard, open the drill project and choose **Instant
   Rollback** from its Production deployment tile. Select the saved good
   deployment. Confirm the dialog lists only the drill domain, then confirm the
   rollback. The Vercel owner or a project member with rollback permission must
   perform this step.
6. Wait for rollback completion. Run
   `bash scripts/deploy/check-health.sh "$DRILL_API_URL" "$GOOD_SHA"` and rerun
   the existing focused health smoke test. Verify health reports the good SHA,
   `status: ok`, and `database: reachable`; capture passing test output and the
   completion timestamp. Do not use database rollback: the drill must not
   change schema or non-synthetic data.

The health script reads `VERCEL_AUTOMATION_BYPASS_SECRET` only if it is present
in the environment. Do not commit or record any token, bypass value, or test
password. Keep drill credentials in the approved secret store or a secure local
environment file outside the repository.

### Command outline

Run only after owner approval and after confirming the linked project name and
domain are drill-only. Use a disposable checkout so existing workspace files
remain untouched.

```bash
git fetch origin main
GOOD_SHA=$(git rev-parse origin/main)
npx vercel@66.6.0 link --project <drill-project-name> --scope <team>
npx vercel@66.6.0 deploy --prod --yes --env "GIT_SHA=$GOOD_SHA"

DRILL_API_URL="https://<drill-domain>/api"
bash scripts/deploy/check-health.sh "$DRILL_API_URL" "$GOOD_SHA"
```

After the separately authorized bad-code commit is deployed, run the smoke
test with secure environment values already supplied by the approved secret
store:

```bash
STAGING_API_URL="$DRILL_API_URL" \
STAGING_TEST_USERNAME="$DRILL_TEST_USERNAME" \
STAGING_TEST_PASSWORD="$DRILL_TEST_PASSWORD" \
VERCEL_AUTOMATION_BYPASS_SECRET="$DRILL_BYPASS_SECRET" \
.venv/bin/python -m pytest smoke-tests/smoke_test.py -k test_health_endpoint -v
```

Expect this command to fail before rollback. It must pass after rollback. Do not
run the command with the existing staging or Production URL. The health script
retries for up to five minutes, so use the focused smoke test to capture a
timely failure and the health script for post-rollback verification.

The rollback action can also be performed by an authorized owner/member with
the CLI, targeting the saved good deployment URL:

```bash
npx vercel@66.6.0 rollback "<good-drill-deployment-url>"
npx vercel@66.6.0 rollback status
bash scripts/deploy/check-health.sh "$DRILL_API_URL" "$GOOD_SHA"
```

## Recovery-time measurement

Start the timer when the failing health smoke test first reports failure. Stop
it after Vercel reports the rollback complete and both the post-rollback health
check and focused smoke test pass for `GOOD_SHA`. Record both timestamps in UTC
and report elapsed time as verified recovery time. Do not count the later code
fix or cleanup as part of this measurement.

## Responsibilities

### Preparation that does not require Vercel owner permissions

- Review the linked successful staging workflow and save its evidence URLs.
- Prepare a disposable checkout and document the proposed fault and test.
- After authorization, prepare the unmerged drill-code change and run local
  checks without deploying it.
- Record smoke-test output and recovery timestamps if the owner grants access
  to the isolated deployment and its approved test credentials.

### Vercel owner or authorized project administrator

- Create the isolated Vercel project and unique drill domain; confirm no Beli
  staging or Production domain is attached.
- Configure a separate synthetic database, CORS origin, secure cookie and
  runtime settings, and project-specific deployment protection.
- Grant a suitably limited project role or perform the deployments and
  rollback. Rollback capability depends on Vercel plan and assigned role.
- Provide the approved secure method for accessing protected drill
  deployments; do not reuse the existing project's bypass secret.
- Confirm the project and affected domain in the dashboard immediately before
  deploying the bad build and before confirming rollback.

No change to GitHub branch protection, security gates, or repository secrets is
required by this plan. The drill-code change must remain unmerged.

## Final video evidence checklist

- [ ] Good deployment shows the exact main SHA and isolated drill domain.
- [ ] Good deployment health shows `status: ok` and database reachable.
- [ ] Bad deployment shows a successful build/start and its distinct SHA.
- [ ] Failed smoke output shows `test_health_endpoint` detecting degraded
      runtime health; capture the detection timestamp.
- [ ] Vercel rollback dialog shows the saved good deployment and only the drill
      domain before confirmation.
- [ ] Vercel shows rollback completion and the restored good deployment.
- [ ] Post-rollback health and smoke checks pass at the good SHA.
- [ ] Capture the final UTC time and calculated detection-to-verified-recovery
      duration.
- [ ] Keep credentials, bypass values, and real-user data out of the recording.
