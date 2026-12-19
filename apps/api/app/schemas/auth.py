import re
import uuid
from datetime import UTC, datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.user import User

_UPPER_RE = re.compile(r"[A-Z]")
_LOWER_RE = re.compile(r"[a-z]")
_DIGIT_RE = re.compile(r"[0-9]")
_SPECIAL_RE = re.compile(r"[^A-Za-z0-9\s]")


class AuthCredentialsRequest(BaseModel):
    """Email + password payload for login."""

    model_config = ConfigDict(extra="forbid")

    email: str = Field(min_length=3, max_length=255)
    password: str = Field(min_length=8, max_length=128)


class RegisterRequest(AuthCredentialsRequest):
    """Email + strong password payload for new account registration."""

    @field_validator("password")
    @classmethod
    def validate_password_strength(cls, value: str) -> str:
        missing: list[str] = []
        if not _UPPER_RE.search(value):
            missing.append("an uppercase letter")
        if not _LOWER_RE.search(value):
            missing.append("a lowercase letter")
        if not _DIGIT_RE.search(value):
            missing.append("a number")
        if not _SPECIAL_RE.search(value):
            missing.append("a special character")
        if missing:
            raise ValueError(f"Password must include {', '.join(missing)}.")
        return value


class UserResponse(BaseModel):
    """Public user profile returned by auth endpoints."""

    id: uuid.UUID
    email: str
    email_verified: bool
    created_at: datetime

    @classmethod
    def from_model(cls, user: User) -> "UserResponse":
        created = user.created_at
        if created.tzinfo is None:
            created = created.replace(tzinfo=UTC)
        return cls(
            id=user.id,
            email=user.email,
            email_verified=user.email_verified,
            created_at=created,
        )


class AuthTokenResponse(BaseModel):
    """JWT access token + user profile."""

    access_token: str
    token_type: str = "bearer"
    user: UserResponse


class RegisterResponse(BaseModel):
    """Registration outcome: either immediate JWT (when Brevo disabled) or OTP prompt."""

    verification_required: bool = False
    email: str
    message: str
    access_token: str | None = None
    token_type: str = "bearer"
    user: UserResponse | None = None


class VerifyEmailRequest(BaseModel):
    """6-digit OTP verification payload."""

    model_config = ConfigDict(extra="forbid")

    email: str = Field(min_length=3, max_length=255)
    code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")


class ResendVerificationRequest(BaseModel):
    """Email payload for resending a 6-digit verification code."""

    model_config = ConfigDict(extra="forbid")

    email: str = Field(min_length=3, max_length=255)


class ResendVerificationResponse(BaseModel):
    """Result after requesting a fresh verification OTP."""

    email: str
    message: str


class ForgotPasswordRequest(BaseModel):
    """Email payload to request a 6-digit password reset code."""

    model_config = ConfigDict(extra="forbid")

    email: str = Field(min_length=3, max_length=255)


class ResetPasswordRequest(BaseModel):
    """Payload to reset password using a 6-digit email OTP."""

    model_config = ConfigDict(extra="forbid")

    email: str = Field(min_length=3, max_length=255)
    code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")
    new_password: str = Field(min_length=8, max_length=128)

    @field_validator("new_password")
    @classmethod
    def validate_new_password_strength(cls, value: str) -> str:
        return RegisterRequest.validate_password_strength(value)
