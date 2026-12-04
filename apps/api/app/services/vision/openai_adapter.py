import base64

import httpx

from app.schemas.vision import VisionExtractionPayload
from app.services.vision._http import post_vision_json, validate_vision_batch_text
from app.services.vision.base import NonRetryableVisionError, VisionContext
from app.services.vision.prompts import (
    BATCH_EXTRACTION_JSON_SCHEMA,
    SYSTEM_PROMPT,
    build_user_prompt,
)


class OpenAIAdapter:
    """OpenAI Chat Completions Vision adapter with strict JSON schema output."""

    name = "openai"

    def __init__(
        self,
        model: str = "gpt-4o-mini",
        timeout: float = 25.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.model = model
        self.timeout = timeout
        self.transport = transport

    async def extract_many(
        self, ctx: VisionContext, api_key: str
    ) -> list[VisionExtractionPayload]:
        url = "https://api.openai.com/v1/chat/completions"
        headers = {
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}",
        }
        encoded_image = base64.b64encode(ctx.image_bytes).decode("ascii")
        data_uri = f"data:{ctx.mime_type};base64,{encoded_image}"
        payload = {
            "model": self.model,
            "temperature": 0.1,
            "response_format": {
                "type": "json_schema",
                "json_schema": {
                    "name": "dropdate_batch_extraction",
                    "strict": True,
                    "schema": BATCH_EXTRACTION_JSON_SCHEMA,
                },
            },
            "messages": [
                {"role": "system", "content": SYSTEM_PROMPT},
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": build_user_prompt(ctx)},
                        {"type": "image_url", "image_url": {"url": data_uri}},
                    ],
                },
            ],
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
            text = data["choices"][0]["message"]["content"]
        except (KeyError, IndexError, TypeError) as exc:
            raise NonRetryableVisionError(
                self.name, 422, "OpenAI response missing choice message content."
            ) from exc

        if not isinstance(text, str):
            raise NonRetryableVisionError(self.name, 422, "OpenAI message content is not a string.")
        return validate_vision_batch_text(self.name, text, ctx.timezone)

    async def extract(self, ctx: VisionContext, api_key: str) -> VisionExtractionPayload:
        items = await self.extract_many(ctx, api_key)
        return items[0]
