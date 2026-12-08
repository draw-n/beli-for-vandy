import importlib.util
from contextlib import contextmanager
from datetime import datetime, timezone
import json
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient

import database
import routes.health
import routes.user
from controllers.security import hash_password
from main import app
from settings import get_settings


@pytest.mark.asyncio
@pytest.mark.parametrize("bypass_secret", [None, "automation-secret"])
@pytest.mark.parametrize(
    ("api_url", "frontend_origin"),
    [
        ("https://frontend.example/api", None),
        ("https://api.example/api", "https://frontend.example"),
    ],
)
async def test_smoke_suite_uses_session_authentication(
    client, mock_db, monkeypatch, api_url, frontend_origin, bypass_secret
):
    monkeypatch.setenv("STAGING_API_URL", api_url)
    monkeypatch.setenv("STAGING_TEST_USERNAME", "smoke-user")
    monkeypatch.setenv("STAGING_TEST_PASSWORD", "smoke-password")
    monkeypatch.setenv("APP_ENVIRONMENT", "production")
    monkeypatch.setenv("SESSION_COOKIE_SECURE", "true")
    monkeypatch.setenv("CORS_ORIGINS", json.dumps(["https://frontend.example"]))
    if bypass_secret is None:
        monkeypatch.delenv("VERCEL_AUTOMATION_BYPASS_SECRET", raising=False)
    else:
        monkeypatch.setenv("VERCEL_AUTOMATION_BYPASS_SECRET", bypass_secret)
    get_settings.cache_clear()
    if frontend_origin is None:
        monkeypatch.delenv("STAGING_FRONTEND_ORIGIN", raising=False)
    else:
        monkeypatch.setenv("STAGING_FRONTEND_ORIGIN", frontend_origin)

    await database.users_collection.insert_one({
        "uuid": "smoke-user-id",
        "username": "smoke-user",
        "first_name": "Smoke",
        "last_name": "User",
        "email": "smoke@example.com",
        "password_hash": hash_password("smoke-password"),
        "year_graduation": 2027,
        "type": "student",
        "created_at": datetime.now(timezone.utc),
        "home_city": "Nashville",
        "role": "user",
        "status": "active",
        "security_version": 0,
    })
    await database.locations_collection.insert_one({
        "uuid": "smoke-location",
        "name": "Smoke Dining Hall",
        "address": "Test Campus",
        "tags": [],
        "hours": [],
        "created_at": datetime.now(timezone.utc),
        "updated_at": datetime.now(timezone.utc),
    })
    monkeypatch.setattr(routes.user, "db", mock_db)
    monkeypatch.setattr(routes.health, "client", mock_db.client)

    smoke_path = Path(__file__).resolve().parents[2] / "smoke-tests" / "smoke_test.py"
    spec = importlib.util.spec_from_file_location("smoke_test", smoke_path)
    assert spec is not None and spec.loader is not None
    smoke = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(smoke)

    class SmokeClient(TestClient):
        def request(self, method, url, *args, **kwargs):
            assert self.headers.get("x-vercel-protection-bypass") == bypass_secret
            return super().request(method, url, *args, **kwargs)

        def __enter__(self):
            return self

        def __exit__(self, *args):
            self.close()

    def create_client(*, headers, timeout):
        return SmokeClient(app, headers=headers)

    monkeypatch.setattr(smoke.httpx, "Client", create_client)
    for test in (
        smoke.test_health_endpoint,
        smoke.test_api_reachable,
        smoke.test_login,
        smoke.test_login_bad_credentials_rejected,
        smoke.test_review_journey,
    ):
        with contextmanager(smoke.client.__wrapped__)() as smoke_client:
            test(smoke_client)

    assert await database.reviews_collection.count_documents({}) == 0
    assert await database.sessions_collection.count_documents(
        {"user_uuid": "smoke-user-id"}
    ) == 0

    protected_response = httpx.Response(
        401, json={"message": "Protected by Vercel Authentication"}
    )
    protected_client = SimpleNamespace(post=lambda *args, **kwargs: protected_response)
    with pytest.raises(AssertionError, match="Expected application credential rejection"):
        smoke.test_login_bad_credentials_rejected(protected_client)


@pytest.mark.asyncio
async def test_existing_health_smoke_assertion_detects_rollback_drill(
    mock_db, monkeypatch
):
    monkeypatch.setenv("STAGING_API_URL", "https://drill.example/api")
    monkeypatch.setenv("STAGING_TEST_USERNAME", "drill-user")
    monkeypatch.setenv("STAGING_TEST_PASSWORD", "synthetic-password")
    monkeypatch.setenv("APP_ENVIRONMENT", "production")
    monkeypatch.setenv("SESSION_COOKIE_SECURE", "true")
    monkeypatch.setenv("VERCEL_ENV", "preview")
    monkeypatch.setenv("ROLLBACK_DRILL_MODE", "1")
    monkeypatch.setenv("GIT_SHA", "drill-sha")
    monkeypatch.setattr(routes.health, "client", mock_db.client)

    smoke_path = Path(__file__).resolve().parents[2] / "smoke-tests" / "smoke_test.py"
    spec = importlib.util.spec_from_file_location("rollback_drill_smoke_test", smoke_path)
    assert spec is not None and spec.loader is not None
    smoke = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(smoke)

    drill_response = await routes.health.health()
    response = httpx.Response(
        status_code=drill_response.status_code,
        content=drill_response.body,
        headers=drill_response.headers,
        request=httpx.Request("GET", "https://drill.example/api/health"),
    )
    assert response.status_code == 503

    class LocalSmokeClient:
        def get(self, _url):
            return response

    with pytest.raises(AssertionError, match=r"Health check failed \(503\)"):
        smoke.test_health_endpoint(LocalSmokeClient())
