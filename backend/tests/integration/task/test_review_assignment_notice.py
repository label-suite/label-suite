"""Who is told of new reviews (spec review-assignment "分派成立之後才交給通知"; design D11).

``after_reviews_assigned`` is where #740 will tell somebody. It is replaced here by one that keeps
what it was called with.
"""

import io
import logging
import uuid
from collections.abc import Callable, Iterator

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.modules.task.service import review_assignment
from tests.factories.accounts import add_user
from tests.support.failing_writes import failing_commit
from tests.support.invitations import ACCEPTED, accept
from tests.support.review_floor import add_floor
from tests.support.task_authz import assert_status
from tests.support.task_list import sign_in
from tests.support.task_members import add_invitation

pytestmark = pytest.mark.integration

JIA, YI, BING = range(3)
CODE = "made-up-code"
type Told = tuple[uuid.UUID, uuid.UUID, set[uuid.UUID]]


@pytest.fixture
def told(app: FastAPI, client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch) -> list[Told]:
    """Keep what the seam is told, and require that a commit came before."""
    kept: list[Told] = []
    committed: list[bool] = []

    def note(task_id: uuid.UUID, run_id: uuid.UUID, reviewers: tuple[uuid.UUID, ...]) -> None:
        assert committed and committed[-1], "told before the change was committed"
        assert len(set(reviewers)) == len(reviewers) > 0
        kept.append((task_id, run_id, set(reviewers)))

    engine = app.state.engine.sync_engine
    event.listen(engine, "begin", lambda _conn: committed.append(False))
    event.listen(engine, "commit", lambda _conn: committed.append(True))
    # nosemgrep: label-suite-test-self-mock-object -- T4 the seam of #740, design D11
    monkeypatch.setattr(review_assignment, "after_reviews_assigned", note)
    return kept


async def test_it_is_told_once_and_only_when_somebody_got_work(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI, told: list[Told]
) -> None:
    """Scenario: 只在有人分到工作時交出去一次."""
    floor = await add_floor(client, account_db, pending=[JIA, YI, YI, BING], slots=4)
    jia, yi, bing = floor.reviewers
    about = (floor.ready.id, floor.work.run_id)

    await floor.submit(0)
    assert [(*each[:2], each[2]) for each in told] == [(*about, {jia})]
    assert (await floor.set_status(yi, "disabled")).is_success
    assert told[1:] == [(*about, {jia, bing})]

    for reviewer in (jia, bing):
        assert (await floor.remove(reviewer)).is_success
    del told[:]
    await floor.submit(1)
    assert told == []
    with failing_commit(app.state.engine.sync_engine):
        assert_status(await floor.write(floor.slots[2]), 500, "INTERNAL_ERROR")
    assert (await floor.set_status(yi, "active")).is_success
    assert told == [(*about, {yi})]
    await floor.write(floor.slots[1])
    assert len(told) == 1


@pytest.mark.parametrize("how", ["added", "invited"])
async def test_whoever_joins_is_told_of_what_waited(
    client: httpx.AsyncClient, account_db: AsyncSession, told: list[Told], how: str
) -> None:
    floor = await add_floor(client, account_db, reviewers=0, pending=[None, None], slots=0)
    if how == "added":
        await floor.join((await add_user(account_db, email="new@example.com")).id)
    else:
        invitee = await sign_in(client, account_db, "new@example.com")
        leader = await floor.leader_id()
        await add_invitation(
            account_db, floor.ready.id, "new@example.com", "reviewer", leader, token=CODE
        )
        assert (await accept(invitee, CODE)).json()["data"] == ACCEPTED

    (member,) = await floor.pending()
    assert member is not None
    assert told == [(floor.ready.id, floor.work.run_id, {member})]


@pytest.fixture
def failing(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    """Let the seam fail."""

    def fail(*_: object) -> None:
        raise RuntimeError("the notice failed")

    # nosemgrep: label-suite-test-self-mock-object -- T4 the seam of #740, design D11
    monkeypatch.setattr(review_assignment, "after_reviews_assigned", fail)
    yield


@pytest.mark.usefixtures("failing")
async def test_a_notice_that_fails_changes_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession, caplog: pytest.LogCaptureFixture
) -> None:
    """Scenario: 只在有人分到工作時交出去一次, the last part."""
    floor = await add_floor(client, account_db, reviewers=2, slots=2)
    caplog.set_level(logging.ERROR)

    data = await floor.submit(0, 1)
    left = await floor.set_status(floor.reviewers[JIA], "disabled")

    assert [each["status"] for each in data] == ["submitted"] * 2
    assert left.is_success
    assert await floor.given(*floor.slots) == [YI, YI]
    assert [each.getMessage() for each in caplog.records if "got new reviews" in each.message] == [
        "telling who got new reviews failed"
    ] * 3


async def test_the_log_has_numbers_only(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    capture_logs: Callable[[Settings], io.StringIO],
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Requirement: 分派不看答案、測試集與輸出類型, its last sentence."""
    floor = await add_floor(client, account_db, reviewers=2, slots=2)
    log = capture_logs(app.state.settings)
    caplog.set_level(logging.DEBUG, logger=review_assignment.__name__)

    await floor.submit(0, 1)
    assert (await floor.set_status(floor.reviewers[JIA], "disabled")).is_success

    own = [each for each in caplog.records if each.name == review_assignment.__name__]
    assert [each.getMessage() for each in own] == ["reviews assigned: reviewers=1"] * 3
    assert "reviews assigned: reviewers=1" in log.getvalue()
    for known in (*floor.slots, *floor.reviewers, floor.work.run_id):
        assert not any(str(known) in f"{each.getMessage()} {each.args}" for each in own)
