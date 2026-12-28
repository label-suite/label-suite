"""The IAA stand-in (iaa-calculation-interface clarification Q2).

Spec ``iaa-calculation`` "替身一律回「無法計算」且認得出來": every output type, listed on the
platform or not, gets "cannot be computed" and never a number, and the stand-in reads no
database.
"""

import re
import uuid
from dataclasses import replace
from typing import NoReturn, cast

import pytest
from sqlalchemy.orm import Session

from app.modules.task.iaa_calculation import IaaCalculator, IaaRequest, IaaRound
from app.modules.task.iaa_stand_in import StandInIaaCalculator
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG

ROUND = IaaRound(
    task_id=uuid.UUID(int=1),
    trial_round_id=uuid.UUID(int=2),
    task_run_id=uuid.UUID(int=3),
    config_version_id=uuid.UUID(int=4),
)


class _NoDatabase:
    """A session that fails the test as soon as anything uses it."""

    def __getattr__(self, name: str) -> NoReturn:
        raise AssertionError(f"the stand-in used the database session: {name}")


NO_DATABASE = cast(Session, _NoDatabase())


def _request(output_key: str = "probe_output", round_: IaaRound = ROUND) -> IaaRequest:
    return IaaRequest(
        round=round_, output_key=output_key, output_config={"key": output_key}, config={}
    )


def _digest(request: IaaRequest) -> str:
    return StandInIaaCalculator().calculate(NO_DATABASE, request).input_digest


@pytest.mark.parametrize("output_key", [*OUTPUT_TYPE_CATALOG.keys(), "probe_output"])
def test_every_output_type_is_uncomputable_and_marked_as_the_stand_in(output_key: str) -> None:
    calculator: IaaCalculator = StandInIaaCalculator()

    outcome = calculator.calculate(NO_DATABASE, _request(output_key))

    assert outcome.value is None
    assert outcome.uncomputable_reason == "stand_in"
    assert calculator.algorithm_version == "stand-in/1"


def test_the_digest_is_a_hex_sha256_that_repeats_for_the_same_input() -> None:
    assert re.fullmatch(r"[0-9a-f]{64}", _digest(_request()))
    assert _digest(_request()) == _digest(_request())


def test_the_digest_differs_by_round_run_config_version_and_output_type() -> None:
    other = uuid.UUID(int=9)
    digests = {
        _digest(_request()),
        _digest(_request(round_=replace(ROUND, trial_round_id=other))),
        _digest(_request(round_=replace(ROUND, task_run_id=other))),
        _digest(_request(round_=replace(ROUND, config_version_id=other))),
        _digest(_request("another_output")),
    }

    assert len(digests) == 5
