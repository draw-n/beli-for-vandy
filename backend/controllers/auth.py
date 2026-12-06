from typing import Annotated

from fastapi import Depends, HTTPException, Request, status
from pydantic import ValidationError

import database
from controllers.session import SessionController, SessionStoreError
from models.user import AccountStatus, StoredUser, UserRole
from settings import get_settings


PRODUCTION_SESSION_COOKIE_NAME = "__Host-beli_session"
DEVELOPMENT_SESSION_COOKIE_NAME = "beli_session"


def session_cookie_name() -> str:
    settings = get_settings()
    if not settings.session_cookie_secure:
        if settings.app_environment != "development":
            raise RuntimeError("Insecure session cookies are development-only")
        return DEVELOPMENT_SESSION_COOKIE_NAME
    return PRODUCTION_SESSION_COOKIE_NAME


def _unauthorized() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid or expired session",
    )


async def _user_from_request(request: Request) -> StoredUser:
    token = request.cookies.get(session_cookie_name())
    if not token:
        raise _unauthorized()

    try:
        session = await SessionController(
            database.sessions_collection
        ).get_session(token)
    except SessionStoreError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Authentication is temporarily unavailable",
        ) from error
    if session is None:
        raise _unauthorized()

    document = await database.users_collection.find_one(
        {"uuid": session.user_uuid}
    )
    if document is None:
        raise _unauthorized()

    try:
        user = StoredUser.model_validate(document)
    except ValidationError as error:
        raise _unauthorized() from error

    if user.status != AccountStatus.ACTIVE:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account is not active",
        )
    if user.security_version != session.security_version:
        raise _unauthorized()
    return user


async def get_current_user(request: Request) -> StoredUser:
    """Resolve the current cookie session against account security state."""
    return await _user_from_request(request)


async def get_current_user_id(
    user: Annotated[StoredUser, Depends(get_current_user)],
) -> str:
    """Return the UUID of an active account with a current cookie session."""
    return user.uuid


async def get_optional_current_user_id(request: Request) -> str | None:
    """Return a current cookie identity when supplied, otherwise None."""
    if session_cookie_name() not in request.cookies:
        return None
    user = await _user_from_request(request)
    return user.uuid


async def require_user(
    user: Annotated[StoredUser, Depends(get_current_user)],
) -> StoredUser:
    return user


async def require_moderator(
    user: Annotated[StoredUser, Depends(get_current_user)],
) -> StoredUser:
    if user.role not in (UserRole.MODERATOR, UserRole.ADMIN):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Moderator access required",
        )
    return user


async def require_admin(
    user: Annotated[StoredUser, Depends(get_current_user)],
) -> StoredUser:
    if user.role != UserRole.ADMIN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrator access required",
        )
    return user
