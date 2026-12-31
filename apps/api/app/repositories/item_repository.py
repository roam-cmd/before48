import uuid
from datetime import UTC, date, datetime
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import delete as sa_delete
from sqlalchemy import update as sa_update
from sqlmodel import Session, select

from app.models.completion import TaskCompletion
from app.models.item import CapturedItem, ItemType, RepeatFrequency


def is_in_same_completion_cycle(
    freq: RepeatFrequency,
    interval: int,
    completed_on: date,
    today: date,
) -> bool:
    """Return True if a recurring task completed on `completed_on` is still in that cycle."""
    if today <= completed_on:
        return True
    safe_interval = max(1, interval)
    if freq == RepeatFrequency.DAILY:
        return (today - completed_on).days < safe_interval
    if freq == RepeatFrequency.WEEKLY:
        if safe_interval == 1:
            return today.isocalendar()[:2] == completed_on.isocalendar()[:2]
        return (today - completed_on).days < 7 * safe_interval
    if freq == RepeatFrequency.MONTHLY:
        month_diff = (today.year - completed_on.year) * 12 + (today.month - completed_on.month)
        return month_diff < safe_interval
    if freq == RepeatFrequency.YEARLY:
        return (today.year - completed_on.year) < safe_interval
    return True


class ItemRepository:
    """Data-access layer for CapturedItem rows scoped to a device_id."""

    def __init__(self, session: Session) -> None:
        self.session = session

    def create(self, item: CapturedItem) -> CapturedItem:
        self.session.add(item)
        self.session.commit()
        self.session.refresh(item)
        return item

    def create_many(self, items: list[CapturedItem]) -> list[CapturedItem]:
        for item in items:
            self.session.add(item)
        self.session.commit()
        for item in items:
            self.session.refresh(item)
        return items

    def sync_recurring_task_resets(
        self,
        device_id: str,
        items: list[CapturedItem],
        now_utc: datetime | None = None,
    ) -> list[CapturedItem]:
        """Reset `is_completed` on recurring tasks once a new cycle starts, keeping history."""
        candidates = [
            item
            for item in items
            if item.item_type == ItemType.TASK
            and item.is_completed
            and item.repeat_frequency != RepeatFrequency.NONE
        ]
        if not candidates:
            return items

        candidate_ids = [item.id for item in candidates]
        comp_rows = self.session.exec(
            select(TaskCompletion).where(
                TaskCompletion.device_id == device_id,
                TaskCompletion.item_id.in_(candidate_ids),  # type: ignore[union-attr]
            )
        ).all()

        latest_by_item: dict[uuid.UUID, date] = {}
        for row in comp_rows:
            try:
                parsed = date.fromisoformat(row.completed_date)
            except ValueError:
                continue
            prev = latest_by_item.get(row.item_id)
            if prev is None or parsed > prev:
                latest_by_item[row.item_id] = parsed

        current_utc = now_utc or datetime.now(UTC)
        changed_items: list[CapturedItem] = []
        for item in candidates:
            try:
                tz = ZoneInfo(item.timezone or "UTC")
            except ZoneInfoNotFoundError:
                tz = ZoneInfo("UTC")
            today = current_utc.astimezone(tz).date()
            completed_on = latest_by_item.get(item.id)
            if completed_on is None:
                updated = item.updated_at
                if updated.tzinfo is None:
                    updated = updated.replace(tzinfo=UTC)
                completed_on = updated.astimezone(tz).date()

            if not is_in_same_completion_cycle(
                item.repeat_frequency, item.repeat_interval, completed_on, today
            ):
                item.is_completed = False
                item.updated_at = current_utc
                self.session.add(item)
                changed_items.append(item)

        if changed_items:
            self.session.commit()
            for item in changed_items:
                self.session.refresh(item)
        return items

    def list_by_device(
        self,
        device_id: str,
        item_type: ItemType | None = None,
        include_canceled: bool = True,
    ) -> list[CapturedItem]:
        stmt = select(CapturedItem).where(CapturedItem.device_id == device_id)
        if item_type is not None:
            stmt = stmt.where(CapturedItem.item_type == item_type)
        if not include_canceled:
            stmt = stmt.where(CapturedItem.is_canceled.is_(False))  # type: ignore[union-attr]
        stmt = stmt.order_by(CapturedItem.created_at.desc())  # type: ignore[union-attr]
        return list(self.session.exec(stmt).all())

    def get_by_id_and_device(
        self, item_id: uuid.UUID, device_id: str
    ) -> CapturedItem | None:
        stmt = select(CapturedItem).where(
            CapturedItem.id == item_id,
            CapturedItem.device_id == device_id,
        )
        return self.session.exec(stmt).first()

    def save(self, item: CapturedItem) -> CapturedItem:
        item.updated_at = datetime.now(UTC)
        self.session.add(item)
        self.session.commit()
        self.session.refresh(item)
        return item

    def record_completion(
        self, device_id: str, item_id: uuid.UUID, completed_date: str
    ) -> None:
        existing = self.session.exec(
            select(TaskCompletion).where(
                TaskCompletion.device_id == device_id,
                TaskCompletion.item_id == item_id,
                TaskCompletion.completed_date == completed_date,
            )
        ).first()
        if existing is None:
            self.session.add(
                TaskCompletion(
                    device_id=device_id,
                    item_id=item_id,
                    completed_date=completed_date,
                )
            )
            self.session.commit()

    def remove_completion(
        self, device_id: str, item_id: uuid.UUID, completed_date: str
    ) -> None:
        existing = self.session.exec(
            select(TaskCompletion).where(
                TaskCompletion.device_id == device_id,
                TaskCompletion.item_id == item_id,
                TaskCompletion.completed_date == completed_date,
            )
        ).first()
        if existing is not None:
            self.session.delete(existing)
            self.session.commit()

    def delete(self, item: CapturedItem) -> None:
        if item.item_type == ItemType.EVENT:
            self.session.exec(
                sa_update(CapturedItem)
                .where(
                    CapturedItem.device_id == item.device_id,
                    CapturedItem.linked_event_id == item.id,
                )
                .values(linked_event_id=None)
            )
        elif item.item_type == ItemType.TASK:
            self.session.exec(
                sa_update(CapturedItem)
                .where(
                    CapturedItem.device_id == item.device_id,
                    CapturedItem.linked_task_id == item.id,
                )
                .values(linked_task_id=None)
            )
        self.session.exec(
            sa_delete(TaskCompletion).where(
                TaskCompletion.device_id == item.device_id,
                TaskCompletion.item_id == item.id,
            )
        )
        self.session.delete(item)
        self.session.commit()

    def delete_many_by_ids(self, device_id: str, item_ids: list[uuid.UUID]) -> int:
        rows = list(
            self.session.exec(
                select(CapturedItem.id, CapturedItem.item_type).where(
                    CapturedItem.device_id == device_id,
                    CapturedItem.id.in_(item_ids),  # type: ignore[union-attr]
                )
            ).all()
        )
        if not rows:
            return 0
        deleted_ids = [row_id for row_id, _ in rows]
        event_ids = [row_id for row_id, rtype in rows if rtype == ItemType.EVENT]
        if event_ids:
            self.session.exec(
                sa_update(CapturedItem)
                .where(
                    CapturedItem.device_id == device_id,
                    CapturedItem.linked_event_id.in_(event_ids),  # type: ignore[union-attr]
                )
                .values(linked_event_id=None)
            )
        task_ids = [row_id for row_id, rtype in rows if rtype == ItemType.TASK]
        if task_ids:
            self.session.exec(
                sa_update(CapturedItem)
                .where(
                    CapturedItem.device_id == device_id,
                    CapturedItem.linked_task_id.in_(task_ids),  # type: ignore[union-attr]
                )
                .values(linked_task_id=None)
            )
        self.session.exec(
            sa_delete(TaskCompletion).where(
                TaskCompletion.device_id == device_id,
                TaskCompletion.item_id.in_(deleted_ids),  # type: ignore[union-attr]
            )
        )
        self.session.exec(
            sa_delete(CapturedItem).where(
                CapturedItem.device_id == device_id,
                CapturedItem.id.in_(deleted_ids),  # type: ignore[union-attr]
            )
        )
        self.session.commit()
        return len(rows)
