"""The dataset item source and its stand-in (trial-rounds system-design §資料集項目來源).

Spec ``dataset-item-source``. The interface is locked by name and type: whatever could carry
an answer, a split or a test-set mark has to be added here first, and then fails here (Hard
Rule 6).
"""

import dataclasses
import inspect
import typing
import uuid
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.main import create_app
from app.modules.task.dataset_items import DatasetBinding, DatasetBlockReason, DatasetItemSource
from app.modules.task.service.dataset_sources import (
    NoDatasetSource,
    StandInDatasetSource,
    dataset_item_source,
    is_stand_in_version,
)
from tests.conftest import make_test_settings

STAND_IN_LINE = "datasetSource=stand_in"
DB: Any = None


class DeclaredCounts:
    """Answers the stand-in's one question from a dict instead of the database."""

    def __init__(self, counts: dict[uuid.UUID, object]) -> None:
        self._counts = counts

    async def __call__(self, db: AsyncSession, task_id: uuid.UUID) -> object:
        return self._counts.get(task_id)


def _stand_in(count: object, task_id: uuid.UUID) -> StandInDatasetSource:
    return StandInDatasetSource(declared_count=DeclaredCounts({task_id: count}))


# --- 來源的介面多給東西時測試失敗 -------------------------------------------------------


def test_the_source_has_two_methods_and_the_binding_three_fields() -> None:
    methods = {
        name: list(inspect.signature(member).parameters)
        for name, member in vars(DatasetItemSource).items()
        if inspect.isfunction(member) and not name.startswith("_")
    }
    assert methods == {
        "binding": ["self", "db", "task_id", "version_id"],
        "item_ids": ["self", "db", "task_id", "version_id"],
    }
    returned = typing.get_type_hints(DatasetItemSource.item_ids)["return"]
    assert typing.get_args(returned) == (uuid.UUID,)

    hints = typing.get_type_hints(DatasetBinding)
    assert [field.name for field in dataclasses.fields(DatasetBinding)] == list(hints)
    assert hints == {
        "version_id": uuid.UUID,
        "item_count": int,
        "block_reason": DatasetBlockReason | None,
    }
    assert typing.get_args(DatasetBlockReason) == ("not_sealed", "withdrawn", "incomplete_records")


# --- 沒有來源時每個任務都沒有資料集 ----------------------------------------------------


async def test_without_a_source_no_task_has_a_dataset() -> None:
    source = NoDatasetSource()

    assert await source.binding(DB, uuid.uuid4()) is None
    assert await source.binding(DB, uuid.uuid4(), uuid.uuid4()) is None
    with pytest.raises(LookupError):
        await source.item_ids(DB, uuid.uuid4(), uuid.uuid4())


# --- 替身 -------------------------------------------------------------------------------


async def test_the_stand_in_gives_the_declared_count_and_the_same_items_every_time() -> None:
    task_id = uuid.uuid4()
    source = _stand_in(100, task_id)

    first = await source.binding(DB, task_id)
    again = await _stand_in(100, task_id).binding(DB, task_id)

    assert first is not None
    assert first == again
    assert (first.item_count, first.block_reason) == (100, None)
    items = await source.item_ids(DB, task_id, first.version_id)
    assert list(items) == list(await source.item_ids(DB, task_id, first.version_id))
    assert len(set(items)) == 100
    assert await source.binding(DB, task_id, first.version_id) == first


async def test_the_nth_item_does_not_depend_on_the_count() -> None:
    task_id = uuid.uuid4()
    few, many = _stand_in(20, task_id), _stand_in(100, task_id)
    binding = await few.binding(DB, task_id)
    assert binding is not None

    shorter = list(await few.item_ids(DB, task_id, binding.version_id))

    assert shorter == list(await many.item_ids(DB, task_id, binding.version_id))[:20]


@pytest.mark.parametrize("declared", [None, 0, True, "100"])
async def test_a_task_that_declared_no_count_has_no_stand_in_dataset(declared: object) -> None:
    """Scenario: 沒有宣告筆數的任務沒有替身資料集 (the source)."""
    task_id = uuid.uuid4()

    assert await _stand_in(declared, task_id).binding(DB, task_id) is None


async def test_a_version_of_another_dataset_is_not_a_stand_in() -> None:
    """Scenario: 真的版本不會被當成替身."""
    task_id, other = uuid.uuid4(), uuid.uuid4()
    own = await _stand_in(5, task_id).binding(DB, task_id)
    others = await _stand_in(5, other).binding(DB, other)
    assert own is not None
    assert others is not None

    assert is_stand_in_version(task_id, own.version_id)
    assert not is_stand_in_version(task_id, uuid.uuid4())
    assert not is_stand_in_version(task_id, others.version_id)
    assert await _stand_in(5, task_id).binding(DB, task_id, others.version_id) is None
    with pytest.raises(LookupError):
        await _stand_in(5, task_id).item_ids(DB, task_id, others.version_id)


# --- 依設定選一個，開啟時留下警告 -------------------------------------------------------


def _settings(tmp_path: Path, *, stand_in: bool) -> Settings:
    return make_test_settings(tmp_path).model_copy(
        update={"dataset_source_stand_in_enabled": stand_in}
    )


@pytest.mark.parametrize("stand_in", [True, False])
def test_the_setting_chooses_the_source_and_turning_it_on_is_logged(
    tmp_path: Path, capsys: pytest.CaptureFixture[str], stand_in: bool
) -> None:
    """Scenario: 替身開啟時留下警告."""
    settings = _settings(tmp_path, stand_in=stand_in)

    create_app(settings)

    lines = [line for line in capsys.readouterr().err.splitlines() if STAND_IN_LINE in line]
    assert len(lines) == (1 if stand_in else 0)
    assert all("level=WARNING" in line for line in lines)
    expected = StandInDatasetSource if stand_in else NoDatasetSource
    assert type(dataset_item_source(settings)) is expected
