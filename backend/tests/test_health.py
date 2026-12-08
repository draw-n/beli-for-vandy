import json

import pytest
from unittest.mock import AsyncMock, MagicMock
from httpx import ASGITransport, AsyncClient

import routes.health as health_route
from main import app


def _make_db_client(*, reachable: bool) -> MagicMock:
    mock = MagicMock()
    if reachable:
        mock.admin.command = AsyncMock(return_value={"ok": 1})
    else:
        mock.admin.command = AsyncMock(side_effect=Exception("Connection refused"))
    return mock


@pytest.mark.asyncio
async def test_health_ok(monkeypatch):
    monkeypatch.setattr(health_route, "client", _make_db_client(reachable=True))
    monkeypatch.setenv("GIT_SHA", "abc1234")
    # A normal Preview deployment without its deployment-scoped flag stays healthy.
    monkeypatch.setenv("VERCEL_ENV", "preview")
    monkeypatch.delenv("ROLLBACK_DRILL_MODE", raising=False)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        r = await ac.get("/health")

    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok"
    assert body["version"] == health_route.APP_VERSION
    assert body["commit_sha"] == "abc1234"
    assert body["database"] == "reachable"


@pytest.mark.asyncio
async def test_health_rollback_drill_returns_503_only_in_preview(monkeypatch):
    monkeypatch.setattr(health_route, "client", _make_db_client(reachable=True))
    monkeypatch.setenv("ROLLBACK_DRILL_MODE", "1")
    monkeypatch.setenv("VERCEL_ENV", "preview")
    monkeypatch.setenv("GIT_SHA", "drill-preview")

    response = await health_route.health()

    assert response.status_code == 503
    assert json.loads(response.body) == {
        "status": "degraded",
        "version": health_route.APP_VERSION,
        "commit_sha": "drill-preview",
        "database": "reachable",
    }


@pytest.mark.asyncio
async def test_health_rollback_drill_flag_cannot_degrade_production(monkeypatch):
    monkeypatch.setattr(health_route, "client", _make_db_client(reachable=True))
    monkeypatch.setenv("ROLLBACK_DRILL_MODE", "1")
    monkeypatch.setenv("VERCEL_ENV", "production")
    monkeypatch.setenv("GIT_SHA", "production")

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        response = await ac.get("/health")

    assert response.status_code == 200
    assert response.json()["status"] == "ok"
    assert response.json()["database"] == "reachable"


@pytest.mark.asyncio
async def test_health_rollback_drill_flag_fails_closed_without_vercel_environment(
    monkeypatch,
):
    monkeypatch.setattr(health_route, "client", _make_db_client(reachable=True))
    monkeypatch.setenv("ROLLBACK_DRILL_MODE", "1")
    monkeypatch.delenv("VERCEL_ENV", raising=False)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        response = await ac.get("/health")

    assert response.status_code == 200
    assert response.json()["status"] == "ok"
    assert response.json()["database"] == "reachable"


@pytest.mark.asyncio
async def test_health_degraded_when_db_unreachable(monkeypatch):
    monkeypatch.setattr(health_route, "client", _make_db_client(reachable=False))
    monkeypatch.delenv("ROLLBACK_DRILL_MODE", raising=False)
    monkeypatch.setenv("VERCEL_ENV", "preview")
    monkeypatch.delenv("GIT_SHA", raising=False)
    monkeypatch.delenv("VERCEL_GIT_COMMIT_SHA", raising=False)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        r = await ac.get("/health")

    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "degraded"
    assert body["database"] == "unreachable"


@pytest.mark.asyncio
async def test_health_commit_sha_fallback_to_vercel(monkeypatch):
    monkeypatch.setattr(health_route, "client", _make_db_client(reachable=True))
    monkeypatch.delenv("ROLLBACK_DRILL_MODE", raising=False)
    monkeypatch.setenv("VERCEL_ENV", "preview")
    monkeypatch.delenv("GIT_SHA", raising=False)
    monkeypatch.setenv("VERCEL_GIT_COMMIT_SHA", "vercel-def456")

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        r = await ac.get("/health")

    assert r.status_code == 200
    assert r.json()["commit_sha"] == "vercel-def456"


@pytest.mark.asyncio
async def test_health_commit_sha_unknown_when_no_env(monkeypatch):
    monkeypatch.setattr(health_route, "client", _make_db_client(reachable=True))
    monkeypatch.delenv("ROLLBACK_DRILL_MODE", raising=False)
    monkeypatch.setenv("VERCEL_ENV", "preview")
    monkeypatch.delenv("GIT_SHA", raising=False)
    monkeypatch.delenv("VERCEL_GIT_COMMIT_SHA", raising=False)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        r = await ac.get("/health")

    assert r.status_code == 200
    assert r.json()["commit_sha"] == "unknown"


@pytest.mark.asyncio
async def test_health_reachable_via_api_prefix(monkeypatch):
    monkeypatch.setattr(health_route, "client", _make_db_client(reachable=True))
    monkeypatch.delenv("ROLLBACK_DRILL_MODE", raising=False)
    monkeypatch.setenv("VERCEL_ENV", "preview")
    monkeypatch.setenv("GIT_SHA", "prefix-test")

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        r = await ac.get("/api/health")

    assert r.status_code == 200
    assert r.json()["status"] == "ok"
