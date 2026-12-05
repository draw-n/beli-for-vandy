from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query

from controllers.auth import get_optional_current_user_id, require_user
from models.user import StoredUser
from models.review import (
    ReviewCommentCreate,
    ReviewCreate,
    ReviewFeedResponse,
    ReviewResponse,
    ReviewUpdate,
)
from controllers.review import (
    create_review_comment,
    create_review,
    get_reviews,
    get_review,
    set_review_like,
    update_review,
    delete_review,
    get_friend_feed,
)
from routes.photo import get_photo_bucket

router = APIRouter(
    prefix="/reviews",
    tags=["Reviews"]
)


@router.post("/", response_model=ReviewResponse)
async def create(
    review: ReviewCreate,
    current_user: Annotated[StoredUser, Depends(require_user)],
    bucket: Annotated[Any, Depends(get_photo_bucket)],
):
    return await create_review(review, current_user, bucket)


@router.get("/", response_model=list[ReviewResponse])
async def get_all(
    location_id: str | None = Query(default=None),
    user_id: str | None = Query(default=None),
    current_user_id: Annotated[str | None, Depends(get_optional_current_user_id)] = None,
):
    return await get_reviews(location_id, user_id, current_user_id)


@router.get(
    "/friend-feed",
    response_model=ReviewFeedResponse,
    summary="Get paginated reviews from friends",
    description="Return the authenticated user's mutual friends' visible reviews, newest first.",
)
async def friend_feed(
    current_user: Annotated[StoredUser, Depends(require_user)],
    page: int = Query(default=1, ge=1),
):
    return await get_friend_feed(current_user, page=page)


@router.get("/{review_id}", response_model=ReviewResponse)
async def get_one(
    review_id: str,
    current_user_id: Annotated[str | None, Depends(get_optional_current_user_id)] = None,
):
    return await get_review(review_id, current_user_id)


@router.put(
    "/{review_id}/likes",
    response_model=ReviewResponse,
    summary="Like a review",
    description="Add the authenticated user's like to a visible review. Repeated requests are safe.",
)
async def like(
    review_id: str,
    current_user: Annotated[StoredUser, Depends(require_user)],
):
    return await set_review_like(review_id, current_user, liked=True)


@router.delete(
    "/{review_id}/likes",
    response_model=ReviewResponse,
    summary="Remove a review like",
    description="Remove the authenticated user's like from a visible review.",
)
async def unlike(
    review_id: str,
    current_user: Annotated[StoredUser, Depends(require_user)],
):
    return await set_review_like(review_id, current_user, liked=False)


@router.post(
    "/{review_id}/comments",
    response_model=ReviewResponse,
    summary="Comment on a review",
    description="Add a comment of 1–1000 characters to a visible review.",
)
async def comment(
    review_id: str,
    payload: ReviewCommentCreate,
    current_user: Annotated[StoredUser, Depends(require_user)],
):
    return await create_review_comment(review_id, payload, current_user)


@router.put("/{review_id}", response_model=ReviewResponse)
async def update(
    review_id: str,
    review: ReviewUpdate,
    current_user: Annotated[StoredUser, Depends(require_user)],
    bucket: Annotated[Any, Depends(get_photo_bucket)],
):
    return await update_review(review_id, review, current_user, bucket)


@router.delete("/{review_id}")
async def delete(
    review_id: str,
    current_user: Annotated[StoredUser, Depends(require_user)],
    bucket: Annotated[Any, Depends(get_photo_bucket)],
):
    return await delete_review(review_id, current_user, bucket)
