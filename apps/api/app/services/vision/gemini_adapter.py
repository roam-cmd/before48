import base64

import httpx

from app.schemas.vision import VisionExtractionPayload
from app.services.vision._http import post_vision_json, validate_vision_batch_text
from app.services.vision.base import (
    NonRetryableVisionError,
    RetryableVisionError,
    VisionContext,
)
from app.services.vision.prompts import (
    GEMINI_BATCH_RESPONSE_SCHEMA,
    SYSTEM_PROMPT,
    build_user_prompt,
)


class GeminiAdapter:
    """Google Gemini Vision adapter using x-goog-api-key header (never URL query params)."""

    name = "gemini"

    def __init__(
        self,
        model: str = "gemini-3.8-flash,gemini-3.6-flash,gemini-3.5-flash-lite",
        timeout: float = 25.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        parsed = [m.strip().removeprefix("models/") for m in model.split(",") if m.strip()]
        self.models = parsed or ["gemini-3.8-flash"]
        self.model = self.models[0]
        self.timeout = timeout
        self.transport = transport

    async def extract_many(
        self, ctx: VisionContext, api_key: str
    ) -> list[VisionExtractionPayload]:
        headers = {
            "Content-Type": "application/json",
            "x-goog-api-key": api_key,
        }
        encoded_image = base64.b64encode(ctx.image_bytes).decode("ascii")
        payload = {
            "systemInstruction": {"parts": [{"text": SYSTEM_PROMPT}]},
            "contents": [
                {
                    "role": "user",
                    "parts": [
                        {"text": build_user_prompt(ctx)},
                        {
                            "inline_data": {
                                "mime_type": ctx.mime_type,
                                "data": encoded_image,
                            }
                        },
                    ],
                }
            ],
            "generationConfig": {
                "temperature": 0.1,
                "responseMimeType": "application/json",
                "responseSchema": GEMINI_BATCH_RESPONSE_SCHEMA,
            },
        }

        last_retryable: RetryableVisionError | None = None
        for model_name in self.models:
            generation_config: dict[str, object] = {
                "temperature": 0.1,
                "responseMimeType": "application/json",
                "responseSchema": GEMINI_BATCH_RESPONSE_SCHEMA,
            }
            if model_name.startswith("gemini-3"):
                generation_config["thinkingConfig"] = {"thinkingLevel": "LOW"}
            elif model_name.startswith("gemini-2.5"):
                generation_config["thinkingConfig"] = {"thinkingBudget": 0}

            model_payload = {
                **payload,
                "generationConfig": generation_config,
            }
            url = (
                "https://generativelanguage.googleapis.com/v1beta/models/"
                f"{model_name}:generateContent"
            )
            try:
                data = await post_vision_json(
                    provider=self.name,
                    url=url,
                    headers=headers,
                    payload=model_payload,
                    timeout=self.timeout,
                    transport=self.transport,
                )
            except RetryableVisionError as exc:
                last_retryable = exc
                continue

            try:
                text = data["candidates"][0]["content"]["parts"][0]["text"]
            except (KeyError, IndexError, TypeError) as exc:
                raise NonRetryableVisionError(
                    self.name, 422, "Gemini response missing candidate text."
                ) from exc

            if not isinstance(text, str):
                raise NonRetryableVisionError(
                    self.name, 422, "Gemini candidate text is not a string."
                )
            return validate_vision_batch_text(self.name, text, ctx.timezone)

        assert last_retryable is not None
        raise last_retryable

    async def extract(self, ctx: VisionContext, api_key: str) -> VisionExtractionPayload:
        items = await self.extract_many(ctx, api_key)
        return items[0]
