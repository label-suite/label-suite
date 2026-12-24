"""What becomes of the reviews when the reviewers change (spec review-assignment; design D2).

Members change through the real routes. The reviews that were sent, and the drafts, are prepared
until they can be written (#1228, #1229).
"""

import uuid
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditEvent
from app.modules.task.models import Task, TaskReviewerRosterMember, TaskTrialRound
from app.modules.task.models.review_drafts import AnnotationReviewDraft
from tests.factories.accounts import add_user
from tests.support.annotation_work import add_record
from tests.support.failing_writes import failing_commit, writes_of
from tests.support.history import add_slot_on
from tests.support.invitations import ACCEPTED, accept
from tests.support.review_floor import Floor, add_floor
from tests.support.review_units import add_review_draft, give_unit, review_unit
from tests.support.task_authz import assert_status
from tests.support.task_list import sign_in
from tests.support.task_members import add_invitation, overview
from tests.support.trial_rounds import ENDED, add_trial_round

pytestmark = pytest.mark.integration

JIA, YI, BING = range(3)
CODE = "made-up-code"


async def _load(floor: Floor, member: uuid.UUID) -> dict[str, int]:
    """Return a reviewer's load as the member list shows it."""
    data = await overview(floor.ready.leader, floor.ready.id)
    (row,) = (each for each in data["members"]["items"] if each["id"] == str(member))
    load: dict[str, int] = row["reviewLoad"]
    return load


async def _roster(floor: Floor) -> list[tuple[uuid.UUID, bool]]:
    """Return the roster in its order, with who arbitrates."""
    await floor.db.commit()
    roster = TaskReviewerRosterMember
    rows = await floor.db.execute(
        select(roster.reviewer_membership_id, roster.can_arbitrate)
        .where(roster.task_id == floor.ready.id)
        .order_by(roster.sort_order)
    )
    return [(member, arbiter) for member, arbiter in rows.tuples()]


async def _leave(floor: Floor, how: str, member: uuid.UUID) -> None:
    sent = await (floor.remove(member) if how == "removed" else floor.set_status(member, how))
    assert sent.is_success, sent.text


# --- 離開 -----------------------------------------------------------------------------


@pytest.mark.parametrize("how", ["disabled", "removed"])
async def test_the_pending_reviews_of_a_reviewer_who_leaves_go_to_the_others(
    client: httpx.AsyncClient, account_db: AsyncSession, how: str
) -> None:
    """Scenario: 停用審核員時待審的交給別人, disabled and removed."""
    floor = await add_floor(client, account_db, pending=[JIA] * 4, slots=0)

    await _leave(floor, how, floor.reviewers[JIA])

    assert await floor.given(*floor.prepared) == [YI, BING, YI, BING]
    assert await floor.unassigned() == 0


async def test_the_reviews_wait_when_nobody_is_left(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 停用審核員時待審的交給別人, the third time; an arbiter gets none."""
    floor = await add_floor(client, account_db, reviewers=1, arbiters=1, pending=[JIA] * 4, slots=0)
    before = await floor.unassigned()

    await _leave(floor, "disabled", floor.reviewers[JIA])

    assert await floor.pending() == {None: 4}
    assert (before, await floor.unassigned()) == (0, 4)


async def test_a_unit_that_was_reviewed_stays_and_the_rest_of_the_item_goes_together(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 送出過審核的單位不換人."""
    db = account_db
    floor = await add_floor(client, db, kind="dry_run", pending=[JIA, YI], slots=0, annotators=3)
    first = floor.prepared[0]
    item = [first]
    for annotator in floor.annotators[1:]:
        item.append(await add_slot_on(db, first, annotator.member))
        await add_record(db, floor.work, item[-1], annotator.member, "submitted")
        await give_unit(db, item[-1], floor.reviewers[JIA])
    await review_unit(db, item[1], floor.reviewers[JIA])

    await _leave(floor, "disabled", floor.reviewers[JIA])

    assert await floor.given(*item, floor.prepared[1]) == [BING, JIA, BING, YI]


@pytest.mark.parametrize("others", [1, 0], ids=["another reviewer", "nobody else"])
async def test_removing_a_reviewer_keeps_what_was_reviewed(
    client: httpx.AsyncClient, account_db: AsyncSession, others: int
) -> None:
    """The board of 03-03-S326, prepared: pending ones go, completed ones stay (#1229 does it)."""
    floor = await add_floor(client, account_db, reviewers=1 + others, pending=[JIA] * 5, slots=0)
    for slot in floor.prepared[3:]:
        await review_unit(account_db, slot, floor.reviewers[JIA], settled=True)

    await _leave(floor, "removed", floor.reviewers[JIA])

    taken = YI if others else None
    assert await floor.given(*floor.prepared) == [taken] * 3 + [JIA] * 2
    assert await floor.unassigned() == (0 if others else 3)


async def test_a_change_that_cannot_hand_over_does_not_happen(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """Scenario: 交接失敗時停用不生效, at every write and at the commit."""
    floor = await add_floor(client, account_db, pending=[JIA] * 3 + [YI], slots=0)
    engine, member = app.state.engine.sync_engine, floor.reviewers[JIA]
    await add_review_draft(account_db, floor.prepared[0], member)
    before = await floor.units()

    async def nothing_happened() -> None:
        assert await floor.units() == before
        assert (await _load(floor, member))["pending"] == 3
        ended = await account_db.scalar(select(AnnotationReviewDraft.invalidated_at))
        assert ended is None

    with writes_of(engine) as writes, failing_commit(engine):
        assert_status(await floor.set_status(member, "disabled"), 500, "INTERNAL_ERROR")
    await nothing_happened()
    # Taken off JIA, the draft ended, given to BING and to YI; the audit record is another.
    assert writes.count("annotation_review_unit") == 3
    assert "annotation_review_draft" in writes and "audit_events" in writes
    for point in range(1, len(writes) + 1):
        with writes_of(engine, fail_at=point):
            assert_status(await floor.set_status(member, "disabled"), 500, "INTERNAL_ERROR")
        await nothing_happened()

    await _leave(floor, "disabled", member)
    assert await floor.given(*floor.prepared) == [BING, YI, BING, YI]


async def _next_round(floor: Floor) -> None:
    """End the round and start another with one submitted item, which is the first reviewer's."""
    holder = floor.annotators[0].member
    await floor.db.execute(update(TaskTrialRound).values(completed_at=ENDED))
    row = await add_trial_round(floor.db, floor.ready.id, holders=[holder])
    await floor.db.execute(
        update(Task).where(Task.id == floor.ready.id).values(status="dry_run_in_progress")
    )
    await floor.db.commit()
    work = type(floor.work)(floor.ready.id, row.cycle_id, row.run_id)
    await add_record(floor.db, work, row.slots[0], holder, "submitted")
    await give_unit(floor.db, row.slots[0], floor.reviewers[JIA])
    floor.slots = row.slots


async def test_the_units_of_an_earlier_round_never_move(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 舊回合的單位不再換人."""
    db = account_db
    floor = await add_floor(
        client, db, kind="dry_run", reviewers=1, pending=[JIA, JIA, None], slots=0
    )
    old = floor.prepared
    await review_unit(db, old[0], floor.reviewers[JIA], settled=True)
    await _next_round(floor)
    before = await floor.units()

    await _leave(floor, "disabled", floor.reviewers[JIA])
    alone = await floor.units()
    joined = await floor.join((await add_user(db, email="bing@example.com")).id)
    after = await floor.units()

    (current,) = floor.slots
    assert alone == before | {current: None}
    assert after == before | {current: joined}


async def test_while_no_round_is_running_a_new_reviewer_only_joins_the_roster(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 舊回合的單位不再換人, while the task waits for its agreement."""
    db = account_db
    floor = await add_floor(client, db, kind="dry_run", reviewers=1, pending=[JIA, None], slots=0)
    await db.execute(update(TaskTrialRound).values(completed_at=ENDED))
    await db.execute(update(Task).values(status="waiting_iaa_confirmation"))
    await db.commit()
    before = await floor.units()

    joined = await floor.join((await add_user(db, email="bing@example.com")).id)
    await _leave(floor, "disabled", floor.reviewers[JIA])

    assert await floor.units() == before
    assert await _roster(floor) == [(floor.reviewers[JIA], False), (joined, False)]


# --- 加入 -----------------------------------------------------------------------------


async def _six_waiting(client: httpx.AsyncClient, db: AsyncSession, **who: int) -> Floor:
    """Return a trial with two items of three annotators whose last reviewer was just removed."""
    floor = await add_floor(client, db, kind="dry_run", slots=2, annotators=3, **who)
    for slot in floor.slots:
        for annotator in floor.annotators:
            if floor.holders[slot] is not annotator:
                added = await add_slot_on(db, slot, annotator.member)
                floor.holders[added] = annotator
                floor.slots = (*floor.slots, added)
    await floor.submit(*range(6))
    return floor


async def _account(floor: Floor, how: str) -> uuid.UUID:
    """Let somebody become a reviewer in one of the three ways and return the membership."""
    if how == "searched":
        added: Any = await add_user(floor.db, email="new@example.com")
        return await floor.join(added.id)
    if how == "joined again":
        return await floor.join(await floor.user_of(floor.reviewers[YI]))
    invitee = await sign_in(floor.ready.leader.client, floor.db, "new@example.com")
    leader = await floor.leader_id()
    await add_invitation(
        floor.db, floor.ready.id, "new@example.com", "reviewer", leader, token=CODE
    )
    assert (await accept(invitee, CODE)).json()["data"] == ACCEPTED
    return (await _roster(floor))[-1][0]


@pytest.mark.parametrize("how", ["searched", "invited", "joined again"])
async def test_whoever_becomes_a_reviewer_takes_what_waits(
    client: httpx.AsyncClient, account_db: AsyncSession, how: str
) -> None:
    """[03-03-S420] Scenario: 離開草稿後加入的審核員接手待審, (1) to (3)."""
    floor = await _six_waiting(client, account_db, reviewers=1, arbiters=1)
    if how == "joined again":
        await _leave(floor, "removed", floor.reviewers[YI])
    await _leave(floor, "removed", floor.reviewers[JIA])
    assert await floor.unassigned() == 6

    member = await _account(floor, how)

    assert (await _roster(floor))[-1] == (member, False)
    assert await floor.pending() == {member: 6}
    assert await floor.unassigned() == 0
    assert await _load(floor, member) == {"assigned": 6, "pending": 6, "completed": 0}


async def test_the_answer_to_adding_a_reviewer_has_the_work_they_got(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The row is read after the reviews were handed out, and one audit record is written."""
    floor = await add_floor(client, account_db, reviewers=1, pending=[None] * 2, slots=0)
    await _leave(floor, "disabled", floor.reviewers[JIA])
    audited = await account_db.scalar(select(func.count()).select_from(AuditEvent)) or 0

    enabled = await floor.set_status(floor.reviewers[JIA], "active")

    assert enabled.json()["data"]["reviewLoad"] == {"assigned": 2, "pending": 2, "completed": 0}
    await account_db.commit()
    assert await account_db.scalar(select(func.count()).select_from(AuditEvent)) == audited + 1


async def test_in_a_draft_a_new_reviewer_is_not_put_on_the_roster(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-03-S420] Scenario: 離開草稿後加入的審核員接手待審, (4); 草稿時加入審核員不排進名冊."""
    floor = await add_floor(client, account_db, kind="dry_run", reviewers=1, pending=[None])
    await account_db.execute(update(Task).values(status="draft"))
    await account_db.commit()

    await floor.join((await add_user(account_db, email="new@example.com")).id)

    assert await _roster(floor) == [(floor.reviewers[JIA], False)]
    assert await floor.pending() == {None: 1}


async def test_whoever_joined_last_is_last_when_all_have_the_same(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-03-S420] Scenario: 離開草稿後加入的審核員接手待審, (5)."""
    db = account_db
    floor = await add_floor(
        client, db, kind="dry_run", reviewers=2, pending=[JIA, YI, JIA], slots=1
    )
    joined = await floor.join((await add_user(db, email="bing@example.com")).id)
    assert joined not in await floor.pending()
    await give_unit(db, floor.prepared[2], joined)

    await floor.submit(0)

    assert (await floor.units())[floor.slots[0]] == floor.reviewers[JIA]


# --- 重新啟用 -------------------------------------------------------------------------


@pytest.mark.parametrize("case", ["an arbiter", "taken by another", "nobody took them"])
async def test_a_reviewer_who_is_enabled_only_takes_what_nobody_has(
    client: httpx.AsyncClient, account_db: AsyncSession, case: str
) -> None:
    """Scenario: 重新啟用時只拿沒有人接手的; the roster entry of 03-03-S344 comes back (S345)."""
    if case == "an arbiter":
        floor = await add_floor(
            client, account_db, reviewers=0, arbiters=1, pending=[None] * 2, slots=0
        )
    else:
        floor = await add_floor(
            client, account_db, reviewers=1 + (case == "taken by another"), pending=[JIA] * 2
        )
    member, roster = floor.reviewers[JIA], await _roster(floor)
    await _leave(floor, "disabled", member)

    enabled = await floor.set_status(member, "active")

    assert enabled.is_success, enabled.text
    expected = {"an arbiter": None, "taken by another": YI, "nobody took them": JIA}[case]
    assert await floor.given(*floor.prepared) == [expected] * 2
    assert await floor.unassigned() == (2 if expected is None else 0)
    assert await _roster(floor) == roster
