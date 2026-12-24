"""The agreement on labels, from the stored answers to the stored result (iaa-computing 4.2).

Spec ``iaa-measures`` 「單一標籤以 nominal Alpha 計算」 and 「多標籤以整條路徑逐一計算再取平均」.
The formulas have tests of their own; here the settings and the answers go in and the entry of
the result comes out.
"""

from collections.abc import Iterator, Mapping, Sequence
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.celery_app import LabelSuiteCelery
from app.modules.task.models import TaskMembership
from tests.conftest import make_test_database_settings
from tests.support.iaa import worker_app
from tests.support.iaa_answers import (
    Sent,
    add_answered_round,
    computed,
    only,
    paths,
    real_selector,
)
from tests.support.output_entries import LABELS_ANSWER

pytestmark = pytest.mark.integration


@pytest.fixture
def worker(tmp_path: Path, account_db: AsyncSession) -> Iterator[LabelSuiteCelery]:
    with worker_app(make_test_database_settings(tmp_path)) as app:
        yield app


def _tree(*labels: str) -> list[dict[str, Any]]:
    """Return a label setting; ``A/B`` is B below A."""
    roots: list[dict[str, Any]] = []
    for label in labels:
        level = roots
        for name in label.split("/"):
            node = next((each for each in level if each["id"] == name), None)
            if node is None:
                node = {"id": name, "name": f"name of {name}", "color": None, "children": []}
                level.append(node)
            level = node["children"]
    return roots


def _several(
    items: Sequence[Sequence[str | None]],
) -> list[Mapping[str, Sent]]:
    """Return the answers of a, b and c; labels are separated by blanks, ``None`` is no answer."""
    return [
        {
            name: Sent({"multi_label": paths(*labels.split())})
            for name, labels in zip("abc", item, strict=False)
            if labels is not None
        }
        for item in items
    ]


def _single(items: Sequence[Sequence[str | None]], key: str = "single_label") -> list[Any]:
    return [
        {
            name: Sent({key: paths(label)})
            for name, label in zip("abc", item, strict=False)
            if label is not None
        }
        for item in items
    ]


REMOVED = [("+", "+", "+"), ("-", "-", "+"), ("-", "-", None)]


async def test_removed(worker: LabelSuiteCelery, account_db: AsyncSession) -> None:
    """[05-02-S209] Scenario: 被移除的標記員的既有標記仍計入."""
    made = await add_answered_round(account_db, _single(REMOVED))
    await account_db.execute(
        update(TaskMembership)
        .where(TaskMembership.id == made.annotators["c"].membership_id)
        .values(membership_status="removed")
    )
    await account_db.commit()

    entry = only(await computed(worker, account_db, made))

    assert (entry["status"], entry["value"], entry["std"]) == ("computed", 0.5625, 0.57735026919)
    assert (entry["annotator_count"], entry["item_count"]) == (3, 3)
    assert entry["algorithm_version"] == "nominal-alpha/1"
    assert entry["targets"] == []


async def test_whole_paths(worker: LabelSuiteCelery, account_db: AsyncSession) -> None:
    """[05-02-S92] Scenario: 多標籤的逐標籤 Alpha 以整條路徑為標籤."""
    items = [("A/B", "A/B"), ("A/B", "A/B"), ("A/B", "C/B"), ("C/B", "C/B"), ("C/B", "C/B")]
    made = await add_answered_round(
        account_db,
        _several(items),
        outputs=("multi_label",),
        settings={"multi_label": {"label_options": _tree("A/B", "C/B")}},
    )

    entry = only(await computed(worker, account_db, made))

    counted = [target for target in entry["targets"] if target["status"] == "computed"]
    assert [target["path"] for target in counted] == [["A", "B"], ["C", "B"]]
    assert [target["value"] for target in counted] == [0.64, 0.64]
    assert entry["value"] == 0.64
    assert ["B"] not in [target["path"] for target in entry["targets"]]
    assert entry["algorithm_version"] == "label-set-alpha/1"


async def test_rare_labels(worker: LabelSuiteCelery, account_db: AsyncSession) -> None:
    """[05-02-S93] Scenario: 稀有標籤被排除並列出清單."""
    items = [("x", "x", "x"), ("x", "y", "x y"), ("y", "y", "y"), ("y z", "y", "x")]
    made = await add_answered_round(
        account_db,
        _several(items),
        outputs=("multi_label",),
        settings={"multi_label": {"label_options": _tree("x", "y", "z")}},
    )

    entry = only(await computed(worker, account_db, made))

    assert entry["value"] == 0.380158730159
    assert entry["targets"] == [
        _target("x", "computed", 0.388888888889, None, 6),
        _target("y", "computed", 0.371428571429, None, 7),
        _target("z", "excluded", None, "rare_label", 1),
    ]


def _target(
    path: str, status: str, value: float | None, reason: str | None, count: int
) -> dict[str, Any]:
    return {
        "path": path.split("/"),
        "status": status,
        "value": value,
        "uncomputable_reason": reason,
        "positive_count": count,
    }


async def test_no_count_for_a_parent(worker: LabelSuiteCelery, account_db: AsyncSession) -> None:
    """[05-02-S94] Scenario: 稀有標籤的正例次數不併進祖先."""
    made = await add_answered_round(
        account_db,
        _several([("A/B", "A/B"), ("A/B", "A/B")]),
        outputs=("multi_label",),
        settings={"multi_label": {"label_options": _tree("A/B")}},
    )

    entry = only(await computed(worker, account_db, made))

    assert entry["targets"] == [
        _target("A", "excluded", None, "rare_label", 0),
        _target("A/B", "excluded", None, "rare_label", 4),
    ]


async def test_nothing_but_rare_labels(worker: LabelSuiteCelery, account_db: AsyncSession) -> None:
    """[05-02-S128] Scenario: 巨集平均全缺才無法計算."""
    made = await add_answered_round(
        account_db,
        _several([("x", "y", "z")] * 3),
        outputs=("multi_label",),
        settings={"multi_label": {"label_options": _tree("x", "y", "z")}},
    )

    entry = only(await computed(worker, account_db, made))

    assert (entry["status"], entry["value"]) == ("uncomputable", None)
    assert (entry["uncomputable_reason"], entry["std"]) == ("all_labels_rare", None)
    assert (entry["annotator_count"], entry["item_count"]) == (3, 3)


async def test_too_many_pairs_end_the_round_at_once(
    worker: LabelSuiteCelery, account_db: AsyncSession, caplog: pytest.LogCaptureFixture
) -> None:
    """Scenario: 標記員配對超過上限, with a small limit: three pairs and two labels."""
    made = await add_answered_round(
        account_db,
        _several([("x y", "x y", "x y"), ("x", "x", "y")]),
        outputs=("multi_label",),
        settings={"multi_label": {"label_options": _tree("x", "y")}},
    )

    state = await computed(worker, account_db, made, real_selector(limit=5))

    assert (state.status, state.job.failure_code) == ("failed", "too_many_pairs")
    assert state.result is None


async def test_exactly_as_many_pairs_as_allowed_are_computed(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """Scenario: 剛好在上限內照常計算, with a small limit."""
    made = await add_answered_round(
        account_db,
        _several([("x y", "x y", "x"), ("x", "y", "y"), ("y", "y", "x y")]),
        outputs=("multi_label",),
        settings={"multi_label": {"label_options": _tree("x", "y")}},
    )

    entry = only(await computed(worker, account_db, made, real_selector(limit=6)))

    assert entry["status"] == "computed"
    assert entry["std"] is not None


async def test_a_new_output_type_needs_nothing_but_its_registration(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """Scenario: 名單多一種輸出類型時只改登錄資料."""
    probe = {
        "key": "probe_output",
        "group": "single",
        "name": {"zh-TW": "測試輸出", "en": "Probe output"},
        "iaa_metric": {"name": {"zh-TW": "指標", "en": "Metric"}},
        "iaa_calculator": "nominal_alpha",
        **LABELS_ANSWER,
    }
    made = await add_answered_round(
        account_db, _single(REMOVED, "probe_output"), outputs=("probe_output",)
    )

    entry = only(await computed(worker, account_db, made, real_selector(probe)))

    assert (entry["output_key"], entry["value"], entry["std"]) == (
        "probe_output",
        0.5625,
        0.57735026919,
    )
