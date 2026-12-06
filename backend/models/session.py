from pydantic import AwareDatetime, BaseModel, ConfigDict, Field


class StoredSession(BaseModel):
    model_config = ConfigDict(extra="ignore")

    token_hash: str
    user_uuid: str
    created_at: AwareDatetime
    expires_at: AwareDatetime
    security_version: int = Field(ge=0)
