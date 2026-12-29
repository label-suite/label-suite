"""Why an answer cannot be changed, and which reason comes first (annotation-answer-lock D1, D2).

Whether another role in the task makes a submitted answer final is spec 04-02 §儲存草稿與提交
第 14 條, Q83: who has been an active reviewer or project leader of the task at any time since the
first submission cannot change the answer any more.
"""

import typing
import uuid
from datetime import UTC, datetime, timedelta
from itertools import product

import pytest
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.answer_lock_rules import (
    AnswerLock,
    LockFacts,
    OtherRole,
    final_by_role,
    first_lock,
)
from app.modules.task.service import answer_lock
from app.modules.task.service.answer_lock import LOCK_REFUSALS, AnswerLockReader, LockTarget
from app.modules.task.service.review_facts import ReviewLock
from app.modules.task.work_states import RunType

SUBMITTED = datetime(2027, 1, 4, 9, 0, tzinfo=UTC)
BEFORE = SUBMITTED - timedelta(microseconds=1)
AFTER = SUBMITTED + timedelta(microseconds=1)


@pytest.mark.parametrize("changed_at", [BEFORE, SUBMITTED, AFTER])
@pytest.mark.parametrize("submitted_at", [SUBMITTED, None])
def test_an_active_role_makes_it_final_whenever_it_began(
    changed_at: datetime, submitted_at: datetime | None
) -> None:
    """Before the first submission the question is whether it will be final after it."""
    assert final_by_role([OtherRole("active", changed_at)], submitted_at)


@pytest.mark.parametrize("status", ["disabled", "removed"])
@pytest.mark.parametrize(
    ("changed_at", "final"),
    [
        pytest.param(BEFORE, False, id="ended before"),
        pytest.param(SUBMITTED, True, id="ended at the same time"),
        pytest.param(AFTER, True, id="ended after"),
    ],
)
def test_a_role_that_ended_counts_when_it_was_active_at_the_submission(
    status: str, changed_at: datetime, final: bool
) -> None:
    assert final_by_role([OtherRole(status, changed_at)], SUBMITTED) is final


@pytest.mark.parametrize("status", ["disabled", "removed"])
def test_a_role_that_ended_does_not_count_before_the_first_submission(status: str) -> None:
    assert not final_by_role([OtherRole(status, AFTER)], None)


def test_a_role_disabled_before_and_removed_after_counts() -> None:
    """Scenario: 先停用後移除的誤差. The row only has the time of the removal."""
    assert final_by_role([OtherRole("removed", AFTER)], SUBMITTED)


@pytest.mark.parametrize("submitted_at", [SUBMITTED, None])
def test_an_invitation_and_no_other_role_never_count(submitted_at: datetime | None) -> None:
    assert not final_by_role([OtherRole("invited", AFTER)], submitted_at)
    assert not final_by_role([], submitted_at)


def test_one_of_several_roles_is_enough() -> None:
    ended, active = OtherRole("removed", BEFORE), OtherRole("active", BEFORE)

    assert final_by_role([ended, active], SUBMITTED)
    assert final_by_role([active, ended], SUBMITTED)
    assert not final_by_role([ended, ended], SUBMITTED)


FACTS = list(product((False, True), repeat=5))
"""Whether the run is in progress, the answer was submitted, a review was sent, the unit is
settled, and another role of the author makes it final."""


def _facts(run_type: RunType, *facts: bool) -> LockFacts:
    running, submitted, reviewed, finalized, final_by_role = facts
    return LockFacts(
        run_type=run_type,
        is_running=running,
        is_submitted=submitted,
        is_reviewed=reviewed,
        is_finalized=finalized,
        is_final_by_role=final_by_role,
    )


def _expected(run_type: RunType, *facts: bool) -> AnswerLock | None:
    """Return the reason as the table of the design has it, written the other way round."""
    running, submitted, reviewed, finalized, final_by_role = facts
    reasons: dict[AnswerLock, bool] = {
        "finalized": submitted and finalized and run_type == "official_run",
        "round_closed": not running,
        "in_review": submitted and (reviewed or finalized),
        "submission_final": submitted and final_by_role,
    }
    return next((reason for reason, holds in reasons.items() if holds), None)


@pytest.mark.parametrize("run_type", ["dry_run", "official_run"])
def test_every_combination_has_exactly_one_reason_or_none(run_type: RunType) -> None:
    """Scenario: 每一種組合恰好一個原因."""
    told = {facts: first_lock(_facts(run_type, *facts)) for facts in FACTS}

    assert told == {facts: _expected(run_type, *facts) for facts in FACTS}
    settled_ones = {"finalized"} if run_type == "official_run" else set()
    others = {"round_closed", "in_review", "submission_final", None}
    assert set(told.values()) == settled_ones | others


def test_the_first_reason_wins_when_all_of_them_hold() -> None:
    all_of_them = (False, True, True, True, True)

    assert first_lock(_facts("official_run", *all_of_them)) == "finalized"
    assert first_lock(_facts("dry_run", *all_of_them)) == "round_closed"
    assert first_lock(_facts("dry_run", True, True, True, True, True)) == "in_review"


def test_every_reason_has_a_refusal_of_its_own() -> None:
    assert set(LOCK_REFUSALS) == set(typing.get_args(AnswerLock.__value__))
    assert len({refusal.code for refusal in LOCK_REFUSALS.values()}) == len(LOCK_REFUSALS)


def _target(**changes: object) -> LockTarget:
    facts = {"is_running": True, "is_submitted": True, "is_final_by_role": False} | changes
    return LockTarget(uuid.UUID(int=2), "official_run", **facts)  # type: ignore[arg-type]


async def test_a_review_is_asked_about_only_once_the_answer_is_submitted(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Before that there is no unit, and how far others are with the item must not matter."""
    asked: list[uuid.UUID] = []

    async def settled(_db: AsyncSession, assignment_id: uuid.UUID) -> ReviewLock:
        asked.append(assignment_id)
        return ReviewLock(reviewed=True, finalized=True)

    monkeypatch.setattr(answer_lock, "review_lock", settled)
    db, locks = AsyncSession(), AnswerLockReader()

    assert await locks.reason(db, _target(is_submitted=False)) is None
    assert asked == []
    assert await locks.reason(db, _target()) == "finalized"
    assert asked == [uuid.UUID(int=2)]


async def test_a_review_that_cannot_be_asked_about_is_no_permission(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def broken(_db: AsyncSession, _assignment_id: uuid.UUID) -> ReviewLock:
        raise SQLAlchemyError

    monkeypatch.setattr(answer_lock, "review_lock", broken)

    with pytest.raises(SQLAlchemyError):
        await AnswerLockReader().reason(AsyncSession(), _target(is_running=False))
