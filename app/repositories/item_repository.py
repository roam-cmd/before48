import uuid
from datetime import UTC, datetime

from sqlmodel import Session, select

from app.models.item import CapturedItem, ItemType


class ItemRepository:
    """Data-access layer for CapturedItem rows scoped to a device_id."""

    def __init__(self, session: Session) -> None:
        self.session = session

    def create(self, item: CapturedItem) -> CapturedItem:
        self.session.add(item)
        self.session.commit()
        self.session.refresh(item)
        return item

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

    def delete(self, item: CapturedItem) -> None:
        self.session.delete(item)
        self.session.commit()
