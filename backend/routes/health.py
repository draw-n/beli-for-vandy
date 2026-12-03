import os

from fastapi import APIRouter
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
    return {
        "status": "ok" if db_status == "reachable" else "degraded",
        "version": APP_VERSION,
        "commit_sha": commit_sha,
        "database": db_status,
    }
