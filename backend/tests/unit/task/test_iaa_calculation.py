"""The IAA calculation contract (iaa-calculation-interface design D5; system-design §計算介面).

Spec ``iaa-calculation`` "每種輸出類型得到一個確定結果" › "不合格的結果被拒絕", and the shape of
the reason codes and of the two errors: neither error carries text, so Celery's own retry
and failure records print nothing about the round (spec "沒有預期的錯誤只記代碼").
"""

import math
import pickle
import uuid
from typing import Any

import pytest

from app.modules.task.iaa_calculation import (
    CALCULATOR_UNAVAILABLE,
    COMPUTE_ROUND_IAA_TASK,
    INTERNAL_ERROR,
    OVERDUE,
    QUEUE_UNAVAILABLE,
    RETRIES_EXHAUSTED,
    ROUND_UNAVAILABLE,
    IaaOutcome,
    IaaTarget,
    IaaTicket,
    PermanentIaaError,
    TransientIaaError,
    attempt_key,
)

DIGEST = "0" * 64
ERRORS = pytest.mark.parametrize("error", [TransientIaaError, PermanentIaaError])
BAD_REASONS = ("", "Too Few", "too few", "1st", "_x", "too-few", "a" * 65, "stand_in\n", "é")


@pytest.mark.parametrize(
    ("value", "reason"),
    [
        pytest.param(math.nan, None, id="NaN"),
        pytest.param(math.inf, None, id="positive infinity"),
        pytest.param(0.82, "too_few_annotators", id="both"),
        pytest.param(None, None, id="neither"),
        pytest.param(None, "Too Few", id="malformed reason"),
        pytest.param(-math.inf, None, id="negative infinity"),
    ],
)
def test_an_outcome_that_is_not_one_definite_result_is_refused(
    value: float | None, reason: str | None
) -> None:
    with pytest.raises(ValueError):
        IaaOutcome(value=value, uncomputable_reason=reason, input_digest=DIGEST)


@pytest.mark.parametrize("value", [0.82, 0.0, -0.1, 1.0])
def test_a_finite_value_is_an_outcome_and_zero_is_a_value(value: float) -> None:
    outcome = IaaOutcome(value=value, uncomputable_reason=None, input_digest=DIGEST)

    assert outcome.value == value
    assert outcome.uncomputable_reason is None


@pytest.mark.parametrize("reason", ["too_few_annotators", "a", "a" * 64, "r2"])
def test_a_reason_code_alone_is_an_outcome_without_a_value(reason: str) -> None:
    outcome = IaaOutcome(value=None, uncomputable_reason=reason, input_digest=DIGEST)

    assert outcome.value is None
    assert outcome.uncomputable_reason == reason


@pytest.mark.parametrize("reason", BAD_REASONS)
def test_a_malformed_reason_is_refused_by_outcomes_and_errors(reason: str) -> None:
    with pytest.raises(ValueError):
        IaaOutcome(value=None, uncomputable_reason=reason, input_digest=DIGEST)
    for error in (TransientIaaError, PermanentIaaError):
        with pytest.raises(ValueError):
            error(reason)


def test_a_refused_reason_is_not_echoed() -> None:
    with pytest.raises(ValueError) as excinfo:
        PermanentIaaError("CANARY-answer-text")

    assert "CANARY-answer-text" not in str(excinfo.value)


def test_what_an_outcome_does_not_say_is_empty() -> None:
    outcome = IaaOutcome(value=0.5, uncomputable_reason=None, input_digest=DIGEST)

    assert (outcome.std, outcome.annotator_count, outcome.item_count) == (None, None, None)
    assert outcome.targets == ()


@pytest.mark.parametrize("number", [math.nan, math.inf, -math.inf])
def test_a_spread_or_a_target_that_is_no_number_is_refused(number: float) -> None:
    with pytest.raises(ValueError, match="finite"):
        IaaOutcome(value=0.5, uncomputable_reason=None, input_digest=DIGEST, std=number)
    with pytest.raises(ValueError, match="finite"):
        IaaTarget(status="computed", value=number, uncomputable_reason=None, dimension="d")


@pytest.mark.parametrize(
    "wrong",
    [
        {"status": "computed", "value": None, "uncomputable_reason": None, "dimension": "d"},
        {"status": "uncomputable", "value": 0.5, "uncomputable_reason": "a", "dimension": "d"},
        {"status": "excluded", "value": None, "uncomputable_reason": None, "path": ("a",)},
        {"status": "uncomputable", "value": None, "uncomputable_reason": "A b", "dimension": "d"},
        {"status": "computed", "value": 0.5, "uncomputable_reason": None},
        {
            "status": "computed",
            "value": 0.5,
            "uncomputable_reason": None,
            "dimension": "CANARY",
            "path": ("CANARY",),
        },
    ],
)
def test_a_target_is_one_label_or_one_dimension_with_one_result(wrong: dict[str, Any]) -> None:
    with pytest.raises(ValueError) as excinfo:
        IaaTarget(**wrong)

    assert "CANARY" not in str(excinfo.value)


def test_a_target_does_not_show_its_name() -> None:
    target = IaaTarget(status="computed", value=0.5, uncomputable_reason=None, path=("CANARY",))

    assert "CANARY" not in repr(target)


@ERRORS
def test_an_error_carries_its_reason_but_no_text(
    error: type[TransientIaaError] | type[PermanentIaaError],
) -> None:
    raised = error("unsupported_shape")

    assert raised.reason == "unsupported_shape"
    assert raised.args == ()
    assert str(raised) == ""


@ERRORS
def test_an_error_survives_pickling_between_worker_processes(
    error: type[TransientIaaError] | type[PermanentIaaError],
) -> None:
    copy = pickle.loads(pickle.dumps(error("unsupported_shape")))  # noqa: S301 - own bytes

    assert type(copy) is error
    assert copy.reason == "unsupported_shape"
    assert copy.args == ()


def test_the_two_errors_are_told_apart() -> None:
    assert not issubclass(TransientIaaError, PermanentIaaError)
    assert not issubclass(PermanentIaaError, TransientIaaError)


def test_the_failure_codes_are_the_fixed_vocabulary_and_well_formed() -> None:
    codes = (
        QUEUE_UNAVAILABLE,
        CALCULATOR_UNAVAILABLE,
        ROUND_UNAVAILABLE,
        RETRIES_EXHAUSTED,
        OVERDUE,
        INTERNAL_ERROR,
    )

    assert codes == (
        "queue_unavailable",
        "calculator_unavailable",
        "round_unavailable",
        "retries_exhausted",
        "overdue",
        "internal_error",
    )
    assert [PermanentIaaError(code).reason for code in codes] == list(codes)


def test_the_attempt_key_numbers_the_attempts_of_a_run() -> None:
    assert [attempt_key(attempt) for attempt in (1, 2, 12)] == ["iaa:1", "iaa:2", "iaa:12"]


def test_the_task_name_is_the_module_path_celery_registers() -> None:
    assert COMPUTE_ROUND_IAA_TASK == "app.modules.task.tasks.compute_round_iaa"


def test_a_ticket_tells_a_new_job_from_an_existing_one() -> None:
    submission_id = uuid.uuid4()

    assert IaaTicket(submission_id, created=True) != IaaTicket(submission_id, created=False)
