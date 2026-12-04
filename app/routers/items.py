import uuid
from datetime import datetime
from typing import Annotated
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    Request,
    Response,
    UploadFile,
    status,
)
from sqlmodel import Session

from app.core.config import Settings, get_settings
from app.core.database import get_session
from app.core.rate_limit import limiter
from app.core.security import VisionKeys, get_device_id, get_vision_keys
from app.models.item import CapturedItem, ItemType, RepeatFrequency
from app.repositories.item_repository import ItemRepository
from app.schemas.item import (
    ExtractPreviewResponse,
    ItemBatchCreateRequest,
    ItemBulkDeleteRequest,
    ItemBulkDeleteResponse,
    ItemCreateRequest,
    ItemListResponse,
    ItemResponse,
    ItemUpdateRequest,
)
from app.schemas.vision import ensure_aware_datetime, normalize_cancel_url
from app.services.ics_service import generate_ics
from app.services.storage_service import ImageValidationService
from app.services.vision import (
    FallbackVisionService,
    VisionContext,
    build_default_vision_service,
)

router = APIRouter(prefix="/api/v1/items", tags=["items"])


def get_image_validator(
    settings: Annotated[Settings, Depends(get_settings)],
) -> ImageValidationService:
    return ImageValidationService(max_upload_bytes=settings.max_upload_bytes)


def get_vision_service(
    settings: Annotated[Settings, Depends(get_settings)],
) -> FallbackVisionService:
    return build_default_vision_service(settings)


def get_item_repository(
    session: Annotated[Session, Depends(get_session)],
) -> ItemRepository:
    return ItemRepository(session)


def _get_owned_item_or_404(
    repo: ItemRepository, item_id: uuid.UUID, device_id: str
) -> CapturedItem:
    item = repo.get_by_id_and_device(item_id, device_id)
    if item is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Item not found.")
    return item


@router.post("/extract", response_model=ItemResponse, status_code=status.HTTP_201_CREATED)
@limiter.limit(get_settings().rate_limit_extract)
async def extract_screenshot(
    request: Request,
    file: Annotated[UploadFile, File(...)],
    device_id: Annotated[str, Depends(get_device_id)],
    vision_keys: Annotated[VisionKeys, Depends(get_vision_keys)],
    settings: Annotated[Settings, Depends(get_settings)],
    validator: Annotated[ImageValidationService, Depends(get_image_validator)],
    vision_service: Annotated[FallbackVisionService, Depends(get_vision_service)],
    repo: Annotated[ItemRepository, Depends(get_item_repository)],
    timezone: Annotated[str, Form()] = "UTC",
    local_datetime: Annotated[str | None, Form()] = None,
    capture_mode: Annotated[str, Form()] = "event_or_kill_switch",
) -> ItemResponse:
    """Classify and extract an uploaded screenshot in-memory; proof is retained on-device."""
    if capture_mode not in {"event_or_kill_switch", "task"}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid capture_mode: expected 'event_or_kill_switch' or 'task'.",
        )
    try:
        client_tz = ZoneInfo(timezone)
    except ZoneInfoNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid IANA timezone: {timezone}",
        ) from exc

    if local_datetime is not None and local_datetime.strip():
        try:
            parsed_dt = datetime.fromisoformat(local_datetime.strip())
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid local_datetime: expected ISO-8601 format.",
            ) from exc
        if parsed_dt.tzinfo is None:
            parsed_dt = parsed_dt.replace(tzinfo=client_tz)
        resolved_local_iso = parsed_dt.isoformat()
    else:
        resolved_local_iso = datetime.now(client_tz).isoformat()

    data = await file.read(settings.max_upload_bytes + 1)
    mime_type = validator.validate_upload(data)

    ctx = VisionContext(
        image_bytes=data,
        mime_type=mime_type,
        local_datetime_iso=resolved_local_iso,
        timezone=client_tz,
        capture_mode="task" if capture_mode == "task" else "event_or_kill_switch",
    )
    extracted, provider_used = await vision_service.extract(ctx, vision_keys)

    item = CapturedItem(
        device_id=device_id,
        item_type=extracted.item_type,
        title=extracted.title,
        timezone=client_tz.key,
        provider_used=provider_used,
        is_all_day=extracted.is_all_day,
        event_start=extracted.event_start,
        event_end=extracted.event_end,
        venue=extracted.venue,
        notes=extracted.notes,
        charge_date=extracted.charge_date,
        cancel_url=extracted.cancel_url,
        repeat_frequency=extracted.repeat_frequency,
        repeat_interval=extracted.repeat_interval,
        repeat_until=extracted.repeat_until,
    )
    created = repo.create(item)
    return ItemResponse.from_model(created)


@router.post("/extract-preview", response_model=ExtractPreviewResponse)
@limiter.limit(get_settings().rate_limit_extract)
async def extract_screenshot_preview(
    request: Request,
    file: Annotated[UploadFile, File(...)],
    device_id: Annotated[str, Depends(get_device_id)],
    vision_keys: Annotated[VisionKeys, Depends(get_vision_keys)],
    settings: Annotated[Settings, Depends(get_settings)],
    validator: Annotated[ImageValidationService, Depends(get_image_validator)],
    vision_service: Annotated[FallbackVisionService, Depends(get_vision_service)],
    timezone: Annotated[str, Form()] = "UTC",
    local_datetime: Annotated[str | None, Form()] = None,
    capture_mode: Annotated[str, Form()] = "event_or_kill_switch",
) -> ExtractPreviewResponse:
    """Extract 1 or more items from a screenshot for user review before saving."""
    if capture_mode not in {"event_or_kill_switch", "task"}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid capture_mode: expected 'event_or_kill_switch' or 'task'.",
        )
    try:
        client_tz = ZoneInfo(timezone)
    except ZoneInfoNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid IANA timezone: {timezone}",
        ) from exc

    if local_datetime is not None and local_datetime.strip():
        try:
            parsed_dt = datetime.fromisoformat(local_datetime.strip())
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid local_datetime: expected ISO-8601 format.",
            ) from exc
        if parsed_dt.tzinfo is None:
            parsed_dt = parsed_dt.replace(tzinfo=client_tz)
        resolved_local_iso = parsed_dt.isoformat()
    else:
        resolved_local_iso = datetime.now(client_tz).isoformat()

    data = await file.read(settings.max_upload_bytes + 1)
    mime_type = validator.validate_upload(data)

    ctx = VisionContext(
        image_bytes=data,
        mime_type=mime_type,
        local_datetime_iso=resolved_local_iso,
        timezone=client_tz,
        capture_mode="task" if capture_mode == "task" else "event_or_kill_switch",
    )
    extracted_items, provider_used = await vision_service.extract_many(ctx, vision_keys)
    return ExtractPreviewResponse(
        items=extracted_items,
        provider_used=provider_used,
        timezone=client_tz.key,
    )


def _build_captured_item_from_create(
    payload: ItemCreateRequest,
    device_id: str,
    repo: ItemRepository,
) -> CapturedItem:
    try:
        active_tz = ZoneInfo(payload.timezone)
    except ZoneInfoNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid IANA timezone: {payload.timezone}",
        ) from exc

    cleaned_title = payload.title.strip()
    if not cleaned_title:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="title must not be blank.",
        )

    try:
        cancel_url = normalize_cancel_url(payload.cancel_url)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc

    event_start = ensure_aware_datetime(payload.event_start, active_tz)
    event_end = ensure_aware_datetime(payload.event_end, active_tz)
    charge_date = ensure_aware_datetime(payload.charge_date, active_tz)

    if payload.item_type == ItemType.EVENT:
        if event_start is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="event_start is required for event items.",
            )
        if event_end is not None and event_end < event_start:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="event_end must not precede event_start.",
            )
    elif payload.item_type == ItemType.TASK:
        if event_start is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="event_start (due date) is required for task items.",
            )
        if event_end is not None and event_end < event_start:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="event_end must not precede event_start.",
            )
    elif payload.item_type == ItemType.KILL_SWITCH and charge_date is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="charge_date is required for kill_switch items.",
        )

    repeat_freq = payload.repeat_frequency
    repeat_interval = 1 if repeat_freq == RepeatFrequency.NONE else payload.repeat_interval
    repeat_until = (
        None
        if repeat_freq == RepeatFrequency.NONE
        else ensure_aware_datetime(payload.repeat_until, active_tz)
    )

    linked_event_id: uuid.UUID | None = None
    linked_task_id: uuid.UUID | None = None
    if payload.item_type == ItemType.TASK and payload.linked_event_id is not None:
        parent = repo.get_by_id_and_device(payload.linked_event_id, device_id)
        if parent is None or parent.item_type != ItemType.EVENT:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="linked_event_id must reference an existing event.",
            )
        linked_event_id = parent.id
    elif payload.item_type == ItemType.TASK and payload.linked_task_id is not None:
        parent_task = repo.get_by_id_and_device(payload.linked_task_id, device_id)
        if parent_task is None or parent_task.item_type != ItemType.TASK:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="linked_task_id must reference an existing task.",
            )
        linked_task_id = parent_task.id

    deadline_at = (
        ensure_aware_datetime(payload.deadline_at, active_tz)
        if payload.item_type == ItemType.TASK
        else None
    )
    time_limit_minutes = (
        payload.time_limit_minutes if payload.item_type == ItemType.TASK else None
    )

    return CapturedItem(
        device_id=device_id,
        item_type=payload.item_type,
        title=cleaned_title,
        timezone=active_tz.key,
        provider_used=None,
        is_all_day=payload.is_all_day,
        event_start=event_start,
        event_end=event_end,
        venue=payload.venue.strip() if payload.venue and payload.venue.strip() else None,
        notes=payload.notes.strip() if payload.notes and payload.notes.strip() else None,
        charge_date=charge_date,
        cancel_url=cancel_url,
        alert_lead_hours=payload.alert_lead_hours,
        is_canceled=payload.is_canceled,
        is_completed=payload.is_completed,
        linked_event_id=linked_event_id,
        linked_task_id=linked_task_id,
        deadline_at=deadline_at,
        time_limit_minutes=time_limit_minutes,
        repeat_frequency=repeat_freq,
        repeat_interval=repeat_interval,
        repeat_until=repeat_until,
    )


@router.post("/batch", response_model=ItemListResponse, status_code=status.HTTP_201_CREATED)
def create_items_batch(
    payload: ItemBatchCreateRequest,
    device_id: Annotated[str, Depends(get_device_id)],
    repo: Annotated[ItemRepository, Depends(get_item_repository)],
) -> ItemListResponse:
    """Create multiple reviewed items in a single transaction."""
    models = [_build_captured_item_from_create(entry, device_id, repo) for entry in payload.items]
    created = repo.create_many(models)
    responses = [ItemResponse.from_model(row) for row in created]
    return ItemListResponse(items=responses, total=len(responses))


@router.post("/bulk-delete", response_model=ItemBulkDeleteResponse)
def bulk_delete_items(
    payload: ItemBulkDeleteRequest,
    device_id: Annotated[str, Depends(get_device_id)],
    repo: Annotated[ItemRepository, Depends(get_item_repository)],
) -> ItemBulkDeleteResponse:
    """Delete multiple items belonging to the requesting device in one transaction."""
    deleted_count = repo.delete_many_by_ids(device_id, payload.item_ids)
    return ItemBulkDeleteResponse(deleted_count=deleted_count)


@router.post("", response_model=ItemResponse, status_code=status.HTTP_201_CREATED)
def create_item_manual(
    payload: ItemCreateRequest,
    device_id: Annotated[str, Depends(get_device_id)],
    repo: Annotated[ItemRepository, Depends(get_item_repository)],
) -> ItemResponse:
    """Create an Event, Task, or Kill Switch manually without uploading a screenshot."""
    item = _build_captured_item_from_create(payload, device_id, repo)
    created = repo.create(item)
    return ItemResponse.from_model(created)


@router.get("", response_model=ItemListResponse)
def list_items(
    device_id: Annotated[str, Depends(get_device_id)],
    repo: Annotated[ItemRepository, Depends(get_item_repository)],
    item_type: Annotated[ItemType | None, Query()] = None,
    include_canceled: Annotated[bool, Query()] = True,
) -> ItemListResponse:
    """List captured items belonging to the requesting device."""
    rows = repo.list_by_device(
        device_id=device_id,
        item_type=item_type,
        include_canceled=include_canceled,
    )
    rows = repo.sync_recurring_task_resets(device_id=device_id, items=rows)
    responses = [ItemResponse.from_model(row) for row in rows]
    return ItemListResponse(items=responses, total=len(responses))


@router.get("/{item_id}", response_model=ItemResponse)
def get_item(
    item_id: uuid.UUID,
    device_id: Annotated[str, Depends(get_device_id)],
    repo: Annotated[ItemRepository, Depends(get_item_repository)],
) -> ItemResponse:
    """Fetch a single captured item scoped to the requesting device."""
    item = _get_owned_item_or_404(repo, item_id, device_id)
    repo.sync_recurring_task_resets(device_id=device_id, items=[item])
    return ItemResponse.from_model(item)


@router.patch("/{item_id}", response_model=ItemResponse)
def update_item(
    item_id: uuid.UUID,
    payload: ItemUpdateRequest,
    device_id: Annotated[str, Depends(get_device_id)],
    repo: Annotated[ItemRepository, Depends(get_item_repository)],
) -> ItemResponse:
    """Inline-edit item fields or reclassify between Event and Kill Switch."""
    item = _get_owned_item_or_404(repo, item_id, device_id)
    previous_type = item.item_type
    previous_completed = item.is_completed
    fields_set = payload.model_fields_set

    if "timezone" in fields_set and payload.timezone is not None:
        try:
            ZoneInfo(payload.timezone)
        except ZoneInfoNotFoundError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid IANA timezone: {payload.timezone}",
            ) from exc
        item.timezone = payload.timezone

    active_tz = ZoneInfo(item.timezone or "UTC")

    if "item_type" in fields_set and payload.item_type is not None:
        item.item_type = payload.item_type
    if "title" in fields_set and payload.title is not None:
        cleaned_title = payload.title.strip()
        if not cleaned_title:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="title must not be blank.",
            )
        item.title = cleaned_title
    if "is_all_day" in fields_set and payload.is_all_day is not None:
        item.is_all_day = payload.is_all_day
    if "event_start" in fields_set:
        item.event_start = ensure_aware_datetime(payload.event_start, active_tz)
    if "event_end" in fields_set:
        item.event_end = ensure_aware_datetime(payload.event_end, active_tz)
    if "venue" in fields_set:
        item.venue = payload.venue.strip() if payload.venue and payload.venue.strip() else None
    if "notes" in fields_set:
        item.notes = payload.notes.strip() if payload.notes and payload.notes.strip() else None
    if "charge_date" in fields_set:
        item.charge_date = ensure_aware_datetime(payload.charge_date, active_tz)
    if "cancel_url" in fields_set:
        try:
            item.cancel_url = normalize_cancel_url(payload.cancel_url)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=str(exc),
            ) from exc
    if "alert_lead_hours" in fields_set and payload.alert_lead_hours is not None:
        item.alert_lead_hours = payload.alert_lead_hours
    if "is_canceled" in fields_set and payload.is_canceled is not None:
        item.is_canceled = payload.is_canceled
    if "is_completed" in fields_set and payload.is_completed is not None:
        item.is_completed = payload.is_completed
    if "linked_event_id" in fields_set:
        if payload.linked_event_id is None:
            item.linked_event_id = None
        else:
            parent = repo.get_by_id_and_device(payload.linked_event_id, device_id)
            if parent is None or parent.item_type != ItemType.EVENT:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail="linked_event_id must reference an existing event.",
                )
            item.linked_event_id = parent.id
            item.linked_task_id = None
    if "linked_task_id" in fields_set:
        if payload.linked_task_id is None:
            item.linked_task_id = None
        else:
            if payload.linked_task_id == item.id:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail="A task cannot be linked to itself.",
                )
            parent_task = repo.get_by_id_and_device(payload.linked_task_id, device_id)
            if parent_task is None or parent_task.item_type != ItemType.TASK:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail="linked_task_id must reference an existing task.",
                )
            item.linked_task_id = parent_task.id
            item.linked_event_id = None
    if "deadline_at" in fields_set:
        item.deadline_at = ensure_aware_datetime(payload.deadline_at, active_tz)
    if "time_limit_minutes" in fields_set:
        item.time_limit_minutes = payload.time_limit_minutes
    if item.item_type != ItemType.TASK:
        item.linked_event_id = None
        item.linked_task_id = None
        item.deadline_at = None
        item.time_limit_minutes = None
    if "repeat_frequency" in fields_set and payload.repeat_frequency is not None:
        item.repeat_frequency = payload.repeat_frequency
    if "repeat_interval" in fields_set and payload.repeat_interval is not None:
        item.repeat_interval = payload.repeat_interval
    if "repeat_until" in fields_set:
        item.repeat_until = ensure_aware_datetime(payload.repeat_until, active_tz)

    if item.repeat_frequency == RepeatFrequency.NONE:
        item.repeat_interval = 1
        item.repeat_until = None

    # Carry date across when reclassifying between Event/Task and Kill Switch.
    if (
        previous_type in {ItemType.EVENT, ItemType.TASK}
        and item.item_type == ItemType.KILL_SWITCH
    ):
        if item.charge_date is None and "charge_date" not in fields_set:
            item.charge_date = item.event_start
    elif previous_type == ItemType.KILL_SWITCH and item.item_type in {
        ItemType.EVENT,
        ItemType.TASK,
    }:
        if item.event_start is None and "event_start" not in fields_set:
            item.event_start = item.charge_date

    if item.item_type == ItemType.EVENT:
        if item.event_start is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="event_start is required for event items.",
            )
        if item.event_end is not None and item.event_end < item.event_start:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="event_end must not precede event_start.",
            )
    elif item.item_type == ItemType.TASK:
        if item.event_start is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="event_start (due date) is required for task items.",
            )
        if item.event_end is not None and item.event_end < item.event_start:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="event_end must not precede event_start.",
            )
    elif item.item_type == ItemType.KILL_SWITCH and item.charge_date is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="charge_date is required for kill_switch items.",
        )

    saved = repo.save(item)
    if saved.item_type == ItemType.TASK and saved.is_completed != previous_completed:
        today_str = datetime.now(active_tz).date().isoformat()
        if saved.is_completed:
            repo.record_completion(device_id, saved.id, today_str)
        else:
            repo.remove_completion(device_id, saved.id, today_str)
    return ItemResponse.from_model(saved)


@router.delete("/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_item(
    item_id: uuid.UUID,
    device_id: Annotated[str, Depends(get_device_id)],
    repo: Annotated[ItemRepository, Depends(get_item_repository)],
) -> Response:
    """Delete an item scoped to the requesting device."""
    item = _get_owned_item_or_404(repo, item_id, device_id)
    repo.delete(item)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{item_id}/ics")
def export_item_ics(
    item_id: uuid.UUID,
    device_id: Annotated[str, Depends(get_device_id)],
    repo: Annotated[ItemRepository, Depends(get_item_repository)],
) -> Response:
    """Export an Event item as an RFC 5545 .ics calendar file."""
    item = _get_owned_item_or_404(repo, item_id, device_id)
    try:
        ics_content, filename = generate_ics(item)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    return Response(
        content=ics_content,
        media_type="text/calendar; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
