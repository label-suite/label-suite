"""Tasks whose answers start with values of the dataset (spec 04-02 §預填, #778).

The files go through the real import and the reads through the real routes. Output types are
named here because each of them takes another shape; the content is made up.
"""

import uuid
from collections.abc import Iterator, Mapping, Sequence
from contextlib import contextmanager
from typing import Any

import httpx
from fastapi import FastAPI
from sqlalchemy import event, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.dataset.models import DatasetImportBatch, DatasetVersion
from app.modules.task.models import Task
from tests.factories.datasets import SourceFile, source_file
from tests.integration.dataset_rows import DIGEST, WHEN
from tests.support.annotation_list import set_config, set_task
from tests.support.annotation_workspace import Workspace, add_workspace
from tests.support.bound_dataset import write_dataset
from tests.support.trial_rounds import add_trial_round, close_current_cycle

__all__ = [
    "EMPTY",
    "ENTITIES",
    "LABEL",
    "MARK",
    "PLACE",
    "RELATIONS",
    "SPAN",
    "TAGGING",
    "TRIPLE",
    "bind_draft",
    "bind_uncounted",
    "part",
    "prefilled",
    "records_file",
    "rows",
    "sent_queries",
    "told_by",
]

LABEL, TAGGING = "single_label", "sequence_tagging"
ENTITIES, RELATIONS = "entity_recognition", "relation_identification"
SPAN: Mapping[str, Any] = {"start": 0, "end": 1, "label": "PER"}
PLACE = {"segment": None, "start": 0, "end": 1}
MARK = {**PLACE, "label": "PER", "text": None, "utterance": None}
"""What is told of ``SPAN``."""
EMPTY: Mapping[str, Any] = {"shape": "empty", "value": []}


def part(text: str, start: int = 0, end: int = 1, **more: Any) -> dict[str, Any]:
    """Return one end of a triple as a dataset writes it."""
    return {"text": text, "start": start, "end": end, **more}


TRIPLE = {"e1": part("a"), "rel": "r", "e2": part("b", 2, 3), "relation_type": "treats"}


def records_file(
    records: Sequence[Mapping[str, Any]],
    *,
    answer: Sequence[str] = (),
    split: Sequence[str] = (),
    other: Sequence[str] = (),
) -> SourceFile:
    """Return a file; every column that is not named as a protected one is public."""
    names = dict.fromkeys(name for record in records for name in record)
    public = [name for name in names if name not in {*answer, *split, *other}]
    return source_file(list(records), public=public, answer=answer, split=split, other=other)


async def prefilled(
    client: httpx.AsyncClient,
    db: AsyncSession,
    files: Sequence[SourceFile] | Sequence[Mapping[str, Any]],
    outputs: Sequence[str],
    roles: Mapping[str, str],
    *,
    email: str = "caller@example.com",
    **config: Any,
) -> Workspace:
    """Return an annotator who has every record of the files, in their order.

    Args:
        client: The client of the application.
        db: The test session.
        files: The source files, or the records of the only one.
        outputs: The output types, with their default settings.
        roles: The role of each column.
        email: The annotator's address.
        **config: Further keys of the configuration.
    """
    given = [each for each in files if isinstance(each, SourceFile)]
    whole = given or [records_file([each for each in files if isinstance(each, Mapping)])]
    mine = await add_workspace(client, db, whole, email=email, outputs=tuple(outputs))
    settings = {"field_role_map": dict(roles), "field_order": list(roles), **config}
    await set_config(db, mine.task.id, **settings)
    await add_trial_round(db, mine.task.id, holders=[mine.member] * len(mine.task.items))
    return mine


def rows(*values: object, column: str = "y") -> list[dict[str, Any]]:
    """Return a record per value; ``...`` leaves the column out."""
    return [{"text": f"t{n}"} | ({} if v is ... else {column: v}) for n, v in enumerate(values)]


async def told_by(mine: Workspace) -> list[dict[str, Any]]:
    """Return the prefills of every item of the annotator by output type."""
    found = []
    for item in mine.task.items:
        prefills = (await mine.question(item))["prefills"]
        assert all(set(each) == {"outputType", "value"} for each in prefills)
        found.append({each["outputType"]: each["value"] for each in prefills})
    return found


async def bind_draft(
    db: AsyncSession, mine: Workspace, version_id: uuid.UUID, items: Sequence[uuid.UUID]
) -> None:
    """Seal a draft as it is and give the annotator all of its items in a new cycle."""
    await db.execute(
        update(DatasetVersion)
        .where(DatasetVersion.id == version_id)
        .values(state="sealed", content_digest=DIGEST, sealed_at=WHEN)
    )
    await close_current_cycle(db, mine.task.id)
    await set_task(db, mine.task.id, dataset_version_id=version_id, status="dry_run_in_progress")
    await add_trial_round(db, mine.task.id, holders=[mine.member] * len(items))


async def bind_uncounted(db: AsyncSession, mine: Workspace, files: Sequence[SourceFile]) -> None:
    """Bind the task to a dataset of which the first file was imported before #778."""
    task = await db.get_one(Task, mine.task.id, populate_existing=True)
    draft = await write_dataset(db, task.created_by_user_id, files=files, sealed=False)
    await db.execute(
        update(DatasetImportBatch)
        .where(
            DatasetImportBatch.dataset_version_id == draft.version_id,
            DatasetImportBatch.source_ordinal == 1,
        )
        .values(public_column_facts=None)
    )
    await bind_draft(db, mine, draft.version_id, draft.items)


@contextmanager
def sent_queries(app: FastAPI) -> Iterator[list[tuple[str, Any]]]:
    """Collect every statement the application sends, with its parameters."""
    sent: list[tuple[str, Any]] = []

    def keep(_conn: Any, _cursor: Any, statement: str, parameters: Any, *_: Any) -> None:
        sent.append((statement, parameters))

    engine = app.state.engine.sync_engine
    event.listen(engine, "before_cursor_execute", keep)
    try:
        yield sent
    finally:
        event.remove(engine, "before_cursor_execute", keep)
