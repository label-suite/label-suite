"""Saving a reviewer's decisions (system-design §存一次).

Covers "每一次變更決策都存成草稿", "只有自己待審的單位存得進草稿", "兩個視窗不互相覆寫" and
"答案改過的那幾種不還原" of the spec review-draft.

What two connections do at the same time is in ``test_review_draft_race.py``.
"""

import json
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import Engine, event, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import AnnotationHistoryEvent
from app.modules.task.models.review_drafts import AnnotationReviewDraft
from tests.support.annotation_list import exclude_slot, ok_data
from tests.support.annotation_writes import label, output
from tests.support.history import Person, add_person, membership_status
from tests.support.leak_scan import sent_statements
from tests.support.review_floor import Floor, add_floor
from tests.support.review_units import give_unit, review_unit
from tests.support.review_workspace import (
    DRAFT,
    MARK,
    NOBODYS_UNIT,
    Reviewer,
    as_reviewer,
    decision,
    draft_body,
)
from tests.support.task_authz import assert_status

pytestmark = pytest.mark.integration

ONE, TWO = "single_label", "multi_label"
MANY = output(TWO, {"paths": [["emotion"], ["surprise"]]})
NONE = "none"


async def _floor(client: httpx.AsyncClient, db: AsyncSession, **how: Any) -> tuple[Floor, Reviewer]:
    """Return a dry run with one submitted unit of its first reviewer."""
    how = {"reviewers": 2, "slots": 1, "kind": "dry_run", "outputs": (ONE, TWO)} | how
    floor = await add_floor(client, db, **how)
    jia = await as_reviewer(client, floor, floor.reviewers[0])
    for slot in floor.slots:
        assert (await floor.write(slot, label(), MANY)).status_code == 200
        await give_unit(db, slot, jia.member)
    return floor, jia


async def _marks(jia: Reviewer, unit: uuid.UUID) -> dict[str, str]:
    outputs = (await jia.unit(unit))["answer"]["outputs"]
    return {each["outputType"]: each["answerMark"] for each in outputs}


async def _saved(jia: Reviewer, unit: uuid.UUID, *decisions: Any, revision: str) -> str:
    """Save and return the new revision, the only thing that is answered."""
    data = ok_data(await jia.save(unit, *decisions, revision=revision))
    assert set(data) == {"revision"}
    found: str = data["revision"]
    return found


async def _rows(db: AsyncSession) -> list[AnnotationReviewDraft]:
    await db.rollback()
    draft = AnnotationReviewDraft
    found = await db.scalars(
        select(draft).order_by(draft.updated_at, draft.id).execution_options(populate_existing=True)
    )
    return list(found)


def _shown(chosen: dict[str, Any]) -> dict[str, Any]:
    """Return a decision as it is read back."""
    return {name: value for name, value in chosen.items() if name != "answerMark"}


async def test_what_was_decided_is_there_again(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 決策草稿能還原, then changed; each save takes the place of the one before."""
    floor, jia = await _floor(client, account_db)
    [unit] = floor.slots
    marks = await _marks(jia, unit)
    accepted = decision(ONE, "accept", mark=marks[ONE])
    doubtful = decision(TWO, "bypass", reason="語氣不明😀", mark=marks[TWO])

    first = await _saved(jia, unit, accepted, doubtful, revision=NONE)
    whole = (await jia.unit(unit))["draft"]
    reworded = doubtful | {"reason": "還是不明"}
    second = await _saved(jia, unit, accepted, reworded, revision=first)

    assert whole == {
        "revision": first,
        "decisions": [_shown(accepted), _shown(doubtful)],
        "outdatedCount": 0,
    }
    assert (await jia.unit(unit))["draft"]["decisions"] == [_shown(accepted), _shown(reworded)]
    [row] = await _rows(account_db)
    assert (row.version, row.reviewer_membership_id, row.assignment_id) == (2, jia.member, unit)
    assert (row.task_id, row.run_id, row.invalidated_at) == (
        floor.ready.id,
        floor.work.run_id,
        None,
    )
    assert first != second
    assert await account_db.scalar(select(func.count()).select_from(AnnotationHistoryEvent)) == 1


async def test_what_was_taken_back_is_saved_too(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 取消也存得下來, down to the last one."""
    floor, jia = await _floor(client, account_db)
    [unit] = floor.slots
    marks = await _marks(jia, unit)
    both = [decision(kind, mark=marks[kind]) for kind in (ONE, TWO)]

    revision = await _saved(jia, unit, *both, revision=NONE)
    revision = await _saved(jia, unit, both[1], revision=revision)
    assert (await jia.unit(unit))["draft"]["decisions"] == [_shown(both[1])]
    revision = await _saved(jia, unit, revision=revision)

    draft = (await jia.unit(unit))["draft"]
    assert draft == {"revision": revision, "decisions": [], "outdatedCount": 0}


async def test_the_order_of_the_settings_is_kept_whatever_was_sent(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The same decisions in another order are the same content."""
    floor, jia = await _floor(client, account_db)
    [unit] = floor.slots
    marks = await _marks(jia, unit)
    both = [decision(kind, mark=marks[kind]) for kind in (ONE, TWO)]

    first = await _saved(jia, unit, *both[::-1], revision=NONE)

    assert await _saved(jia, unit, *both, revision="another") == first
    assert [each["outputType"] for each in (await jia.unit(unit))["draft"]["decisions"]] == [
        ONE,
        TWO,
    ]


@contextmanager
def _transactions(engine: Engine) -> Iterator[list[list[str]]]:
    """Collect every statement the engine sends, by the transaction it belongs to."""
    seen: list[list[str]] = [[]]

    def record(_conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        seen[-1].append(" ".join(statement.split()))

    def end(_conn: Any) -> None:
        seen.append([])

    listeners = (("before_cursor_execute", record), ("commit", end), ("rollback", end))
    for name, listener in listeners:
        event.listen(engine, name, listener)
    try:
        yield seen
    finally:
        for name, listener in listeners:
            event.remove(engine, name, listener)


# --- 每一種不能存的單位 -----------------------------------------------------------------


async def test_every_unit_that_takes_no_decisions(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 每一種不能存的單位; the sizes are in ``test_review_authorization.py``."""
    db = account_db
    floor, jia = await _floor(client, db, slots=5, pending=[0])
    foreign, disputed, settled, excluded, own = floor.slots
    await give_unit(db, foreign, floor.reviewers[1])
    await review_unit(db, disputed, jia.member)
    await review_unit(db, settled, jia.member, settled=True)
    await exclude_slot(db, excluded)
    outside = await add_person(db, floor.ready.id, "reviewer")
    off = await as_reviewer(client, floor, outside.membership_id)

    async def refused(who: Reviewer, unit: object, *sent: Any, **how: Any) -> tuple[int, str]:
        response = await who.save(unit, *sent, revision=NONE, **how)
        body = assert_status(response, response.status_code, response.json()["code"])
        assert "CANARY" not in response.text
        assert str(jia.member) not in response.text
        assert body["errors"] is None or response.status_code == 422
        return response.status_code, body["code"]

    closed = (409, "REVIEW_UNIT_NOT_REVIEWABLE")
    assert [await refused(jia, unit) for unit in (foreign, disputed, settled)] == [closed] * 3
    assert await refused(off, own) == closed
    missing = (404, "NOT_FOUND")
    assert await refused(jia, own, runType="official_run") == missing
    for unit in (excluded, NOBODYS_UNIT, "CANARY"):
        assert await refused(jia, unit) == missing
    unread = (422, "VALIDATION_FAILED")
    good = decision(ONE)
    for sent in (
        [decision("CANARY")],
        [decision("free_text")],
        [good, good],
        [decision(ONE, "modify", reason="長" * 501)],
    ):
        assert await refused(jia, own, *sent) == unread
        # The unit comes first, so nothing is told of what was wrong.
    assert await refused(jia, foreign, decision("CANARY")) == closed
    assert await _rows(db) == []


async def test_what_is_wrong_with_the_decisions_is_named_by_its_place(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    floor, jia = await _floor(client, account_db)

    response = await jia.save(
        floor.slots[0], decision(ONE), decision("CANARY"), decision(ONE), revision=NONE
    )

    body = assert_status(response, 422, "VALIDATION_FAILED")
    assert [(error["field"], error["code"]) for error in body["errors"]] == [
        ("decisions.1.outputType", "unknown_option"),
        ("decisions.2.outputType", "duplicate"),
    ]
    assert "CANARY" not in response.text


async def test_five_hundred_characters_are_taken_whatever_they_are(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Counted in code points, so an emoji is one."""
    floor, jia = await _floor(client, account_db)
    [unit] = floor.slots
    reason = "😀" * 500
    mark = (await _marks(jia, unit))[ONE]

    await _saved(jia, unit, decision(ONE, "modify", reason=reason, mark=mark), revision=NONE)

    assert (await jia.unit(unit))["draft"]["decisions"][0]["reason"] == reason


async def test_an_item_he_still_has_to_annotate_takes_none_and_keeps_what_is_there(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """The refusal reads nothing of the unit and takes no lock."""
    floor, jia = await _floor(client, account_db)
    [unit] = floor.slots
    revision = await _saved(jia, unit, decision(ONE), revision=NONE)
    await jia.owes(unit)

    with sent_statements(app.state.engine.sync_engine) as sent:
        response = await jia.save(unit, decision(TWO), revision=revision)

    assert_status(response, 409, "REVIEW_OWN_ITEM_PENDING")
    assert not [each for each in sent if "annotation_review_" in each]
    assert not [each for each in sent if each.startswith(("UPDATE", "INSERT"))]
    [row] = await _rows(account_db)
    assert row.version == 1


async def test_a_refusal_takes_no_lock_and_a_save_begins_with_it(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """先以只讀決定: the lock is the first statement of the transaction that writes."""
    floor, jia = await _floor(client, account_db, slots=2)
    mine, foreign = floor.slots
    await give_unit(account_db, foreign, floor.reviewers[1])
    engine = app.state.engine.sync_engine

    with _transactions(engine) as refused:
        await jia.save(foreign, revision=NONE)
    with _transactions(engine) as saved:
        await _saved(jia, mine, decision(ONE), revision=NONE)

    def writes(sent: list[str]) -> list[str]:
        return [" ".join(each.split()[:2]) for each in sent if each.startswith(("UPD", "INS"))]

    assert [writes(each) for each in refused] == [[]] * len(refused)
    [writing] = [each for each in saved if writes(each)]
    assert writes(writing) == ["UPDATE annotation_review_unit", "INSERT INTO"]
    assert writing[0].startswith("UPDATE annotation_review_unit SET review_version=")
    # What was read before has to be asked again after the lock.
    looks = [each for each in saved if any("task_reviewer_roster_member" in one for one in each)]
    assert len(looks) == 2
    assert looks[1] is writing


# --- 修訂記號 ---------------------------------------------------------------------------


async def test_the_same_content_again_is_no_conflict_and_writes_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 重送同一份不算衝突: the answer to the first one was lost."""
    floor, jia = await _floor(client, account_db)
    [unit] = floor.slots
    first = await _saved(jia, unit, decision(ONE), revision=NONE)
    [before] = [(row.version, row.updated_at) for row in await _rows(account_db)]

    assert await _saved(jia, unit, decision(ONE), revision=NONE) == first
    assert await _saved(jia, unit, decision(ONE), revision=first) == first
    assert [(row.version, row.updated_at) for row in await _rows(account_db)] == [before]


async def test_a_window_that_has_seen_an_older_draft_overwrites_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    floor, jia = await _floor(client, account_db)
    [unit] = floor.slots
    first = await _saved(jia, unit, decision(ONE), revision=NONE)
    newer = decision(ONE, "modify", reason="CANARY-newer")
    second = await _saved(jia, unit, newer, revision=first)

    for revision in (NONE, first, "CANARY"):
        response = await jia.save(unit, decision(TWO), revision=revision)
        assert_status(response, 409, "REVIEW_DRAFT_CONFLICT")
        assert "CANARY" not in response.text
        assert second not in response.text

    [row] = await _rows(account_db)
    assert (row.version, row.decision_payload["decisions"][0]["reason"]) == (2, "CANARY-newer")


async def test_after_the_unit_went_and_came_back_the_old_revision_is_none(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 換人又換回來後舊的記號無效, through the real change of a member."""
    db = account_db
    floor, jia = await _floor(client, db)
    [unit] = floor.slots
    old = await _saved(jia, unit, decision(ONE, mark=MARK), revision=NONE)
    assert (await floor.set_status(jia.member, "disabled")).status_code == 200
    assert (await floor.set_status(jia.member, "active")).status_code == 200
    assert await floor.given(unit) == [1]
    await give_unit(db, unit, jia.member)

    refused = await jia.save(unit, decision(TWO), revision=old)
    assert_status(refused, 409, "REVIEW_DRAFT_CONFLICT")
    assert (await jia.unit(unit))["draft"]["revision"] == NONE
    new = await _saved(jia, unit, decision(TWO), revision=NONE)

    assert new.endswith(":1") and old.endswith(":1") and new != old
    assert sorted(row.invalidated_at is None for row in await _rows(db)) == [False, True]
    assert_status(await jia.save(unit, revision=old), 409, "REVIEW_DRAFT_CONFLICT")


# --- 答案改過的那幾種 -------------------------------------------------------------------


async def test_only_the_one_whose_answer_changed_has_to_be_done_again(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 只有改過的那一種要重新做, until he has decided on it anew."""
    floor, jia = await _floor(client, account_db)
    [unit] = floor.slots
    marks = await _marks(jia, unit)
    both = [decision(kind, mark=marks[kind]) for kind in (ONE, TWO)]
    revision = await _saved(jia, unit, *both, revision=NONE)
    await floor.write(unit, label("neutral"), MANY)

    draft = (await jia.unit(unit))["draft"]
    assert (draft["decisions"], draft["outdatedCount"]) == ([_shown(both[1])], 1)
    # An old window goes on with the answer it shows: it is taken, and still not restored.
    revision = await _saved(jia, unit, both[0], both[1] | {"edited": True}, revision=revision)
    draft = (await jia.unit(unit))["draft"]
    assert (len(draft["decisions"]), draft["outdatedCount"]) == (1, 1)
    anew = decision(ONE, mark=(await _marks(jia, unit))[ONE])
    await _saved(jia, unit, anew, both[1], revision=revision)

    draft = (await jia.unit(unit))["draft"]
    assert (len(draft["decisions"]), draft["outdatedCount"]) == (2, 0)


async def test_nobody_saves_after_losing_the_role(
    client: httpx.AsyncClient, account_db: AsyncSession, caplog: pytest.LogCaptureFixture
) -> None:
    floor, jia = await _floor(client, account_db)
    [unit] = floor.slots
    person = Person(jia.user_id, "", jia.member, "reviewer")
    await membership_status(account_db, person, "disabled")

    response = await jia.save(unit, decision(ONE, "modify", reason="CANARY"), revision=NONE)

    assert_status(response, 404, "NOT_FOUND")
    assert await _rows(account_db) == []
    assert "CANARY" not in caplog.text


async def test_a_body_that_is_not_read_the_same_is_the_whole_draft(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Only the four keys and the mark are stored, whatever spelling the JSON has."""
    floor, jia = await _floor(client, account_db)
    body = json.dumps(draft_body([decision(ONE, "modify", reason="é")]), ensure_ascii=False)

    sent = await jia.ask(DRAFT, unit=floor.slots[0], content=body.encode())

    assert sent.status_code == 200
    [row] = await _rows(account_db)
    assert row.decision_payload == {
        "decisions": [
            {
                "output_key": ONE,
                "decision": "modify",
                "reason": "é",
                "edited": False,
                "answer_mark": MARK,
            }
        ]
    }
