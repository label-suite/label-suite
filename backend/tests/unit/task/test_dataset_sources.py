"""The interface of the dataset item source (trial-rounds system-design §資料集項目來源).

Spec ``dataset-item-source``. The interface is locked by name and type: whatever could carry
an answer, a split or a test-set mark has to be added here first, and then fails here (Hard
Rule 6).
"""

import dataclasses
import inspect
import typing
import uuid

from app.modules.task.dataset_items import DatasetBinding, DatasetBlockReason, DatasetItemSource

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
