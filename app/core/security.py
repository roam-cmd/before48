import re
from dataclasses import dataclass
from typing import Annotated

from fastapi import Header, HTTPException, status
from pydantic import SecretStr

_DEVICE_ID_RE = re.compile(r"^[A-Za-z0-9._-]{8,128}$")


def _to_secret(value: str | None) -> SecretStr | None:
    if value is None:
        return None
    stripped = value.strip()
    if not stripped:
        return None
    return SecretStr(stripped)


@dataclass(frozen=True)
class VisionKeys:
    """In-memory per-request BYOK Vision provider keys with redacted repr."""

    gemini_key: SecretStr | None = None
    openai_key: SecretStr | None = None
    openrouter_key: SecretStr | None = None

    def __repr__(self) -> str:
        return (
            f"VisionKeys(gemini={self.gemini_key is not None}, "
            f"openai={self.openai_key is not None}, "
            f"openrouter={self.openrouter_key is not None})"
        )

    def __str__(self) -> str:
        return self.__repr__()


def get_device_id(
    x_device_id: Annotated[str | None, Header(alias="X-Device-Id")] = None,
) -> str:
    """Validate and return the caller's X-Device-Id header."""
    if not x_device_id or not _DEVICE_ID_RE.match(x_device_id.strip()):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "Missing or invalid X-Device-Id header "
                "(expected 8-128 chars of [A-Za-z0-9._-])."
            ),
        )
    return x_device_id.strip()


def get_vision_keys(
    x_gemini_key: Annotated[str | None, Header(alias="X-Gemini-Key")] = None,
    x_openai_key: Annotated[str | None, Header(alias="X-OpenAI-Key")] = None,
    x_openrouter_key: Annotated[str | None, Header(alias="X-OpenRouter-Key")] = None,
) -> VisionKeys:
    """Extract optional BYOK Vision keys from request headers strictly in-memory."""
    return VisionKeys(
        gemini_key=_to_secret(x_gemini_key),
        openai_key=_to_secret(x_openai_key),
        openrouter_key=_to_secret(x_openrouter_key),
    )
