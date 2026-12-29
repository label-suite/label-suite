"""An annotator's own answer comes back with the question, and nobody else's does.

Specs annotation-submission "讀回自己的作答" and annotation-workspace-access.

What is read was written through the real routes, except where a test says so.
"""

import json
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import TaskRole
from app.modules.task.models import (
    AnnotationRecord,
    MembershipStatus,
    TaskAnnotationAssignment,
    TaskMembership,
    TaskReviewerRosterMember,
)
from tests.factories.tasks import add_membership
from tests.support.annotation_list import DRAFT, SENT, member_of
from tests.support.annotation_work import WorkRun, add_record
from tests.support.annotation_workspace import FRAME, QUEUE, Workspace, hand_over
from tests.support.annotation_writes import (
    ACTIONS,
    Action,
    Desk,
    add_desk,
    add_second_slot,
    label,
    output,
    served_at,
    stored,
)
from tests.support.task_list import Role, sign_in, user_id_of

pytestmark = pytest.mark.integration

KEYS = {"revision", "status", "savedAt", "outputs", "changeableAfterSubmission", "lock"}


async def _answer(desk: Desk, number: int = 0) -> dict[str, Any]:
    answer: dict[str, Any] = (await desk.mine.question(desk.items[number]))["answer"]
    return answer


async def test_an_answer_reads_back_as_it_was_written_last(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 草稿與送出後都讀得回, from nothing on."""
    desk = await add_desk(client, account_db, "single_label", "single_dimension")
    begun = [label(), output("single_dimension")]
    done = [label("neutral"), output("single_dimension", bypassed=True, reason="No idea")]

    untouched = await _answer(desk)
    draft = await desk.wrote("draft", *begun, revision=untouched["revision"])
    as_draft = await _answer(desk)
    sent = await desk.wrote("submission", *done, revision=as_draft["revision"])
    before = await stored(account_db)

    assert set(untouched) == KEYS
    assert untouched == {
        "revision": untouched["revision"],
        "status": "pending",
        "savedAt": None,
        "outputs": None,
        "changeableAfterSubmission": True,
        "lock": None,
    }
    assert as_draft == {**draft, "outputs": begun, "changeableAfterSubmission": True, "lock": None}
    del sent["nextItemId"]
    assert await _answer(desk) == {
        **sent,
        "outputs": done,
        "changeableAfterSubmission": True,
        "lock": None,
    }
    assert await _answer(desk) == await _answer(desk)
    assert await stored(account_db) == before


async def test_an_item_without_an_answer_always_has_the_same_revision(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    desk = await add_desk(client, account_db, texts=["one", "two"])

    first, again, other = await _answer(desk), await _answer(desk), await _answer(desk, 1)

    assert first == again
    assert first["revision"] != other["revision"]
    assert first["revision"] == await desk.revision()


async def test_who_takes_over_starts_blank(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 接手的人看不到前一位的草稿."""
    desk = await add_desk(client, account_db, texts=["one", "two"])
    task_id = desk.mine.task.id
    await desk.wrote("draft", output("single_label", bypassed=True, reason="CANARY-draft"))
    browser = await sign_in(client, account_db, "b@example.com", Role(task_id, "annotator"))
    member = await member_of(account_db, task_id, "b@example.com")
    for slot in desk.round.slots:
        await hand_over(account_db, slot, member)
    heir = Desk(Workspace(desk.mine.task, browser, member), desk.round, account_db)

    taken, untouched = await _answer(heir), await _answer(heir, 1)

    assert {**taken, "revision": "-"} == {**untouched, "revision": "-"}
    assert taken["status"] == "pending"
    refused = await desk.mine.ask(f"{QUEUE}/{desk.items[0]}")
    assert (refused.status_code, refused.json()["data"]) == (404, None)
    assert "CANARY" not in json.dumps([taken, untouched]) + refused.text


@pytest.mark.parametrize("action", ACTIONS)
async def test_who_takes_over_reads_nothing_of_a_record_that_was_left_live(
    client: httpx.AsyncClient, account_db: AsyncSession, action: Action
) -> None:
    """Scenario: 接手的人看不到前一位的草稿, also when nobody abandoned it (Hard Rule 6).

    Whoever reassigns has to abandon it. Were that forgotten, only the author would tell them apart.
    """
    desk = await add_desk(client, account_db, texts=["one", "two"])
    task_id = desk.mine.task.id
    await desk.wrote(action, output("single_label", bypassed=True, reason="CANARY-left"))
    browser = await sign_in(client, account_db, "b@example.com", Role(task_id, "annotator"))
    member = await member_of(account_db, task_id, "b@example.com")
    await account_db.execute(
        update(TaskAnnotationAssignment)
        .where(TaskAnnotationAssignment.id.in_(desk.round.slots))
        .values(assignee_membership_id=member)
    )
    await account_db.commit()
    heir = Desk(Workspace(desk.mine.task, browser, member), desk.round, account_db)

    taken, untouched = await _answer(heir), await _answer(heir, 1)

    [left] = await desk.records()
    assert left.status != "abandoned"
    assert {**taken, "revision": "-"} == {**untouched, "revision": "-"}
    assert (taken["status"], taken["outputs"]) == ("pending", None)
    assert "CANARY" not in json.dumps(taken)


async def test_nobody_elses_answer_is_in_any_read(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 別人的作答不在任何讀取裡; the frame and the left column have not even one's own."""
    desk = await add_desk(client, account_db, texts=["one", "two", "three"])
    task_id = desk.mine.task.id
    unanswered = [await _answer(desk, number) for number in range(3)]
    work = WorkRun(task_id, desk.round.cycle_id, desk.round.run_id)
    for number, status in enumerate((DRAFT, SENT)):
        await sign_in(client, account_db, f"o{number}@example.com", Role(task_id, "annotator"))
        other = await member_of(account_db, task_id, f"o{number}@example.com")
        # The item has another slot, which somebody else holds.
        slot = await add_second_slot(account_db, desk.round.slots[number], other)
        await add_record(account_db, work, slot, other, status, answer="CANARY-other")

    told = [await _answer(desk, number) for number in range(3)]
    await desk.wrote("draft", output("single_label", bypassed=True, reason="CANARY-own"))
    around = [await desk.mine.ask(part) for part in (FRAME, QUEUE)]

    assert told == unanswered
    assert "CANARY" not in "".join(each.text for each in around)
    own = await desk.mine.question(desk.items[0])
    assert json.dumps(own).count("CANARY-own") == 1
    assert "CANARY-other" not in json.dumps(own)


async def test_a_stored_answer_that_would_be_refused_now_comes_back_as_it_is(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The screen marks what is wrong; the platform neither hides nor mends it."""
    desk = await add_desk(client, account_db, "entity_recognition")
    span = {"label": "target", "text": "Ann", "start": 0, "end": 3}
    await desk.wrote("draft", output("entity_recognition", {"spans": [span]}))
    past = {"label": "gone", "text": "far away", "start": 900, "end": 908, "segment": 3}
    kept = {
        "kind": "entity_recognition",
        "value": {"spans": [past]},
        "bypassed": False,
        "bypass_reason": "",
    }
    await account_db.execute(update(AnnotationRecord).values(answer_payload={"outputs": [kept]}))
    await account_db.commit()

    assert (await _answer(desk))["outputs"] == [output("entity_recognition", {"spans": [past]})]


SUBMITTED = datetime(2026, 12, 22, 2, 0, tzinfo=UTC)
BEFORE, AFTER = SUBMITTED - timedelta(hours=1), SUBMITTED + timedelta(hours=1)

type OtherRole = tuple[TaskRole, MembershipStatus, datetime]


@pytest.mark.parametrize(
    ("others", "submitted", "not_yet"),
    [
        pytest.param([("reviewer", "active", BEFORE)], False, False, id="reviewer"),
        pytest.param([("reviewer", "active", BEFORE)], False, False, id="arbiter"),
        pytest.param([("project_leader", "active", BEFORE)], False, False, id="project leader"),
        pytest.param([("reviewer", "active", AFTER)], False, False, id="added after"),
        pytest.param([("reviewer", "disabled", AFTER)], False, True, id="disabled after"),
        pytest.param([("project_leader", "removed", AFTER)], False, True, id="removed after"),
        pytest.param([("reviewer", "disabled", BEFORE)], True, True, id="disabled before"),
        pytest.param([("reviewer", "invited", AFTER)], True, True, id="only invited"),
        pytest.param([], True, True, id="none"),
    ],
)
async def test_a_question_says_whether_its_answer_can_change_after_submission(
    app: FastAPI,
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    request: pytest.FixtureRequest,
    others: Sequence[OtherRole],
    submitted: bool,
    not_yet: bool,
) -> None:
    """Scenario: 讀題目時說得出能不能再改."""
    desk = await add_desk(client, account_db, texts=["one", "two"])
    with served_at(app, lambda: SUBMITTED):
        await desk.wrote("submission", label())
    user_id = await user_id_of(account_db, "caller@example.com")
    for role, status, changed_at in others:
        member = await add_membership(
            account_db,
            task_id=desk.mine.task.id,
            user_id=user_id,
            task_role=role,
            membership_status=status,
        )
        await account_db.execute(
            update(TaskMembership)
            .where(TaskMembership.id == member.id)
            .values(updated_at=changed_at)
        )
        if request.node.callspec.id == "arbiter":
            account_db.add(
                TaskReviewerRosterMember(
                    task_id=desk.mine.task.id,
                    reviewer_membership_id=member.id,
                    can_arbitrate=True,
                    sort_order=9,
                )
            )
        await account_db.commit()

    told = [(await _answer(desk, number))["changeableAfterSubmission"] for number in (0, 1)]

    assert told == [submitted, not_yet]


async def test_real_answers_show_in_the_left_column_and_the_progress(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """What #1279 was tested with by written rows, now with real writes."""
    desk = await add_desk(client, account_db, texts=["a", "b", "c", "d"])
    await desk.wrote("submission", label(), number=1)
    await desk.wrote("draft", label(), number=2)
    await desk.wrote("submission", label(), number=3)
    await desk.wrote("submission", label("neutral"), number=3)

    frame, queue = await desk.mine.frame(), await desk.mine.queue()

    assert [row["status"] for row in queue["items"]] == [
        "pending",
        "submitted",
        "saved",
        "submitted",
    ]
    assert (frame["itemCount"], frame["submittedCount"]) == (4, 2)
