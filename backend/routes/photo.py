"""Authenticated photo upload and review-backed public retrieval routes."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from fastapi.routing import APIRoute
from motor.motor_asyncio import AsyncIOMotorGridFSBucket
from starlette.requests import Request
from starlette.responses import Response

import database
from controllers.auth import require_user
from models.user import StoredUser
from controllers.photo_storage import (
    MAX_UPLOAD_BYTES,
    InvalidPhotoError,
    PhotoNotFoundError,
    PhotoTooLargeError,
    retrieve_photo,
    store_photo,
)


# Allow normal multipart headers and boundaries while keeping the raw request
# tightly bounded before Starlette spools uploaded file parts to disk.
MAX_UPLOAD_REQUEST_BYTES = MAX_UPLOAD_BYTES + 64 * 1024


class PhotoUploadRoute(APIRoute):
    """Enforce the upload cap before FastAPI parses multipart form data."""

    def get_route_handler(self):
        route_handler = super().get_route_handler()

        async def bounded_handler(request: Request):
            if request.method != "POST":
                return await route_handler(request)

            content_length = request.headers.get("content-length")
            if content_length is not None:
                try:
                    declared_size = int(content_length)
                except ValueError as error:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail="Invalid Content-Length header.",
                    ) from error
                if declared_size > MAX_UPLOAD_REQUEST_BYTES:
                    raise HTTPException(
                        status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                        detail="Upload request exceeds the maximum allowed size.",
                    )

            original_receive = request.receive
            received_bytes = 0

            async def bounded_receive():
                nonlocal received_bytes
                message = await original_receive()
                if message["type"] == "http.request":
                    received_bytes += len(message.get("body", b""))
                    if received_bytes > MAX_UPLOAD_REQUEST_BYTES:
                        raise HTTPException(
                            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                            detail="Upload request exceeds the maximum allowed size.",
                        )
                return message

            bounded_request = Request(request.scope, receive=bounded_receive)
            return await route_handler(bounded_request)

        return bounded_handler


router = APIRouter(
    prefix="/photos",
    tags=["Photos"],
    route_class=PhotoUploadRoute,
)


async def get_photo_bucket() -> Any:
    """Provide the configured GridFS bucket; overridable in isolated tests."""
    return AsyncIOMotorGridFSBucket(database.db, bucket_name="photos")


@router.post("/", status_code=status.HTTP_201_CREATED)
async def upload_photo(
    file: Annotated[UploadFile, File(...)],
    user: Annotated[StoredUser, Depends(require_user)],
    bucket: Annotated[Any, Depends(get_photo_bucket)],
) -> dict[str, str]:
    """Upload one optimized photo as a private pending attachment."""
    try:
        data = await file.read(MAX_UPLOAD_BYTES + 1)
    finally:
        await file.close()

    try:
        photo_id = await store_photo(data, owner_uuid=user.uuid, bucket=bucket)
    except PhotoTooLargeError as error:
        raise HTTPException(status_code=413, detail=str(error)) from error
    except InvalidPhotoError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error

    return {"uuid": photo_id}


@router.get("/{photo_id}")
async def get_public_photo(
    photo_id: str,
    bucket: Annotated[Any, Depends(get_photo_bucket)],
) -> Response:
    """Return a photo only when a saved review references it under its owner."""
    try:
        photo = await retrieve_photo(photo_id, bucket=bucket)
    except PhotoNotFoundError as error:
        raise HTTPException(status_code=404, detail="Photo not found") from error

    if photo.owner_uuid is None:
        raise HTTPException(status_code=404, detail="Photo not found")

    review = await database.reviews_collection.find_one(
        {
            "photo_ids": photo_id,
            "user_id": photo.owner_uuid,
            "visibility": {"$nin": ["hidden", "removed"]},
        },
        {"_id": 1},
    )
    if review is None or photo.moderation_status in {"hidden", "removed"}:
        raise HTTPException(status_code=404, detail="Photo not found")

    return Response(content=photo.data, media_type=photo.content_type)
