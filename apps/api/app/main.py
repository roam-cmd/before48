from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, Response, status
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware

from app.core.config import get_settings
from app.core.rate_limit import limiter
from app.routers import analytics, auth, health, items, sync
from app.schemas.item import ApiErrorResponse
from app.services.email_service import close_email_client
from app.services.storage_service import ImageTooLargeError, InvalidImageError
from app.services.vision import (
    AllVisionProvidersFailedError,
    NonRetryableVisionError,
    VisionConfigurationError,
)
from app.services.vision._http import close_vision_http_client


@asynccontextmanager
async def _lifespan(_app: FastAPI) -> AsyncIterator[None]:
    yield
    close_email_client()
    await close_vision_http_client()


def _error_response(
    status_code: int,
    payload: ApiErrorResponse,
) -> JSONResponse:
    return JSONResponse(status_code=status_code, content=payload.model_dump(mode="json"))


def create_app() -> FastAPI:
    """Create and configure the DropDate headless FastAPI application."""
    settings = get_settings()
    app = FastAPI(title=settings.app_name, version="0.1.0", lifespan=_lifespan)
    app.state.limiter = limiter
    app.add_middleware(GZipMiddleware, minimum_size=512)
    app.add_middleware(SlowAPIMiddleware)

    @app.middleware("http")
    async def security_headers_middleware(
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        path = request.url.path
        if path.startswith("/api/v1/auth") or path.startswith("/api/v1/sync"):
            response.headers.setdefault("Cache-Control", "no-store")
        return response

    @app.exception_handler(RateLimitExceeded)
    async def rate_limit_handler(request: Request, exc: RateLimitExceeded) -> JSONResponse:
        return _error_response(
            status.HTTP_429_TOO_MANY_REQUESTS,
            ApiErrorResponse(
                detail="Rate limit exceeded. Please wait before uploading more screenshots.",
                code="RATE_LIMIT_EXCEEDED",
            ),
        )

    @app.exception_handler(VisionConfigurationError)
    async def vision_config_handler(
        request: Request, exc: VisionConfigurationError
    ) -> JSONResponse:
        return _error_response(
            status.HTTP_401_UNAUTHORIZED,
            ApiErrorResponse(detail=str(exc), code="NO_VISION_KEYS"),
        )

    @app.exception_handler(NonRetryableVisionError)
    async def non_retryable_vision_handler(
        request: Request, exc: NonRetryableVisionError
    ) -> JSONResponse:
        if exc.status_code == 400:
            http_status = status.HTTP_400_BAD_REQUEST
        elif exc.status_code in {401, 403}:
            http_status = status.HTTP_401_UNAUTHORIZED
        else:
            http_status = status.HTTP_422_UNPROCESSABLE_CONTENT
        return _error_response(
            http_status,
            ApiErrorResponse(detail=str(exc), code="VISION_REQUEST_REJECTED"),
        )

    @app.exception_handler(AllVisionProvidersFailedError)
    async def all_vision_failed_handler(
        request: Request, exc: AllVisionProvidersFailedError
    ) -> JSONResponse:
        all_429 = bool(exc.failures) and all(f.status_code == 429 for f in exc.failures)
        http_status = (
            status.HTTP_429_TOO_MANY_REQUESTS
            if all_429
            else status.HTTP_503_SERVICE_UNAVAILABLE
        )
        return _error_response(
            http_status,
            ApiErrorResponse(
                detail="All configured Vision providers failed or hit quota limits.",
                code="VISION_PROVIDERS_EXHAUSTED",
                provider_errors=exc.failures,
                retry_at=exc.retry_at,
            ),
        )

    @app.exception_handler(InvalidImageError)
    async def invalid_image_handler(request: Request, exc: InvalidImageError) -> JSONResponse:
        return _error_response(
            status.HTTP_400_BAD_REQUEST,
            ApiErrorResponse(detail=str(exc), code="INVALID_IMAGE"),
        )

    @app.exception_handler(ImageTooLargeError)
    async def image_too_large_handler(request: Request, exc: ImageTooLargeError) -> JSONResponse:
        return _error_response(
            status.HTTP_413_CONTENT_TOO_LARGE,
            ApiErrorResponse(detail=str(exc), code="IMAGE_TOO_LARGE"),
        )

    app.include_router(health.router)
    app.include_router(auth.router)
    app.include_router(sync.router)
    app.include_router(items.router)
    app.include_router(analytics.router)
    return app


app = create_app()
