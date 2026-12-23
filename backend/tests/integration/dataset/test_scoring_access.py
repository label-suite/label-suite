"""Only an authorised background job reads protected content.

Spec ``dataset-protected-content`` "只有計分程序讀得到答案"; ADR-006 D4. No production job has a
right, so the tests bring their own grants and a real ``WorkerDatabase`` session.
"""

import json
import pickle
import uuid
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import pytest
from fastapi.encoders import jsonable_encoder
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession
from sqlalchemy.orm import Session

from app.core.worker_db import WorkerDatabase
from app.modules.dataset.models import DatasetImportBatch
from app.modules.dataset.service.scoring_access import (
    SCORING_READ_GRANTS,
    ProtectedAnswer,
    ProtectedValues,
    ScoringReader,
    ScoringRight,
    SourceRef,
)
from tests.conftest import make_test_database_settings
from tests.factories.datasets import (
    CANARIES,
    Imported,
    StoredItem,
    canary_file,
    import_dataset,
    source_file,
    stored_items,
)
from tests.integration.dataset_rows import write_user

pytestmark = pytest.mark.integration

GRANTS: dict[str, frozenset[ScoringRight]] = {
    "tests.answers": frozenset({"answers"}),
    "tests.other": frozenset({"other_values"}),
    "tests.nothing": frozenset(),
}


@pytest.fixture
async def imported(db: AsyncSession, audited_engine: AsyncEngine, root: Path) -> Imported:
    user_id = await write_user(audited_engine, "creator@example.com")
    dataset, _ = await import_dataset(db, root, user_id, [canary_file()])
    await db.rollback()
    return dataset


@pytest.fixture
async def items(db: AsyncSession, imported: Imported) -> list[StoredItem]:
    found = await stored_items(db, imported.version_id)
    await db.rollback()
    return found


@pytest.fixture
def worker(tmp_path: Path) -> Iterator[WorkerDatabase]:
    database = WorkerDatabase(make_test_database_settings(tmp_path))
    try:
        yield database
    finally:
        database.dispose()


@contextmanager
def _denied() -> Iterator[None]:
    with pytest.raises(PermissionError) as caught:
        yield
    assert "CANARY" not in repr(caught.value) + str(caught.value)


async def test_a_job_with_the_right_reads_the_answers(
    worker: WorkerDatabase, items: list[StoredItem]
) -> None:
    """[05-03-S24] Scenario: 答案只有計分程序讀得到."""
    ids = [item.item_id for item in items]

    with worker.session() as session:
        reader = ScoringReader(session, "tests.answers", GRANTS)
        answers = {answer.item_id: answer for answer in reader.answers(ids)}

    assert set(answers) == set(ids)
    for answer in answers.values():
        assert answer.answer == {CANARIES["answer_column"]: CANARIES["answer"]}
        assert answer.split == "test"


@pytest.mark.parametrize("reader", ["tests.nothing", "tests.unknown", ""])
def test_a_job_without_a_right_reads_nothing(worker: WorkerDatabase, reader: str) -> None:
    with worker.session() as session, _denied():
        ScoringReader(session, reader, GRANTS)


def test_a_right_of_the_tests_is_none_in_production(worker: WorkerDatabase) -> None:
    with worker.session() as session, _denied():
        ScoringReader(session, "tests.answers")


async def test_a_request_cannot_use_the_reader(db: AsyncSession, worker: WorkerDatabase) -> None:
    class Subclass(Session):
        pass

    class Proxy:
        def __init__(self, wrapped: Session) -> None:
            self._wrapped = wrapped

        def __getattr__(self, name: str) -> Any:
            return getattr(self._wrapped, name)

    with worker.session() as session:
        for refused in (db, db.sync_session, Subclass(session.get_bind()), Proxy(session), None):
            with _denied():
                ScoringReader(refused, "tests.answers", GRANTS)  # type: ignore[arg-type]


async def test_the_two_rights_are_separate(
    db: AsyncSession, worker: WorkerDatabase, imported: Imported, items: list[StoredItem]
) -> None:
    """[05-03-S25] Scenario: 受保護非答案的值分開授權."""
    ids = [item.item_id for item in items]
    refs = (await db.scalars(select(DatasetImportBatch.source_ref))).all()
    await db.rollback()

    with worker.session() as session:
        answering = ScoringReader(session, "tests.answers", GRANTS)
        with _denied():
            answering.other_values(ids)
        with _denied():
            answering.source_refs(imported.version_id)
        other = ScoringReader(session, "tests.other", GRANTS)
        with _denied():
            other.answers(ids)
        values = [value.values for value in other.other_values(ids)]
        assert values == [{CANARIES["other_column"]: CANARIES["other"]}] * 3
        found = other.source_refs(imported.version_id)
        assert [(ref.source_ordinal, ref.source_ref) for ref in found] == [(1, refs[0])]


def test_production_grants_nothing() -> None:
    """Scenario: 正式程式沒有任何計分授權."""
    assert dict(SCORING_READ_GRANTS) == {}
    with pytest.raises(TypeError):
        SCORING_READ_GRANTS["anyone"] = frozenset({"answers"})  # type: ignore[index]


async def test_items_past_one_query_and_without_a_value(
    db: AsyncSession, audited_engine: AsyncEngine, root: Path, worker: WorkerDatabase
) -> None:
    user_id = await write_user(audited_engine, "creator@example.com")
    rows = [{"g": "" if row == 7 else row} for row in range(1_203)]
    dataset, _ = await import_dataset(db, root, user_id, [source_file(rows, answer=["g"])])
    items = await stored_items(db, dataset.version_id)
    await db.rollback()

    with worker.session() as session:
        answers = {
            answer.item_id: answer.answer
            for answer in ScoringReader(session, "tests.answers", GRANTS).answers(
                [item.item_id for item in items]
            )
        }
        assert list(ScoringReader(session, "tests.answers", GRANTS).answers([])) == []

    assert answers == {item.item_id: item.answer for item in items}
    assert [answers[item.item_id] for item in items if item.row_no == 8] == [None]


PROTECTED = [
    ProtectedAnswer(uuid.uuid4(), "test", {"CANARY": "CANARY"}),
    ProtectedValues(uuid.uuid4(), {"CANARY": "CANARY"}),
    SourceRef(uuid.uuid4(), 1, "CANARY"),
]


@pytest.mark.parametrize("held", PROTECTED, ids=lambda held: type(held).__name__)
@pytest.mark.parametrize(
    "serialise", [json.dumps, pickle.dumps, jsonable_encoder], ids=["json", "pickle", "fastapi"]
)
def test_protected_values_cannot_leave_the_process(
    held: object, serialise: Callable[[object], object]
) -> None:
    with pytest.raises((TypeError, ValueError)) as caught:
        serialise(held)

    assert "CANARY" not in str(caught.value)


@pytest.mark.parametrize("held", PROTECTED, ids=lambda held: type(held).__name__)
def test_protected_values_print_nothing_and_do_not_change(held: Any) -> None:
    assert "CANARY" not in repr(held) + str(held) + f"{held}"
    with pytest.raises(AttributeError):
        held.item_id = uuid.uuid4()
