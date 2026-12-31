import hashlib
import hmac
import secrets

import httpx
from fastapi import HTTPException, status

from app.core.config import Settings

BREVO_EMAIL_API_URL = "https://api.brevo.com/v3/smtp/email"
OTP_TTL_MINUTES = 10
OTP_RESEND_COOLDOWN_SECONDS = 60

# Pooled keep-alive client to reuse TLS connections across Brevo OTP requests
_BREVO_HTTP_CLIENT = httpx.Client(
    timeout=12.0,
    limits=httpx.Limits(max_keepalive_connections=5, max_connections=10),
)


def is_brevo_configured(settings: Settings) -> bool:
    """Return True when a non-empty Brevo API key is configured."""
    return bool(
        settings.brevo_api_key and settings.brevo_api_key.get_secret_value().strip()
    )


def generate_otp_code() -> str:
    """Generate a cryptographically random 6-digit numeric OTP code."""
    return f"{secrets.randbelow(1_000_000):06d}"


def hash_otp_code(email: str, code: str, settings: Settings) -> str:
    """Hash an OTP code scoped to the normalized email using HMAC-SHA256."""
    secret = settings.jwt_secret.get_secret_value().encode("utf-8")
    message = f"{email.strip().lower()}:{code.strip()}".encode()
    return hmac.new(secret, message, hashlib.sha256).hexdigest()


def verify_otp_hash(email: str, code: str, stored_hash: str, settings: Settings) -> bool:
    """Constant-time verification of a 6-digit OTP code."""
    expected = hash_otp_code(email, code, settings)
    return hmac.compare_digest(expected, stored_hash)


def close_email_client() -> None:
    """Close pooled Brevo HTTP connections on graceful application shutdown."""
    _BREVO_HTTP_CLIENT.close()


def _send_otp_email(
    *,
    recipient_email: str,
    code: str,
    settings: Settings,
    subject: str,
    heading: str,
    intro: str,
    ignore_note: str,
    missing_config_detail: str,
    text_label: str,
) -> None:
    api_key = (
        settings.brevo_api_key.get_secret_value().strip()
        if settings.brevo_api_key
        else ""
    )
    sender_email = (settings.brevo_sender_email or "").strip()
    sender_name = (settings.brevo_sender_name or "Before48").strip() or "Before48"

    if not api_key or not sender_email:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=missing_config_detail,
        )

    payload = {
        "sender": {"name": sender_name, "email": sender_email},
        "to": [{"email": recipient_email}],
        "subject": subject,
        "htmlContent": (
            "<div style='font-family:sans-serif;max-width:460px;margin:0 auto;padding:20px;"
            "background:#1F150C;color:#F5F2E8;border-radius:12px;'>"
            f"<h2 style='margin:0 0 8px;color:#E1DCC9;'>{heading}</h2>"
            f"<p style='margin:0 0 16px;color:#E1DCC9;'>{intro}</p>"
            "<div style='font-size:28px;font-weight:800;letter-spacing:6px;"
            "padding:14px 18px;background:#000000;color:#FFFFFF;border-radius:10px;"
            f"text-align:center;'>{code}</div>"
            "<p style='margin:16px 0 0;font-size:12px;color:#9C8F7A;'>"
            f"This code expires in {OTP_TTL_MINUTES} minutes. {ignore_note}</p>"
            "</div>"
        ),
        "textContent": (
            f"{text_label}: {code}\n\n"
            f"This code expires in {OTP_TTL_MINUTES} minutes."
        ),
    }

    try:
        response = _BREVO_HTTP_CLIENT.post(
            BREVO_EMAIL_API_URL,
            headers={
                "api-key": api_key,
                "Content-Type": "application/json",
                "Accept": "application/json",
            },
            json=payload,
        )
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Could not reach Brevo email service. Please try again shortly.",
        ) from exc

    if response.status_code < 200 or response.status_code >= 300:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Email delivery failed (Brevo HTTP {response.status_code}).",
        )


def send_verification_email(recipient_email: str, code: str, settings: Settings) -> None:
    """Send a 6-digit verification code via Brevo's HTTPS transactional API."""
    _send_otp_email(
        recipient_email=recipient_email,
        code=code,
        settings=settings,
        subject=f"Before48 verification code: {code}",
        heading="Verify your Before48 email",
        intro="Enter this 6-digit code in the app to activate Cloud Sync:",
        ignore_note="If you did not request this, you can safely ignore this email.",
        missing_config_detail=(
            "Email verification is enabled, but BREVO_SENDER_EMAIL is not configured."
        ),
        text_label="Your Before48 Cloud Sync verification code is",
    )


def send_password_reset_email(recipient_email: str, code: str, settings: Settings) -> None:
    """Send a 6-digit password reset code via Brevo's HTTPS transactional API."""
    _send_otp_email(
        recipient_email=recipient_email,
        code=code,
        settings=settings,
        subject=f"Before48 password reset code: {code}",
        heading="Reset your Before48 password",
        intro="Enter this 6-digit code in the app to set a new password:",
        ignore_note="If you did not request a password reset, you can safely ignore this email.",
        missing_config_detail=(
            "Password reset email requires BREVO_API_KEY and BREVO_SENDER_EMAIL."
        ),
        text_label="Your Before48 password reset code is",
    )
