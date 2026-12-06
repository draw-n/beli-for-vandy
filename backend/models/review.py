from datetime import datetime
from enum import Enum
from typing import Annotated, Optional

from pydantic import BaseModel, Field, StringConstraints, field_validator

from models.dish_name import capitalize_initial


class ContentVisibility(str, Enum):
    PUBLIC = "public"
    HIDDEN = "hidden"


class ModerationStatus(str, Enum):
    PENDING = "pending"
    APPROVED = "approved"
    FLAGGED = "flagged"
    REJECTED = "rejected"
    NEEDS_REVIEW = "needs_review"
    REVIEWED = "reviewed"


class ReviewBase(BaseModel):
    user_id: str
    location_id: str
    rating: int
    note: Optional[str] = None
    meal_type: Optional[str] = None
    created_at: datetime
    updated_at: datetime
    photo_ids: Optional[list[str]] = None
    favorite_dishes: list[str] = Field(default_factory=list)
    moderated_at: Optional[datetime] = None
    moderated_by: Optional[str] = None

    @field_validator("favorite_dishes")
    @classmethod
    def capitalize_favorite_dish_initials(cls, dishes: list[str]) -> list[str]:
        return [capitalize_initial(dish.strip()) for dish in dishes]
    visibility: ContentVisibility = ContentVisibility.PUBLIC
    moderation_status: ModerationStatus = ModerationStatus.NEEDS_REVIEW


class ReviewCreate(ReviewBase):
    pass


class ReviewUpdate(BaseModel):
    location_id: Optional[str] = None
    rating: Optional[int] = None
    note: Optional[str] = None
    meal_type: Optional[str] = None
    updated_at: Optional[datetime] = None
    photo_ids: Optional[list[str]] = None
    favorite_dishes: list[str] = Field(default_factory=list)

    @field_validator("favorite_dishes")
    @classmethod
    def capitalize_favorite_dish_initials(cls, dishes: list[str]) -> list[str]:
        return [capitalize_initial(dish.strip()) for dish in dishes]


class ReviewCommentCreate(BaseModel):
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]


class ReviewCommentResponse(BaseModel):
    uuid: str
    user_id: str
    username: str
    text: str
    created_at: datetime


class ReviewResponse(ReviewBase):
    uuid: str
    like_count: int = 0
    liked_by_me: bool = False
    comments: list[ReviewCommentResponse] = Field(default_factory=list)


class ReviewFeedResponse(BaseModel):
    reviews: list[ReviewResponse]
    has_more: bool
