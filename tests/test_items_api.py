from datetime import datetime
from pathlib import Path

import httpx
from fastapi import FastAPI
from sqlmodel import Session, select

from app.core.config import Settings
from app.core.security import VisionKeys
from app.models.item import CapturedItem, ItemType
from app.routers.items import get_vision_service
from app.schemas.item import ProviderFailureDetail
from app.schemas.vision import VisionExtractionPayload
from app.services.vision import (
    AllVisionProvidersFailedError,
    VisionContext,
)
from tests.conftest import JPEG_BYTES, PNG_BYTES

DEVICE_A = {"X-Device-Id": "device-aaaaaaaa"}
DEVICE_B = {"X-Device-Id": "device-bbbbbbbb"}


class _FakeVisionService:
    def __init__(self, outcome: tuple[VisionExtractionPayload, str] | Exception) -> None:
        self.outcome = outcome

    async def extract(
        self, ctx: VisionContext, request_keys: VisionKeys
    ) -> tuple[VisionExtractionPayload, str]:
        if isinstance(self.outcome, Exception):
            raise self.outcome
        return self.outcome


async def test_missing_device_id_returns_400(test_app: FastAPI) -> None:
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=test_app), base_url="http://test"
    ) as client:
        resp = await client.get("/api/v1/items")
    assert resp.status_code == 400


async def test_invalid_and_oversized_images_rejected(
    test_app: FastAPI, test_settings: Settings
) -> None:
    test_app.dependency_overrides[get_vision_service] = lambda: _FakeVisionService(
        (
            VisionExtractionPayload(
                item_type=ItemType.EVENT,
                title="Ignored",
                event_start=datetime.fromisoformat("2026-12-10T10:00:00+00:00"),
            ),
            "gemini",
        )
    )
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=test_app), base_url="http://test"
    ) as client:
        bad_resp = await client.post(
            "/api/v1/items/extract",
            headers=DEVICE_A,
            files={"file": ("not_image.png", b"plain-text-not-png", "image/png")},
        )
        assert bad_resp.status_code == 400
        assert bad_resp.json()["code"] == "INVALID_IMAGE"

        oversized = b"\x89PNG\r\n\x1a\n" + (b"0" * (test_settings.max_upload_bytes + 5))
        big_resp = await client.post(
            "/api/v1/items/extract",
            headers=DEVICE_A,
            files={"file": ("huge.png", oversized, "image/png")},
        )
        assert big_resp.status_code == 413
        assert big_resp.json()["code"] == "IMAGE_TOO_LARGE"


async def test_atomic_extract_leaves_no_orphan_files_or_rows_on_failure(
    test_app: FastAPI, test_settings: Settings, db_session: Session
) -> None:
    test_app.dependency_overrides[get_vision_service] = lambda: _FakeVisionService(
        AllVisionProvidersFailedError(
            [ProviderFailureDetail(provider="gemini", status_code=429, reason="Quota exhausted")]
        )
    )
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=test_app), base_url="http://test"
    ) as client:
        resp = await client.post(
            "/api/v1/items/extract",
            headers={**DEVICE_A, "X-Gemini-Key": "fake-key"},
            files={"file": ("shot.png", PNG_BYTES, "image/png")},
            data={"timezone": "UTC"},
        )

    assert resp.status_code == 429
    body = resp.json()
    assert body["code"] == "VISION_PROVIDERS_EXHAUSTED"
    assert len(body["provider_errors"]) == 1
    assert list(db_session.exec(select(CapturedItem)).all()) == []
    assert not test_settings.uploads_dir.exists() or list(
        Path(test_settings.uploads_dir).rglob("*")
    ) == []


async def test_full_event_and_kill_switch_lifecycle_and_device_isolation(
    test_app: FastAPI, test_settings: Settings
) -> None:
    # 1. Extract an Event for Device A
    event_payload = VisionExtractionPayload(
        item_type=ItemType.EVENT,
        title="Founders Dinner",
        is_all_day=False,
        event_start=datetime.fromisoformat("2026-12-18T19:00:00+08:00"),
        event_end=datetime.fromisoformat("2026-12-18T21:00:00+08:00"),
        venue="Lau Pa Sat",
        notes="Table 4",
    )
    test_app.dependency_overrides[get_vision_service] = lambda: _FakeVisionService(
        (event_payload, "gemini")
    )

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=test_app), base_url="http://test"
    ) as client:
        create_event = await client.post(
            "/api/v1/items/extract",
            headers={**DEVICE_A, "X-Gemini-Key": "g-key"},
            files={"file": ("event.png", PNG_BYTES, "image/png")},
            data={"timezone": "Asia/Singapore", "local_datetime": "2026-12-02T18:00:00+08:00"},
        )
        assert create_event.status_code == 201
        event_item = create_event.json()
        event_id = event_item["id"]
        assert event_item["item_type"] == "event"
        assert event_item["provider_used"] == "gemini"

        # Proof image is served
        img_resp = await client.get(f"/api/v1/items/{event_id}/image", headers=DEVICE_A)
        assert img_resp.status_code == 200
        assert img_resp.content == PNG_BYTES

        # .ics export works for Event
        ics_resp = await client.get(f"/api/v1/items/{event_id}/ics", headers=DEVICE_A)
        assert ics_resp.status_code == 200
        assert "text/calendar" in ics_resp.headers["content-type"]
        assert "SUMMARY:Founders Dinner" in ics_resp.text

        # Device B cannot access Device A's item, image, or .ics
        assert (await client.get(f"/api/v1/items/{event_id}", headers=DEVICE_B)).status_code == 404
        assert (
            await client.get(f"/api/v1/items/{event_id}/image", headers=DEVICE_B)
        ).status_code == 404
        assert (
            await client.get(f"/api/v1/items/{event_id}/ics", headers=DEVICE_B)
        ).status_code == 404
        assert (
            await client.delete(f"/api/v1/items/{event_id}", headers=DEVICE_B)
        ).status_code == 404

        # Inline PATCH: clear venue with explicit null and switch Event -> Kill Switch
        patch_resp = await client.patch(
            f"/api/v1/items/{event_id}",
            headers=DEVICE_A,
            json={
                "item_type": "kill_switch",
                "venue": None,
                "cancel_url": "example.com/cancel",
                "is_canceled": True,
            },
        )
        assert patch_resp.status_code == 200
        patched = patch_resp.json()
        assert patched["item_type"] == "kill_switch"
        assert patched["venue"] is None
        assert patched["cancel_url"] == "https://example.com/cancel"
        assert patched["is_canceled"] is True
        assert patched["charge_date"] is not None

        # .ics export rejected for kill_switch
        ics_blocked = await client.get(f"/api/v1/items/{event_id}/ics", headers=DEVICE_A)
        assert ics_blocked.status_code == 400

        # List filtering
        list_all = await client.get("/api/v1/items", headers=DEVICE_A)
        assert list_all.json()["total"] == 1
        list_active = await client.get(
            "/api/v1/items?include_canceled=false", headers=DEVICE_A
        )
        assert list_active.json()["total"] == 0

        # Delete removes DB row and proof file on disk
        stored_files_before = [p for p in test_settings.uploads_dir.rglob("*") if p.is_file()]
        assert len(stored_files_before) == 1
        del_resp = await client.delete(f"/api/v1/items/{event_id}", headers=DEVICE_A)
        assert del_resp.status_code == 204
        stored_files_after = [p for p in test_settings.uploads_dir.rglob("*") if p.is_file()]
        assert stored_files_after == []

        # Extract a JPEG Kill Switch directly
        ks_payload = VisionExtractionPayload(
            item_type=ItemType.KILL_SWITCH,
            title="Adobe Creative Cloud",
            is_all_day=True,
            charge_date=datetime.fromisoformat("2026-12-20T09:00:00+08:00"),
            cancel_url="https://account.adobe.com/plans",
        )
        test_app.dependency_overrides[get_vision_service] = lambda: _FakeVisionService(
            (ks_payload, "openai")
        )
        create_ks = await client.post(
            "/api/v1/items/extract",
            headers=DEVICE_A,
            files={"file": ("trial.jpg", JPEG_BYTES, "image/jpeg")},
            data={"timezone": "Asia/Singapore"},
        )
        assert create_ks.status_code == 201
        assert create_ks.json()["provider_used"] == "openai"
