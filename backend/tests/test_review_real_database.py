import os
from datetime import datetime, timezone
from uuid import uuid4

import pytest
from httpx import ASGITransport, AsyncClient
from motor.motor_asyncio import AsyncIOMotorClient

import database
from auth_helpers import session_headers_for_token
from controllers.session import SessionController
from main import app
from models.user import AccountStatus, UserRole, UserType
from settings import get_settings


REAL_DATABASE_NAME = "beli_integration_test"


@pytest.mark.asyncio
async def test_create_review_persists_to_real_mongodb(monkeypatch):
    """Exercise the HTTP route, controller, and a real disposable MongoDB database."""
    mongodb_uri = os.getenv("REAL_MONGODB_URI")
    if not mongodb_uri:
        pytest.skip("REAL_MONGODB_URI is required for the real-database integration test")

    mongo_client = AsyncIOMotorClient(
        mongodb_uri,
        serverSelectionTimeoutMS=5_000,
        tz_aware=True,
    )
    test_database = mongo_client.get_default_database()
    if test_database.name != REAL_DATABASE_NAME:
        mongo_client.close()
        pytest.fail(
            f"REAL_MONGODB_URI must select the {REAL_DATABASE_NAME!r} database; "
            f"received {test_database.name!r}"
        )

    await mongo_client.admin.command("ping")
    reviews_collection = test_database.get_collection("reviews")
    users_collection = test_database.get_collection("users")
    sessions_collection = test_database.get_collection("sessions")
    monkeypatch.setattr(database, "reviews_collection", reviews_collection)
    monkeypatch.setattr(database, "users_collection", users_collection)
    monkeypatch.setattr(database, "sessions_collection", sessions_collection)
    monkeypatch.setenv("APP_ENVIRONMENT", "development")
    monkeypatch.setenv("SESSION_COOKIE_SECURE", "false")
    monkeypatch.setenv("CORS_ORIGINS", '["http://localhost:4200"]')
    get_settings.cache_clear()

    user_id = f"integration-user-{uuid4()}"
    location_id = f"integration-location-{uuid4()}"
    review_id = None
    session_token = None

    try:
        # Review creation requires an active account resolved from a session cookie.
        await users_collection.insert_one({
            "uuid": user_id,
            "username": user_id,
            "first_name": "Integration",
            "last_name": "User",
            "email": f"{user_id}@example.com",
            "password_hash": "unused",
            "year_graduation": 2027,
            "type": UserType.STUDENT.value,
            "created_at": datetime.now(timezone.utc),
            "home_city": "Nashville",
            "role": UserRole.USER.value,
            "status": AccountStatus.ACTIVE.value,
            "security_version": 0,
        })
        session_token, _ = await SessionController(
            sessions_collection
        ).create_session(user_id, 0)

        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            response = await client.post(
                "/reviews/",
                headers=session_headers_for_token(session_token),
                json={
                    "user_id": user_id,
                    "location_id": location_id,
                    "rating": 5,
                    "note": "Stored by the real MongoDB integration test.",
                    "meal_type": "dinner",
                    "created_at": "2026-10-17T12:00:00Z",
                    "updated_at": "2026-10-17T12:00:00Z",
                },
            )

        assert response.status_code == 200, response.text
        review_id = response.json()["uuid"]

        stored_review = await reviews_collection.find_one({"uuid": review_id})
        assert stored_review is not None
        assert stored_review["user_id"] == user_id
        assert stored_review["location_id"] == location_id
        assert stored_review["rating"] == 5
        assert stored_review["note"] == "Stored by the real MongoDB integration test."
    finally:
        if review_id is not None:
            await reviews_collection.delete_one({"uuid": review_id})
        if session_token is not None:
            await SessionController(sessions_collection).revoke_session(session_token)
        await users_collection.delete_one({"uuid": user_id})
        get_settings.cache_clear()
        mongo_client.close()
