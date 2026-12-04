from contextlib import asynccontextmanager
import json
import logging
import time
import uuid

from fastapi import APIRouter, FastAPI, Request, Response
from fastapi.exception_handlers import http_exception_handler
from fastapi.middleware.cors import CORSMiddleware
from starlette.middleware.base import RequestResponseEndpoint
from starlette.exceptions import HTTPException as StarletteHTTPException
import uvicorn


class _JsonFormatter(logging.Formatter):
    """Formats each log record as a single JSON line."""

    _SKIP = frozenset({
        "args", "created", "exc_info", "exc_text", "filename", "funcName",
        "levelname", "levelno", "lineno", "message", "module", "msecs",
        "msg", "name", "pathname", "process", "processName",
        "relativeCreated", "stack_info", "thread", "threadName",
    })

    def format(self, record: logging.LogRecord) -> str:
        payload: dict = {
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }
        for key, val in record.__dict__.items():
            if key not in self._SKIP:
                payload[key] = val
        return json.dumps(payload, default=str)


_json_handler = logging.StreamHandler()
_json_handler.setFormatter(_JsonFormatter())
logging.root.handlers = [_json_handler]
logging.root.setLevel(logging.INFO)

logger = logging.getLogger(__name__)

from routes.review import router as review_router
from routes.location import router as location_router
from routes.follow import router as follow_router
from routes.health import router as health_router
from routes.photo import router as photo_router
from routes.favorite_dish import router as favorite_dish_router
from routes.moderation import router as moderation_router
from routes.personal_ranking import router as personal_ranking_router

from routes.user import admin_router, router as user_router
from controllers.user import UserController
from controllers.favorite_dish import ensure_favorite_dish_indexes
from controllers.login_rate_limit import AccountCreationLimiter, LoginAttemptLimiter
from controllers.moderation import ModerationController
from controllers.personal_ranking import ensure_personal_ranking_indexes
from controllers.security_logging import log_security_failure
from database import client, db
from settings import get_settings


@asynccontextmanager
async def lifespan(_: FastAPI):
    await client.admin.command("ping")
    user_controller = UserController(db)
    await user_controller.ensure_indexes()
    await ModerationController(db).ensure_indexes()
    await LoginAttemptLimiter(db.get_collection("login_attempts")).ensure_indexes()
    await AccountCreationLimiter(
        db.get_collection("account_creation_attempts")
    ).ensure_indexes()
    await ensure_favorite_dish_indexes()
    await ensure_personal_ranking_indexes()
    await user_controller.bootstrap_first_admin(
        get_settings().bootstrap_admin_identifier
    )
    try:
        yield
    finally:
        client.close()


app = FastAPI(
    title="Beli for Vanderbilt API",
    description="API for Vanderbilt dining discovery, ratings, reviews, and friends.",
    version="0.1.0",
    lifespan=lifespan,
)


@app.exception_handler(StarletteHTTPException)
async def log_security_http_exception(
    request: Request,
    error: StarletteHTTPException,
) -> Response:
    if error.status_code in {401, 403}:
        log_security_failure(request, error.status_code)
    return await http_exception_handler(request, error)


app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def add_security_headers(
    request: Request,
    call_next: RequestResponseEndpoint,
) -> Response:
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Content-Security-Policy"] = "frame-ancestors 'none'"
    response.headers["Referrer-Policy"] = "no-referrer"
    if request.url.scheme == "https":
        response.headers["Strict-Transport-Security"] = "max-age=31536000"
    return response


@app.middleware("http")
async def log_requests(
    request: Request,
    call_next: RequestResponseEndpoint,
) -> Response:
    request_id = str(uuid.uuid4())
    start = time.monotonic()
    response = await call_next(request)
    duration_ms = round((time.monotonic() - start) * 1000)
    logger.info(
        "http_request",
        extra={
            "request_id": request_id,
            "method": request.method,
            "path": request.url.path,
            "status": response.status_code,
            "duration_ms": duration_ms,
        },
    )
    return response


app.include_router(health_router)
app.include_router(user_router)
app.include_router(admin_router)
app.include_router(moderation_router)

app.include_router(review_router)
app.include_router(location_router)
app.include_router(follow_router)
app.include_router(photo_router)
app.include_router(favorite_dish_router)
app.include_router(personal_ranking_router)

# /api mirrors the reverse-proxy path used by the Docker Compose frontend proxy.
api_router = APIRouter(prefix="/api")
api_router.include_router(health_router)
api_router.include_router(user_router)
api_router.include_router(admin_router)
api_router.include_router(moderation_router)
api_router.include_router(review_router)
api_router.include_router(location_router)
api_router.include_router(follow_router)
api_router.include_router(photo_router)
api_router.include_router(favorite_dish_router)
api_router.include_router(personal_ranking_router)
app.include_router(api_router)


@app.get("/", tags=["System"], summary="Check API health")
async def root():
    return {"message": "Beli for Vanderbilt API is up and running!"}


if __name__ == "__main__":
    settings = get_settings()
    uvicorn.run("main:app", host=settings.host, port=settings.port, reload=True)
