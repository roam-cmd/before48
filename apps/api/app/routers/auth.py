import re
from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlmodel import Session, select

from app.core.auth import (
    create_access_token,
    get_current_user,
    hash_password,
    verify_password,
)
from app.core.config import Settings, get_settings
from app.core.database import get_session
from app.models.user import User
from app.schemas.auth import (
    AuthCredentialsRequest,
    AuthTokenResponse,
    ForgotPasswordRequest,
    RegisterRequest,
    RegisterResponse,
    ResendVerificationRequest,
    ResendVerificationResponse,
    ResetPasswordRequest,
    UserResponse,
    VerifyEmailRequest,
)
from app.services.email_service import (
    OTP_RESEND_COOLDOWN_SECONDS,
    OTP_TTL_MINUTES,
    generate_otp_code,
    hash_otp_code,
    is_brevo_configured,
    send_password_reset_email,
    send_verification_email,
    verify_otp_hash,
)

router = APIRouter(prefix="/api/v1/auth", tags=["auth"])

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _as_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def _normalize_email(raw: str) -> str:
    cleaned = raw.strip().lower()
    if not _EMAIL_RE.match(cleaned):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Enter a valid email address.",
        )
    return cleaned


def _issue_and_send_otp(
    user: User,
    session: Session,
    settings: Settings,
    *,
    enforce_cooldown: bool = True,
) -> bool:
    """Generate and email a fresh OTP unless inside the resend cooldown window."""
    now = datetime.now(UTC)
    sent_at = _as_utc(user.verification_sent_at)
    if sent_at is not None:
        elapsed = (now - sent_at).total_seconds()
        if elapsed < OTP_RESEND_COOLDOWN_SECONDS:
            if enforce_cooldown:
                remaining = max(1, int(OTP_RESEND_COOLDOWN_SECONDS - elapsed))
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=f"Please wait {remaining}s before requesting another code.",
                )
            return False

    code = generate_otp_code()
    user.verification_code_hash = hash_otp_code(user.email, code, settings)
    user.verification_expires_at = now + timedelta(minutes=OTP_TTL_MINUTES)
    user.verification_sent_at = now
    send_verification_email(user.email, code, settings)
    session.add(user)
    session.commit()
    session.refresh(user)
    return True


@router.post("/register", response_model=RegisterResponse, status_code=status.HTTP_201_CREATED)
def register(
    payload: RegisterRequest,
    session: Annotated[Session, Depends(get_session)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> RegisterResponse:
    """Create a Before48 cloud sync account (requires 6-digit email OTP when Brevo is set)."""
    email = _normalize_email(payload.email)
    existing = session.exec(select(User).where(User.email == email)).first()
    if existing is not None and existing.email_verified:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    user = existing or User(email=email, password_hash=hash_password(payload.password))
    if existing is not None:
        user.password_hash = hash_password(payload.password)

    if is_brevo_configured(settings):
        user.email_verified = False
        session.add(user)
        session.commit()
        session.refresh(user)
        sent = _issue_and_send_otp(user, session, settings, enforce_cooldown=False)
        return RegisterResponse(
            verification_required=True,
            email=user.email,
            message=(
                f"We sent a 6-digit verification code to {user.email}."
                if sent
                else f"A verification code was recently sent to {user.email}. Check your inbox."
            ),
        )

    # Local/self-hosted convenience when Brevo is not configured
    user.email_verified = True
    user.verification_code_hash = None
    user.verification_expires_at = None
    user.verification_sent_at = None
    session.add(user)
    session.commit()
    session.refresh(user)
    token = create_access_token(user.id, user.email, settings)
    return RegisterResponse(
        verification_required=False,
        email=user.email,
        message="Account created (email verification skipped — Brevo not configured).",
        access_token=token,
        user=UserResponse.from_model(user),
    )


@router.post("/verify-email", response_model=AuthTokenResponse)
def verify_email(
    payload: VerifyEmailRequest,
    session: Annotated[Session, Depends(get_session)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> AuthTokenResponse:
    """Verify a 6-digit email OTP and return a Bearer JWT."""
    email = _normalize_email(payload.email)
    user = session.exec(select(User).where(User.email == email)).first()
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No account found for this email.",
        )
    if user.email_verified:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This email is already verified. Please sign in with your password.",
        )

    now = datetime.now(UTC)
    expires_at = _as_utc(user.verification_expires_at)
    if not user.verification_code_hash or expires_at is None or now > expires_at:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Verification code expired. Tap Resend Code to get a new one.",
        )

    if not verify_otp_hash(email, payload.code, user.verification_code_hash, settings):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid 6-digit verification code.",
        )

    user.email_verified = True
    user.verification_code_hash = None
    user.verification_expires_at = None
    user.verification_sent_at = None
    session.add(user)
    session.commit()
    session.refresh(user)
    token = create_access_token(user.id, user.email, settings)
    return AuthTokenResponse(access_token=token, user=UserResponse.from_model(user))


@router.post("/resend-verification", response_model=ResendVerificationResponse)
def resend_verification(
    payload: ResendVerificationRequest,
    session: Annotated[Session, Depends(get_session)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> ResendVerificationResponse:
    """Resend a fresh 6-digit verification code with a 60s cooldown."""
    email = _normalize_email(payload.email)
    user = session.exec(select(User).where(User.email == email)).first()
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No account found for this email.",
        )
    if user.email_verified:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This email is already verified. You can sign in directly.",
        )
    if not is_brevo_configured(settings):
        user.email_verified = True
        session.add(user)
        session.commit()
        return ResendVerificationResponse(
            email=user.email,
            message="Email verified (Brevo not configured).",
        )

    _issue_and_send_otp(user, session, settings, enforce_cooldown=True)
    return ResendVerificationResponse(
        email=user.email,
        message=f"Sent a fresh 6-digit verification code to {user.email}.",
    )


@router.post("/login", response_model=AuthTokenResponse)
def login(
    payload: AuthCredentialsRequest,
    session: Annotated[Session, Depends(get_session)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> AuthTokenResponse:
    """Authenticate an existing account and return a Bearer JWT."""
    email = _normalize_email(payload.email)
    user = session.exec(select(User).where(User.email == email)).first()
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )
    if not user.email_verified:
        if is_brevo_configured(settings):
            _issue_and_send_otp(user, session, settings, enforce_cooldown=False)
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=(
                    "EMAIL_NOT_VERIFIED: Enter the 6-digit verification code sent to your email."
                ),
            )
        user.email_verified = True
        session.add(user)
        session.commit()
        session.refresh(user)

    token = create_access_token(user.id, user.email, settings)
    return AuthTokenResponse(access_token=token, user=UserResponse.from_model(user))


@router.post("/forgot-password", response_model=ResendVerificationResponse)
def forgot_password(
    payload: ForgotPasswordRequest,
    session: Annotated[Session, Depends(get_session)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> ResendVerificationResponse:
    """Send a 6-digit password reset code via Brevo."""
    email = _normalize_email(payload.email)
    if not is_brevo_configured(settings):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Password reset requires Brevo email (BREVO_API_KEY) to be configured.",
        )

    user = session.exec(select(User).where(User.email == email)).first()
    if user is None:
        return ResendVerificationResponse(
            email=email,
            message=f"If an account exists for {email}, a 6-digit reset code was sent.",
        )

    now = datetime.now(UTC)
    sent_at = _as_utc(user.reset_sent_at)
    if sent_at is not None:
        elapsed = (now - sent_at).total_seconds()
        if elapsed < OTP_RESEND_COOLDOWN_SECONDS:
            remaining = max(1, int(OTP_RESEND_COOLDOWN_SECONDS - elapsed))
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Please wait {remaining}s before requesting another reset code.",
            )

    code = generate_otp_code()
    user.reset_code_hash = hash_otp_code(user.email, code, settings)
    user.reset_expires_at = now + timedelta(minutes=OTP_TTL_MINUTES)
    user.reset_sent_at = now
    send_password_reset_email(user.email, code, settings)
    session.add(user)
    session.commit()
    return ResendVerificationResponse(
        email=user.email,
        message=f"Sent a 6-digit password reset code to {user.email}.",
    )


@router.post("/reset-password", response_model=AuthTokenResponse)
def reset_password(
    payload: ResetPasswordRequest,
    session: Annotated[Session, Depends(get_session)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> AuthTokenResponse:
    """Verify a 6-digit reset code, update password, and return a fresh Bearer JWT."""
    email = _normalize_email(payload.email)
    user = session.exec(select(User).where(User.email == email)).first()
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No account found for this email.",
        )

    now = datetime.now(UTC)
    expires_at = _as_utc(user.reset_expires_at)
    if not user.reset_code_hash or expires_at is None or now > expires_at:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Reset code expired. Request a new code to continue.",
        )

    if not verify_otp_hash(email, payload.code, user.reset_code_hash, settings):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid 6-digit reset code.",
        )

    user.password_hash = hash_password(payload.new_password)
    user.email_verified = True
    user.reset_code_hash = None
    user.reset_expires_at = None
    user.reset_sent_at = None
    session.add(user)
    session.commit()
    session.refresh(user)
    token = create_access_token(user.id, user.email, settings)
    return AuthTokenResponse(access_token=token, user=UserResponse.from_model(user))


@router.get("/me", response_model=UserResponse)
def get_me(
    current_user: Annotated[User, Depends(get_current_user)],
) -> UserResponse:
    """Return the authenticated user's profile."""
    return UserResponse.from_model(current_user)
