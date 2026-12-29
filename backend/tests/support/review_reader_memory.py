"""Read large answers in a process of its own and say how much memory that took (#1478).

``python -m tests.support.review_reader_memory <item|page> <run> <item>`` reads the submitted
answers of one item with the reader of the reviewer's list, from the database the environment
names, as ``getReviewItem`` or as a page of the list does. It prints the peak of the process in
bytes, whether the answers were all read, and the first counts. The whole way is in it: what the
database sends, decoding, counting and looking the names up again. ``large_answer`` makes answers
whose relations are all different; they hold no ground-truth answer (Hard Rule 6).
"""

import asyncio
import json
import sys
import uuid
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import DatabaseSettings
from app.core.db import create_engine, read_snapshot
from app.modules.task.models import TaskConfigVersion, TaskRun, TaskRunCycle
from app.modules.task.output_settings import OUTPUT_SETTINGS_CATALOG
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG
from app.modules.task.service.review_list_answers import ItemAnswers, ReviewAnswerReader
from app.modules.task.task_settings_rules import StoredSettings
from app.modules.task.workspace_settings import WorkspaceCatalog

__all__ = ["ANSWER_BYTES", "large_answer"]

ANSWER_BYTES = 5 << 20
MOST_ADDRESSES = 1_500_000_000
"""How much address space the process may take on Linux; every thread reserves some."""


def large_answer(number: int) -> dict[str, Any]:
    """Return the value of an answer of 5 MiB, whose relations are in no answer of another number.

    What repeats are the shortest texts there are, so that there are as many as fit.
    """
    triples, size, entry = [], 200, 0
    while size < ANSWER_BYTES:
        name = f"{number * 1_000_000 + entry:x}"
        triple = {"subject": {"text": "a"}, "relation": {"text": name}, "object": {"text": "b"}}
        triples.append(triple)
        size += len(json.dumps(triple)) + 2
        entry += 1
    return {"triples": triples}


async def _read(how: str, run_id: uuid.UUID, item_id: uuid.UUID) -> ItemAnswers | None:
    engine = create_engine(DatabaseSettings())
    try:
        async with AsyncSession(engine) as db, read_snapshot(db):
            payload = await db.scalar(
                select(TaskConfigVersion.config_payload)
                .join(TaskRunCycle, TaskRunCycle.config_version_id == TaskConfigVersion.id)
                .join(TaskRun, TaskRun.task_run_cycle_id == TaskRunCycle.id)
                .where(TaskRun.id == run_id)
            )
            assert payload is not None
            config = StoredSettings.from_payload(
                name="",
                sampling_value=0,
                payload=payload,
                agreement_overrides={},
                reset_setting_keys=(),
            )
            catalog = WorkspaceCatalog(OUTPUT_TYPE_CATALOG, OUTPUT_SETTINGS_CATALOG)
            reader = ReviewAnswerReader(db, catalog=catalog)
            slots = await reader.slots(run_id, [item_id])
            shown = [slot.slot_id for slot in slots]
            if how == "item":
                return await reader.item(run_id, config, slots, shown)
            return (await reader.page(run_id, config, slots, shown))[item_id]
    finally:
        await engine.dispose()


def _limit_memory() -> None:
    """Let the process take no more than ``MOST_ADDRESSES``; only Linux keeps to it."""
    if sys.platform == "linux":
        import resource

        resource.setrlimit(resource.RLIMIT_AS, (MOST_ADDRESSES, MOST_ADDRESSES))


def _peak() -> int:
    """Return the most memory the process has had, in bytes.

    Raises:
        NotImplementedError: On Windows, which does not tell it this way.
    """
    if sys.platform == "win32":
        raise NotImplementedError("the peak of a process is not measured on Windows")
    import resource

    # Bytes on macOS, KiB on Linux.
    unit = 1 if sys.platform == "darwin" else 1024
    return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss * unit


def main(how: str, run: str, item: str) -> None:
    """Read the item and print what that took."""
    _limit_memory()
    answers = asyncio.run(_read(how, uuid.UUID(run), uuid.UUID(item)))
    peak = _peak()
    counts = [] if answers is None else answers.statistics[0].counts
    told = [[each.name, each.count] for each in counts]
    print(json.dumps([peak, answers is not None, told]))  # noqa: T201 - its result


if __name__ == "__main__":
    main(*sys.argv[1:])
