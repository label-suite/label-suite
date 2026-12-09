"""Integration tests for the caller's notification preferences (spec ``notification-preferences``).

A missing row means both channels are on, and reading never writes a row. Saving
replaces the whole set: the body lists every configurable event exactly once, in any
order. Nothing depends on whether a mail service is configured (spec 01-04 Q35, S90).
"""

from typing import Any

import httpx
import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.account.models import AccountNotificationPreference
from tests.factories.accounts import PLAIN
from tests.support.browser import Browser
from tests.support.profile import assert_error, signed_in, turn_off

pytestmark = pytest.mark.integration

PREFERENCES = "/api/v1/notification-preferences"
ORDER = (
    "annotation_completed",
    "review_completed",
    "trial_completed",
    "formal_annotation_completed",
    "annotation_list_assigned",
    "review_list_assigned",
)


def _events(**off: tuple[bool, bool]) -> list[dict[str, Any]]:
    """Six rows in registry order, all on unless ``off`` gives ``(in_app, email)``."""
    return [
        {
            "eventKey": key,
            "inAppEnabled": off.get(key, (True, True))[0],
            "emailEnabled": off.get(key, (True, True))[1],
        }
        for key in ORDER
    ]


async def _read(browser: Browser) -> list[dict[str, Any]]:
    response = await browser.request("GET", PREFERENCES)
    assert response.status_code == 200, response.text
    data: dict[str, Any] = response.json()["data"]
    assert set(data) == {"events"}
    events: list[dict[str, Any]] = data["events"]
    return events


async def _save(browser: Browser, events: object, *, csrf: bool = True) -> httpx.Response:
    return await browser.request("PUT", PREFERENCES, json={"events": events}, csrf=csrf)


async def _rows(db: AsyncSession) -> int:
    result = await db.execute(select(func.count()).select_from(AccountNotificationPreference))
    return int(result.scalar_one())


async def test_01_04_s49_never_saved_reads_six_rows_all_on_and_writes_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-04-S49] Never saved: six rows, both channels on; reading writes no row."""
    browser, _ = await signed_in(client, account_db)

    response = await browser.request("GET", PREFERENCES)

    assert response.status_code == 200
    assert response.json()["data"] == {"events": _events()}
    for key in ("userId", "id", "user_id", "taskId", "datasetId"):
        assert f'"{key}"' not in response.text
    assert await _rows(account_db) == 0


async def test_01_04_s51_saving_returns_the_stored_set(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-04-S51] Turning one switch off is stored and answered back in registry order."""
    browser, _ = await signed_in(client, account_db)
    wanted = _events(review_completed=(True, False))

    response = await _save(browser, wanted)

    assert response.status_code == 200
    assert response.json()["data"] == {"events": wanted}
    assert await _read(browser) == wanted
    assert await _rows(account_db) == 6


async def test_01_04_s52_another_device_and_a_new_sign_in_read_the_same_set(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-04-S52] Another device, and the same device after signing in again, read it."""
    device_a, _ = await signed_in(client, account_db)
    wanted = _events(formal_annotation_completed=(False, True))
    assert (await _save(device_a, wanted)).status_code == 200
    device_b = Browser(client)
    assert (await device_b.sign_in()).status_code == 201

    assert await _read(device_b) == wanted
    assert (await device_a.sign_out()).status_code == 204
    assert (await device_a.sign_in("user@example.com", PLAIN)).status_code == 201
    assert await _read(device_a) == wanted


async def test_01_04_s90_saving_works_without_a_mail_service(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-04-S90] With no mail service configured, an email switch is still saved."""
    browser, _ = await signed_in(client, account_db)
    wanted = _events(trial_completed=(True, False))

    assert (await _save(browser, wanted)).status_code == 200

    assert await _read(browser) == wanted


async def test_one_accounts_preferences_never_reach_another(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    owner, _ = await signed_in(client, account_db)
    other, _ = await signed_in(client, account_db, email="other@example.com")
    all_off = {key: (False, False) for key in ORDER}
    assert (await _save(owner, _events(**all_off))).status_code == 200

    assert await _read(other) == _events()


async def test_the_full_set_in_reverse_order_is_saved_in_registry_order(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    browser, _ = await signed_in(client, account_db)
    wanted = _events(annotation_completed=(False, True))

    response = await _save(browser, list(reversed(wanted)))

    assert response.status_code == 200
    assert response.json()["data"]["events"] == wanted


async def test_saving_twice_replaces_the_whole_set(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    browser, _ = await signed_in(client, account_db)
    assert (await _save(browser, _events(review_completed=(False, False)))).status_code == 200

    assert (await _save(browser, _events())).status_code == 200

    assert await _read(browser) == _events()
    assert await _rows(account_db) == 6


def _invalid_bodies() -> list[tuple[str, list[dict[str, Any]], str | None]]:
    six = _events()
    duplicated = [*six[:5], dict(six[0])]
    extra = [*six, {"eventKey": "export_completed", "inAppEnabled": True, "emailEnabled": True}]
    as_text = [dict(six[0], inAppEnabled="true"), *six[1:]]
    return [
        ("five rows", six[:5], "events"),
        ("a duplicated key", duplicated, "events"),
        ("an unknown key", extra, None),
        ("a string instead of a boolean", as_text, None),
    ]


@pytest.mark.parametrize(("label", "events", "field"), _invalid_bodies())
async def test_a_wrong_set_of_rows_is_refused_and_nothing_changes(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    label: str,
    events: list[dict[str, Any]],
    field: str | None,
) -> None:
    browser, _ = await signed_in(client, account_db)
    stored = _events(review_list_assigned=(False, True))
    assert (await _save(browser, stored)).status_code == 200

    response = await _save(browser, events)

    payload = assert_error(response, 422, "VALIDATION_FAILED")
    if field is not None:
        assert {(e["field"], e["code"]) for e in payload["errors"]} == {
            (field, "notification_events")
        }, label
    assert await _read(browser) == stored


async def test_reading_without_a_session_is_refused(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    assert_error(await client.get(PREFERENCES), 401, "AUTH_REQUIRED")


async def test_saving_without_the_csrf_header_is_refused(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    browser, _ = await signed_in(client, account_db)

    response = await _save(browser, _events(trial_completed=(False, False)), csrf=False)

    assert_error(response, 403, "CSRF_FAILED")
    assert await _rows(account_db) == 0


async def test_the_view_cell_off_refuses_reading(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    browser, _ = await signed_in(client, account_db)
    await turn_off(matrix_db, "user", "account.profile.view")

    assert_error(await browser.request("GET", PREFERENCES), 403, "PERMISSION_DENIED")


async def test_01_04_s185_the_edit_cell_off_still_saves_the_preferences(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """[01-04-S185] Only the edit cell is off: the save is 200 and is stored (API half)."""
    browser, _ = await signed_in(client, account_db)
    await turn_off(matrix_db, "user", "account.profile.edit")
    wanted = _events(trial_completed=(False, False))

    response = await _save(browser, wanted)

    assert response.status_code == 200
    assert response.json()["data"]["events"] == wanted
    assert await _read(browser) == wanted
    assert await _rows(account_db) > 0


async def test_01_04_s195_the_view_cell_off_refuses_the_save_and_stores_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """[01-04-S195] The view cell is off: the save is 403 and nothing is stored (API half)."""
    browser, _ = await signed_in(client, account_db)
    await turn_off(matrix_db, "user", "account.profile.view")

    response = await _save(browser, _events(trial_completed=(False, False)))

    assert_error(response, 403, "PERMISSION_DENIED")
    assert await _rows(account_db) == 0
