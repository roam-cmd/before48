from collections.abc import Sequence

from pydantic import SecretStr

from app.core.config import Settings
from app.core.security import VisionKeys
from app.schemas.item import ProviderFailureDetail
from app.schemas.vision import VisionExtractionPayload
from app.services.vision.base import (
    AllVisionProvidersFailedError,
    RetryableVisionError,
    VisionConfigurationError,
    VisionContext,
    VisionProvider,
)


class FallbackVisionService:
    """Executes Vision adapters in priority order, failing over only on 429/5xx/timeouts."""

    def __init__(self, providers: Sequence[VisionProvider], settings: Settings) -> None:
        self.providers = list(providers)
        self.settings = settings

    def _resolve_key(self, provider_name: str, request_keys: VisionKeys) -> SecretStr | None:
        request_map = {
            "gemini": request_keys.gemini_key,
            "openai": request_keys.openai_key,
            "openrouter": request_keys.openrouter_key,
        }
        key = request_map.get(provider_name)
        if key is not None:
            return key

        if not self.settings.allow_server_key_fallback:
            return None

        server_map = {
            "gemini": self.settings.gemini_api_key,
            "openai": self.settings.openai_api_key,
            "openrouter": self.settings.openrouter_api_key,
        }
        return server_map.get(provider_name)

    async def extract_many(
        self, ctx: VisionContext, request_keys: VisionKeys
    ) -> tuple[list[VisionExtractionPayload], str]:
        """Run configured providers in order and return (items, provider_used)."""
        candidates: list[tuple[VisionProvider, SecretStr]] = []
        for provider in self.providers:
            secret = self._resolve_key(provider.name, request_keys)
            if secret is not None and secret.get_secret_value().strip():
                candidates.append((provider, secret))

        if not candidates:
            raise VisionConfigurationError(
                "No Vision API key provided. Add a Gemini, OpenAI, or OpenRouter key in Settings."
            )

        failures: list[ProviderFailureDetail] = []
        for provider, secret in candidates:
            try:
                extract_many_fn = getattr(provider, "extract_many", None)
                if callable(extract_many_fn):
                    results = await extract_many_fn(ctx, secret.get_secret_value())
                    return results, provider.name
                single = await provider.extract(ctx, secret.get_secret_value())
                return [single], provider.name
            except RetryableVisionError as exc:
                failures.append(
                    ProviderFailureDetail(
                        provider=exc.provider,
                        status_code=exc.status_code,
                        reason=exc.reason,
                        retry_at=exc.retry_at,
                    )
                )

        retry_candidates = [f.retry_at for f in failures if f.retry_at is not None]
        soonest_retry_at = min(retry_candidates) if retry_candidates else None
        raise AllVisionProvidersFailedError(failures, retry_at=soonest_retry_at)

    async def extract(
        self, ctx: VisionContext, request_keys: VisionKeys
    ) -> tuple[VisionExtractionPayload, str]:
        """Run configured providers in order and return (first_payload, provider_used)."""
        items, provider_name = await self.extract_many(ctx, request_keys)
        return items[0], provider_name
