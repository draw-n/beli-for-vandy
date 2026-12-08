import os

from fastapi import APIRouter
from fastapi.responses import JSONResponse
from database import client

router = APIRouter(tags=["System"])

APP_VERSION = "0.1.0"


@router.get("/health", summary="Health check")
async def health():
    try:
        await client.admin.command("ping")
        db_status = "reachable"
    except Exception:
        db_status = "unreachable"

    commit_sha = (
        os.environ.get("GIT_SHA")
        or os.environ.get("VERCEL_GIT_COMMIT_SHA", "unknown")
    )
    drill_mode_enabled = (
        os.environ.get("ROLLBACK_DRILL_MODE") == "1"
        and os.environ.get("VERCEL_ENV") == "preview"
    )
    response = {
        "status": (
            "degraded"
            if drill_mode_enabled or db_status != "reachable"
            else "ok"
        ),
        "version": APP_VERSION,
        "commit_sha": commit_sha,
        "database": db_status,
    }
    if drill_mode_enabled:
        return JSONResponse(status_code=503, content=response)
    return response
