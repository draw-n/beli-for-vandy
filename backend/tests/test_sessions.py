import hashlib
import secrets
from datetime import datetime, timedelta, timezone

import pytest

import database
from auth_helpers import session_cookie_headers, session_token_for
from controllers.auth import session_cookie_name
from controllers.session import (
    SESSION_TTL,
    SessionController,
    SessionStoreError,
    csrf_token_for_session,
)
from main import app
from routes.user import get_session_controller
from settings import get_settings


@pytest.mark.asyncio
async def test_sessions_store_only_token_hashes_and_allow_independent_logins(mock_db):
    collection = mock_db["sessions"]
    controller = SessionController(collection)
    await controller.ensure_indexes()
    user_uuid = "independent-session-user"

    first_token, first_expiration = await controller.create_session(user_uuid, 3)
    second_token, second_expiration = await controller.create_session(user_uuid, 3)

    assert first_token != second_token
    assert len(first_token) >= 40
    assert first_expiration - datetime.now(timezone.utc) <= SESSION_TTL
    records = await collection.find({"user_uuid": user_uuid}).to_list(length=10)
    assert len(records) == 2
    indexes = await collection.index_information()
    assert indexes["token_hash_1"]["unique"] is True
    assert indexes["expires_at_1"]["expireAfterSeconds"] == 0
    assert all(record["token_hash"] != first_token for record in records)
    assert {record["token_hash"] for record in records} == {
        hashlib.sha256(first_token.encode()).hexdigest(),
        hashlib.sha256(second_token.encode()).hexdigest(),
    }


@pytest.mark.asyncio
async def test_session_expiration_is_enforced_before_ttl_cleanup(mock_db):
    collection = mock_db["sessions"]
    controller = SessionController(collection)
    now = datetime.now(timezone.utc) + timedelta(days=1)
    expired_token = secrets.token_urlsafe(32)
    await collection.insert_one(
        {
            "token_hash": hashlib.sha256(expired_token.encode()).hexdigest(),
            "user_uuid": "expired-user",
            "created_at": now - SESSION_TTL,
            "expires_at": now,
            "security_version": 0,
        }
    )

    assert await controller.get_session(expired_token, now - timedelta(seconds=1))
    assert await controller.get_session(expired_token, now) is None
    assert await collection.count_documents({"user_uuid": "expired-user"}) == 1


@pytest.mark.asyncio
async def test_session_remains_valid_after_24_hours_and_expires_at_seven_days(mock_db):
    controller = SessionController(mock_db["sessions"])
    created_at = datetime(2026, 1, 1, tzinfo=timezone.utc)
    token, expires_at = await controller.create_session(
        "long-lived-session-user",
        0,
        now=created_at,
    )

    assert expires_at == created_at + SESSION_TTL
    assert await controller.get_session(token, created_at + timedelta(days=1))
    assert await controller.get_session(token, expires_at) is None


@pytest.mark.asyncio
async def test_revoking_one_session_preserves_other_sessions(mock_db):
    controller = SessionController(mock_db["sessions"])
    first_token, _ = await controller.create_session("multi-device-user", 0)
    second_token, _ = await controller.create_session("multi-device-user", 0)

    assert await controller.revoke_session(first_token)
    assert not await controller.revoke_session(first_token)
    assert await controller.get_session(first_token) is None
    assert await controller.get_session(second_token) is not None


@pytest.mark.asyncio
async def test_protected_routes_require_current_cookie_session(client):
    response = await client.get(
        "/accounts",
        headers=session_cookie_headers("user-123"),
    )
    assert response.status_code == 403

    bearer_response = await client.get(
        "/accounts",
        headers={"Authorization": "Bearer legacy-token"},
    )
    assert bearer_response.status_code == 401

    await database.users_collection.update_one(
        {"uuid": "user-123"}, {"$inc": {"security_version": 1}}
    )
    stale_response = await client.get(
        "/accounts",
        headers=session_cookie_headers("user-123"),
    )
    assert stale_response.status_code == 401


@pytest.mark.asyncio
async def test_inactive_and_deleted_accounts_cannot_use_sessions(client):
    headers = session_cookie_headers("user-456")
    await database.users_collection.update_one(
        {"uuid": "user-456"}, {"$set": {"status": "suspended"}}
    )
    suspended = await client.get("/accounts", headers=headers)
    assert suspended.status_code == 403

    await database.users_collection.delete_one({"uuid": "user-456"})
    deleted = await client.get("/accounts", headers=headers)
    assert deleted.status_code == 401


@pytest.mark.asyncio
async def test_me_restores_account_and_returns_session_bound_csrf(client):
    response = await client.get("/accounts/me")

    assert response.status_code == 200
    assert response.json()["uuid"] == "user-123"
    assert response.json()["csrf_token"]
    assert "no-store" in response.headers["cache-control"]


@pytest.mark.asyncio
async def test_logout_rejects_untrusted_origin_and_invalid_csrf_without_revoking(
    client,
):
    token = session_token_for("user-123")
    response = await client.post(
        "/accounts/logout",
        headers={
            "Cookie": f"{session_cookie_name()}={token}",
            "Origin": "https://attacker.example",
            "X-CSRF-Token": csrf_token_for_session(token),
        },
    )

    assert response.status_code == 403
    assert await database.sessions_collection.count_documents(
        {"user_uuid": "user-123"}
    ) == 1


@pytest.mark.asyncio
async def test_logout_accepts_csrf_token_for_current_session(client):
    token = session_token_for("user-123")
    response = await client.post(
        "/accounts/logout",
        headers={
            "Cookie": f"{session_cookie_name()}={token}",
            "Origin": "http://localhost:4200",
            "X-CSRF-Token": csrf_token_for_session(token),
        },
    )

    assert response.status_code == 204
    cookie = response.headers["set-cookie"].lower()
    assert "max-age=0" in cookie
    assert "path=/" in cookie
    assert "httponly" in cookie
    assert "samesite=lax" in cookie
    assert "domain=" not in cookie
    assert await database.sessions_collection.count_documents(
        {"user_uuid": "user-123"}
    ) == 0


@pytest.mark.asyncio
async def test_logout_rejects_csrf_token_from_another_session(client):
    current_token = session_token_for("user-123")
    other_token = session_token_for("user-456")
    response = await client.post(
        "/accounts/logout",
        headers={
            "Cookie": f"{session_cookie_name()}={current_token}",
            "Origin": "http://localhost:4200",
            "X-CSRF-Token": csrf_token_for_session(other_token),
        },
    )

    assert response.status_code == 403
    assert await database.sessions_collection.count_documents(
        {"user_uuid": "user-123"}
    ) == 1


@pytest.mark.asyncio
async def test_logout_reports_session_revocation_failure(client, monkeypatch):
    class FailingSessionController:
        async def revoke_session(self, _: str) -> bool:
            raise SessionStoreError("database unavailable")

    monkeypatch.setitem(
        app.dependency_overrides,
        get_session_controller,
        lambda: FailingSessionController(),
    )
    response = await client.post(
        "/accounts/logout",
        headers=session_cookie_headers("user-123"),
    )

    assert response.status_code == 503
    assert "set-cookie" not in response.headers


@pytest.mark.asyncio
async def test_login_csrf_guards(client):
    # Explicitly untrusted origin is blocked.
    untrusted_origin = await client.post(
        "/accounts/login",
        headers={
            "Origin": "https://attacker.example",
            "Content-Type": "application/json",
            "X-Login-CSRF": "1",
        },
        json={"username": "not-used", "password": "not-used"},
    )
    # "null" origin (sandboxed iframe) is treated as untrusted and blocked.
    null_origin = await client.post(
        "/accounts/login",
        headers={
            "Origin": "null",
            "Content-Type": "application/json",
            "X-Login-CSRF": "1",
        },
        json={"username": "not-used", "password": "not-used"},
    )
    # Trusted origin without X-Login-CSRF is blocked.
    missing_header = await client.post(
        "/accounts/login",
        headers={
            "Origin": "http://localhost:4200",
            "Content-Type": "application/json",
        },
        json={"username": "not-used", "password": "not-used"},
    )
    # Non-JSON content type is rejected.
    non_json = await client.post(
        "/accounts/login",
        headers={
            "Origin": "http://localhost:4200",
            "X-Login-CSRF": "1",
            "Content-Type": "text/plain",
        },
        content='{"username":"not-used","password":"not-used"}',
    )
    # No Origin header passes through the CSRF origin guard.  We confirm this
    # by sending text/plain (which triggers the content-type check at 415)
    # rather than bad credentials (which would reach the DB).
    no_origin_non_json = await client.post(
        "/accounts/login",
        headers={"Content-Type": "text/plain"},
        content='{"username":"not-used","password":"not-used"}',
    )

    assert untrusted_origin.status_code == 403
    assert null_origin.status_code == 403
    assert missing_header.status_code == 403
    assert non_json.status_code == 415
    # 415 (not 403) proves the CSRF origin guard didn't block the absent-Origin request.
    assert no_origin_non_json.status_code == 415
    assert no_origin_non_json.headers["cache-control"] == "no-store"


@pytest.mark.asyncio
async def test_account_responses_are_not_cached(client):
    response = await client.get("/api/accounts/me")

    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"


@pytest.mark.asyncio
async def test_preflight_allows_only_declared_csrf_headers(client):
    response = await client.options(
        "/accounts/logout",
        headers={
            "Origin": "http://localhost:4200",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type,x-csrf-token",
        },
    )

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://localhost:4200"
    assert "x-csrf-token" in response.headers["access-control-allow-headers"].lower()

    untrusted = await client.options(
        "/accounts/logout",
        headers={
            "Origin": "https://attacker.example",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "x-csrf-token",
        },
    )
    assert untrusted.status_code == 400


def test_wildcard_and_null_cors_origins_are_rejected(monkeypatch):
    for origin in ("*", "null"):
        monkeypatch.setenv("CORS_ORIGINS", f'["{origin}"]')
        get_settings.cache_clear()

        with pytest.raises(ValueError, match="explicit browser origins"):
            get_settings()

    get_settings.cache_clear()


def test_insecure_session_cookie_is_rejected_outside_development(monkeypatch):
    monkeypatch.setenv("APP_ENVIRONMENT", "production")
    monkeypatch.setenv("SESSION_COOKIE_SECURE", "false")
    get_settings.cache_clear()

    with pytest.raises(ValueError, match="development"):
        get_settings()

    get_settings.cache_clear()
