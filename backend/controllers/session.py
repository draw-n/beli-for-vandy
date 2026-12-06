import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any

from models.session import StoredSession
from pymongo.errors import PyMongoError


SESSION_TTL = timedelta(days=7)
SESSION_TOKEN_BYTES = 32


def csrf_token_for_session(token: str) -> str:
    return hmac.new(
        token.encode("utf-8"),
        b"beli-session-csrf-v1",
        hashlib.sha256,
    ).hexdigest()


class SessionStoreError(RuntimeError):
    """The session collection could not complete an operation."""


class SessionController:
    def __init__(self, sessions_collection: Any) -> None:
        self._sessions = sessions_collection

    async def ensure_indexes(self) -> None:
        await self._sessions.create_index("token_hash", unique=True)
        await self._sessions.create_index("expires_at", expireAfterSeconds=0)

    async def create_session(
        self,
        user_uuid: str,
        security_version: int,
        now: datetime | None = None,
    ) -> tuple[str, datetime]:
        if security_version < 0:
            raise ValueError("Security version must not be negative")
        created_at = now or datetime.now(timezone.utc)
        if created_at.tzinfo is None or created_at.utcoffset() is None:
            raise ValueError("Session timestamps must be timezone-aware")
        created_at = created_at.astimezone(timezone.utc)
        expires_at = created_at + SESSION_TTL
        token = secrets.token_urlsafe(SESSION_TOKEN_BYTES)
        try:
            await self._sessions.insert_one(
                {
                    "token_hash": self._token_hash(token),
                    "user_uuid": user_uuid,
                    "created_at": created_at,
                    "expires_at": expires_at,
                    "security_version": security_version,
                }
            )
        except PyMongoError as error:
            raise SessionStoreError("Unable to create session") from error
        return token, expires_at

    async def get_session(
        self,
        token: str,
        now: datetime | None = None,
    ) -> StoredSession | None:
        current_time = now or datetime.now(timezone.utc)
        if current_time.tzinfo is None or current_time.utcoffset() is None:
            raise ValueError("Session timestamps must be timezone-aware")
        current_time = current_time.astimezone(timezone.utc)
        # MongoDB stores dates as UTC; naive UTC avoids mock-driver comparison
        # differences while preserving the same instant.
        bson_current_time = current_time.replace(tzinfo=None)
        try:
            document = await self._sessions.find_one(
                {
                    "token_hash": self._token_hash(token),
                    "expires_at": {"$gt": bson_current_time},
                }
            )
        except PyMongoError as error:
            raise SessionStoreError("Unable to look up session") from error
        if document is None:
            return None
        document = dict(document)
        for field in ("created_at", "expires_at"):
            timestamp = document.get(field)
            if isinstance(timestamp, datetime) and timestamp.tzinfo is None:
                document[field] = timestamp.replace(tzinfo=timezone.utc)
        try:
            return StoredSession.model_validate(document)
        except ValueError:
            return None

    async def revoke_session(self, token: str) -> bool:
        try:
            result = await self._sessions.delete_one(
                {"token_hash": self._token_hash(token)}
            )
        except PyMongoError as error:
            raise SessionStoreError("Unable to revoke session") from error
        return result.deleted_count == 1

    @staticmethod
    def _token_hash(token: str) -> str:
        return hashlib.sha256(token.encode("utf-8")).hexdigest()
