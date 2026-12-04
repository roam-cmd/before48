from app.core.config import Settings
from app.services.vision.base import (
    AllVisionProvidersFailedError,
    NonRetryableVisionError,
    RetryableVisionError,
    VisionConfigurationError,
    VisionContext,
    VisionProvider,
)
from app.services.vision.fallback_service import FallbackVisionService
from app.services.vision.gemini_adapter import GeminiAdapter
from app.services.vision.openai_adapter import OpenAIAdapter
from app.services.vision.openrouter_adapter import OpenRouterAdapter


def build_default_vision_service(settings: Settings) -> FallbackVisionService:
    """Build the default Gemini -> OpenAI -> OpenRouter failover chain."""
    providers: list[VisionProvider] = [
        GeminiAdapter(model=settings.gemini_model, timeout=settings.vision_timeout_seconds),
        OpenAIAdapter(model=settings.openai_model, timeout=settings.vision_timeout_seconds),
        OpenRouterAdapter(
            model=settings.openrouter_model, timeout=settings.vision_timeout_seconds
        ),
    ]
    return FallbackVisionService(providers=providers, settings=settings)


__all__ = [
    "AllVisionProvidersFailedError",
    "FallbackVisionService",
    "GeminiAdapter",
    "NonRetryableVisionError",
    "OpenAIAdapter",
    "OpenRouterAdapter",
    "RetryableVisionError",
    "VisionConfigurationError",
    "VisionContext",
    "VisionProvider",
    "build_default_vision_service",
]
