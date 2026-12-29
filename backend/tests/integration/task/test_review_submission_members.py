"""Reviews that were sent stay with whoever sent them (spec review-submission "送出過的審核跟著人走
而且留得住"; spec 04-02 §審核指派, spec 06-01 §帳號刪除).

Everything happens through the real routes: submitting, reviewing, leaving the task and deleting
the account.
"""

import uuid
from collections import Counter
from typing import Any

import httpx
import pytest
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import User
from app.modules.task.models import (
    AnnotationRecord,
    AnnotationReviewRevision,
    AnnotationReviewUnit,
    TaskMembership,
)
from tests.support.annotation_writes import label
from tests.support.history import add_person, add_slot_on
from tests.support.review_floor import Floor, add_floor, put_on_roster
from tests.support.review_sending import ONE, Sender, really_review, sender
from tests.support.review_units import give_unit
from tests.support.review_workspace import Reviewer, rename
from tests.support.task_members import overview
from tests.support.users import admin, user_path

pytestmark = pytest.mark.integration

JIA, YI, BING = range(3)


async def _one_item(floor: Floor) -> list[uuid.UUID]:
    """Give the first item to every annotator, and return the slots in their order."""
    [first] = floor.slots
    slots = [first]
    for annotator in floor.annotators[1:]:
        slots.append(await add_slot_on(floor.db, first, annotator.member))
        floor.holders[slots[-1]] = annotator
    return slots


async def test_only_what_was_not_reviewed_goes_to_somebody_else(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S367] 試標的審核員被停用時只改派沒審的單位."""
    floor = await add_floor(client, account_db, kind="dry_run", annotators=3)
    slots = await _one_item(floor)
    for slot in slots:
        assert (await floor.write(slot, label())).status_code == 200
    [holder] = set(await floor.given(*slots))
    assert holder is not None
    await really_review(floor, slots[1], floor.reviewers[holder], settled=True)

    assert (await floor.set_status(floor.reviewers[holder], "disabled")).is_success

    first, reviewed, last = await floor.given(*slots)
    assert reviewed == holder
    assert first == last != holder
    assert first is not None


@pytest.mark.parametrize(
    ("jia_sent", "jia_gone", "expected"),
    [(False, False, JIA), (True, False, JIA), (True, True, BING)],
    ids=["still has the item", "reviewed it too", "both are gone"],
)
async def test_an_item_stays_with_one_reviewer_as_long_as_it_can(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    jia_sent: bool,
    jia_gone: bool,
    expected: int,
) -> None:
    """[04-02-S425] 換過審核員的試標還是盡量交給同一位; BING has the least to do."""
    db = account_db
    floor = await add_floor(
        client, db, kind="dry_run", annotators=3, pending=[JIA, JIA, JIA, YI, YI]
    )
    first, second, third = await _one_item(floor)
    for slot in (first, second):
        assert (await floor.write(slot, label())).status_code == 200
        await give_unit(db, slot, floor.reviewers[YI])
    await really_review(floor, first, floor.reviewers[YI])
    assert (await floor.set_status(floor.reviewers[YI], "disabled")).is_success
    await give_unit(db, second, floor.reviewers[JIA])
    if jia_sent:
        await really_review(floor, second, floor.reviewers[JIA], settled=True)
    if jia_gone:
        assert (await floor.set_status(floor.reviewers[JIA], "disabled")).is_success

    assert (await floor.write(third, label())).status_code == 200

    assert await floor.given(first, second, third) == [YI, JIA, expected]


async def _records(db: AsyncSession, member_ids: list[uuid.UUID]) -> Counter[str]:
    """Count what an account left in the task."""
    await db.rollback()
    record, unit, sent = AnnotationRecord, AnnotationReviewUnit, AnnotationReviewRevision
    counts = {
        "annotations": select(func.count())
        .select_from(record)
        .where(record.author_membership_id.in_(member_ids)),
        "reviews": select(func.count())
        .select_from(sent)
        .join(unit, unit.assignment_id == sent.assignment_id)
        .where(unit.reviewer_membership_id.in_(member_ids)),
        "memberships": select(func.count())
        .select_from(TaskMembership)
        .where(TaskMembership.id.in_(member_ids)),
    }
    found = Counter({name: await db.scalar(query) or 0 for name, query in counts.items()})
    await db.rollback()
    return found


async def _reviewed_and_reviewing(
    client: httpx.AsyncClient, db: AsyncSession
) -> tuple[Floor, Sender, list[uuid.UUID]]:
    """Let Bea annotate one item and review another, and have hers reviewed; each was in dispute.

    Returns:
        The floor, the reviewer of hers, and both of her memberships.
    """
    floor = await add_floor(client, db, reviewers=1, annotators=2, slots=2)
    hers, others = floor.slots
    who = floor.annotators[0]
    user_id = await floor.user_of(who.member)
    await rename(db, who.member, "Bea")
    own = await add_person(db, floor.ready.id, "reviewer", user_id=user_id)
    await put_on_roster(floor, own.membership_id)
    await floor.submit(0, 1)
    bea = Sender(Reviewer(floor, who.browser, own.membership_id, user_id))
    jia = await sender(client, floor, floor.reviewers[JIA])
    for reviewer, slot in ((bea, others), (jia, hers)):
        await give_unit(db, slot, reviewer.who.member)
        await reviewer.sent(slot, {ONE: {"decision": "bypass", "reason": "one"}})
        await reviewer.sent(slot)
    return floor, jia, [who.member, own.membership_id]


async def test_what_a_deleted_account_left_stays(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[06-01-S77] 刪除後留下的紀錄照舊保留: her annotation, her reviews and her memberships."""
    db = audit_db
    floor, jia, members = await _reviewed_and_reviewing(audit_client, db)
    user_id = await floor.user_of(members[0])
    left = await _records(db, members)
    await db.execute(update(User).where(User.id == user_id).values(is_active=False))
    await db.commit()
    root, _ = await admin(audit_client, db)

    deleted = await root.request("DELETE", user_path(user_id), csrf=True)

    assert deleted.status_code == 204, deleted.text
    code = (await db.get_one(User, user_id, populate_existing=True)).anonymized_code
    assert code is not None
    assert left == {"annotations": 1, "reviews": 2, "memberships": 2}
    assert await _records(db, members) == left
    cards = [(await jia.who.unit(slot))["finalCard"]["conflicts"] for slot in floor.slots]
    [[annotated], [reviewed]] = cards
    assert _named(annotated)[0] == ("annotator", None, code)
    assert _named(reviewed)[1:] == [("reviewer", None, code)] * 2
    shown = (await overview(floor.ready.leader, floor.ready.id))["members"]["items"]
    hers = [each for each in shown if each["deletedCode"] == code]
    assert {each["taskRole"] for each in hers} == {"annotator", "reviewer"}
    assert "Bea" not in str((cards, shown))


def _named(conflict: dict[str, Any]) -> list[tuple[str, str | None, str | None]]:
    return [(step["role"], step["name"], step["deletedCode"]) for step in conflict["steps"]]
