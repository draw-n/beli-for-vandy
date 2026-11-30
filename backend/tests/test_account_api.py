import os
import unittest
from datetime import datetime, timezone

from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from mongomock_motor import AsyncMongoMockClient
from pymongo.errors import PyMongoError

import database
from controllers.auth import get_current_user, get_current_user_id
from controllers.login_rate_limit import ACCOUNT_CREATION_LIMIT, LOGIN_ATTEMPT_LIMIT
from controllers.session import SessionController
from routes.user import (
    get_account_creation_limiter,
    get_login_attempt_limiter,
    get_session_controller,
    get_user_controller,
    router,
)
from controllers.user import InvalidCredentialsError, UserAlreadyExistsError
from models.user import AccountStatus, StoredUser, UserCreate, UserRole, UserType
from settings import get_settings


class FakeUserController:
    def __init__(self) -> None:
        self.deleted_credentials: tuple[str, str] | None = None
        self.users = [
            StoredUser(
                username="commodore",
                first_name="Cornelius",
                last_name="Vanderbilt",
                email="person@example.com",
                password_hash="unused",
                uuid="d08f600f-d60e-49b1-b762-f05f42935796",
                year_graduation=2027,
                type=UserType.STUDENT,
                created_at=datetime.now(timezone.utc),
                home_city="Nashville",
                role=UserRole.ADMIN,
                status=AccountStatus.ACTIVE,
                security_version=0,
            )
        ]
        self.accounts: list[tuple[str, str]] = []

    async def create_user(self, payload: UserCreate) -> StoredUser:
        identity = (payload.username, str(payload.email).lower())
        if any(username == identity[0] or email == identity[1] for username, email in self.accounts):
            raise UserAlreadyExistsError
        self.accounts.append(identity)
        return StoredUser(
            username=payload.username,
            first_name=payload.first_name,
            last_name=payload.last_name,
            email=str(payload.email).lower(),
            password_hash=f"hashed-{payload.password}",
            uuid="d08f600f-d60e-49b1-b762-f05f42935796",
            year_graduation=payload.year_graduation,
            type=payload.type,
            created_at=datetime.now(timezone.utc),
            home_city=payload.home_city,
            role=UserRole.USER,
            status=AccountStatus.ACTIVE,
            security_version=0,
        )

    async def delete_user(self, user_uuid: str, email: str, password: str) -> None:
        if email != "person@example.com" or password != "abc":
            raise InvalidCredentialsError
        self.deleted_credentials = (email, password)

    async def authenticate_user(self, username: str, password: str) -> StoredUser:
        if username != "commodore" or password != "abc":
            raise InvalidCredentialsError

        return StoredUser(
            username="commodore",
            first_name="Cornelius",
            last_name="Vanderbilt",
            email="person@example.com",
            password_hash="unused",
            uuid="d08f600f-d60e-49b1-b762-f05f42935796",
            year_graduation=2027,
            type=UserType.STUDENT,
            created_at=datetime.now(timezone.utc),
            home_city="Nashville",
            role=UserRole.ADMIN,
            status=AccountStatus.ACTIVE,
            security_version=0,
        )

    async def get_users(self) -> list[StoredUser]:
        return self.users

    async def find_one(self, query: dict[str, str]) -> dict[str, object] | None:
        user = next(
            (user for user in self.users if user.uuid == query.get("uuid")),
            None,
        )
        return user.model_dump(mode="python") if user is not None else None


class FakeLoginAttemptLimiter:
    def __init__(self) -> None:
        self.failures: dict[str, int] = {}

    async def retry_after(self, key: str) -> int | None:
        return 900 if self.failures.get(key, 0) >= LOGIN_ATTEMPT_LIMIT else None

    async def record_failure(self, key: str) -> None:
        self.failures[key] = self.failures.get(key, 0) + 1

    async def clear(self, key: str) -> None:
        self.failures.pop(key, None)


class FakeAccountCreationLimiter:
    def __init__(self) -> None:
        self.requests: dict[str, int] = {}

    async def record_request(self, key: str) -> int | None:
        self.requests[key] = self.requests.get(key, 0) + 1
        if self.requests[key] > ACCOUNT_CREATION_LIMIT:
            return 900
        return None


class AccountApiTestCase(unittest.TestCase):
    def setUp(self) -> None:
        self.original_app_environment = os.environ.get("APP_ENVIRONMENT")
        self.original_cookie_secure = os.environ.get("SESSION_COOKIE_SECURE")
        os.environ["APP_ENVIRONMENT"] = "development"
        os.environ["SESSION_COOKIE_SECURE"] = "false"
        get_settings.cache_clear()
        app = FastAPI()
        app.include_router(router)
        app.get("/test-auth")(self.protected_endpoint)
        self.controller = FakeUserController()
        self.login_attempt_limiter = FakeLoginAttemptLimiter()
        self.account_creation_limiter = FakeAccountCreationLimiter()
        self.sessions_collection = AsyncMongoMockClient()["account-api"]["sessions"]
        self.session_controller = SessionController(self.sessions_collection)
        app.dependency_overrides[get_user_controller] = lambda: self.controller
        app.dependency_overrides[get_account_creation_limiter] = (
            lambda: self.account_creation_limiter
        )
        app.dependency_overrides[get_login_attempt_limiter] = (
            lambda: self.login_attempt_limiter
        )
        app.dependency_overrides[get_session_controller] = (
            lambda: self.session_controller
        )
        app.dependency_overrides[get_current_user] = lambda: self.controller.users[0]
        self.original_users_collection = database.users_collection
        self.original_sessions_collection = database.sessions_collection
        database.users_collection = self.controller  # type: ignore[assignment]
        database.sessions_collection = self.sessions_collection
        self.client = TestClient(app)

    def tearDown(self) -> None:
        if self.original_app_environment is None:
            os.environ.pop("APP_ENVIRONMENT", None)
        else:
            os.environ["APP_ENVIRONMENT"] = self.original_app_environment
        if self.original_cookie_secure is None:
            os.environ.pop("SESSION_COOKIE_SECURE", None)
        else:
            os.environ["SESSION_COOKIE_SECURE"] = self.original_cookie_secure
        database.users_collection = self.original_users_collection
        database.sessions_collection = self.original_sessions_collection
        get_settings.cache_clear()

    @staticmethod
    def protected_endpoint(user_id: str = Depends(get_current_user_id)) -> dict[str, str]:
        return {"user_id": user_id}

    def test_user_can_create_an_account(self) -> None:
        response = self.client.post(
            "/accounts",
            json={
                "username": "commodore",
                "first_name": "Cornelius",
                "last_name": "Vanderbilt",
                "email": "person@example.com",
                "password": "abc",
                "year_graduation": 2027,
                "type": "student",
                "home_city": "Nashville",
            },
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(
            response.json(),
            {
                "username": "commodore",
                "first_name": "Cornelius",
                "last_name": "Vanderbilt",
                "email": "person@example.com",
                "uuid": "d08f600f-d60e-49b1-b762-f05f42935796",
                "year_graduation": 2027,
                "type": UserType.STUDENT.value,
                "created_at": response.json()["created_at"],
                "home_city": "Nashville",
                "role": UserRole.USER.value,
                "status": AccountStatus.ACTIVE.value,
            },
        )

    def test_account_creation_rate_limits_requests_from_same_client(self) -> None:
        payload = {
            "username": "commodore",
            "first_name": "Cornelius",
            "last_name": "Vanderbilt",
            "email": "person@example.com",
            "password": "abc",
            "type": "student",
            "home_city": "Nashville",
        }

        for attempt in range(ACCOUNT_CREATION_LIMIT):
            response = self.client.post(
                "/accounts",
                json={
                    **payload,
                    "username": f"commodore-{attempt}",
                    "email": f"person-{attempt}@example.com",
                },
            )
            self.assertEqual(response.status_code, 201)

        limited = self.client.post("/accounts", json=payload)

        self.assertEqual(limited.status_code, 429)
        self.assertGreater(int(limited.headers["Retry-After"]), 0)

    def test_administrator_can_load_accounts(self) -> None:
        response = self.client.get("/accounts")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()[0]["uuid"], "d08f600f-d60e-49b1-b762-f05f42935796")
        self.assertNotIn("password_hash", response.json()[0])

    def test_anyone_can_load_public_account_names(self) -> None:
        response = self.client.get("/accounts/public")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(),
            [{
                "uuid": "d08f600f-d60e-49b1-b762-f05f42935796",
                "username": "commodore",
                "first_name": "Cornelius",
                "last_name": "Vanderbilt",
            }],
        )

    def test_regular_user_cannot_load_accounts(self) -> None:
        regular_user = self.controller.users[0].model_copy(update={"role": UserRole.USER})
        self.client.app.dependency_overrides[get_current_user] = lambda: regular_user

        response = self.client.get("/accounts")

        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json(), {"detail": "Administrator access required"})

    def test_graduation_year_is_optional_and_user_type_is_constrained(self) -> None:
        payload = {
            "username": "professor",
            "first_name": "John",
            "last_name": "Doe",
            "email": "professor@example.com",
            "password": "abc",
            "type": "faculty",
            "home_city": "Nashville",
        }

        response = self.client.post("/accounts", json=payload)
        invalid_response = self.client.post(
            "/accounts",
            json={**payload, "type": "alumni"},
        )

        self.assertEqual(response.status_code, 201)
        self.assertIsNone(response.json()["year_graduation"])
        self.assertEqual(response.json()["type"], "faculty")
        self.assertEqual(invalid_response.status_code, 422)

    def test_registration_rejects_duplicate_username_and_email(self) -> None:
        payload = {
            "username": "commodore",
            "first_name": "Cornelius",
            "last_name": "Vanderbilt",
            "email": "person@example.com",
            "password": "abc",
            "type": "student",
            "home_city": "Nashville",
        }
        self.assertEqual(self.client.post("/accounts", json=payload).status_code, 201)

        duplicate_username = self.client.post(
            "/accounts", json={**payload, "email": "another@example.com"}
        )
        duplicate_email = self.client.post(
            "/accounts", json={**payload, "username": "another-user"}
        )

        self.assertEqual(duplicate_username.status_code, 409)
        self.assertEqual(duplicate_email.status_code, 409)

    def test_registration_rejects_invalid_fields_and_password_below_minimum(self) -> None:
        payload = {
            "username": "commodore",
            "first_name": "Cornelius",
            "last_name": "Vanderbilt",
            "email": "person@example.com",
            "password": "abc",
            "type": "student",
            "home_city": "Nashville",
        }
        invalid_payloads = (
            {**payload, "password": "ab"},
            {**payload, "email": "not-an-email"},
            {**payload, "username": "   "},
            {key: value for key, value in payload.items() if key != "username"},
        )

        for invalid in invalid_payloads:
            with self.subTest(invalid=invalid):
                self.assertEqual(self.client.post("/accounts", json=invalid).status_code, 422)

    def test_user_can_delete_an_account_with_valid_credentials(self) -> None:
        response = self.client.request(
            "DELETE",
            "/accounts",
            json={"email": "person@example.com", "password": "abc"},
        )

        self.assertEqual(response.status_code, 204)
        self.assertEqual(response.content, b"")
        self.assertEqual(
            self.controller.deleted_credentials,
            ("person@example.com", "abc"),
        )

    def test_account_deletion_rejects_invalid_credentials(self) -> None:
        response = self.client.request(
            "DELETE",
            "/accounts",
            json={"email": "person@example.com", "password": "wrong"},
        )

        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json(), {"detail": "Invalid email or password"})

    def test_account_deletion_validates_its_request_fields(self) -> None:
        response = self.client.request(
            "DELETE",
            "/accounts",
            json={"email": "not-an-email", "password": ""},
        )

        self.assertEqual(response.status_code, 422)
        self.assertIsNone(self.controller.deleted_credentials)

    def test_user_can_log_in_with_valid_credentials(self) -> None:
        response = self.client.post(
            "/accounts/login",
            json={"username": "commodore", "password": "abc"},
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["username"], "commodore")
        self.assertNotIn("password_hash", response.json())
        for field in (
            "first_name",
            "last_name",
            "email",
            "uuid",
            "year_graduation",
            "type",
            "created_at",
            "home_city",
            "role",
            "status",
        ):
            self.assertIn(field, response.json())
        self.assertEqual(response.json()["role"], UserRole.ADMIN.value)
        self.assertEqual(response.json()["status"], AccountStatus.ACTIVE.value)
        self.assertNotIn("access_token", response.json())
        self.assertNotIn("token_type", response.json())
        self.assertNotIn("expires_at", response.json())
        self.assertIn("beli_session=", response.headers["set-cookie"])
        self.assertIn("httponly", response.headers["set-cookie"].lower())
        self.assertIn("samesite=lax", response.headers["set-cookie"].lower())

        authenticated = self.client.get("/test-auth")
        self.assertEqual(authenticated.status_code, 200)
        self.assertEqual(
            authenticated.json(),
            {"user_id": "d08f600f-d60e-49b1-b762-f05f42935796"},
        )

    def test_production_login_sets_host_only_secure_cookie(self) -> None:
        os.environ["APP_ENVIRONMENT"] = "production"
        os.environ["SESSION_COOKIE_SECURE"] = "true"
        get_settings.cache_clear()

        response = self.client.post(
            "/accounts/login",
            json={"username": "commodore", "password": "abc"},
        )

        cookie = response.headers["set-cookie"]
        self.assertIn("__Host-beli_session=", cookie)
        self.assertIn("secure", cookie.lower())
        self.assertIn("httponly", cookie.lower())
        self.assertIn("samesite=lax", cookie.lower())
        self.assertIn("path=/", cookie.lower())
        self.assertNotIn("domain=", cookie.lower())
        self.assertNotIn("access_token", response.json())

    def test_failed_login_preserves_existing_session(self) -> None:
        self.client.app.dependency_overrides.pop(get_current_user, None)
        successful_login = self.client.post(
            "/accounts/login",
            json={"username": "commodore", "password": "abc"},
        )
        self.assertEqual(successful_login.status_code, 200)
        session_cookie = successful_login.cookies.get("beli_session")
        initial_count = self.sessions_collection.delegate.count_documents({})

        failed_login = self.client.post(
            "/accounts/login",
            json={"username": "commodore", "password": "wrong"},
        )
        still_authenticated = self.client.get("/test-auth")

        self.assertEqual(failed_login.status_code, 401)
        self.assertEqual(
            self.sessions_collection.delegate.count_documents({}),
            initial_count,
        )
        self.assertEqual(still_authenticated.status_code, 200)
        self.assertEqual(
            self.client.cookies.get("beli_session"),
            session_cookie,
        )

    def test_login_fails_when_session_persistence_is_unavailable(self) -> None:
        class FailingSessionCollection:
            async def insert_one(self, _: dict[str, object]) -> None:
                raise PyMongoError("database unavailable")

        self.client.app.dependency_overrides[get_session_controller] = (
            lambda: SessionController(FailingSessionCollection())
        )
        response = self.client.post(
            "/accounts/login",
            json={"username": "commodore", "password": "abc"},
        )

        self.assertEqual(response.status_code, 503)
        self.assertNotIn("set-cookie", response.headers)

    def test_logout_revokes_existing_token(self) -> None:
        self.client.app.dependency_overrides.pop(get_current_user, None)
        login = self.client.post(
            "/accounts/login",
            json={"username": "commodore", "password": "abc"},
        )
        session_cookie = login.cookies.get("beli_session")
        self.assertIsNotNone(session_cookie)

        before_logout = self.client.get("/test-auth")
        logout = self.client.post("/accounts/logout")
        after_logout = self.client.get(
            "/test-auth", headers={"Cookie": f"beli_session={session_cookie}"}
        )

        self.assertEqual(before_logout.status_code, 200)
        self.assertEqual(logout.status_code, 204)
        self.assertEqual(after_logout.status_code, 401)

    def test_login_rejects_invalid_credentials(self) -> None:
        response = self.client.post(
            "/accounts/login",
            json={"username": "commodore", "password": "wrong"},
        )

        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json(), {"detail": "Invalid username or password"})
        self.assertNotIn("access_token", response.json())

    def test_login_rate_limits_repeated_failed_attempts(self) -> None:
        for _ in range(LOGIN_ATTEMPT_LIMIT):
            response = self.client.post(
                "/accounts/login",
                json={"username": "commodore", "password": "wrong"},
            )
            self.assertEqual(response.status_code, 401)

        limited = self.client.post(
            "/accounts/login",
            json={"username": "commodore", "password": "abc"},
        )

        self.assertEqual(limited.status_code, 429)
        self.assertGreater(int(limited.headers["Retry-After"]), 0)

    def test_successful_login_clears_failed_attempts(self) -> None:
        for _ in range(LOGIN_ATTEMPT_LIMIT - 1):
            self.client.post(
                "/accounts/login",
                json={"username": "commodore", "password": "wrong"},
            )

        success = self.client.post(
            "/accounts/login",
            json={"username": "commodore", "password": "abc"},
        )

        self.assertEqual(success.status_code, 200)
        self.assertEqual(self.login_attempt_limiter.failures, {})

    def test_login_rejects_empty_or_whitespace_required_fields(self) -> None:
        for payload in (
            {"username": "", "password": "abc"},
            {"username": "   ", "password": "abc"},
            {"username": "commodore", "password": ""},
            {"username": "commodore"},
        ):
            with self.subTest(payload=payload):
                self.assertEqual(self.client.post("/accounts/login", json=payload).status_code, 422)

    def test_authentication_rejects_missing_session_mock_cookie_and_bearer(self) -> None:
        self.client.app.dependency_overrides.pop(get_current_user, None)
        self.client.cookies.set("mockAuth", "d08f600f-d60e-49b1-b762-f05f42935796")
        response = self.client.get("/test-auth")
        self.assertEqual(response.status_code, 401)
        self.client.cookies.clear()
        response = self.client.get(
            "/test-auth", headers={"Authorization": "Bearer legacy-token"}
        )
        self.assertEqual(response.status_code, 401)


if __name__ == "__main__":
    unittest.main()
