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
from fastapi.responses import FileResponse
from sqlmodel import Session

from app.core.config import Settings, get_settings
from app.core.database import get_session
from app.core.rate_limit import limiter
from app.core.security import VisionKeys, get_device_id, get_vision_keys
from app.models.item import CapturedItem, ItemType
from app.repositories.item_repository import ItemRepository
from app.schemas.item import ItemListResponse, ItemResponse, ItemUpdateRequest
from app.schemas.vision import ensure_aware_datetime, normalize_cancel_url
from app.services.ics_service import generate_ics
from app.services.storage_service import LocalImageStorageService
from app.services.vision import (
    FallbackVisionService,
    VisionContext,
    build_default_vision_service,
)

router = APIRouter(prefix="/api/v1/items", tags=["items"])


def get_storage_service(
    settings: Annotated[Settings, Depends(get_settings)],
) -> LocalImageStorageService:
    return LocalImageStorageService(
        uploads_dir=settings.uploads_dir,
        max_upload_bytes=settings.max_upload_bytes,
    )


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
    storage: Annotated[LocalImageStorageService, Depends(get_storage_service)],
    vision_service: Annotated[FallbackVisionService, Depends(get_vision_service)],
    repo: Annotated[ItemRepository, Depends(get_item_repository)],
    timezone: Annotated[str, Form()] = "UTC",
    local_datetime: Annotated[str | None, Form()] = None,
) -> ItemResponse:
    """Classify and extract an uploaded screenshot, persisting proof + item atomically."""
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
    mime_type = storage.validate_upload(data)

    ctx = VisionContext(
        image_bytes=data,
        mime_type=mime_type,
        local_datetime_iso=resolved_local_iso,
        timezone=client_tz,
    )
    extracted, provider_used = await vision_service.extract(ctx, vision_keys)

    relative_path = storage.save_image(device_id, data, mime_type)
    item = CapturedItem(
        device_id=device_id,
        item_type=extracted.item_type,
        title=extracted.title,
        image_path=relative_path,
        image_mime_type=mime_type,
        timezone=client_tz.key,
        provider_used=provider_used,
        is_all_day=extracted.is_all_day,
        event_start=extracted.event_start,
        event_end=extracted.event_end,
        venue=extracted.venue,
        notes=extracted.notes,
        charge_date=extracted.charge_date,
        cancel_url=extracted.cancel_url,
    )
    try:
        created = repo.create(item)
    except Exception:
        storage.delete_image(relative_path)
        raise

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
    if "is_canceled" in fields_set and payload.is_canceled is not None:
        item.is_canceled = payload.is_canceled

    # Carry date across when reclassifying between Event and Kill Switch.
    if previous_type == ItemType.EVENT and item.item_type == ItemType.KILL_SWITCH:
        if item.charge_date is None and "charge_date" not in fields_set:
            item.charge_date = item.event_start
    elif previous_type == ItemType.KILL_SWITCH and item.item_type == ItemType.EVENT:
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
    elif item.item_type == ItemType.KILL_SWITCH and item.charge_date is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="charge_date is required for kill_switch items.",
        )

    saved = repo.save(item)
    return ItemResponse.from_model(saved)


@router.delete("/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_item(
    item_id: uuid.UUID,
    device_id: Annotated[str, Depends(get_device_id)],
    repo: Annotated[ItemRepository, Depends(get_item_repository)],
    storage: Annotated[LocalImageStorageService, Depends(get_storage_service)],
) -> Response:
    """Delete an item and its retained screenshot proof file."""
    item = _get_owned_item_or_404(repo, item_id, device_id)
    image_path = item.image_path
    repo.delete(item)
    storage.delete_image(image_path)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{item_id}/image")
def get_item_image(
    item_id: uuid.UUID,
    device_id: Annotated[str, Depends(get_device_id)],
    repo: Annotated[ItemRepository, Depends(get_item_repository)],
    storage: Annotated[LocalImageStorageService, Depends(get_storage_service)],
) -> FileResponse:
    """Serve the retained screenshot proof image for an owned item."""
    item = _get_owned_item_or_404(repo, item_id, device_id)
    file_path = storage.resolve_path(item.image_path)
    if not file_path.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Proof image file not found.",
        )
    return FileResponse(path=file_path, media_type=item.image_mime_type)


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
