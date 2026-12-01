from datetime import datetime
from enum import Enum

from pydantic import BaseModel, Field


class ReportTargetType(str, Enum):
    REVIEW = "review"
    PHOTO = "photo"
    ACCOUNT = "account"


class ReportStatus(str, Enum):
    OPEN = "open"
    SKIPPED = "skipped"
    DISMISSED = "dismissed"
    RESOLVED = "resolved"
    ESCALATED = "escalated"


class ReportCreate(BaseModel):
    target_type: ReportTargetType
    target_id: str = Field(min_length=1)
    reason: str = Field(min_length=1, max_length=500)


class ReportResolution(BaseModel):
    action: ReportStatus
    resolution: str | None = Field(default=None, max_length=1000)


class ModerationReason(BaseModel):
    reason: str = Field(min_length=1, max_length=1000)


class OptionalModerationReason(BaseModel):
    reason: str = Field(default="", max_length=1000)


class SuspensionRequest(BaseModel):
    reason: str = Field(min_length=1, max_length=1000)
    suspended_until: datetime | None = None
    appeal_notes: str | None = Field(default=None, max_length=1000)


class AccountBlockCreate(BaseModel):
    email: str | None = None
    domain: str | None = None
    username: str | None = None
    reason: str = Field(min_length=1, max_length=1000)
    expires_at: datetime | None = None


class AuditRecord(BaseModel):
    uuid: str
    action: str
    actor_user_id: str
    target_type: str
    target_id: str
    reason: str | None = None
    created_at: datetime
    metadata: dict[str, object] = Field(default_factory=dict)
    actor_name: str | None = None
    actor_username: str | None = None
    target_name: str | None = None
    target_username: str | None = None
    affected_user_id: str | None = None
