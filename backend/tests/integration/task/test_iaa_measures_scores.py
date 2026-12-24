"""The agreement on scores, from the stored answers to the stored result (iaa-computing 4.2).

Spec ``iaa-measures`` 「評分以允許缺格的 ICC(2,1) 計算」.
"""

from collections.abc import Iterator, Sequence
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.celery_app import LabelSuiteCelery
from tests.conftest import make_test_database_settings
from tests.support.iaa import worker_app
from tests.support.iaa_answers import Sent, add_answered_round, computed, only, scores

pytestmark = pytest.mark.integration

type Row = Sequence[float | None]


@pytest.fixture
def worker(tmp_path: Path, account_db: AsyncSession) -> Iterator[LabelSuiteCelery]:
    with worker_app(make_test_database_settings(tmp_path)) as app:
        yield app


async def _one_dimension(
    worker: LabelSuiteCelery, db: AsyncSession, rows: Sequence[Row]
) -> dict[str, Any]:
    made = await add_answered_round(
        db,
        [
            {
                name: Sent({"single_dimension": scores(quality=score)})
                for name, score in zip("abcd", row, strict=False)
                if score is not None
            }
            for row in rows
        ],
        outputs=("single_dimension",),
        settings={"single_dimension": {"dimension_name": "quality", "min": 0, "max": 10}},
    )
    return only(await computed(worker, db, made))


@pytest.mark.parametrize(
    ("rows", "value"),
    [
        (
            [(9, 2, 5, 8), (6, 1, 3, 2), (8, 4, 6, 8), (7, 1, 2, 6), (10, 5, 6, 9), (6, 2, 4, 7)],
            0.289763779528,
        ),
        ([(1, 2, None), (3, None, 4), (None, 6, 5)], 0.888888888889),
        ([(1, 5), (3, 3), (5, 1)], -3.0),
        ([(0.2, 0.4), (0.5, 0.3), (0.4, 0.2)], -1.0),
    ],
    ids=["每個人都標滿時與公開算例相同", "不是每個人都標過每一筆", "完全相反", "剛好是負一"],
)
async def test_the_examples(
    worker: LabelSuiteCelery, account_db: AsyncSession, rows: Sequence[Row], value: float
) -> None:
    entry = await _one_dimension(worker, account_db, rows)

    assert (entry["status"], entry["value"]) == ("computed", value)
    assert entry["algorithm_version"] == "icc-2-1-henderson/1"
    assert entry["targets"] == [
        {
            "dimension": "quality",
            "status": "computed",
            "value": value,
            "uncomputable_reason": None,
        }
    ]


@pytest.mark.parametrize(
    ("rows", "reason"),
    [
        ([(1, 3), (3, 1)], "undefined_estimate"),
        ([(1, 2, None, None), (None, None, 3, 4)], "undefined_estimate"),
        ([(1, 2), (3, None), (None, 4)], "too_few_shared_items"),
        ([(3, 3), (3, 3), (3, 3)], "no_variation"),
    ],
)
async def test_an_estimate_that_is_not_defined(
    worker: LabelSuiteCelery, account_db: AsyncSession, rows: Sequence[Row], reason: str
) -> None:
    """Scenario: 評分的估計沒有定義."""
    entry = await _one_dimension(worker, account_db, rows)

    assert (entry["status"], entry["value"]) == ("uncomputable", None)
    assert entry["uncomputable_reason"] == reason


async def test_the_dimensions_that_are_left(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """[05-02-S127] Scenario: 巨集平均缺一部分照算."""
    names = ("first", "second", "third")
    rows = [((1, 2), (1, 5), (3, 3)), ((3, 3), (3, 3), (3, 3)), ((5, 4), (5, 1), (3, 3))]
    made = await add_answered_round(
        account_db,
        [
            {
                person: Sent(
                    {
                        "multi_dimension": scores(
                            **{name: each[at] for name, each in zip(names, item, strict=True)}
                        )
                    }
                )
                for at, person in enumerate("ab")
            }
            for item in rows
        ],
        outputs=("multi_dimension",),
        settings={
            "multi_dimension": {
                "dimensions": [{"name": name, "min": 1, "max": 5, "step": 1} for name in names]
            }
        },
    )

    entry = only(await computed(worker, account_db, made))

    assert entry["value"] == -1.071428571429
    assert [(t["dimension"], t["value"], t["uncomputable_reason"]) for t in entry["targets"]] == [
        ("first", 0.857142857143, None),
        ("second", -3.0, None),
        ("third", None, "no_variation"),
    ]
