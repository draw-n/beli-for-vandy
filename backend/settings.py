from functools import lru_cache
from typing import Literal

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    mongodb_uri: str = "mongodb://localhost:27017/beli_db"
    host: str = "0.0.0.0"
    port: int = 8000
    cors_origins: list[str] = ["http://localhost:4200"]
    app_environment: Literal["development", "production"] = "production"
    session_cookie_secure: bool = True
    bootstrap_admin_identifier: str | None = None

    @model_validator(mode="after")
    def require_secure_production_session_cookie(self) -> "Settings":
        if "*" in self.cors_origins or "null" in self.cors_origins:
            raise ValueError("CORS_ORIGINS must contain explicit browser origins")
        if not self.session_cookie_secure and self.app_environment != "development":
            raise ValueError(
                "SESSION_COOKIE_SECURE may be disabled only in development"
            )
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
