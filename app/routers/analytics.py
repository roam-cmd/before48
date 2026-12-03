from datetime import UTC, date, datetime, timedelta
from typing import Annotated
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlmodel import Session, select

from app.core.database import get_session
from app.core.security import get_device_id
from app.models.completion import TaskCompletion
from app.models.item import CapturedItem, ItemType
from app.schemas.analytics import AnalyticsResponse, HeatmapDay, WeeklyBar

router = APIRouter(prefix="/api/v1/analytics", tags=["analytics"])

_WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]


def _count_to_level(count: int) -> int:
    if count <= 0:
        return 0
    if count == 1:
        return 1
    if count == 2:
        return 2
    if count <= 4:
        return 3
    return 4


def _compute_streak(counts_by_date: dict[str, int], today: date) -> int:
    streak = 0
    cursor = today
    if counts_by_date.get(cursor.isoformat(), 0) == 0:
        cursor = today - timedelta(days=1)
    while counts_by_date.get(cursor.isoformat(), 0) > 0:
        streak += 1
        cursor = cursor - timedelta(days=1)
    return streak


@router.get("", response_model=AnalyticsResponse)
def get_analytics(
    device_id: Annotated[str, Depends(get_device_id)],
    session: Annotated[Session, Depends(get_session)],
    timezone: Annotated[str, Query()] = "UTC",
) -> AnalyticsResponse:
    """Compute streaks, 12-week activity heatmap, and 7-day completion bars for the device."""
    try:
        tz = ZoneInfo(timezone)
    except ZoneInfoNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid IANA timezone: {timezone}",
        ) from exc

    now_utc = datetime.now(UTC)
    today_local = now_utc.astimezone(tz).date()

    items = list(
        session.exec(select(CapturedItem).where(CapturedItem.device_id == device_id)).all()
    )
    completions = list(
        session.exec(select(TaskCompletion).where(TaskCompletion.device_id == device_id)).all()
    )

    counts_by_date: dict[str, int] = {}
    for entry in completions:
        counts_by_date[entry.completed_date] = counts_by_date.get(entry.completed_date, 0) + 1

    # Also count events that occurred on dates within the window so overall activity feels alive.
    upcoming_events = 0
    active_kill_switches = 0
    for item in items:
        if item.item_type == ItemType.EVENT and item.event_start is not None:
            start = (
                item.event_start
                if item.event_start.tzinfo
                else item.event_start.replace(tzinfo=UTC)
            )
            if start >= now_utc:
                upcoming_events += 1
            else:
                ev_day = start.astimezone(tz).date().isoformat()
                counts_by_date[ev_day] = counts_by_date.get(ev_day, 0) + 1
        elif item.item_type == ItemType.KILL_SWITCH and not item.is_canceled:
            active_kill_switches += 1

    # Build Monday-aligned 12-week (84-day) heatmap ending on the Sunday of the current week
    days_to_sunday = 6 - today_local.weekday()
    grid_end = today_local + timedelta(days=days_to_sunday)
    grid_start = grid_end - timedelta(days=83)

    heatmap: list[HeatmapDay] = []
    for offset in range(84):
        day = grid_start + timedelta(days=offset)
        iso = day.isoformat()
        cnt = counts_by_date.get(iso, 0)
        heatmap.append(HeatmapDay(date=iso, count=cnt, level=_count_to_level(cnt)))

    # Rolling 7-day completion bars ending today
    weekly_bars: list[WeeklyBar] = []
    for offset in range(6, -1, -1):
        day = today_local - timedelta(days=offset)
        iso = day.isoformat()
        weekly_bars.append(
            WeeklyBar(
                label=_WEEKDAY_LABELS[day.weekday()],
                date=iso,
                completed=counts_by_date.get(iso, 0),
            )
        )

    done_today = sum(1 for c in completions if c.completed_date == today_local.isoformat())
    streak = _compute_streak(counts_by_date, today_local)

    return AnalyticsResponse(
        done_today=done_today,
        total_tasks_completed=len(completions),
        current_streak_days=streak,
        upcoming_events_count=upcoming_events,
        active_kill_switches_count=active_kill_switches,
        heatmap=heatmap,
        weekly_bars=weekly_bars,
    )
