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

# Derive the trusted frontend origin from the API base URL.
# STAGING_API_URL is e.g. https://beli-for-vandy-sigma.vercel.app/api
_ORIGIN = BASE_URL.removesuffix("/api").rstrip("/")

# Headers the CSRF middleware requires on every login request.
_LOGIN_HEADERS = {"Origin": _ORIGIN, "X-Login-CSRF": "smoke-test"}


def _new_session() -> tuple[httpx.Client, str, str]:
    """Log in and return (client, csrf_token, user_uuid).

    The client's cookie jar holds the session cookie; pass it to every
    subsequent call so the CSRF middleware can validate the token.
    """
    client = httpx.Client(timeout=TIMEOUT, follow_redirects=True)
    r = client.post(
        f"{BASE_URL}/accounts/login",
        json={"username": USERNAME, "password": PASSWORD},
        headers=_LOGIN_HEADERS,
    )
    assert r.status_code == 200, f"Login failed ({r.status_code}): {r.text}"
    user_uuid = r.json().get("uuid")
    assert user_uuid, "Login response missing uuid"

    me_r = client.get(f"{BASE_URL}/accounts/me")
    assert me_r.status_code == 200, (
        f"GET /accounts/me failed ({me_r.status_code}): {me_r.text}"
    )
    csrf_token = me_r.json().get("csrf_token")
    assert csrf_token, "GET /accounts/me response missing csrf_token"

    return client, csrf_token, user_uuid


# ---------------------------------------------------------------------------
# Test 1 — health endpoint
# ---------------------------------------------------------------------------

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
    """POST /accounts/login sets a session cookie and returns the account."""
    with httpx.Client(timeout=TIMEOUT) as client:
        r = client.post(
            f"{BASE_URL}/accounts/login",
            json={"username": USERNAME, "password": PASSWORD},
            headers=_LOGIN_HEADERS,
        )
    assert r.status_code == 200, f"Login failed ({r.status_code}): {r.text}"
    body = r.json()
    assert body.get("uuid"), "Login response missing uuid"
    assert body.get("username"), "Login response missing username"


def test_login_bad_credentials_rejected():
    """POST /accounts/login with wrong password returns 401."""
    with httpx.Client(timeout=TIMEOUT) as client:
        r = client.post(
            f"{BASE_URL}/accounts/login",
            json={"username": USERNAME, "password": "definitely-wrong-password"},
            headers=_LOGIN_HEADERS,
        )
    assert r.status_code == 401, (
        f"Expected 401 for bad credentials, got {r.status_code}: {r.text}"
    )


# ---------------------------------------------------------------------------
# Test 3 — core user journey: list locations → post review → verify stored
# ---------------------------------------------------------------------------

def test_review_journey():
    """Login → list locations → submit a review → verify it is stored → clean up."""
    client, csrf_token, user_uuid = _new_session()
    # Unsafe methods (POST, DELETE) require Origin + X-CSRF-Token alongside the
    # session cookie that the client's cookie jar carries automatically.
    auth_headers = {"Origin": _ORIGIN, "X-CSRF-Token": csrf_token}

    locs_r = client.get(f"{BASE_URL}/locations/")
    assert locs_r.status_code == 200, (
        f"GET /locations/ failed ({locs_r.status_code}): {locs_r.text}"
    )
    locations = locs_r.json()
    assert locations, "No locations returned — seed data may be missing on staging"
    location_id = locations[0]["uuid"]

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
        headers=auth_headers,
    )
    assert create_r.status_code == 200, (
        f"POST /reviews/ failed ({create_r.status_code}): {create_r.text}"
    )
    review = create_r.json()
    review_uuid = review["uuid"]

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

    del_r = client.delete(
        f"{BASE_URL}/reviews/{review_uuid}",
        headers=auth_headers,
    )
    assert del_r.status_code == 200, (
        f"DELETE /reviews/{review_uuid} failed ({del_r.status_code}): {del_r.text}"
    )

    client.close()
