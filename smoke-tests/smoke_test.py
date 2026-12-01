"""Post-deploy smoke tests run against the staging backend API.

Required environment variables:
  STAGING_API_URL          Base URL of the staging API, no trailing slash.
                           Example: https://beli-for-vandy-sigma.vercel.app/api
  STAGING_TEST_USERNAME    Username of the dedicated staging smoke-test account.
  STAGING_TEST_PASSWORD    Password of the dedicated staging smoke-test account.
"""

import os
import uuid
from datetime import datetime, timezone

import httpx
import pytest

BASE_URL = os.environ["STAGING_API_URL"].rstrip("/")
USERNAME = os.environ["STAGING_TEST_USERNAME"]
PASSWORD = os.environ["STAGING_TEST_PASSWORD"]

TIMEOUT = 30


def _login() -> tuple[str, str]:
    """Return (bearer token, user uuid) for the staging test account."""
    r = httpx.post(
        f"{BASE_URL}/accounts/login",
        json={"username": USERNAME, "password": PASSWORD},
        timeout=TIMEOUT,
    )
    assert r.status_code == 200, f"Login failed ({r.status_code}): {r.text}"
    body = r.json()
    token = body.get("access_token")
    user_uuid = body.get("uuid")
    assert token, "Login response missing access_token"
    assert user_uuid, "Login response missing uuid"
    return token, user_uuid


# ---------------------------------------------------------------------------
# Test 1 — health endpoint
# ---------------------------------------------------------------------------

@pytest.mark.xfail(reason="New endpoint — not yet deployed to staging", strict=False)
def test_health_endpoint():
    """GET /health returns 200 with version, commit_sha, and a reachable database."""
    r = httpx.get(f"{BASE_URL}/health", timeout=TIMEOUT)
    assert r.status_code == 200, f"Health check failed ({r.status_code}): {r.text}"
    body = r.json()
    assert "version" in body, "Health response missing 'version'"
    assert "commit_sha" in body, "Health response missing 'commit_sha'"
    assert "database" in body, "Health response missing 'database'"
    assert body["database"] == "reachable", f"Database unreachable on staging: {body}"
    assert body["status"] == "ok", f"Health status is not 'ok': {body}"


def test_api_reachable():
    """GET /locations/ returns 200 — confirms the API and database are up."""
    r = httpx.get(f"{BASE_URL}/locations/", timeout=TIMEOUT)
    assert r.status_code == 200, f"API unreachable ({r.status_code}): {r.text}"


# ---------------------------------------------------------------------------
# Test 2 — login (application entry point)
# ---------------------------------------------------------------------------

def test_login():
    """POST /accounts/login with the staging test account returns a bearer token."""
    r = httpx.post(
        f"{BASE_URL}/accounts/login",
        json={"username": USERNAME, "password": PASSWORD},
        timeout=TIMEOUT,
    )
    assert r.status_code == 200, f"Login failed ({r.status_code}): {r.text}"
    body = r.json()
    assert body.get("access_token"), "Login response missing access_token"
    assert body.get("token_type") == "bearer", "Unexpected token_type"
    assert body.get("uuid"), "Login response missing uuid"


def test_login_bad_credentials_rejected():
    """POST /accounts/login with wrong password returns 401."""
    r = httpx.post(
        f"{BASE_URL}/accounts/login",
        json={"username": USERNAME, "password": "definitely-wrong-password"},
        timeout=TIMEOUT,
    )
    assert r.status_code == 401, (
        f"Expected 401 for bad credentials, got {r.status_code}: {r.text}"
    )


# ---------------------------------------------------------------------------
# Test 3 — core user journey: list locations → post review → verify stored
# ---------------------------------------------------------------------------

def test_review_journey():
    """Login → list locations → submit a review → verify it is stored → clean up."""
    token, user_uuid = _login()
    headers = {"Authorization": f"Bearer {token}"}

    # Fetch the list of dining locations and pick the first one.
    locs_r = httpx.get(f"{BASE_URL}/locations/", timeout=TIMEOUT)
    assert locs_r.status_code == 200, (
        f"GET /locations/ failed ({locs_r.status_code}): {locs_r.text}"
    )
    locations = locs_r.json()
    assert locations, "No locations returned — seed data may be missing on staging"
    location_id = locations[0]["uuid"]

    # Create a smoke-test review with a unique tag so we can find it.
    now = datetime.now(timezone.utc).isoformat()
    unique_tag = f"smoke-{uuid.uuid4().hex[:8]}"
    review_payload = {
        "user_id": user_uuid,
        "location_id": location_id,
        "rating": 7,
        "meal_type": "lunch",
        "note": f"Automated smoke test review [{unique_tag}]",
        "photo_ids": [],
        "created_at": now,
        "updated_at": now,
    }
    create_r = httpx.post(
        f"{BASE_URL}/reviews/",
        json=review_payload,
        headers=headers,
        timeout=TIMEOUT,
    )
    assert create_r.status_code == 200, (
        f"POST /reviews/ failed ({create_r.status_code}): {create_r.text}"
    )
    review = create_r.json()
    review_uuid = review["uuid"]

    # Verify the review is retrievable from the API.
    list_r = httpx.get(
        f"{BASE_URL}/reviews/",
        params={"location_id": location_id},
        timeout=TIMEOUT,
    )
    assert list_r.status_code == 200, (
        f"GET /reviews/ failed ({list_r.status_code}): {list_r.text}"
    )
    uuids = [rv["uuid"] for rv in list_r.json()]
    assert review_uuid in uuids, (
        f"Newly created review {review_uuid!r} not found in GET /reviews/ response"
    )

    # Clean up — delete the smoke-test review.
    del_r = httpx.delete(
        f"{BASE_URL}/reviews/{review_uuid}",
        headers=headers,
        timeout=TIMEOUT,
    )
    assert del_r.status_code == 200, (
        f"DELETE /reviews/{review_uuid} failed ({del_r.status_code}): {del_r.text}"
    )
