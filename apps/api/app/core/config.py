from functools import lru_cache
from pathlib import Path

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment variables and optional .env file."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "DropDate API"
    database_url: str = "sqlite:///./dropdate_local.db"
    sql_echo: bool = False

    uploads_dir: Path = Path("./uploads")
    max_upload_bytes: int = 10 * 1024 * 1024

    allow_server_key_fallback: bool = False
    gemini_api_key: SecretStr | None = None
    openai_api_key: SecretStr | None = None
    openrouter_api_key: SecretStr | None = None

    gemini_model: str = "gemini-3.8-flash,gemini-3.6-flash,gemini-3.5-flash-lite"
    openai_model: str = "gpt-4o-mini"
    openrouter_model: str = "anthropic/claude-3.5-sonnet"
    vision_timeout_seconds: float = 45.0

    rate_limit_extract: str = "20/minute"
    jwt_secret: SecretStr = SecretStr("dev-insecure-jwt-secret-change-in-production")
    jwt_expire_days: int = 30

    brevo_api_key: SecretStr | None = None
    brevo_sender_email: str | None = None
    brevo_sender_name: str = "Before48"


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings."""
    return Settings()
