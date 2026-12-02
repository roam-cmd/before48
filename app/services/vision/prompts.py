import json
import re
from typing import Any

from app.services.vision.base import VisionContext

EXTRACTION_JSON_SCHEMA: dict[str, Any] = {
    "type": "object",
    "additionalProperties": False,
    "properties": {
        "item_type": {
            "type": "string",
            "enum": ["event", "kill_switch"],
        },
        "title": {
            "type": "string",
        },
        "is_all_day": {
            "type": "boolean",
        },
        "event_start": {
            "type": ["string", "null"],
        },
        "event_end": {
            "type": ["string", "null"],
        },
        "venue": {
            "type": ["string", "null"],
        },
        "notes": {
            "type": ["string", "null"],
        },
        "charge_date": {
            "type": ["string", "null"],
        },
        "cancel_url": {
            "type": ["string", "null"],
        },
    },
    "required": [
        "item_type",
        "title",
        "is_all_day",
        "event_start",
        "event_end",
        "venue",
        "notes",
        "charge_date",
        "cancel_url",
    ],
}

GEMINI_RESPONSE_SCHEMA: dict[str, Any] = {
    "type": "OBJECT",
    "properties": {
        "item_type": {"type": "STRING", "enum": ["event", "kill_switch"]},
        "title": {"type": "STRING"},
        "is_all_day": {"type": "BOOLEAN"},
        "event_start": {"type": "STRING", "nullable": True},
        "event_end": {"type": "STRING", "nullable": True},
        "venue": {"type": "STRING", "nullable": True},
        "notes": {"type": "STRING", "nullable": True},
        "charge_date": {"type": "STRING", "nullable": True},
        "cancel_url": {"type": "STRING", "nullable": True},
    },
    "required": [
        "item_type",
        "title",
        "is_all_day",
        "event_start",
        "event_end",
        "venue",
        "notes",
        "charge_date",
        "cancel_url",
    ],
}

SYSTEM_PROMPT = (
    "You are DropDate, a screenshot extraction engine. Classify the screenshot into exactly one "
    "of two types and return ONLY valid JSON matching the requested schema:\n"
    "1) 'event': concerts, meetups, flights, bookings, appointments, deadlines, "
    "or calendar invites.\n"
    "   - Set title, is_all_day, event_start (ISO-8601 with timezone offset), optional event_end, "
    "optional venue, optional notes. Set charge_date and cancel_url to null.\n"
    "2) 'kill_switch': free trials, subscriptions, or upcoming auto-renewals.\n"
    "   - Set title to the service/subscription name, charge_date (ISO-8601 with timezone offset) "
    "for when the trial ends or next charge occurs, is_all_day=true if only a date (no clock time) "
    "is shown, and cancel_url to the official account/subscription cancellation URL if shown or "
    "well-known (otherwise null). Set event_start, event_end, and venue to null.\n"
    "Always resolve relative dates like 'this Friday', 'tomorrow', or '7-day free trial' using the "
    "caller's current local date, time, and IANA timezone."
)


def build_user_prompt(ctx: VisionContext) -> str:
    """Build the contextualized extraction prompt with device clock and timezone."""
    return (
        f"Device current local datetime: {ctx.local_datetime_iso}\n"
        f"Device IANA timezone: {ctx.timezone.key}\n"
        "Extract the structured JSON fields from this screenshot."
    )


def strip_markdown_json_fences(raw_text: str) -> str:
    """Strip optional ```json ... ``` wrappers from LLM text responses."""
    cleaned = raw_text.strip()
    fence_match = re.match(r"^```(?:json)?\s*\n?(.*?)\n?```$", cleaned, flags=re.DOTALL)
    if fence_match:
        return fence_match.group(1).strip()
    try:
        json.loads(cleaned)
        return cleaned
    except json.JSONDecodeError:
        start = cleaned.find("{")
        end = cleaned.rfind("}")
        if start != -1 and end != -1 and end > start:
            return cleaned[start : end + 1]
    return cleaned
