"""What the overview says of a round whose agreement was computed from real answers (iaa-computing
5.2).

Spec ``iaa-measures`` 「概覽由真正的作答得到數值與結果」 and 「剛好等於門檻時不受尾數誤差影響」.
How the overview words and judges a value is held by ``test_task_overview_agreement.py``; here
every value comes from answers, through the shipped measures, read by a project leader through
the real route.
"""

from collections.abc import Iterator, Mapping, Sequence
from pathlib import Path
from typing import Any

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.celery_app import LabelSuiteCelery
from app.modules.task.models import TaskTrialIaaResult
from tests.conftest import make_test_database_settings
from tests.support.iaa import worker_app
from tests.support.iaa_answers import (
    AnsweredRound,
    Sent,
    add_answered_round,
    computed,
    paths,
    scores,
    spans,
)
from tests.support.publications import overview_path
from tests.support.task_list import Role, sign_in

pytestmark = pytest.mark.integration

LABEL, ENTITY = "single_label", "entity_recognition"
SCORE, SEQUENCE, TEXT = "single_dimension", "sequence_tagging", "free_text"
LEADER = "overview-leader@example.com"

type Item = Mapping[str, Any]
type Judged = tuple[str, float | None, bool | None]


@pytest.fixture
def worker(tmp_path: Path, account_db: AsyncSession) -> Iterator[LabelSuiteCelery]:
    with worker_app(make_test_database_settings(tmp_path)) as app:
        yield app


def _marked(*starts: int) -> dict[str, Any]:
    """Return a value of marks of one character each."""
    return spans(*((start, start + 1, "PER") for start in starts))


# What three annotators gave to two items, by what comes of it.
SAME_LABELS = [dict.fromkeys("abc", paths(label)) for label in ("positive", "negative")]
SAME_MARKS = [dict.fromkeys("abc", _marked(start)) for start in (0, 1)]
OTHER_MARKS = [{"a": _marked(0, 1), "b": _marked(0, 2), "c": _marked(0, 3)}] * 2
SAME_SCORES = [dict.fromkeys("abc", scores(quality=3))] * 2


async def _answered(
    db: AsyncSession, given: Mapping[str, Sequence[Item]], **more: Any
) -> AnsweredRound:
    """Write a round; ``given`` has for each output type what everybody gave to each item."""
    count = len(next(iter(given.values())))
    people = next(iter(given.values()))[0]
    # Whoever gave nothing to an item said "unable to determine".
    items = [
        {name: Sent({key: items[at].get(name) for key, items in given.items()}) for name in people}
        for at in range(count)
    ]
    settings = {SCORE: {"dimension_name": "quality", "min": 0, "max": 10}} if SCORE in given else {}
    return await add_answered_round(db, items, outputs=tuple(given), settings=settings, **more)


async def _shown(
    client: httpx.AsyncClient,
    db: AsyncSession,
    worker: LabelSuiteCelery,
    given: Mapping[str, Sequence[Item]],
    **more: Any,
) -> dict[str, Any]:
    """Compute a round of these answers and return its agreement as the overview tells it."""
    made = await _answered(db, given, **more)
    await computed(worker, db, made)
    return await _overview(client, db, made)


async def _overview(
    client: httpx.AsyncClient, db: AsyncSession, made: AnsweredRound
) -> dict[str, Any]:
    leader = await sign_in(client, db, LEADER, Role(made.case.task_id, "project_leader"))
    response = await leader.request("GET", overview_path(made.case.task_id))
    assert response.status_code == 200, response.text
    (trial,) = response.json()["data"]["rounds"]
    assert trial["iaaStatus"] in ("computed", "uncomputable")
    agreement: dict[str, Any] = trial["agreement"]
    return agreement


def _counts(agreement: Mapping[str, Any]) -> tuple[str, int, int]:
    return agreement["result"], agreement["metCount"], agreement["thresholdCount"]


def _judged(agreement: Mapping[str, Any]) -> list[Judged]:
    return [(each["status"], each["value"], each["met"]) for each in agreement["outputs"]]


async def test_one_of_several_output_types_is_below_its_threshold(
    client: httpx.AsyncClient, account_db: AsyncSession, worker: LabelSuiteCelery
) -> None:
    """[03-03-S370] Scenario: 好幾種輸出類型有一種低於門檻."""
    agreement = await _shown(
        client,
        account_db,
        worker,
        {LABEL: SAME_LABELS, ENTITY: OTHER_MARKS, SCORE: SAME_SCORES, SEQUENCE: SAME_MARKS},
    )

    assert _counts(agreement) == ("failed", 1, 3)
    assert _judged(agreement) == [
        ("computed", 1.0, True),
        ("computed", 0.5, False),
        ("uncomputable", None, None),
        ("computed", 1.0, None),
    ]


@pytest.mark.parametrize(
    ("given", "counts", "judged"),
    [
        pytest.param(
            {LABEL: SAME_LABELS, ENTITY: SAME_MARKS},
            ("passed", 2, 2),
            [("computed", 1.0, True), ("computed", 1.0, True)],
            id="both reached",
        ),
        pytest.param(
            {LABEL: SAME_LABELS, SCORE: SAME_SCORES},
            ("undetermined", 1, 2),
            [("computed", 1.0, True), ("uncomputable", None, None)],
            id="one without a value",
        ),
        pytest.param(
            {SEQUENCE: SAME_MARKS, TEXT: [dict.fromkeys("abc", {"text": "made up"})] * 2},
            ("undetermined", 0, 0),
            [("computed", 1.0, None), ("not_measured", None, None)],
            id="no threshold at all",
        ),
    ],
)
async def test_none_is_below_its_threshold(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    worker: LabelSuiteCelery,
    given: Mapping[str, Sequence[Item]],
    counts: tuple[str, int, int],
    judged: list[Judged],
) -> None:
    """[03-03-S371] Scenario: 沒有一種低於門檻時的結果."""
    agreement = await _shown(client, account_db, worker, given)

    assert (_counts(agreement), _judged(agreement)) == (counts, judged)


@pytest.mark.parametrize(
    ("given", "result", "judged"),
    [
        pytest.param({LABEL: SAME_LABELS}, "passed", ("computed", 1.0, True), id="reached"),
        pytest.param({ENTITY: OTHER_MARKS}, "failed", ("computed", 0.5, False), id="below"),
        pytest.param(
            {SCORE: SAME_SCORES}, "undetermined", ("uncomputable", None, None), id="no value"
        ),
        pytest.param(
            {SEQUENCE: SAME_MARKS}, "undetermined", ("computed", 1.0, None), id="no threshold"
        ),
    ],
)
async def test_a_single_output_type(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    worker: LabelSuiteCelery,
    given: Mapping[str, Sequence[Item]],
    result: str,
    judged: Judged,
) -> None:
    """[03-03-S376] Scenario: 只有一種輸出類型時的 IAA."""
    agreement = await _shown(client, account_db, worker, given)

    assert agreement["result"] == result
    assert _judged(agreement) == [judged]


@pytest.mark.parametrize(
    ("items", "value", "std"),
    [
        pytest.param([{"a": _marked(0, 1), "b": _marked(0, 2)}] * 2, 0.5, None, id="two people"),
        # The pairs have 1, 0 and 0: the mean is 1/3 and the deviation sqrt(1/3).
        pytest.param(
            [{"a": _marked(0), "b": _marked(0), "c": _marked(1)}] * 2,
            0.333333333333,
            0.57735026919,
            id="three people",
        ),
        pytest.param([{"a": _marked(0)}] * 2, None, None, id="no value"),
    ],
)
async def test_the_deviation_between_pairs(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    worker: LabelSuiteCelery,
    items: Sequence[Item],
    value: float | None,
    std: float | None,
) -> None:
    """[03-03-S372] 只有兩位標記員時沒有標準差: one pair has none, and neither has no value."""
    agreement = await _shown(client, account_db, worker, {ENTITY: items})

    (entry,) = agreement["outputs"]
    assert (entry["value"], entry["std"]) == (value, std)


async def test_exactly_the_threshold_reaches_it(
    client: httpx.AsyncClient, account_db: AsyncSession, worker: LabelSuiteCelery
) -> None:
    """Scenario: 剛好等於門檻, the first round: every pair has four of five in common."""
    common = range(4)
    items = [
        {name: _marked(*common, last) for name, last in (("a", 4), ("b", 5), ("c", 6))},
        {"a": _marked(0)},
    ]

    agreement = await _shown(client, account_db, worker, {ENTITY: items})

    (entry,) = agreement["outputs"]
    assert (entry["value"], entry["threshold"], entry["met"]) == (0.8, 0.8, True)


async def test_what_only_looks_like_the_threshold_does_not_reach_it(
    client: httpx.AsyncClient, account_db: AsyncSession, worker: LabelSuiteCelery
) -> None:
    """Scenario: 剛好等於門檻, the second round: 199 of 250 are the same, shown as 0.80."""
    items = [{"a": _marked(*range(250)), "b": _marked(*range(51, 301))}, {"a": _marked(0)}]

    agreement = await _shown(
        client, account_db, worker, {ENTITY: items}, records=[{"text": "x" * 301}] * 2
    )

    (entry,) = agreement["outputs"]
    assert (entry["value"], f"{entry['value']:.2f}", entry["met"]) == (0.796, "0.80", False)
    assert agreement["result"] == "failed"


async def test_two_annotators_who_give_opposite_scores_have_failed(
    client: httpx.AsyncClient, account_db: AsyncSession, worker: LabelSuiteCelery
) -> None:
    """Scenario: 兩個人給的分數完全相反: a value below 0 is a value, not a missing one."""
    items = [
        {"a": scores(quality=one), "b": scores(quality=other)}
        for one, other in ((1, 5), (3, 3), (5, 1))
    ]

    agreement = await _shown(client, account_db, worker, {SCORE: items})

    assert (agreement["result"], _judged(agreement)) == ("failed", [("computed", -3.0, False)])


async def test_what_the_stand_in_stored_for_free_text_is_not_shown(
    client: httpx.AsyncClient, account_db: AsyncSession, worker: LabelSuiteCelery
) -> None:
    """Scenario: 替身替自由文字存過的值不顯示."""
    text = [dict.fromkeys("abc", {"text": "made up"})] * 2
    made = await _answered(account_db, {LABEL: SAME_LABELS, TEXT: text})
    await computed(worker, account_db, made)
    stored = (
        await account_db.scalars(
            select(TaskTrialIaaResult).where(
                TaskTrialIaaResult.trial_round_id == made.case.trial_round_id
            )
        )
    ).one()
    entries = stored.result_payload["per_output"]
    assert [entry["output_key"] for entry in entries] == [LABEL]
    old = {
        "output_key": TEXT,
        "status": "computed",
        "value": 0.7341,
        "uncomputable_reason": None,
        "algorithm_version": "stand-in/1",
        "std": 0.1734,
    }
    stored.result_payload = {**stored.result_payload, "per_output": [*entries, old]}
    await account_db.commit()

    agreement = await _overview(client, account_db, made)

    label, free = agreement["outputs"]
    assert (label["value"], label["met"]) == (1.0, True)
    assert (free["status"], free["value"], free["std"]) == ("not_measured", None, None)
