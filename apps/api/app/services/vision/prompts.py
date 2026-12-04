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
            "enum": ["event", "kill_switch", "task"],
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
        "repeat_frequency": {
            "type": "string",
            "enum": ["none", "daily", "weekly", "monthly", "yearly"],
        },
        "repeat_interval": {
            "type": "integer",
            "minimum": 1,
        },
        "repeat_until": {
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
        "repeat_frequency",
        "repeat_interval",
        "repeat_until",
    ],
}

BATCH_EXTRACTION_JSON_SCHEMA: dict[str, Any] = {
    "type": "object",
    "additionalProperties": False,
    "properties": {
        "items": {
            "type": "array",
            "minItems": 1,
            "maxItems": 30,
            "items": EXTRACTION_JSON_SCHEMA,
        }
    },
    "required": ["items"],
}

GEMINI_RESPONSE_SCHEMA: dict[str, Any] = {
    "type": "OBJECT",
    "properties": {
        "item_type": {"type": "STRING", "enum": ["event", "kill_switch", "task"]},
        "title": {"type": "STRING"},
        "is_all_day": {"type": "BOOLEAN"},
        "event_start": {"type": "STRING", "nullable": True},
        "event_end": {"type": "STRING", "nullable": True},
        "venue": {"type": "STRING", "nullable": True},
        "notes": {"type": "STRING", "nullable": True},
        "charge_date": {"type": "STRING", "nullable": True},
        "cancel_url": {"type": "STRING", "nullable": True},
        "repeat_frequency": {
            "type": "STRING",
            "enum": ["none", "daily", "weekly", "monthly", "yearly"],
        },
        "repeat_interval": {"type": "INTEGER"},
        "repeat_until": {"type": "STRING", "nullable": True},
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
        "repeat_frequency",
        "repeat_interval",
        "repeat_until",
    ],
}

GEMINI_BATCH_RESPONSE_SCHEMA: dict[str, Any] = {
    "type": "OBJECT",
    "properties": {
        "items": {
            "type": "ARRAY",
            "items": GEMINI_RESPONSE_SCHEMA,
        }
    },
    "required": ["items"],
}

SYSTEM_PROMPT = (
    "You are DropDate, a screenshot extraction engine. Extract EVERY distinct item visible in the "
    "screenshot and return ONLY valid JSON matching {\"items\": [...]}:\n"
    "- If the image shows a single event, trial, or task, return a 1-element 'items' array.\n"
    "- If the image shows MULTIPLE items (e.g., a checklist/to-do list with checkboxes, a class "
    "timetable, a multi-event flyer, or multiple renewals), return EACH distinct item as its own "
    "separate object in 'items'. NEVER merge multiple checklist items or multiple events into one "
    "item's notes.\n"
    "Classify each item into one of three types:\n"
    "1) 'event': concerts, meetups, flights, bookings, appointments, classes, deadlines, "
    "or calendar invites.\n"
    "   - Set title, is_all_day, event_start (ISO-8601 with timezone offset), optional event_end, "
    "optional venue, optional notes. Set charge_date and cancel_url to null.\n"
    "2) 'kill_switch': free trials, subscriptions, or upcoming auto-renewals.\n"
    "   - Set title to the service/subscription name, charge_date (ISO-8601 with timezone offset) "
    "for when the trial ends or next charge occurs, is_all_day=true if only a date (no clock time) "
    "is shown, and cancel_url to the official account/subscription cancellation URL if shown or "
    "well-known (otherwise null). Set event_start, event_end, and venue to null.\n"
    "3) 'task': action items, checklists, checkbox lists, homework, habits, chores, or to-dos.\n"
    "   - Set title to the concise task description, event_start (ISO-8601 with timezone offset) "
    "to due date/time (if no date is shown, use today in the caller's timezone), optional "
    "event_end if a time range is shown, is_all_day=true if no specific clock time is shown, "
    "and optional notes. Set venue, charge_date, and cancel_url to null.\n"
    "4) Recurrence: if an item indicates a recurring schedule, habit, or billing cycle (e.g. "
    "'1 concept/day', 'each day', 'daily', 'every 2 weeks', 'billed monthly', 'annual renewal'), "
    "set repeat_frequency ('daily'|'weekly'|'monthly'|'yearly'), repeat_interval (e.g. 2 for "
    "every 2 weeks), and optional repeat_until (ISO-8601). Otherwise set repeat_frequency='none', "
    "repeat_interval=1, repeat_until=null.\n"
    "Always resolve relative dates like 'this Friday', 'tomorrow', or '7-day free trial' using the "
    "caller's current local date, time, and IANA timezone."
)


def build_user_prompt(ctx: VisionContext) -> str:
    """Build the contextualized extraction prompt with device clock and timezone."""
    mode_hint = (
        "The user selected TASK mode: extract each task as item_type='task' with its title, "
        "due date in event_start, optional event_end, notes, and any repeat schedule."
        if ctx.capture_mode == "task"
        else "The user selected EVENT / BILL mode: prefer 'event' or 'kill_switch', EXCEPT if "
        "the image is unmistakably a checkbox/to-do checklist (like a notes app checklist), in "
        "which case extract each checklist row as its own 'task' item."
    )
    return (
        f"Device current local datetime: {ctx.local_datetime_iso}\n"
        f"Device IANA timezone: {ctx.timezone.key}\n"
        f"{mode_hint}\n"
        "Return valid JSON of the form {\"items\": [...]} containing every distinct item shown."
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
