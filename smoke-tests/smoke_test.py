"""Post-deploy smoke tests run against the staging backend API.

Required environment variables:
  STAGING_API_URL          Base URL of the staging API, no trailing slash.
                           Example: https://beli-for-vandy-sigma.vercel.app/api
  STAGING_TEST_USERNAME    Username of the dedicated staging smoke-test account.
  STAGING_TEST_PASSWORD    Password of the dedicated staging smoke-test account.
  STAGING_FRONTEND_ORIGIN  Optional trusted frontend origin, including scheme
                           and port. Defaults to the staging API's origin.
  VERCEL_AUTOMATION_BYPASS_SECRET  Optional Vercel deployment protection bypass.
"""

import os
import uuid
from datetime import datetime, timezone
from urllib.parse import urlsplit

import httpx
import pytest

BASE_URL = os.environ["STAGING_API_URL"].rstrip("/")
USERNAME = os.environ["STAGING_TEST_USERNAME"]
PASSWORD = os.environ["STAGING_TEST_PASSWORD"]
api_url = urlsplit(BASE_URL)
FRONTEND_ORIGIN = os.environ.get("STAGING_FRONTEND_ORIGIN") or (
    f"{api_url.scheme}://{api_url.netloc}"
)

TIMEOUT = 30


@pytest.fixture
def client():
    headers = {"Origin": FRONTEND_ORIGIN}
    bypass_secret = os.environ.get("VERCEL_AUTOMATION_BYPASS_SECRET")
    if bypass_secret:
        headers["x-vercel-protection-bypass"] = bypass_secret
    with httpx.Client(
        headers=headers,
        timeout=TIMEOUT,
    ) as session:
        yield session
        if "X-CSRF-Token" in session.headers:
            response = session.post(f"{BASE_URL}/accounts/logout")
            assert response.status_code == 204, (
                f"Logout failed ({response.status_code}): {response.text}"
            )


def _login(client: httpx.Client) -> str:
    """Log in, restore the session, and return the user UUID."""
    r = client.post(
        f"{BASE_URL}/accounts/login",
        json={"username": USERNAME, "password": PASSWORD},
        headers={"X-Login-CSRF": "1"},
    )
    assert r.status_code == 200, f"Login failed ({r.status_code}): {r.text}"
    user_uuid = r.json().get("uuid")
    assert user_uuid, "Login response missing uuid"

    me = client.get(f"{BASE_URL}/accounts/me")
    assert me.status_code == 200, f"Session restore failed ({me.status_code}): {me.text}"
    body = me.json()
    assert body.get("uuid") == user_uuid, "Session account does not match login"
    csrf_token = body.get("csrf_token")
    assert csrf_token, "Session response missing csrf_token"
    client.headers["X-CSRF-Token"] = csrf_token
    return user_uuid


# ---------------------------------------------------------------------------
# Test 1 — health endpoint
# ---------------------------------------------------------------------------

def test_health_endpoint(client):
    """GET /health returns 200 with version, commit_sha, and a reachable database."""
    r = client.get(f"{BASE_URL}/health")
    assert r.status_code == 200, f"Health check failed ({r.status_code}): {r.text}"
    body = r.json()
    assert "version" in body, "Health response missing 'version'"
    assert "commit_sha" in body, "Health response missing 'commit_sha'"
    assert "database" in body, "Health response missing 'database'"
    assert body["database"] == "reachable", f"Database unreachable on staging: {body}"
    assert body["status"] == "ok", f"Health status is not 'ok': {body}"


def test_api_reachable(client):
    """GET /locations/ returns 200 — confirms the API and database are up."""
    r = client.get(f"{BASE_URL}/locations/")
    assert r.status_code == 200, f"API unreachable ({r.status_code}): {r.text}"


# ---------------------------------------------------------------------------
# Test 2 — login (application entry point)
# ---------------------------------------------------------------------------

def test_login(client):
    """Login establishes a session that can restore the staging account."""
    _login(client)


def test_login_bad_credentials_rejected(client):
    """POST /accounts/login with wrong password returns 401."""
    r = client.post(
        f"{BASE_URL}/accounts/login",
        json={"username": USERNAME, "password": "definitely-wrong-password"},
        headers={"X-Login-CSRF": "1"},
    )
    assert r.status_code == 401, (
        f"Expected 401 for bad credentials, got {r.status_code}: {r.text}"
    )
    assert r.headers.get("content-type", "").split(";")[0] == "application/json", (
        "Expected an application JSON response for bad credentials"
    )
    assert r.json().get("detail") == "Invalid username or password", (
        f"Expected application credential rejection, got: {r.text}"
    )


# ---------------------------------------------------------------------------
# Test 3 — core user journey: list locations → post review → verify stored
# ---------------------------------------------------------------------------

def test_review_journey(client):
    """Login → list locations → submit a review → verify it is stored → clean up."""
    user_uuid = _login(client)

    # Fetch the list of dining locations and pick the first one.
    locs_r = client.get(f"{BASE_URL}/locations/")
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
    create_r = client.post(
        f"{BASE_URL}/reviews/",
        json=review_payload,
    )
    assert create_r.status_code == 200, (
        f"POST /reviews/ failed ({create_r.status_code}): {create_r.text}"
    )
    review = create_r.json()
    review_uuid = review["uuid"]

    # Verify the review is retrievable from the API.
    try:
        list_r = client.get(
            f"{BASE_URL}/reviews/",
            params={"location_id": location_id},
        )
        assert list_r.status_code == 200, (
            f"GET /reviews/ failed ({list_r.status_code}): {list_r.text}"
        )
        uuids = [rv["uuid"] for rv in list_r.json()]
        assert review_uuid in uuids, (
            f"Newly created review {review_uuid!r} not found in GET /reviews/ response"
        )
    finally:
        del_r = client.delete(f"{BASE_URL}/reviews/{review_uuid}")
        assert del_r.status_code == 200, (
            f"DELETE /reviews/{review_uuid} failed ({del_r.status_code}): {del_r.text}"
        )
