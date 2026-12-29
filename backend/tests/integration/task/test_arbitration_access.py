"""What a request that rules on a unit has to look like, and when that is looked at (spec
review-arbitration; annotation-arbitration api-contract §updateReviewArbitration, §錯誤).

That everybody who is not a reviewer finds nothing, and that a role that is switched off is
forbidden, is in ``test_review_authorization.py`` with the other operations.
"""

import json
from collections.abc import AsyncIterator
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from tests.factories.tasks import add_task
from tests.support.arbitration import arbitration_body, ruled
from tests.support.browser import Browser
from tests.support.review_workspace import ARBITRATION, call
from tests.support.task_authz import assert_status
from tests.support.task_list import Role, add_creator, set_task_cell, sign_in
from tests.support.trial_rounds import add_trial_round

pytestmark = pytest.mark.integration

LIMIT = 5 * 1024 * 1024


async def _reviewer(client: httpx.AsyncClient, db: AsyncSession) -> tuple[Browser, Any]:
    """Return a reviewer of a published task in which nothing was submitted."""
    task = await add_task(
        db, created_by=await add_creator(db), name="CANARY", status="dry_run_in_progress"
    )
    await add_trial_round(db, task.id)
    return await sign_in(client, db, "r@example.com", Role(task.id, "reviewer")), task.id


def _sent(**changes: Any) -> bytes:
    return json.dumps(arbitration_body(**changes)).encode()


def _item(**changes: Any) -> bytes:
    return _sent(items=[ruled(**changes)])


@pytest.mark.parametrize(
    ("content", "field"),
    [
        pytest.param(b"{", None, id="no JSON"),
        pytest.param(b"[]", None, id="no object"),
        pytest.param(_sent(more=1), None, id="one more"),
        pytest.param(_sent(review_revision="CANARY" * 22), "reviewRevision", id="too long"),
        pytest.param(_sent(startedAt="2026-12-23T01:00:00"), "startedAt", id="no time zone"),
        pytest.param(_sent(leadTimeMs="1"), "leadTimeMs", id="a text"),
        pytest.param(
            json.dumps(arbitration_body() | {"items": None}).encode(), "items", id="no list"
        ),
        pytest.param(_item(choice="CANARY"), "items.0.choice", id="another choice"),
        pytest.param(_item(reason=None), "items.0.reason", id="no reason"),
        pytest.param(_item(reason="長" * 501), "items.0.reason", id="501 characters"),
        pytest.param(_item(reason="CANARY\x00"), "items.0.reason", id="NUL"),
        pytest.param(_item(item_key="CANARY\x00"), "items.0.itemKey", id="NUL in a key"),
        pytest.param(_item(itemKey=1), "items.0.itemKey", id="a key that is no text"),
        pytest.param(_item(value="CANARY"), None, id="a value"),
    ],
)
async def test_what_cannot_be_read_is_422_and_repeats_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession, content: bytes, field: str | None
) -> None:
    caller, task_id = await _reviewer(client, account_db)

    response = await call(caller, task_id, ARBITRATION, content=content)

    body = assert_status(response, 422, "VALIDATION_FAILED")
    if field is not None:
        assert [error["field"] for error in body["errors"]] == [field]
    assert "CANARY" not in response.text


async def test_an_item_nobody_decided_and_five_hundred_characters_can_be_read(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Both get as far as looking for the unit; counted in code points an emoji is one."""
    caller, task_id = await _reviewer(client, account_db)

    for content in (_item(choice=None), _item(reason="😀" * 500), _sent(items=[])):
        response = await call(caller, task_id, ARBITRATION, content=content)
        assert_status(response, 404, "NOT_FOUND")


def _padded(size: int) -> bytes:
    content = _sent()
    return content + b" " * (size - len(content))


async def _in_pieces(content: bytes) -> AsyncIterator[bytes]:
    """Yield the content without saying how long it is."""
    for start in range(0, len(content), 1 << 20):
        yield content[start : start + (1 << 20)]


async def test_the_body_is_read_after_the_grant_and_up_to_its_limit(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    caller, task_id = await _reviewer(client, account_db)
    outsider = await sign_in(client, account_db, "o@example.com")
    over = _padded(LIMIT + 1)

    exact = await call(caller, task_id, ARBITRATION, content=_padded(LIMIT))
    declared = await call(caller, task_id, ARBITRATION, content=over)
    unsaid = await call(caller, task_id, ARBITRATION, content=_in_pieces(over))
    unseen = await call(outsider, task_id, ARBITRATION, content=over)
    unsigned = await call(Browser(client), task_id, ARBITRATION, content=over)
    forged = await call(caller, task_id, ARBITRATION, content=over, csrf=False)
    await set_task_cell(matrix_db, "reviewer", "annotation.review", allowed=False)
    closed = await call(caller, task_id, ARBITRATION, content=over)

    assert_status(exact, 404, "NOT_FOUND")
    for refused in (declared, unsaid):
        assert_status(refused, 413, "ANNOTATION_REQUEST_TOO_LARGE")
    assert_status(unseen, 404, "NOT_FOUND")
    assert_status(unsigned, 401, "AUTH_REQUIRED")
    assert_status(forged, 403, "CSRF_FAILED")
    assert_status(closed, 403, "PERMISSION_DENIED")
