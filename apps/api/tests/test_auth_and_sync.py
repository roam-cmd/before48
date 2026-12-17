import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from fastapi import FastAPI
from pydantic import SecretStr

from app.core.config import Settings
from app.core.database import normalize_database_url
from app.services import email_service

STRONG_PASSWORD = "StrongPassword1!"


def test_normalize_database_url_for_neon_and_render() -> None:
    assert (
        normalize_database_url("postgres://u:p@ep-1.neon.tech/neondb?sslmode=require")
        == "postgresql+psycopg://u:p@ep-1.neon.tech/neondb?sslmode=require"
    )
    assert (
        normalize_database_url("postgresql://u:p@ep-1.neon.tech/neondb?sslmode=require")
        == "postgresql+psycopg://u:p@ep-1.neon.tech/neondb?sslmode=require"
    )
    assert (
        normalize_database_url("postgresql+psycopg://u:p@localhost:5432/db")
        == "postgresql+psycopg://u:p@localhost:5432/db"
    )
    assert normalize_database_url("sqlite:///./test.db") == "sqlite:///./test.db"


async def test_register_rejects_weak_passwords(test_app: FastAPI) -> None:
    weak_passwords = [
        "Short1!",  # < 8 chars
        "alllowercase1!",  # no uppercase
        "ALLUPPERCASE1!",  # no lowercase
        "NoNumbersHere!",  # no digit
        "NoSpecialChar1",  # no special char
    ]
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=test_app), base_url="http://test"
    ) as client:
        for bad_pw in weak_passwords:
            resp = await client.post(
                "/api/v1/auth/register",
                json={"email": "weak@example.com", "password": bad_pw},
            )
            assert resp.status_code == 422


async def test_register_login_and_me(test_app: FastAPI) -> None:
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=test_app), base_url="http://test"
    ) as client:
        reg = await client.post(
            "/api/v1/auth/register",
            json={"email": "Alice@Example.com", "password": STRONG_PASSWORD},
        )
        assert reg.status_code == 201
        body = reg.json()
        assert body["user"]["email"] == "alice@example.com"
        token = body["access_token"]
        assert token.count(".") == 2

        dup = await client.post(
            "/api/v1/auth/register",
            json={"email": "alice@example.com", "password": STRONG_PASSWORD},
        )
        assert dup.status_code == 409

        bad_login = await client.post(
            "/api/v1/auth/login",
            json={"email": "alice@example.com", "password": "WrongPassword1!"},
        )
        assert bad_login.status_code == 401

        good_login = await client.post(
            "/api/v1/auth/login",
            json={"email": "alice@example.com", "password": STRONG_PASSWORD},
        )
        assert good_login.status_code == 200
        assert good_login.json()["user"]["email"] == "alice@example.com"

        me = await client.get(
            "/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"}
        )
        assert me.status_code == 200
        assert me.json()["email"] == "alice@example.com"


async def test_two_device_bidirectional_cloud_sync(test_app: FastAPI) -> None:
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=test_app), base_url="http://test"
    ) as client:
        reg = await client.post(
            "/api/v1/auth/register",
            json={"email": "syncuser@example.com", "password": STRONG_PASSWORD},
        )
        assert reg.status_code == 201
        headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

        item_id = str(uuid.uuid4())
        t0 = datetime.now(UTC) - timedelta(minutes=10)
        t1 = datetime.now(UTC) - timedelta(minutes=5)

        # Device A pushes a new task + completion
        sync_a = await client.post(
            "/api/v1/sync",
            headers=headers,
            json={
                "items": [
                    {
                        "id": item_id,
                        "item_type": "task",
                        "title": "Morning Run",
                        "timezone": "Asia/Singapore",
                        "is_all_day": True,
                        "event_start": t0.isoformat(),
                        "repeat_frequency": "daily",
                        "repeat_interval": 1,
                        "is_completed": True,
                        "created_at": t0.isoformat(),
                        "updated_at": t0.isoformat(),
                    }
                ],
                "deleted_item_ids": [],
                "completions": [
                    {
                        "item_id": item_id,
                        "completed_date": "2026-12-04",
                        "completed_at": t0.isoformat(),
                    }
                ],
            },
        )
        assert sync_a.status_code == 200
        assert len(sync_a.json()["items"]) == 1
        assert len(sync_a.json()["completions"]) == 1

        # Device B (fresh) pulls and updates title with newer updated_at
        sync_b_pull = await client.post(
            "/api/v1/sync",
            headers=headers,
            json={"items": [], "deleted_item_ids": [], "completions": []},
        )
        assert sync_b_pull.status_code == 200
        assert sync_b_pull.json()["items"][0]["title"] == "Morning Run"

        sync_b_edit = await client.post(
            "/api/v1/sync",
            headers=headers,
            json={
                "items": [
                    {
                        "id": item_id,
                        "item_type": "task",
                        "title": "Morning 5K Run",
                        "timezone": "Asia/Singapore",
                        "is_all_day": True,
                        "event_start": t0.isoformat(),
                        "repeat_frequency": "daily",
                        "repeat_interval": 1,
                        "is_completed": True,
                        "created_at": t0.isoformat(),
                        "updated_at": t1.isoformat(),
                    }
                ],
                "deleted_item_ids": [],
                "completions": [],
            },
        )
        assert sync_b_edit.status_code == 200
        assert sync_b_edit.json()["items"][0]["title"] == "Morning 5K Run"

        # Device B deletes item -> Device A receives tombstone
        sync_b_del = await client.post(
            "/api/v1/sync",
            headers=headers,
            json={"items": [], "deleted_item_ids": [item_id], "completions": []},
        )
        assert sync_b_del.status_code == 200
        assert sync_b_del.json()["items"] == []
        assert item_id in sync_b_del.json()["deleted_item_ids"]


async def test_email_verification_with_brevo_otp(
    test_app: FastAPI, test_settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    sent_codes: list[tuple[str, str]] = []
    monkeypatch.setattr(test_settings, "brevo_api_key", SecretStr("test-brevo-key"))
    monkeypatch.setattr(test_settings, "brevo_sender_email", "noreply@before48.test")

    def fake_send(recipient_email: str, code: str, _settings: object) -> None:
        sent_codes.append((recipient_email, code))

    monkeypatch.setattr(email_service, "send_verification_email", fake_send)
    monkeypatch.setattr("app.routers.auth.send_verification_email", fake_send)

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=test_app), base_url="http://test"
    ) as client:
        reg = await client.post(
            "/api/v1/auth/register",
            json={"email": "VerifyUser@Example.com", "password": STRONG_PASSWORD},
        )
        assert reg.status_code == 201
        reg_body = reg.json()
        assert reg_body["verification_required"] is True
        assert reg_body["access_token"] is None
        assert len(sent_codes) == 1
        recipient, otp_code = sent_codes[0]
        assert recipient == "verifyuser@example.com"
        assert len(otp_code) == 6 and otp_code.isdigit()

        # Login before verifying returns 403 EMAIL_NOT_VERIFIED
        unverified_login = await client.post(
            "/api/v1/auth/login",
            json={"email": "verifyuser@example.com", "password": STRONG_PASSWORD},
        )
        assert unverified_login.status_code == 403
        assert "EMAIL_NOT_VERIFIED" in unverified_login.json()["detail"]

        # Resend within 60s hits cooldown
        cooldown = await client.post(
            "/api/v1/auth/resend-verification",
            json={"email": "verifyuser@example.com"},
        )
        assert cooldown.status_code == 429

        # Wrong 6-digit code fails
        wrong_code = "000000" if otp_code != "000000" else "111111"
        bad_verify = await client.post(
            "/api/v1/auth/verify-email",
            json={"email": "verifyuser@example.com", "code": wrong_code},
        )
        assert bad_verify.status_code == 400

        # Valid 6-digit code verifies and returns JWT
        ok_verify = await client.post(
            "/api/v1/auth/verify-email",
            json={"email": "verifyuser@example.com", "code": otp_code},
        )
        assert ok_verify.status_code == 200
        verify_body = ok_verify.json()
        assert verify_body["user"]["email_verified"] is True
        assert verify_body["access_token"].count(".") == 2

        # Duplicate register after verification returns 409
        dup_after = await client.post(
            "/api/v1/auth/register",
            json={"email": "verifyuser@example.com", "password": STRONG_PASSWORD},
        )
        assert dup_after.status_code == 409
