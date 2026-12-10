"""Integration tests for a refused save content (api-contract §updateRoleMatrix, api-envelope).

A save whose shape is right but whose cells break one of the five rejection conditions
answers ``400 ADMIN_ROLE_MATRIX_INVALID`` with one ``errors`` item per refused cell in
display order, before the database is touched. A save of the wrong shape answers ``422``.
Every refusal leaves the version, every cell and the audit log as they were.
"""

from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.integration.admin.conftest import (
    INITIAL_ROWS,
    MATRIX_PATH,
    audit_count,
    initial_cells,
    stored_rows,
    stored_version,
    with_cell,
    without_cell,
)
from tests.support.browser import Browser
from tests.support.profile import assert_error
from tests.support.users import USERS_PATH, admin, member

pytestmark = pytest.mark.integration

ENVELOPE_KEYS = {"success", "code", "message", "data", "timestamp", "traceId", "errors"}
INVALID_MESSAGE = {"en": "Some permission settings are invalid.", "zh-TW": "部分權限設定不合法。"}


async def _save(
    browser: Browser, cells: list[dict[str, Any]], *, locale: str = "en"
) -> httpx.Response:
    return await browser.request(
        "PUT",
        MATRIX_PATH,
        csrf=True,
        json={"version": 1, "cells": cells},
        headers={"Accept-Language": locale},
    )


async def _refused(
    db: AsyncSession, response: httpx.Response, status: int = 400
) -> list[tuple[str, str]]:
    """Assert a refusal that wrote nothing; return each error's ``(field, code)``."""
    code = "ADMIN_ROLE_MATRIX_INVALID" if status == 400 else "VALIDATION_FAILED"
    assert (response.status_code, response.json()["code"]) == (status, code), response.text
    assert response.json()["data"] is None
    assert await stored_version(db) == 1
    assert await stored_rows(db) == INITIAL_ROWS
    assert await audit_count(db) == 0
    return [(e["field"], e["code"]) for e in response.json()["errors"]]


async def test_a_key_outside_the_whitelist_is_refused(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    """[06-02-S35] The unknown key is named last, as ``unknown_key``."""
    browser, _ = await admin(role_client, role_db)
    cells = [
        *initial_cells(),
        {"roleKey": "reviewer", "permissionKey": "dataset.delete", "allowed": True},
    ]

    errors = await _refused(role_db, await _save(browser, cells))

    assert errors[-1] == ("cells.reviewer.dataset.delete", "unknown_key")


async def test_a_missing_cell_is_refused(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    # The API half of 06-02-S36; the screen half is its main layer (task 7.2).
    browser, _ = await admin(role_client, role_db)

    response = await _save(browser, without_cell(initial_cells(), "annotator", "task.detail.view"))

    assert await _refused(role_db, response) == [("cells.annotator.task.detail.view", "missing")]


async def test_a_repeated_cell_is_refused_once(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    """[06-02-S37] The repeated pair has exactly one ``duplicate`` item."""
    browser, _ = await admin(role_client, role_db)
    extra = {"roleKey": "project_leader", "permissionKey": "annotation.review", "allowed": True}

    response = await _save(browser, [*initial_cells(), extra, extra])

    assert await _refused(role_db, response) == [
        ("cells.project_leader.annotation.review", "duplicate")
    ]


async def test_a_cross_layer_cell_is_refused(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    browser, _ = await admin(role_client, role_db)
    extra = {"roleKey": "user", "permissionKey": "task.detail.view", "allowed": True}

    response = await _save(browser, [*initial_cells(), extra])

    assert await _refused(role_db, response) == [("cells.user.task.detail.view", "cross_layer")]


async def test_a_fixed_cell_sent_with_another_value_is_refused(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    browser, _ = await admin(role_client, role_db)
    cells = with_cell(initial_cells(), "super_admin", "admin.role_settings.view", False)

    response = await _save(browser, cells)

    assert await _refused(role_db, response) == [
        ("cells.super_admin.admin.role_settings.view", "fixed_cell")
    ]


async def test_opening_user_management_to_members_by_hand_is_refused(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    # The "hard submit" half of 06-02-S26; the lock is its main layer (task 6.2).
    browser, _ = await admin(role_client, role_db)
    cells = with_cell(initial_cells(), "user", "admin.user_management.view", True)

    response = await _save(browser, cells)

    assert await _refused(role_db, response) == [
        ("cells.user.admin.user_management.view", "fixed_cell")
    ]
    visitor, _ = await member(role_client, role_db)
    assert_error(await visitor.request("GET", USERS_PATH), 403, "PERMISSION_DENIED")


async def test_closing_the_admins_matrix_editing_by_hand_is_refused(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    # The "hard submit" half of 06-02-S27; the lock is its main layer (task 6.2).
    browser, _ = await admin(role_client, role_db)
    cells = with_cell(initial_cells(), "super_admin", "admin.role_settings.manage", False)

    errors = await _refused(role_db, await _save(browser, cells))

    assert errors == [("cells.super_admin.admin.role_settings.manage", "fixed_cell")]
    assert ("system", "super_admin", "admin.role_settings.manage", True) in INITIAL_ROWS


async def test_three_invalid_cells_are_listed_in_display_order(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    # The API half of 06-02-S75; the toast naming the first cell is its main layer (task 7.2).
    browser, _ = await admin(role_client, role_db)
    cells = initial_cells()
    for role, key in (
        ("annotator", "task.detail.edit"),
        ("reviewer", "task.detail.edit"),
        ("annotator", "task.detail.view"),
    ):
        cells = without_cell(cells, role, key)

    errors = await _refused(role_db, await _save(browser, cells, locale="zh-TW"))

    assert errors == [
        ("cells.annotator.task.detail.view", "missing"),
        ("cells.reviewer.task.detail.edit", "missing"),
        ("cells.annotator.task.detail.edit", "missing"),
    ]


async def test_a_save_of_the_wrong_shape_is_422_without_echoing_values(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    browser, _ = await admin(role_client, role_db)
    body = {
        "version": 1,
        "cells": [{"roleKey": "guest", "permissionKey": "dataset.export", "allowed": True}],
        "note": "CANARY-7f3a",
    }

    response = await browser.request("PUT", MATRIX_PATH, csrf=True, json=body)

    fields = {field for field, _ in await _refused(role_db, response, status=422)}
    assert {"cells.0.roleKey", "note"} <= fields
    assert "guest" not in response.text
    assert "CANARY-7f3a" not in response.text


@pytest.mark.parametrize(
    "body",
    [
        {"version": "1", "cells": []},
        {"version": 1.5, "cells": []},
        {"version": True, "cells": []},
        {"version": 0, "cells": [{"roleKey": "user", "permissionKey": "x", "allowed": True}]},
        {
            "version": 2147483648,
            "cells": [{"roleKey": "user", "permissionKey": "x", "allowed": True}],
        },
        {"version": 1, "cells": []},
        {"version": 1, "cells": [{"roleKey": "user", "permissionKey": "Bad.Key", "allowed": True}]},
        {"version": 1, "cells": [{"roleKey": "user", "permissionKey": "a" * 65, "allowed": True}]},
        {"version": 1, "cells": [{"roleKey": "user", "permissionKey": "x", "allowed": "yes"}]},
        {"version": 1, "cells": [{"role_key": "user", "permissionKey": "x", "allowed": True}]},
    ],
    ids=[
        "string version",
        "fractional version",
        "boolean version",
        "version 0",
        "version over int32",
        "no cells",
        "key pattern",
        "key too long",
        "string allowed",
        "snake_case field",
    ],
)
async def test_each_shape_rule_is_a_422(
    role_client: httpx.AsyncClient, role_db: AsyncSession, body: dict[str, Any]
) -> None:
    browser, _ = await admin(role_client, role_db)

    response = await browser.request("PUT", MATRIX_PATH, csrf=True, json=body)

    assert await _refused(role_db, response, status=422)


async def test_more_than_200_cells_is_a_422(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    browser, _ = await admin(role_client, role_db)
    cells = [
        {"roleKey": "user", "permissionKey": f"k{i}.view", "allowed": True} for i in range(201)
    ]

    response = await _save(browser, cells)

    assert await _refused(role_db, response, status=422) == [("cells", "too_long")]


async def test_an_application_rule_error_is_a_400_with_item_details(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    """api-envelope: one item of exactly four keys, the message localised to zh-TW."""
    browser, _ = await admin(role_client, role_db)
    cells = with_cell(initial_cells(), "super_admin", "admin.role_settings.view", False)

    response = await _save(browser, cells, locale="zh-TW")

    await _refused(role_db, response)
    assert response.headers["Content-Language"] == "zh-TW"
    (item,) = response.json()["errors"]
    assert set(item) == {"location", "field", "code", "message"}
    assert (item["location"], item["field"], item["code"]) == (
        "body",
        "cells.super_admin.admin.role_settings.view",
        "fixed_cell",
    )
    assert item["message"].isascii()
    assert item["message"]


async def test_a_400_detail_never_echoes_the_sent_value(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    browser, _ = await admin(role_client, role_db)
    canary = {"roleKey": "reviewer", "permissionKey": "canary_7f3a.view", "allowed": True}

    response = await _save(browser, [*initial_cells(), canary])

    await _refused(role_db, response)
    items = response.json()["errors"]
    assert [i["field"] for i in items] == ["cells.reviewer.canary_7f3a.view"]
    assert all("canary_7f3a" not in i["message"] for i in items)
    assert all(set(i) == {"location", "field", "code", "message"} for i in items)


async def test_a_400_with_details_is_the_same_error_envelope(
    role_client: httpx.AsyncClient, role_db: AsyncSession
) -> None:
    browser, _ = await admin(role_client, role_db)

    response = await _save(browser, without_cell(initial_cells(), "reviewer", "task.detail.view"))

    body = response.json()
    assert set(body) == ENVELOPE_KEYS
    assert (body["success"], body["data"]) == (False, None)
    assert body["errors"]


@pytest.mark.parametrize("locale", ["en", "zh-TW"])
async def test_the_invalid_message_follows_accept_language(
    role_client: httpx.AsyncClient, role_db: AsyncSession, locale: str
) -> None:
    browser, _ = await admin(role_client, role_db)

    response = await _save(
        browser, without_cell(initial_cells(), "user", "task.create"), locale=locale
    )

    await _refused(role_db, response)
    assert response.json()["message"] == INVALID_MESSAGE[locale]
    assert response.headers["Content-Language"] == locale
