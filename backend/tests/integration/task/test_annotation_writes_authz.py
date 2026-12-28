"""Who may save or submit an answer, and what is not even looked at (spec annotation-submission
"只有自己目前的那一筆寫得進去", "一筆作答有大小上限"; api-contract §錯誤).

The grant comes before the body, and the body's form and size before the item. What an answer
says is in ``test_annotation_writes.py``.
"""

import json
import uuid
from collections.abc import AsyncIterator
from typing import Any

import httpx
import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.models import AnnotationHistoryEvent, AnnotationRecord
from app.modules.task.schemas import ANNOTATION_REQUEST_MAX_BYTES
from tests.support.annotation_workspace import Workspace, add_workspace
from tests.support.annotation_writes import (
    ACTIONS,
    Action,
    output,
    put,
    send_write,
    write_body,
    write_path,
)
from tests.support.browser import Browser
from tests.support.task_authz import assert_status
from tests.support.task_list import Role, set_task_cell, sign_in
from tests.support.trial_rounds import add_trial_round

pytestmark = [pytest.mark.integration, pytest.mark.parametrize("action", ACTIONS)]

NOBODYS_ITEM = uuid.UUID(int=1317)


async def _published(client: httpx.AsyncClient, db: AsyncSession) -> Workspace:
    mine = await add_workspace(client, db)
    await add_trial_round(db, mine.task.id, holders=[mine.member])
    return mine


async def _nothing_is_stored(db: AsyncSession) -> bool:
    await db.rollback()
    counts = [
        await db.scalar(select(func.count()).select_from(model))
        for model in (AnnotationRecord, AnnotationHistoryEvent)
    ]
    return counts == [0, 0]


async def test_who_is_refused_before_the_body_is_read(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    matrix_db: AsyncEngine,
    action: Action,
) -> None:
    """Scenario: 沒有登入與權限關掉. The body is no JSON, and nobody is told."""
    mine = await _published(client, account_db)
    path = write_path(mine.task.id, mine.task.items[0], action)
    reviewer = await sign_in(client, account_db, "both@example.com", Role(mine.task.id, "reviewer"))

    nobody = await put(Browser(client), path, b"{")
    forged = await put(mine.browser, path, b"{", csrf=False)
    as_reviewer = write_path(mine.task.id, mine.task.items[0], action, "reviewer")

    assert_status(nobody, 401, "AUTH_REQUIRED")
    assert_status(forged, 403, "CSRF_FAILED")
    assert_status(await put(reviewer, as_reviewer, b"{"), 404, "NOT_FOUND")
    assert_status(await put(reviewer, path, b"{"), 404, "NOT_FOUND")
    await set_task_cell(matrix_db, "annotator", "annotation.annotate", allowed=False)
    assert_status(await put(mine.browser, path, b"{"), 403, "PERMISSION_DENIED")
    assert await _nothing_is_stored(account_db)


GOOD = write_body([output("single_label", {"paths": [["positive"]]})])


def _changed(**changes: Any) -> bytes:
    return json.dumps(GOOD | changes).encode()


@pytest.mark.parametrize(
    ("content", "field"),
    [
        pytest.param(b"{", None, id="no JSON"),
        pytest.param(b"[]", None, id="no object"),
        pytest.param(_changed(more=1), None, id="one field too many"),
        pytest.param(_changed(revision="CANARY-revision"), "revision", id="another revision"),
        pytest.param(_changed(startedAt="2026-12-24T01:00:00"), "startedAt", id="no time zone"),
        pytest.param(_changed(startedAt="1969-12-31T23:59:59.999Z"), "startedAt", id="too early"),
        pytest.param(_changed(startedAt="0001-01-01T00:00:00+14:00"), "startedAt", id="year 1"),
        pytest.param(
            _changed(outputs=[output("single_label", {"paths": [["a\x00"]]})]),
            "outputs.0.value",
            id="NUL in a label",
        ),
        pytest.param(
            _changed(outputs=[output("single_label", {"CANARY\x00": 1})]),
            "outputs.0.value",
            id="NUL in a key",
        ),
        pytest.param(
            _changed(outputs=[output("single_label", bypassed=True, reason="a\x00")]),
            "outputs.0.bypassReason",
            id="NUL in a reason",
        ),
        pytest.param(
            _changed(outputs=[output("single_label", {"paths": [["\ud800"]]})]),
            None,
            id="half a surrogate pair",
        ),
        pytest.param(_changed(outputs=[{"outputType": "single_label"}]), None, id="keys missing"),
    ],
)
async def test_what_cannot_be_read_is_422_and_repeats_nothing(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    action: Action,
    content: bytes,
    field: str | None,
) -> None:
    mine = await _published(client, account_db)

    response = await put(
        mine.browser, write_path(mine.task.id, mine.task.items[0], action), content
    )

    body = assert_status(response, 422, "VALIDATION_FAILED")
    if field is not None:
        assert [error["field"] for error in body["errors"]] == [field]
    assert "CANARY" not in response.text
    assert await _nothing_is_stored(account_db)


async def test_a_run_type_nobody_has_is_422(
    client: httpx.AsyncClient, account_db: AsyncSession, action: Action
) -> None:
    mine = await _published(client, account_db)

    response = await mine.browser.request(
        "PUT",
        write_path(mine.task.id, mine.task.items[0], action),
        csrf=True,
        params={"runType": "rehearsal"},
        json=GOOD,
    )

    assert_status(response, 422, "VALIDATION_FAILED")


def _padded(size: int) -> bytes:
    content = json.dumps(GOOD).encode()
    return content + b" " * (size - len(content))


async def _in_pieces(content: bytes) -> AsyncIterator[bytes]:
    """Yield the content without saying how long it is."""
    for start in range(0, len(content), 1 << 20):
        yield content[start : start + (1 << 20)]


async def test_five_mebibytes_are_read_and_a_byte_more_is_not(
    client: httpx.AsyncClient, account_db: AsyncSession, action: Action
) -> None:
    """Scenario: 剛好與多一個位元組. The item does not exist, so the first one gets as far."""
    mine = await _published(client, account_db)
    path = write_path(mine.task.id, NOBODYS_ITEM, action)
    assert ANNOTATION_REQUEST_MAX_BYTES == 5 * 1024 * 1024

    exact = await put(mine.browser, path, _padded(ANNOTATION_REQUEST_MAX_BYTES))
    over = await put(mine.browser, path, _padded(ANNOTATION_REQUEST_MAX_BYTES + 1))
    unsaid = await put(mine.browser, path, _in_pieces(_padded(ANNOTATION_REQUEST_MAX_BYTES + 1)))

    assert_status(exact, 404, "NOT_FOUND")
    for refused in (over, unsaid):
        body = assert_status(refused, 413, "ANNOTATION_REQUEST_TOO_LARGE")
        assert body["data"] is None
    assert await _nothing_is_stored(account_db)


async def test_a_refusal_is_not_cached(
    client: httpx.AsyncClient, account_db: AsyncSession, action: Action
) -> None:
    mine = await _published(client, account_db)

    response = await send_write(mine.browser, mine.task.id, NOBODYS_ITEM, action, GOOD)

    assert_status(response, 404, "NOT_FOUND")
    assert response.headers["Cache-Control"] == "private, no-store"
