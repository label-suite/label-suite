"""Which units a reviewer can still review, and which one he goes on with (spec review-submission
"下一個可處理的單位與剩餘量是同一個判斷", "他審完了才告訴通知的接點"; annotation-review-submission
system-design §送出之後).
"""

import json
import logging
import uuid
from collections.abc import Awaitable, Callable, Mapping
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import delete, event, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.auth import Principal
from app.core.authz import AccessGrant
from app.core.permissions import PermissionKey
from app.modules.account.models import AccountSession
from app.modules.task.models import TaskReviewerRosterMember
from app.modules.task.output_settings import OUTPUT_SETTINGS_CATALOG
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG
from app.modules.task.repository.reviewer_share import Remaining, ReviewerShareRepository
from app.modules.task.schemas.review_submission import (
    ReviewSubmissionData,
    ReviewSubmissionRequest,
)
from app.modules.task.service import ClosingActionRunner
from app.modules.task.service.review_events import AllReviewed
from app.modules.task.service.review_submission import ReviewSubmissionService
from app.modules.task.service.review_viewer import ReviewViewerReader
from app.modules.task.workspace_settings import WorkspaceCatalog
from tests.support.annotation_list import exclude_slot, ok_data
from tests.support.annotation_writes import label
from tests.support.arbitration import annotated_by
from tests.support.history import add_person, add_slot_on, submit_slot
from tests.support.publications import end_round
from tests.support.review_floor import Floor, add_floor
from tests.support.review_sending import ONE, Sender, desk, kept, really_review
from tests.support.review_units import give_unit, review_unit
from tests.support.review_workspace import as_reviewer
from tests.support.ruling import really_rule
from tests.support.task_authz import assert_status
from tests.support.trial_rounds import add_trial_round

pytestmark = pytest.mark.integration

JIA, ARBITER = 0, 1


async def _told(
    db: AsyncSession, floor: Floor, member: uuid.UUID, run_id: uuid.UUID | None = None
) -> tuple[Remaining, uuid.UUID | None]:
    """Return what is left for a reviewer and his next unit; the two have to agree."""
    run_id = run_id or floor.work.run_id
    user = await floor.user_of(member)
    viewer = await ReviewViewerReader(db).viewer(floor.ready.id, user, member)
    shares = ReviewerShareRepository(db)
    remaining = await shares.remaining(viewer, run_id)
    following = await shares.next_actionable(viewer, floor.ready.id, run_id)
    await db.commit()
    assert (following is None) is (remaining.count == 0)
    return remaining, None if following is None else following.assignment_id


async def _owe(db: AsyncSession, floor: Floor, member: uuid.UUID, slot: uuid.UUID) -> uuid.UUID:
    """Give a reviewer a slot of the same item to annotate himself."""
    user = await floor.user_of(member)
    own = await add_person(db, floor.ready.id, "annotator", user_id=user)
    return await add_slot_on(db, slot, own.membership_id)


async def _three(db: AsyncSession, floor: Floor) -> None:
    """Leave the three of them as they are."""


async def _none(db: AsyncSession, floor: Floor) -> None:
    for slot in floor.prepared:
        await give_unit(db, slot, floor.reviewers[ARBITER])


async def _own_open(db: AsyncSession, floor: Floor) -> None:
    jia = floor.reviewers[JIA]
    first, *others = floor.prepared
    await _owe(db, floor, jia, first)
    for slot in others:
        await give_unit(db, slot, None)


async def _one_dispute(db: AsyncSession, floor: Floor) -> uuid.UUID:
    """Leave one dispute the arbiter can rule on, his own one and a settled unit."""
    jia, arbiter = floor.reviewers
    first, second, third = floor.prepared
    await review_unit(db, first, jia)
    await review_unit(db, second, arbiter)
    await review_unit(db, third, jia, settled=True)
    return first


async def _to_rule(db: AsyncSession, floor: Floor) -> None:
    await _one_dispute(db, floor)


async def _to_rule_and_owed(db: AsyncSession, floor: Floor) -> None:
    dispute = await _one_dispute(db, floor)
    await _owe(db, floor, floor.reviewers[ARBITER], dispute)


async def _ruled(db: AsyncSession, floor: Floor) -> None:
    dispute, _, _ = floor.prepared
    await really_review(floor, dispute, floor.reviewers[JIA])
    arbiter = await as_reviewer(floor.ready.leader.client, floor, floor.reviewers[ARBITER])
    await really_rule(arbiter, dispute, "neither")


async def _annotated(db: AsyncSession, floor: Floor) -> None:
    dispute, user = await _one_dispute(db, floor), await floor.user_of(floor.reviewers[ARBITER])
    own = await add_person(db, floor.ready.id, "annotator", user_id=user)
    await annotated_by(db, dispute, own.membership_id)


async def _excluded(db: AsyncSession, floor: Floor) -> None:
    for slot in floor.prepared:
        await exclude_slot(db, slot)


Prepare = Callable[[AsyncSession, Floor], Awaitable[None]]
PREPARED: Mapping[str, tuple[Prepare, int, Remaining]] = {
    "three to review": (_three, JIA, Remaining(3, has_blocked=False)),
    "none at all": (_none, JIA, Remaining(0, has_blocked=False)),
    "only one he has to annotate first": (_own_open, JIA, Remaining(0, has_blocked=True)),
    "only a dispute he can rule on": (_to_rule, ARBITER, Remaining(1, has_blocked=False)),
    "only one he has to annotate first, too": (
        _to_rule_and_owed,
        ARBITER,
        Remaining(0, has_blocked=True),
    ),
    "only one he ruled on": (_ruled, ARBITER, Remaining(0, has_blocked=False)),
    "only one he annotated": (_annotated, ARBITER, Remaining(0, has_blocked=False)),
    "only excluded ones": (_excluded, JIA, Remaining(0, has_blocked=False)),
}


@pytest.mark.parametrize("case", PREPARED)
async def test_what_is_left_and_where_to_go_on_agree(
    client: httpx.AsyncClient, account_db: AsyncSession, case: str
) -> None:
    """[04-02-S185] 剩餘量與前進目標一致, but for the units of another round."""
    prepare, place, left = PREPARED[case]
    floor = await add_floor(client, account_db, reviewers=1, arbiters=1, pending=[JIA] * 3, slots=0)
    await prepare(account_db, floor)

    remaining, following = await _told(account_db, floor, floor.reviewers[place])

    assert remaining == left
    assert following == (floor.prepared[0] if left.count else None)


async def test_the_units_of_another_round_do_not_count(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 剩餘量與前進目標一致, the last of the nine; nor do those of the other stage."""
    db = account_db
    floor = await add_floor(client, db, kind="dry_run", reviewers=1, pending=[JIA, JIA], slots=0)
    [jia] = floor.reviewers
    await end_round(db, floor.ready.id)
    later = await add_trial_round(db, floor.ready.id)

    assert (await _told(db, floor, jia))[0].count == 2
    assert await _told(db, floor, jia, later.run_id) == (Remaining(0, has_blocked=False), None)


async def test_a_dispute_comes_after_everything_that_waits_for_his_review(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S159] 爭議優先序不要求指派: nobody has to give it to him, and what is assigned to him
    comes first although it stands behind it in the list."""
    db = account_db
    floor = await add_floor(client, db, reviewers=1, arbiters=1, pending=[0, 0, 0], slots=0)
    jia, arbiter = floor.reviewers
    dispute, later, waiting = floor.prepared
    await review_unit(db, dispute, jia)

    assert await _told(db, floor, arbiter) == (Remaining(1, has_blocked=False), dispute)
    await review_unit(db, later, jia)
    assert await _told(db, floor, arbiter) == (Remaining(2, has_blocked=False), dispute)
    await give_unit(db, waiting, arbiter)
    assert await _told(db, floor, arbiter) == (Remaining(3, has_blocked=False), waiting)
    own = await _owe(db, floor, arbiter, waiting)
    assert await _told(db, floor, arbiter) == (Remaining(2, has_blocked=True), dispute)
    await exclude_slot(db, dispute)
    assert await _told(db, floor, arbiter) == (Remaining(1, has_blocked=True), later)
    await submit_slot(db, own)
    assert await _told(db, floor, arbiter) == (Remaining(2, has_blocked=False), waiting)


async def test_the_first_one_he_does_not_have_to_annotate_comes_next(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The order is that of the list, whoever's the units before it are."""
    db = account_db
    floor = await add_floor(client, db, reviewers=2, pending=[1, 0, 0, None, 0], slots=0)
    jia, _ = floor.reviewers
    _, blocked, second, _, third = floor.prepared
    own = await _owe(db, floor, jia, blocked)

    assert await _told(db, floor, jia) == (Remaining(2, has_blocked=True), second)
    await submit_slot(db, own)
    assert await _told(db, floor, jia) == (Remaining(3, has_blocked=False), blocked)
    await review_unit(db, blocked, jia)
    await review_unit(db, second, jia, settled=True)
    assert await _told(db, floor, jia) == (Remaining(1, has_blocked=False), third)


async def test_off_the_roster_nothing_is_left_to_do(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Units that are still his cannot be reviewed, so none is offered."""
    db = account_db
    floor = await add_floor(client, db, reviewers=2, pending=[0, 0], slots=0)
    jia, _ = floor.reviewers
    await _owe(db, floor, jia, floor.prepared[0])
    await db.execute(
        delete(TaskReviewerRosterMember).where(
            TaskReviewerRosterMember.reviewer_membership_id == jia
        )
    )
    await db.commit()

    assert await _told(db, floor, jia) == (Remaining(0, has_blocked=False), None)


# --- after a review was sent ------------------------------------------------------------

DISPUTE = {ONE: {**label("negative"), "decision": "modify", "reason": "one"}}


async def test_going_on_can_lead_back(client: httpx.AsyncClient, account_db: AsyncSession) -> None:
    """前進可以往前: from the fifth item to the second, with its annotator."""
    db = account_db
    floor, jia = await desk(client, db, slots=9, annotators=2)
    for number, slot in enumerate(floor.slots, start=1):
        if number not in (2, 5, 9):
            await give_unit(db, slot, floor.reviewers[1])
    second, fifth = floor.slots[1], floor.slots[4]

    data = await jia.sent(fifth, DISPUTE)

    assert data == {
        "state": "disputed",
        "actionable": {
            "count": 2,
            "hasBlocked": False,
            "next": {
                "unitId": str(second),
                "datasetItemId": str(await floor.item_of(second)),
                "annotatorId": str(floor.annotators[1].member),
            },
        },
    }


async def test_when_looking_for_the_next_one_fails_the_review_stands(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """The caller hears that it is not certain; sending it again finds it and looks once more."""

    def fail(_conn: object, _cursor: object, statement: str, *_rest: object) -> None:
        # The next unit is the only one asked for in list order; the counts have a LIMIT as well.
        if "ORDER BY list_position" in statement and "LIMIT" in statement:
            raise RuntimeError("CANARY-the search failed")

    floor, jia = await desk(client, account_db, slots=2)
    unit, other = floor.slots
    body = await jia.body(unit, DISPUTE)
    engine = app.state.engine.sync_engine
    event.listen(engine, "before_cursor_execute", fail)
    try:
        response = await jia.send_body(unit, body)
    finally:
        event.remove(engine, "before_cursor_execute", fail)
    stored = await kept(account_db)

    assert_status(response, 500, "INTERNAL_ERROR")
    assert len(stored.revisions) == 1
    again = ok_data(await jia.send_body(unit, body))
    assert (again["state"], again["actionable"]["next"]["unitId"]) == ("disputed", str(other))
    assert (await kept(account_db)).written() == stored.written()


async def _submit(
    app: FastAPI, jia: Sender, unit: uuid.UUID, body: dict[str, Any], tell: AllReviewed
) -> ReviewSubmissionData:
    """Send a review through the service itself, which tells ``tell`` that nothing is left."""
    floor = jia.who.floor
    async with async_sessionmaker(app.state.engine, expire_on_commit=False)() as db:
        [session_id] = await db.scalars(
            select(AccountSession.id).where(AccountSession.user_id == jia.who.user_id)
        )
        grant = AccessGrant(
            principal=Principal(user_id=jia.who.user_id, session_id=session_id, role="user"),
            key=PermissionKey.ANNOTATION_REVIEW,
            task_id=floor.ready.id,
            task_roles=frozenset({"reviewer"}),
            effective_roles=frozenset({"reviewer"}),
            acting_role="reviewer",
            matrix_version=1,
        )
        service = ReviewSubmissionService(
            db,
            ClosingActionRunner(db, app.state.celery_app),
            catalog=WorkspaceCatalog(OUTPUT_TYPE_CATALOG, OUTPUT_SETTINGS_CATALOG),
            all_reviewed=tell,
        )
        request = ReviewSubmissionRequest.model_validate_json(json.dumps(body))
        return await service.submit(grant, floor.kind, str(unit), request)


async def test_it_is_told_once_nothing_waits_any_more(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """Scenario: 還有待審時不說, and what goes wrong in telling it does not reach the reviewer."""
    floor, jia = await desk(client, account_db, slots=2)
    told: list[tuple[uuid.UUID, ...]] = []

    async def tell(*what: uuid.UUID) -> None:
        told.append(what)
        raise RuntimeError("nobody listens")

    first, second = [await jia.body(slot, DISPUTE) for slot in floor.slots]
    before = await _submit(app, jia, floor.slots[0], first, tell)
    assert (before.actionable.count, told) == (1, [])
    after = await _submit(app, jia, floor.slots[1], second, tell)

    assert (after.state, after.actionable.count) == ("disputed", 0)
    assert told == [(floor.ready.id, floor.work.run_id, jia.who.member)]
    assert len((await kept(account_db)).revisions) == 2


async def test_it_is_not_told_while_he_has_to_annotate_something_first(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    floor, jia = await desk(client, account_db, slots=2)
    unit, blocked = floor.slots
    await jia.who.owes(blocked)
    told: list[tuple[uuid.UUID, ...]] = []

    async def tell(*what: uuid.UUID) -> None:
        told.append(what)

    data = await _submit(app, jia, unit, await jia.body(unit), tell)

    assert (data.actionable.count, data.actionable.has_blocked, told) == (0, True, [])


async def test_the_route_takes_note_of_it(
    client: httpx.AsyncClient, account_db: AsyncSession, caplog: pytest.LogCaptureFixture
) -> None:
    """What the route tells is #740's place; the record has no decision, reason or answer."""
    floor, jia = await desk(client, account_db)
    caplog.set_level(logging.INFO)

    await jia.sent(floor.slots[0], {ONE: {**DISPUTE[ONE], "reason": "CANARY-reason"}})

    [line] = [each.message for each in caplog.records if "reviewed every unit" in each.message]
    assert str(floor.ready.id) in line and str(jia.who.member) in line
    assert "CANARY" not in caplog.text and "negative" not in caplog.text
