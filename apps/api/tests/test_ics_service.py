import uuid
from datetime import UTC, datetime

import pytest

from app.models.item import CapturedItem, ItemType, RepeatFrequency
from app.services.ics_service import generate_ics


def test_generate_ics_timed_event_with_escaping_and_folding() -> None:
    item = CapturedItem(
        id=uuid.UUID("11111111-2222-3333-4444-555555555555"),
        device_id="device-12345678",
        item_type=ItemType.EVENT,
        title="Indie Concert, Night; Live\\Acoustic",
        timezone="America/New_York",
        is_all_day=False,
        event_start=datetime(2026, 12, 15, 20, 0, tzinfo=UTC),
        event_end=datetime(2026, 12, 15, 22, 30, tzinfo=UTC),
        venue="Blue Note, 131 W 3rd St; NYC",
        notes="Line 1 with a very long description that should fold cleanly across multiple "
        "RFC 5545 lines without exceeding 75 octets.\nLine 2: bring ID, ticket.",
    )

    content, filename = generate_ics(item)

    assert filename.endswith(".ics")
    assert "\r\n" in content
    assert "BEGIN:VCALENDAR\r\n" in content
    assert "END:VCALENDAR\r\n" in content
    assert "UID:11111111-2222-3333-4444-555555555555@dropdate.app\r\n" in content
    assert "DTSTART:20261215T200000Z\r\n" in content
    assert "DTEND:20261215T223000Z\r\n" in content
    assert r"SUMMARY:Indie Concert\, Night\; Live\\Acoustic" in content
    assert r"LOCATION:Blue Note\, 131 W 3rd St\; NYC" in content
    unfolded = content.replace("\r\n ", "")
    assert r"\nLine 2: bring ID\, ticket." in unfolded

    for raw_line in content.split("\r\n"):
        if raw_line:
            assert len(raw_line.encode("utf-8")) <= 75


def test_generate_ics_defaults_end_to_one_hour_when_omitted() -> None:
    item = CapturedItem(
        id=uuid.uuid4(),
        device_id="device-12345678",
        item_type=ItemType.EVENT,
        title="Quick Sync",
        timezone="UTC",
        is_all_day=False,
        event_start=datetime(2026, 12, 20, 14, 0, tzinfo=UTC),
        event_end=None,
    )

    content, _ = generate_ics(item)

    assert "DTSTART:20261220T140000Z\r\n" in content
    assert "DTEND:20261220T150000Z\r\n" in content


def test_generate_ics_all_day_uses_value_date_and_exclusive_end() -> None:
    item = CapturedItem(
        id=uuid.uuid4(),
        device_id="device-12345678",
        item_type=ItemType.EVENT,
        title="Hackathon Day",
        timezone="Asia/Singapore",
        is_all_day=True,
        event_start=datetime(2026, 12, 24, 16, 0, tzinfo=UTC),  # 2026-12-25 00:00+08:00
        event_end=None,
    )

    content, _ = generate_ics(item)

    assert "DTSTART;VALUE=DATE:20261225\r\n" in content
    assert "DTEND;VALUE=DATE:20261226\r\n" in content


def test_generate_ics_rejects_kill_switch() -> None:
    item = CapturedItem(
        id=uuid.uuid4(),
        device_id="device-12345678",
        item_type=ItemType.KILL_SWITCH,
        title="Spotify Premium",
        timezone="UTC",
        charge_date=datetime(2026, 12, 28, 9, 0, tzinfo=UTC),
    )

    with pytest.raises(ValueError, match="event"):
        generate_ics(item)


def test_generate_ics_includes_rrule_for_recurring_event() -> None:
    item = CapturedItem(
        id=uuid.uuid4(),
        device_id="device-12345678",
        item_type=ItemType.EVENT,
        title="Biweekly Retro",
        timezone="UTC",
        is_all_day=False,
        event_start=datetime(2026, 12, 10, 15, 0, tzinfo=UTC),
        repeat_frequency=RepeatFrequency.WEEKLY,
        repeat_interval=2,
        repeat_until=datetime(2027, 3, 1, 0, 0, tzinfo=UTC),
    )

    content, _ = generate_ics(item)
    assert "RRULE:FREQ=WEEKLY;INTERVAL=2;UNTIL=20270301T000000Z\r\n" in content
