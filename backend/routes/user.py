from hashlib import sha256
from datetime import datetime, timezone
from typing import Annotated

from fastapi import (
    APIRouter,
    Body,
    Depends,
    HTTPException,
    Query,
    Request,
    Response,
    status,
)
from pydantic import EmailStr

from controllers.login_rate_limit import AccountCreationLimiter, LoginAttemptLimiter
from controllers.user import (
    InvalidRoleChangeError,
    InvalidCredentialsError,
    UserAlreadyExistsError,
    UserController,
)
import database
from controllers.auth import (
    get_current_user,
    require_admin,
    session_cookie_name,
)
from database import db
from controllers.session import (
    SessionController,
    SessionStoreError,
    csrf_token_for_session,
)
from settings import get_settings
from models.user import (
    PrivilegeChange,
    AuthenticatedUserResponse,
    RoleChange,
    StoredUser,
    UserCreate,
    UserLogin,
    UserResponse,
    PublicUserResponse,
)


router = APIRouter(prefix="/accounts", tags=["Accounts"])


def get_user_controller() -> UserController:
    return UserController(db, db.get_collection("account_blocks"))


def get_login_attempt_limiter() -> LoginAttemptLimiter:
    return LoginAttemptLimiter(db.get_collection("login_attempts"))


def get_account_creation_limiter() -> AccountCreationLimiter:
    return AccountCreationLimiter(db.get_collection("account_creation_attempts"))


def get_session_controller() -> SessionController:
    return SessionController(database.sessions_collection)


def user_response(user: StoredUser) -> UserResponse:
    return UserResponse.model_validate(user, from_attributes=True)


@router.post(
    "",
    response_model=UserResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create an account",
    description="Create a user profile with server-generated UUID and creation time.",
    responses={
        status.HTTP_429_TOO_MANY_REQUESTS: {
            "description": "Too many account creation requests from this client."
        },
        status.HTTP_409_CONFLICT: {
            "description": "An account already uses the supplied username or email address."
        },
    },
)
async def create_account(
    payload: UserCreate,
    request: Request,
    controller: Annotated[UserController, Depends(get_user_controller)],
    limiter: Annotated[
        AccountCreationLimiter,
        Depends(get_account_creation_limiter),
    ],
) -> UserResponse:
    client_host = request.client.host if request.client is not None else "unknown"
    limiter_key = sha256(client_host.encode("utf-8")).hexdigest()
    retry_after = await limiter.record_request(limiter_key)
    if retry_after is not None:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many account creation requests. Try again later.",
            headers={"Retry-After": str(retry_after)},
        )

    try:
        user = await controller.create_user(payload)
    except UserAlreadyExistsError as error:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with that username or email already exists",
        ) from error

    return user_response(user)

@router.get(
    "/public",
    response_model=list[PublicUserResponse],
    summary="Get public account names",
    description="Return the names needed to display public user-generated content.",
)
async def get_public_accounts(
    controller: Annotated[UserController, Depends(get_user_controller)],
) -> list[PublicUserResponse]:
    users = await controller.get_users()

    return [
        PublicUserResponse(
            uuid=user.uuid,
            username=user.username,
            first_name=user.first_name,
            last_name=user.last_name,
        )
        for user in users
    ]


@router.get(
    "",
    response_model=list[UserResponse],
    summary="Get all accounts",
    description="Return public account information for all users.",
)
async def get_accounts(
    controller: Annotated[
        UserController,
        Depends(get_user_controller)
    ],
    _: Annotated[StoredUser, Depends(require_admin)],
) -> list[UserResponse]:
    users = await controller.get_users()

    return [
        user_response(user)
        for user in users
    ]

@router.post(
    "/login",
    response_model=UserResponse,
    summary="Log in to an account",
    description=(
        "Verify credentials and set a persistent, HttpOnly session cookie valid "
        "for seven days. Five failed attempts from a client are allowed per "
        "15-minute window."
    ),
    responses={
        status.HTTP_401_UNAUTHORIZED: {
            "description": "The supplied account credentials are incorrect."
        },
        status.HTTP_503_SERVICE_UNAVAILABLE: {
            "description": "Session persistence is unavailable."
        },
        status.HTTP_429_TOO_MANY_REQUESTS: {
            "description": "Too many failed login attempts from this client."
        },
    },
)
async def login(
    payload: UserLogin,
    request: Request,
    response: Response,
    controller: Annotated[UserController, Depends(get_user_controller)],
    limiter: Annotated[LoginAttemptLimiter, Depends(get_login_attempt_limiter)],
    sessions: Annotated[SessionController, Depends(get_session_controller)],
) -> UserResponse:
    client_host = request.client.host if request.client is not None else "unknown"
    limiter_key = sha256(client_host.encode("utf-8")).hexdigest()
    retry_after = await limiter.retry_after(limiter_key)
    if retry_after is not None:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many failed login attempts. Try again later.",
            headers={"Retry-After": str(retry_after)},
        )

    try:
        user = await controller.authenticate_user(payload.username, payload.password)
    except InvalidCredentialsError as error:
        await limiter.record_failure(limiter_key)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or password",
        ) from error
    await limiter.clear(limiter_key)

    try:
        session_token, expires_at = await sessions.create_session(
            user.uuid, user.security_version
        )
    except SessionStoreError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to create session",
        ) from error
    settings = get_settings()
    response.set_cookie(
        key=session_cookie_name(),
        value=session_token,
        max_age=max(
            0,
            int((expires_at - datetime.now(timezone.utc)).total_seconds()),
        ),
        expires=expires_at,
        path="/",
        secure=settings.session_cookie_secure,
        httponly=True,
        samesite="lax",
    )
    return user_response(user)


@router.get(
    "/me",
    response_model=AuthenticatedUserResponse,
    summary="Restore the current account",
    description=(
        "Return the authenticated account and a CSRF token bound to the current "
        "session. The response is never cached."
    ),
    responses={
        status.HTTP_401_UNAUTHORIZED: {
            "description": "The session is missing, invalid, revoked, or expired."
        },
    },
)
async def get_me(
    request: Request,
    user: Annotated[StoredUser, Depends(get_current_user)],
) -> AuthenticatedUserResponse:
    token = request.cookies.get(session_cookie_name())
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired session",
        )
    return AuthenticatedUserResponse(
        **user_response(user).model_dump(),
        csrf_token=csrf_token_for_session(token),
    )


@router.post(
    "/logout",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Log out of the current account",
    description="Revoke only the authenticated session and clear its cookie.",
    responses={
        status.HTTP_503_SERVICE_UNAVAILABLE: {
            "description": "The session could not be revoked."
        },
    },
)
async def logout(
    request: Request,
    response: Response,
    sessions: Annotated[SessionController, Depends(get_session_controller)],
    _: Annotated[StoredUser, Depends(get_current_user)],
) -> None:
    cookie_name = session_cookie_name()
    token = request.cookies.get(cookie_name)
    try:
        revoked = token is not None and await sessions.revoke_session(token)
    except SessionStoreError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to revoke session",
        ) from error
    if not revoked:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to revoke session",
        )
    settings = get_settings()
    response.delete_cookie(
        key=cookie_name,
        path="/",
        secure=settings.session_cookie_secure,
        httponly=True,
        samesite="lax",
    )


@router.delete(
    "",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete an account",
    description="Permanently delete an account after verifying its email address and password.",
    responses={
        status.HTTP_401_UNAUTHORIZED: {
            "description": "The supplied account credentials are incorrect."
        },
    },
)
async def delete_account(
    email: Annotated[EmailStr, Body()],
    password: Annotated[str, Body(min_length=1)],
    controller: Annotated[UserController, Depends(get_user_controller)],
    current_user: Annotated[StoredUser, Depends(get_current_user)],
) -> None:
    try:
        await controller.delete_user(current_user.uuid, str(email), password)
    except InvalidCredentialsError as error:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        ) from error


admin_router = APIRouter(prefix="/admin", tags=["Administration"])


@admin_router.get("/users")
async def get_admin_users(
    controller: Annotated[UserController, Depends(get_user_controller)],
    _: Annotated[StoredUser, Depends(require_admin)],
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    search: str | None = None,
    role: str | None = None,
    account_status: str | None = None,
):
    if role not in (None, "user", "moderator", "admin"):
        raise HTTPException(status_code=422, detail="Unsupported role filter")
    if account_status not in (None, "active", "suspended", "deleted"):
        raise HTTPException(status_code=422, detail="Unsupported account status filter")
    return await controller.list_users(
        page=page,
        page_size=page_size,
        search=search,
        role=role,
        account_status=account_status,
    )


@admin_router.get("/users/{user_uuid}")
async def get_admin_user(
    user_uuid: str,
    controller: Annotated[UserController, Depends(get_user_controller)],
    _: Annotated[StoredUser, Depends(require_admin)],
):
    user = await controller.get_user_detail(user_uuid)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")
    return user


@admin_router.patch("/users/{user_uuid}/role")
async def update_admin_user_role(
    user_uuid: str,
    payload: RoleChange,
    controller: Annotated[UserController, Depends(get_user_controller)],
    current_user: Annotated[StoredUser, Depends(require_admin)],
):
    return await _change_role(
        user_uuid,
        payload.role,
        PrivilegeChange(password=payload.password),
        controller,
        current_user,
    )


async def _change_role(
    target_uuid: str,
    role: str,
    payload: PrivilegeChange,
    controller: UserController,
    current_user: StoredUser,
) -> UserResponse:
    try:
        user = await controller.change_role(
            target_uuid,
            role,
            current_user.uuid,
            payload.password,
        )
    except InvalidRoleChangeError as error:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Privilege change is invalid or the confirmation password is incorrect",
        ) from error
    return user_response(user)


@admin_router.post(
    "/accounts/{user_uuid}/promote-moderator",
    response_model=UserResponse,
    summary="Promote an account to moderator",
)
async def promote_moderator(
    user_uuid: str,
    payload: PrivilegeChange,
    controller: Annotated[UserController, Depends(get_user_controller)],
    current_user: Annotated[StoredUser, Depends(require_admin)],
) -> UserResponse:
    return await _change_role(user_uuid, "moderator", payload, controller, current_user)


@admin_router.post(
    "/accounts/{user_uuid}/demote-moderator",
    response_model=UserResponse,
    summary="Demote an account to regular user",
)
async def demote_moderator(
    user_uuid: str,
    payload: PrivilegeChange,
    controller: Annotated[UserController, Depends(get_user_controller)],
    current_user: Annotated[StoredUser, Depends(require_admin)],
) -> UserResponse:
    return await _change_role(user_uuid, "user", payload, controller, current_user)


@admin_router.post(
    "/accounts/{user_uuid}/promote-admin",
    response_model=UserResponse,
    summary="Promote an account to administrator",
)
async def promote_admin(
    user_uuid: str,
    payload: PrivilegeChange,
    controller: Annotated[UserController, Depends(get_user_controller)],
    current_user: Annotated[StoredUser, Depends(require_admin)],
) -> UserResponse:
    return await _change_role(user_uuid, "admin", payload, controller, current_user)


@admin_router.post(
    "/accounts/{user_uuid}/demote-admin",
    response_model=UserResponse,
    summary="Demote an administrator",
)
async def demote_admin(
    user_uuid: str,
    payload: PrivilegeChange,
    controller: Annotated[UserController, Depends(get_user_controller)],
    current_user: Annotated[StoredUser, Depends(require_admin)],
) -> UserResponse:
    return await _change_role(user_uuid, "user", payload, controller, current_user)
