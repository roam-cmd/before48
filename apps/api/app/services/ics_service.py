import re
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from app.models.item import CapturedItem, ItemType, RepeatFrequency


def _escape_ics_text(value: str) -> str:
    """Escape text per RFC 5545 Section 3.3.11."""
    normalized = value.replace("\r\n", "\n").replace("\r", "\n")
    return (
        normalized.replace("\\", "\\\\")
        .replace(";", "\\;")
        .replace(",", "\\,")
        .replace("\n", "\\n")
    )


def _fold_ics_line(line: str) -> str:
    """Fold a single content line to <= 75 UTF-8 octets using CRLF + single space."""
    encoded = line.encode("utf-8")
    if len(encoded) <= 75:
        return line

    chunks: list[str] = []
    current = bytearray()
    limit = 75
    for char in line:
        char_bytes = char.encode("utf-8")
        if len(current) + len(char_bytes) > limit:
            chunks.append(current.decode("utf-8"))
            current = bytearray(char_bytes)
            limit = 74  # Continuation lines include a leading space octet.
        else:
            current.extend(char_bytes)
    if current:
        chunks.append(current.decode("utf-8"))
    return "\r\n ".join(chunks)


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def _format_utc(dt: datetime) -> str:
    return _ensure_utc(dt).strftime("%Y%m%dT%H%M%SZ")


def _safe_filename(title: str, item_id: str) -> str:
    slug = re.sub(r"[^A-Za-z0-9_-]+", "-", title).strip("-").lower()
    if not slug:
        slug = f"event-{item_id[:8]}"
    return f"{slug[:64]}.ics"


def generate_ics(item: CapturedItem) -> tuple[str, str]:
    """Generate an RFC 5545 VCALENDAR payload and safe .ics filename for an Event item."""
    if item.item_type != ItemType.EVENT:
        raise ValueError("ICS export is only supported for event items.")
    if item.event_start is None:
        raise ValueError("Event item is missing event_start.")

    lines: list[str] = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//DropDate//Event Export//EN",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        "BEGIN:VEVENT",
        f"UID:{item.id}@dropdate.app",
        f"DTSTAMP:{_format_utc(datetime.now(UTC))}",
        f"SUMMARY:{_escape_ics_text(item.title)}",
    ]

    if item.is_all_day:
        tz = ZoneInfo(item.timezone or "UTC")
        start_aware = (
            item.event_start
            if item.event_start.tzinfo
            else item.event_start.replace(tzinfo=UTC)
        )
        start_date = start_aware.astimezone(tz).date()
        if item.event_end is not None:
            end_aware = (
                item.event_end
                if item.event_end.tzinfo
                else item.event_end.replace(tzinfo=UTC)
            )
            end_date_candidate = end_aware.astimezone(tz).date()
            end_date = (
                end_date_candidate + timedelta(days=1)
                if end_date_candidate > start_date
                else start_date + timedelta(days=1)
            )
        else:
            end_date = start_date + timedelta(days=1)

        lines.append(f"DTSTART;VALUE=DATE:{start_date.strftime('%Y%m%d')}")
        lines.append(f"DTEND;VALUE=DATE:{end_date.strftime('%Y%m%d')}")
    else:
        start_utc = _ensure_utc(item.event_start)
        end_utc = (
            _ensure_utc(item.event_end)
            if item.event_end is not None
            else start_utc + timedelta(hours=1)
        )
        lines.append(f"DTSTART:{start_utc.strftime('%Y%m%dT%H%M%SZ')}")
        lines.append(f"DTEND:{end_utc.strftime('%Y%m%dT%H%M%SZ')}")

    if item.repeat_frequency != RepeatFrequency.NONE:
        rrule_parts = [f"FREQ={item.repeat_frequency.value.upper()}"]
        if item.repeat_interval > 1:
            rrule_parts.append(f"INTERVAL={item.repeat_interval}")
        if item.repeat_until is not None:
            rrule_parts.append(f"UNTIL={_format_utc(item.repeat_until)}")
        lines.append(f"RRULE:{';'.join(rrule_parts)}")

    if item.venue:
        lines.append(f"LOCATION:{_escape_ics_text(item.venue)}")
    if item.notes:
        lines.append(f"DESCRIPTION:{_escape_ics_text(item.notes)}")

    lines.extend(["END:VEVENT", "END:VCALENDAR"])

    folded = [_fold_ics_line(line) for line in lines]
    content = "\r\n".join(folded) + "\r\n"
    return content, _safe_filename(item.title, str(item.id))
