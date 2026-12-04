import uuid
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends
from sqlmodel import Session, select

from app.core.auth import get_current_user
from app.core.database import get_session
from app.models.completion import TaskCompletion
from app.models.item import CapturedItem
from app.models.user import User
from app.schemas.item import ItemResponse
from app.schemas.sync import SyncCompletionPayload, SyncRequest, SyncResponse

router = APIRouter(prefix="/api/v1/sync", tags=["sync"])


def _as_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


@router.post("", response_model=SyncResponse)
def sync_account_data(
    payload: SyncRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    session: Annotated[Session, Depends(get_session)],
) -> SyncResponse:
    """Merge local device items, tombstones, and completions with the user's cloud state."""
    now = datetime.now(UTC)
    user_id = current_user.id
    device_tag = f"user:{user_id}"

    existing_rows = list(
        session.exec(select(CapturedItem).where(CapturedItem.user_id == user_id)).all()
    )
    by_id: dict[uuid.UUID, CapturedItem] = {row.id: row for row in existing_rows}

    # 1. Apply incoming tombstones (deletions)
    deleted_set = set(payload.deleted_item_ids)
    for del_id in deleted_set:
        existing = by_id.get(del_id)
        if existing is not None and existing.deleted_at is None:
            existing.deleted_at = now
            existing.updated_at = now
            session.add(existing)
        comp_rows = session.exec(
            select(TaskCompletion).where(
                TaskCompletion.user_id == user_id,
                TaskCompletion.item_id == del_id,
            )
        ).all()
        for comp in comp_rows:
            session.delete(comp)

    # 2. Upsert incoming items using updated_at last-write-wins
    for incoming in payload.items:
        if incoming.id in deleted_set:
            continue
        inc_updated = _as_utc(incoming.updated_at) or now
        inc_created = _as_utc(incoming.created_at) or now
        existing = by_id.get(incoming.id)
        if existing is None:
            new_row = CapturedItem(
                id=incoming.id,
                user_id=user_id,
                device_id=device_tag,
                item_type=incoming.item_type,
                title=incoming.title.strip(),
                timezone=incoming.timezone,
                provider_used=incoming.provider_used,
                is_all_day=incoming.is_all_day,
                event_start=_as_utc(incoming.event_start),
                event_end=_as_utc(incoming.event_end),
                venue=incoming.venue,
                notes=incoming.notes,
                charge_date=_as_utc(incoming.charge_date),
                cancel_url=incoming.cancel_url,
                alert_lead_hours=incoming.alert_lead_hours,
                is_canceled=incoming.is_canceled,
                is_completed=incoming.is_completed,
                linked_event_id=incoming.linked_event_id,
                linked_task_id=incoming.linked_task_id,
                deadline_at=_as_utc(incoming.deadline_at),
                time_limit_minutes=incoming.time_limit_minutes,
                repeat_frequency=incoming.repeat_frequency,
                repeat_interval=incoming.repeat_interval,
                repeat_until=_as_utc(incoming.repeat_until),
                created_at=inc_created,
                updated_at=inc_updated,
                deleted_at=None,
            )
            session.add(new_row)
            by_id[new_row.id] = new_row
        else:
            existing_updated = _as_utc(existing.updated_at) or datetime.min.replace(tzinfo=UTC)
            if existing.deleted_at is not None:
                existing_deleted = _as_utc(existing.deleted_at) or existing_updated
                if inc_updated <= existing_deleted:
                    continue
                existing.deleted_at = None
            if inc_updated >= existing_updated:
                existing.item_type = incoming.item_type
                existing.title = incoming.title.strip()
                existing.timezone = incoming.timezone
                existing.provider_used = incoming.provider_used
                existing.is_all_day = incoming.is_all_day
                existing.event_start = _as_utc(incoming.event_start)
                existing.event_end = _as_utc(incoming.event_end)
                existing.venue = incoming.venue
                existing.notes = incoming.notes
                existing.charge_date = _as_utc(incoming.charge_date)
                existing.cancel_url = incoming.cancel_url
                existing.alert_lead_hours = incoming.alert_lead_hours
                existing.is_canceled = incoming.is_canceled
                existing.is_completed = incoming.is_completed
                existing.linked_event_id = incoming.linked_event_id
                existing.linked_task_id = incoming.linked_task_id
                existing.deadline_at = _as_utc(incoming.deadline_at)
                existing.time_limit_minutes = incoming.time_limit_minutes
                existing.repeat_frequency = incoming.repeat_frequency
                existing.repeat_interval = incoming.repeat_interval
                existing.repeat_until = _as_utc(incoming.repeat_until)
                existing.updated_at = inc_updated
                session.add(existing)

    # 3. Merge task completions (append-only union per (item_id, completed_date))
    existing_comps = list(
        session.exec(select(TaskCompletion).where(TaskCompletion.user_id == user_id)).all()
    )
    comp_keys = {(c.item_id, c.completed_date) for c in existing_comps}
    tombstone_ids = {row.id for row in by_id.values() if row.deleted_at is not None}

    for inc_comp in payload.completions:
        if inc_comp.item_id in tombstone_ids or inc_comp.item_id in deleted_set:
            continue
        key = (inc_comp.item_id, inc_comp.completed_date)
        if key not in comp_keys:
            row = TaskCompletion(
                user_id=user_id,
                device_id=device_tag,
                item_id=inc_comp.item_id,
                completed_date=inc_comp.completed_date,
                completed_at=_as_utc(inc_comp.completed_at) or now,
            )
            session.add(row)
            existing_comps.append(row)
            comp_keys.add(key)

    session.commit()

    # Reload canonical non-deleted items and completions
    all_rows = list(
        session.exec(select(CapturedItem).where(CapturedItem.user_id == user_id)).all()
    )
    active_items = [
        ItemResponse.from_model(r) for r in all_rows if r.deleted_at is None
    ]
    deleted_ids = [r.id for r in all_rows if r.deleted_at is not None]
    final_comps = [
        SyncCompletionPayload(
            item_id=c.item_id,
            completed_date=c.completed_date,
            completed_at=_as_utc(c.completed_at) or now,
        )
        for c in existing_comps
        if c.item_id not in set(deleted_ids)
    ]

    return SyncResponse(
        server_time=now,
        items=active_items,
        deleted_item_ids=deleted_ids,
        completions=final_comps,
    )
