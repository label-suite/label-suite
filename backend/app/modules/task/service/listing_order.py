"""How the task list is ordered (spec 03-01 §表頭排序; task-list-controls D2).

The order of rows alike follows what the caller sees in them, column by column, always in the
same direction. No name in the language of the request is part of it, so both languages show the
same order, and nothing that the row does not show (Hard Rule 6).
"""

from typing import get_args

from app.core.list_sorting import ListSorting, SortColumn, SortKey
from app.core.text_order import exact_key, text_key
from app.modules.task.repository import TaskRow
from app.modules.task.schemas import TaskListSort
from app.modules.task.statuses import ANNOTATION_STAGES, TASK_STATUSES, as_task_status, stage_of

__all__ = ["TASK_LIST_ORDER"]


def _stage(row: TaskRow) -> int | None:
    stage = stage_of(as_task_status(row.status))
    return None if stage is None else ANNOTATION_STAGES.index(stage)


TASK_LIST_ORDER: ListSorting[TaskRow] = ListSorting(
    get_args(TaskListSort),
    {
        "task_name": SortColumn(lambda row: text_key(row.name)),
        "updated_at": SortColumn(lambda row: row.updated_at),
    },
    [
        SortKey(lambda row: row.updated_at, descending=True),
        SortKey(lambda row: text_key(row.name)),
        # The stored keys as one text: no type is special, and one that left the list has a place.
        SortKey(lambda row: exact_key(",".join(row.outputs))),
        SortKey(_stage),
        SortKey(lambda row: TASK_STATUSES.index(as_task_status(row.status))),
        # Whether there is a button to delete it. An administrator has it on every draft.
        SortKey(lambda row: row.status == "draft" and row.leads, descending=True),
        SortKey(lambda row: exact_key(row.name)),
    ],
    row_id=lambda row: row.id,
)
"""The task list by ``TaskListSort``."""
