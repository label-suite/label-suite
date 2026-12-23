"""Whether another role in the task makes a submitted answer final (annotation-submission D3).

Spec 04-02 §儲存草稿與提交 第 14 條, Q83: who has been an active reviewer or project leader of the
task at any time since the first submission cannot change the answer any more.
"""

import uuid
from datetime import UTC, datetime, timedelta

import pytest

from app.modules.task.answer_lock_rules import OtherRole, final_by_role
from app.modules.task.repository import AnnotationRecordRow
from app.modules.task.service.answer_lock import AnswerLockReader, AnswerTarget
from app.modules.task.service.run_progress_reader import RunningRun
from app.modules.task.work_states import AnnotationRecordStatus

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


RUN = uuid.UUID(int=1)
TARGET = AnswerTarget(assignment_id=uuid.UUID(int=2), run_id=RUN)


RUNNING = RunningRun(RUN, "dry_run")
REVIEWER = OtherRole("active", BEFORE)


def _record(status: AnnotationRecordStatus) -> AnnotationRecordRow:
    submitted_at = SUBMITTED if status == "submitted" else None
    return AnnotationRecordRow(
        uuid.UUID(int=4), uuid.UUID(int=5), status, {}, 1, BEFORE, submitted_at
    )


@pytest.mark.parametrize(
    ("record", "others"),
    [
        (None, [REVIEWER]),
        (_record("saved"), [REVIEWER]),
        (_record("submitted"), []),
        (_record("submitted"), [OtherRole("removed", BEFORE)]),
    ],
    ids=["none yet", "a draft", "no other role", "a role that ended before"],
)
def test_an_answer_can_be_written_while_its_run_is_in_progress(
    record: AnnotationRecordRow | None, others: list[OtherRole]
) -> None:
    assert AnswerLockReader().reason(TARGET, RUNNING, record, others) is None


def test_a_submitted_answer_of_a_reviewer_is_final() -> None:
    reason = AnswerLockReader().reason(TARGET, RUNNING, _record("submitted"), [REVIEWER])

    assert reason == "submission_final"


@pytest.mark.parametrize(
    "running", [None, RunningRun(uuid.UUID(int=3), "official_run")], ids=["none", "another"]
)
def test_a_run_that_is_over_comes_before_every_other_reason(running: RunningRun | None) -> None:
    for record in (None, _record("submitted")):
        assert AnswerLockReader().reason(TARGET, running, record, [REVIEWER]) == "round_closed"
