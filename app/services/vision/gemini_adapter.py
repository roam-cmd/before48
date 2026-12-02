import base64

import httpx

from app.schemas.vision import VisionExtractionPayload
from app.services.vision._http import post_vision_json, validate_vision_text
from app.services.vision.base import NonRetryableVisionError, VisionContext
from app.services.vision.prompts import (
    GEMINI_RESPONSE_SCHEMA,
    SYSTEM_PROMPT,
    build_user_prompt,
)


class GeminiAdapter:
    """Google Gemini Vision adapter using x-goog-api-key header (never URL query params)."""

    name = "gemini"

    def __init__(
        self,
        model: str = "gemini-2.5-flash",
        timeout: float = 25.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.model = model
        self.timeout = timeout
        self.transport = transport

    async def extract(self, ctx: VisionContext, api_key: str) -> VisionExtractionPayload:
        url = (
            "https://generativelanguage.googleapis.com/v1beta/models/"
            f"{self.model}:generateContent"
        )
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
                "responseSchema": GEMINI_RESPONSE_SCHEMA,
            },
        }

        data = await post_vision_json(
            provider=self.name,
            url=url,
            headers=headers,
            payload=payload,
            timeout=self.timeout,
            transport=self.transport,
        )

        try:
            text = data["candidates"][0]["content"]["parts"][0]["text"]
        except (KeyError, IndexError, TypeError) as exc:
            raise NonRetryableVisionError(
                self.name, 422, "Gemini response missing candidate text."
            ) from exc

        if not isinstance(text, str):
            raise NonRetryableVisionError(self.name, 422, "Gemini candidate text is not a string.")
        return validate_vision_text(self.name, text, ctx.timezone)
