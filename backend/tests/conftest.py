import sys
import hashlib
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT_DIR))

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from mongomock_motor import AsyncMongoMockClient

import database
from controllers.auth import session_cookie_name
from auth_helpers import session_token_for
from controllers.session import csrf_token_for_session
from models.user import AccountStatus, UserRole, UserType
from settings import get_settings

from main import app

DEFAULT_USER_ID = "user-123"
TEST_USER_IDS = {
    DEFAULT_USER_ID,
    "user-456",
    "user-789",
    "me",
    "ava",
    "owner-uuid",
    "other-uuid",
}


class AuthenticatedTestClient(AsyncClient):
    async def request(self, method, url, *args, **kwargs):
        if kwargs.get("headers") is None:
            token = session_token_for(DEFAULT_USER_ID)
            kwargs["headers"] = {
                "Cookie": (
                    f"{session_cookie_name()}="
                    f"{token}"
                ),
                "Origin": "http://localhost:4200",
                "X-CSRF-Token": csrf_token_for_session(token),
            }
        response = await super().request(method, url, *args, **kwargs)
        return response


@pytest.fixture
def mock_db():
    client = AsyncMongoMockClient()

    return client["test_database"]


@pytest_asyncio.fixture
async def client(mock_db, monkeypatch):
    mock_reviews_collection = mock_db["reviews"]
    mock_follows_collection = mock_db["follows"]
    mock_locations_collection = mock_db["locations"]
    mock_favorite_dishes_collection = mock_db["favorite_dishes"]
    mock_users_collection = mock_db["users"]
    mock_personal_rankings_collection = mock_db["personal_rankings"]
    mock_sessions_collection = mock_db["sessions"]

    monkeypatch.setattr(
        database,
        "reviews_collection",
        mock_reviews_collection
    )

    monkeypatch.setattr(
        database,
        "follows_collection",
        mock_follows_collection
    )

    monkeypatch.setattr(
        database,
        "locations_collection",
        mock_locations_collection
    )
    monkeypatch.setattr(
        database,
        "favorite_dishes_collection",
        mock_favorite_dishes_collection
    )
    await mock_favorite_dishes_collection.create_index(
        [("user_id", 1), ("normalized_name", 1), ("location_id", 1)],
        unique=True,
    )
    monkeypatch.setattr(database, "users_collection", mock_users_collection)
    monkeypatch.setattr(database, "personal_rankings_collection", mock_personal_rankings_collection)
    monkeypatch.setattr(database, "sessions_collection", mock_sessions_collection)
    monkeypatch.setenv("APP_ENVIRONMENT", "development")
    monkeypatch.setenv("SESSION_COOKIE_SECURE", "false")
    get_settings.cache_clear()

    now = datetime.now(timezone.utc)
    await mock_users_collection.insert_many(
        [
            {
                "username": user_id,
                "first_name": "Test",
                "last_name": "User",
                "email": f"{user_id}@example.com",
                "password_hash": "unused",
                "uuid": user_id,
                "year_graduation": 2027,
                "type": UserType.STUDENT.value,
                "created_at": now,
                "home_city": "Nashville",
                "role": UserRole.USER.value,
                "status": AccountStatus.ACTIVE.value,
                "security_version": 0,
            }
            for user_id in TEST_USER_IDS
        ]
    )
    await mock_sessions_collection.insert_many(
        [
            {
                "token_hash": hashlib.sha256(
                    session_token_for(user_id).encode("utf-8")
                ).hexdigest(),
                "user_uuid": user_id,
                "created_at": now,
                "expires_at": now + timedelta(days=7),
                "security_version": 0,
            }
            for user_id in TEST_USER_IDS
        ]
    )

    transport = ASGITransport(app=app)

    async with AuthenticatedTestClient(
        transport=transport,
        base_url="http://test"
    ) as client:
        yield client

    await mock_reviews_collection.drop()
    await mock_follows_collection.drop()
    await mock_locations_collection.drop()
    await mock_users_collection.drop()
    await mock_sessions_collection.drop()
    get_settings.cache_clear()
    await mock_favorite_dishes_collection.drop()
