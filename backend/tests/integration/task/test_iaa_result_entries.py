"""What a computed round stores for each output type (iaa-computing D8, D9).

Spec ``iaa-calculation`` 「新的輸出類型不改計算流程就能算」 and 「沒有可用的算法時記為算失敗」: the
second version of the result, and which output types are left out of it or fail the round.
"""

from collections.abc import Iterator
from datetime import timedelta
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.celery_app import LabelSuiteCelery, worker_session
from app.modules.task.iaa_calculation import IaaOutcome, IaaTarget, PermanentIaaError
from app.modules.task.iaa_calculators import IaaCalculatorSelector
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG, OutputTypeCatalog
from app.modules.task.service import IaaComputationService, IaaRunOutcome
from app.modules.task.service.iaa_registry import IAA_CALCULATORS
from tests.conftest import make_test_database_settings
from tests.support.iaa import (
    REQUESTED,
    RoundCase,
    ScriptedCalculator,
    add_iaa_task,
    add_job,
    add_round,
    round_state,
    scripted_selector,
    value,
    worker_app,
)
from tests.support.output_entries import LABELS_ANSWER

pytestmark = pytest.mark.integration

METRIC = {"name": {"zh-TW": "指標", "en": "Metric"}}


def _registered(key: str, **extra: Any) -> dict[str, Any]:
    names = {"zh-TW": "名稱", "en": "Name"}
    return {"key": key, "group": "single", "name": names, **LABELS_ANSWER, **extra}


@pytest.fixture
def worker(tmp_path: Path, account_db: AsyncSession) -> Iterator[LabelSuiteCelery]:
    with worker_app(make_test_database_settings(tmp_path)) as app:
        yield app


async def _case(db: AsyncSession, *outputs: str) -> RoundCase:
    task_id, member_id = await add_iaa_task(db, outputs=outputs)
    return await add_round(db, task_id, member_id)


def _run(app: LabelSuiteCelery, selector: IaaCalculatorSelector, job_id: Any) -> IaaRunOutcome:
    with worker_session(app) as db:
        now = REQUESTED + timedelta(minutes=5)
        return IaaComputationService(db, selector, clock=lambda: now).run(job_id, "message-1")


async def test_everything_a_measure_says_is_stored(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """The second version of the result: the spread, the counts and each target."""
    case = await _case(account_db, "alpha")
    job_id = await add_job(account_db, case)
    outcome = IaaOutcome(
        value=0.5,
        uncomputable_reason=None,
        input_digest="a" * 64,
        std=0.25,
        annotator_count=3,
        item_count=7,
        targets=(
            IaaTarget("computed", 0.5, None, path=("A", "B"), positive_count=6),
            IaaTarget("excluded", None, "rare_label", path=("C",), positive_count=0),
            IaaTarget("uncomputable", None, "no_variation", dimension="d"),
        ),
    )

    _run(worker, scripted_selector(ScriptedCalculator([outcome]), "alpha"), job_id)

    result = (await round_state(account_db, case)).result
    assert result is not None
    (entry,) = result.outputs
    assert (entry["std"], entry["annotator_count"], entry["item_count"]) == (0.25, 3, 7)
    assert entry["targets"] == [
        {
            "path": ["A", "B"],
            "status": "computed",
            "value": 0.5,
            "uncomputable_reason": None,
            "positive_count": 6,
        },
        {
            "path": ["C"],
            "status": "excluded",
            "value": None,
            "uncomputable_reason": "rare_label",
            "positive_count": 0,
        },
        {
            "dimension": "d",
            "status": "uncomputable",
            "value": None,
            "uncomputable_reason": "no_variation",
        },
    ]


async def test_an_output_type_without_an_automatic_measure_leaves_nothing(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """Scenario: 沒有自動指標的輸出類型不列入計算, the computing half."""
    catalog = OutputTypeCatalog.from_entries(
        [
            _registered("alpha", iaa_calculator="scripted", iaa_metric=METRIC),
            _registered("without", iaa_metric=None),
            _registered("beta", iaa_calculator="scripted", iaa_metric=METRIC),
        ]
    )
    calculator = ScriptedCalculator([value(0.1), value(0.2)])
    selector = IaaCalculatorSelector(catalog, {"scripted": calculator}, stand_in_enabled=False)
    case = await _case(account_db, "alpha", "without", "beta")
    job_id = await add_job(account_db, case)

    assert _run(worker, selector, job_id) is IaaRunOutcome.DONE

    result = (await round_state(account_db, case)).result
    assert result is not None
    assert [(e["output_key"], e["value"]) for e in result.outputs] == [
        ("alpha", 0.1),
        ("beta", 0.2),
    ]


async def test_a_round_of_nothing_but_free_text_is_done(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """Scenario: 只有自由文字的回合也是算完, the computing half."""
    case = await _case(account_db, "free_text")
    job_id = await add_job(account_db, case)
    selector = IaaCalculatorSelector(OUTPUT_TYPE_CATALOG, IAA_CALCULATORS, stand_in_enabled=False)

    assert _run(worker, selector, job_id) is IaaRunOutcome.DONE

    state = await round_state(account_db, case)
    assert state.status == "done"
    assert state.result is not None
    assert (state.result.algorithm_version, state.result.outputs) == ("none", [])


@pytest.mark.parametrize("output_key", ["measured", "probe_output"])
async def test_no_calculator_is_a_permanent_failure(
    worker: LabelSuiteCelery, account_db: AsyncSession, output_key: str
) -> None:
    """Scenario: 沒有可用的算法時記為算失敗 (the service half)."""
    case = await _case(account_db, output_key)
    job_id = await add_job(account_db, case)
    catalog = OutputTypeCatalog.from_entries([_registered("measured", iaa_metric=METRIC)])
    selector = IaaCalculatorSelector(catalog, {}, stand_in_enabled=False)

    with pytest.raises(PermanentIaaError) as caught:
        _run(worker, selector, job_id)

    assert caught.value.reason == "calculator_unavailable"
    assert (await round_state(account_db, case)).result is None
