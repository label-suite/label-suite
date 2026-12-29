"""What a request that sends a review has to look like, and when that is looked at (spec
review-submission; api-contract §updateReviewSubmission, §錯誤).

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
from tests.support.annotation_writes import label
from tests.support.browser import Browser
from tests.support.review_workspace import SUBMISSION, call, review_body, reviewed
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


def _changed(**changes: Any) -> bytes:
    return json.dumps(review_body([reviewed() | changes])).encode()


@pytest.mark.parametrize(
    ("content", "field"),
    [
        pytest.param(b"{", None, id="no JSON"),
        pytest.param(b"[]", None, id="no object"),
        pytest.param(json.dumps(review_body(more=1)).encode(), None, id="one more"),
        pytest.param(
            json.dumps(review_body(answer_revision="CANARY" * 22)).encode(),
            "answerRevision",
            id="too long an answer revision",
        ),
        pytest.param(
            json.dumps(review_body(review_revision="CANARY" * 22)).encode(),
            "reviewRevision",
            id="too long a review revision",
        ),
        pytest.param(
            json.dumps(review_body(startedAt="2026-12-23T01:00:00")).encode(),
            "startedAt",
            id="no time zone",
        ),
        pytest.param(json.dumps(review_body(leadTimeMs="1")).encode(), "leadTimeMs", id="a text"),
        pytest.param(
            json.dumps(review_body() | {"outputs": None}).encode(), "outputs", id="no list"
        ),
        pytest.param(_changed(decision="CANARY"), "outputs.0.decision", id="another decision"),
        pytest.param(_changed(reason=None), "outputs.0.reason", id="no reason"),
        pytest.param(_changed(reason="長" * 501), "outputs.0.reason", id="501 characters"),
        pytest.param(_changed(reason="CANARY\x00"), "outputs.0.reason", id="NUL"),
        pytest.param(_changed(bypassed=1), "outputs.0.bypassed", id="no boolean"),
        pytest.param(_changed(edited=True), None, id="says that it was changed"),
    ],
)
async def test_what_cannot_be_read_is_422_and_repeats_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession, content: bytes, field: str | None
) -> None:
    caller, task_id = await _reviewer(client, account_db)

    response = await call(caller, task_id, SUBMISSION, content=content)

    body = assert_status(response, 422, "VALIDATION_FAILED")
    if field is not None:
        assert [error["field"] for error in body["errors"]] == [field]
    assert "CANARY" not in response.text


async def test_a_missing_decision_and_five_hundred_characters_can_be_read(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Both get as far as looking for the unit; counted in code points an emoji is one."""
    caller, task_id = await _reviewer(client, account_db)

    for sent in (reviewed(chosen=None), reviewed(label(), "modify", reason="😀" * 500)):
        response = await call(caller, task_id, SUBMISSION, content=review_body([sent]))
        assert_status(response, 404, "NOT_FOUND")


def _padded(size: int) -> bytes:
    content = json.dumps(review_body()).encode()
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

    exact = await call(caller, task_id, SUBMISSION, content=_padded(LIMIT))
    declared = await call(caller, task_id, SUBMISSION, content=over)
    unsaid = await call(caller, task_id, SUBMISSION, content=_in_pieces(over))
    unseen = await call(outsider, task_id, SUBMISSION, content=over)
    unsigned = await call(Browser(client), task_id, SUBMISSION, content=over)
    forged = await call(caller, task_id, SUBMISSION, content=over, csrf=False)
    await set_task_cell(matrix_db, "reviewer", "annotation.review", allowed=False)
    closed = await call(caller, task_id, SUBMISSION, content=over)

    assert_status(exact, 404, "NOT_FOUND")
    for refused in (declared, unsaid):
        assert_status(refused, 413, "ANNOTATION_REQUEST_TOO_LARGE")
    assert_status(unseen, 404, "NOT_FOUND")
    assert_status(unsigned, 401, "AUTH_REQUIRED")
    assert_status(forged, 403, "CSRF_FAILED")
    assert_status(closed, 403, "PERMISSION_DENIED")
