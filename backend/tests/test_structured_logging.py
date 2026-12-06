"""Tests for the structured JSON request logging middleware."""

import json
import logging
import pytest
from httpx import ASGITransport, AsyncClient

import main as main_module
from main import app


@pytest.mark.asyncio
async def test_request_emits_log_record(caplog):
    """Middleware emits one log record per request."""
    with caplog.at_level(logging.INFO, logger="main"):
        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as ac:
            response = await ac.get("/")

    assert response.status_code == 200
    http_records = [r for r in caplog.records if r.getMessage() == "http_request"]
    assert len(http_records) == 1


@pytest.mark.asyncio
async def test_log_record_has_required_fields(caplog):
    """Log record includes request_id, method, path, status, and duration_ms."""
    with caplog.at_level(logging.INFO, logger="main"):
        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as ac:
            await ac.get("/")

    record = next(r for r in caplog.records if r.getMessage() == "http_request")
    assert record.request_id
    assert record.method == "GET"
    assert record.path == "/"
    assert record.status == 200
    assert isinstance(record.duration_ms, int)
    assert record.duration_ms >= 0


@pytest.mark.asyncio
async def test_log_path_excludes_query_string(caplog):
    """Path logged must not include query parameters to avoid capturing PII."""
    with caplog.at_level(logging.INFO, logger="main"):
        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as ac:
            await ac.get("/?token=secret&user=alice")

    record = next(r for r in caplog.records if r.getMessage() == "http_request")
    assert "token" not in record.path
    assert "secret" not in record.path
    assert "alice" not in record.path


def test_json_formatter_produces_valid_json(caplog):
    """_JsonFormatter output must be parseable JSON with required fields."""
    formatter = main_module._json_handler.formatter

    with caplog.at_level(logging.INFO, logger="main"):
        logging.getLogger("main").info(
            "http_request",
            extra={
                "request_id": "test-uuid",
                "method": "GET",
                "path": "/",
                "status": 200,
                "duration_ms": 42,
            },
        )

    record = next(r for r in caplog.records if r.getMessage() == "http_request")
    output = formatter.format(record)
    parsed = json.loads(output)

    for field in ("level", "logger", "message", "request_id", "method", "path", "status", "duration_ms"):
        assert field in parsed, f"JSON output missing field: {field}"

    assert parsed["level"] == "INFO"
    assert parsed["status"] == 200
    assert parsed["duration_ms"] == 42
