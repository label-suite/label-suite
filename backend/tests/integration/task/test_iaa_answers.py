"""Which answers a round's agreement is computed from (iaa-computing design §讀作答).

Spec ``iaa-measures`` 「只用標記員自己的原始作答逐回合計算」: the rows. What is made of them is in
``test_iaa_answer_source.py``.
"""

import json
import uuid
from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import Engine, event, text, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from app.core.celery_app import LabelSuiteCelery, worker_session
from app.modules.task.models import TaskMembership
from app.modules.task.repository import IaaAnswerPage, IaaAnswerRepository, IaaAnswerRow
from tests.conftest import make_test_database_settings
from tests.support.iaa import worker_app
from tests.support.iaa_answers import AnsweredRound, Sent, add_answered_round, add_answers, paths
from tests.support.iaa_volume import IaaVolume, add_iaa_volume

pytestmark = pytest.mark.integration

ONE, OTHER = {"single_label": paths("positive")}, {"single_label": paths("negative")}


@pytest.fixture
def db(tmp_path: Path, account_db: AsyncSession) -> Iterator[Session]:
    with worker_app(make_test_database_settings(tmp_path)) as app, _session(app) as session:
        yield session


@contextmanager
def _session(app: LabelSuiteCelery) -> Iterator[Session]:
    with worker_session(app) as session:
        yield session


def _pages(db: Session, run_id: uuid.UUID) -> list[IaaAnswerPage]:
    pages: list[IaaAnswerPage] = []
    after = 0
    while (page := IaaAnswerRepository(db).answer_page(run_id, after)).last is not None:
        pages.append(page)
        after = page.last
    return pages


def _rows(db: Session, run_id: uuid.UUID) -> list[IaaAnswerRow]:
    return [row for page in _pages(db, run_id) for row in page.rows]


def _who(rows: Sequence[IaaAnswerRow], made: AnsweredRound) -> set[tuple[int, str]]:
    names = {person.user_id: name for name, person in made.annotators.items()}
    return {(made.items.index(row.item_id), names[row.user_id]) for row in rows}


@contextmanager
def _statements(db: Session) -> Iterator[list[str]]:
    engine = db.get_bind()
    assert isinstance(engine, Engine)
    seen: list[str] = []

    def record(_conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        seen.append(statement)

    event.listen(engine, "before_cursor_execute", record)
    try:
        yield seen
    finally:
        event.remove(engine, "before_cursor_execute", record)


async def test_only_submitted_answers_that_were_not_excluded_are_read(
    account_db: AsyncSession, db: Session
) -> None:
    made = await add_answered_round(
        account_db,
        [
            {"a": Sent(ONE), "b": Sent(OTHER, status="saved"), "c": Sent(ONE, status="abandoned")},
            {"a": Sent(ONE, excluded=True), "b": Sent(OTHER)},
            {},
        ],
    )

    rows = _rows(db, made.case.run_id)

    assert _who(rows, made) == {(0, "a"), (1, "b")}
    first = next(row for row in rows if row.item_id == made.items[0])
    assert first.record_id == made.records[0, "a"]
    assert first.version == 1
    assert first.submitted_at is not None
    # As text: whoever adds the answers up decodes them one item at a time.
    assert json.loads(first.answer)["outputs"][0]["value"] == {"paths": [["positive"]]}


async def test_members_who_left_still_count(account_db: AsyncSession, db: Session) -> None:
    """Scenario: 停用成員的既有標記仍計入, the rows."""
    made = await add_answered_round(
        account_db, [{"a": Sent(ONE), "b": Sent(OTHER), "c": Sent(OTHER)}]
    )
    for name, status in (("b", "disabled"), ("c", "removed")):
        await account_db.execute(
            update(TaskMembership)
            .where(TaskMembership.id == made.annotators[name].membership_id)
            .values(membership_status=status)
        )
    await account_db.commit()

    assert _who(_rows(db, made.case.run_id), made) == {(0, "a"), (0, "b"), (0, "c")}


async def test_the_answers_of_another_round_are_not_read(
    account_db: AsyncSession, db: Session
) -> None:
    first = await add_answered_round(
        account_db,
        [{"a": Sent(ONE)}],
        records=[{"text": "one"}, {"text": "two"}],
    )
    items = await _all_items(account_db, first)
    second = await add_answers(
        account_db,
        first.case.task_id,
        first.case.membership_id,
        first.annotators,
        items[1:],
        [{"a": Sent(OTHER)}],
        ("single_label",),
    )

    assert _who(_rows(db, first.case.run_id), first) == {(0, "a")}
    (row,) = _rows(db, second.case.run_id)
    assert row.record_id == second.records[0, "a"]


async def _all_items(db: AsyncSession, made: AnsweredRound) -> list[uuid.UUID]:
    rows = await db.execute(text("SELECT id FROM dataset_item ORDER BY source_row_no"))
    found = [value if isinstance(value, uuid.UUID) else uuid.UUID(value) for (value,) in rows]
    assert found[0] == made.items[0]
    return found


async def test_no_item_is_lost_or_read_twice_and_each_page_is_one_statement(
    account_db: AsyncSession, db: Session
) -> None:
    volume = IaaVolume("single_label", items=230, per_item=2, annotators=3)
    written = await add_iaa_volume(account_db, volume)

    with _statements(db) as seen:
        pages = _pages(db, written.run_id)

    assert [page.last for page in pages] == [100, 200, 230]
    assert [len(page.rows) for page in pages] == [200, 200, 60]
    rows = [row for page in pages for row in page.rows]
    assert len({row.record_id for row in rows}) == 460
    assert len({row.item_id for row in rows}) == 230
    assert len(seen) == 4


async def test_nothing_protected_is_touched(account_db: AsyncSession, db: Session) -> None:
    """Spec 「計算碰不到答案，紀錄不含內容」: the statement as it is sent."""
    made = await add_answered_round(account_db, [{"a": Sent(ONE)}])

    with _statements(db) as seen:
        _rows(db, made.case.run_id)

    assert seen
    for statement in seen:
        for name in ("dataset_item_private", "public_payload", "split", "review", "arbitration"):
            assert name not in statement


@pytest.mark.usefixtures("counted_by_hand")
async def test_a_page_looks_the_records_up_by_their_index(
    account_db: AsyncSession, db: Session
) -> None:
    """The index leaves abandoned records out. Unless the query says that it does too, SQLite
    reads every record for every slot, and 1,000 items take fifty times as long."""
    made = await add_answered_round(account_db, [{"a": Sent(ONE)}])
    seen: list[tuple[str, Any]] = []

    def record(_conn: Any, _cursor: Any, statement: str, parameters: Any, *_: Any) -> None:
        seen.append((statement, parameters))

    event.listen(db.get_bind(), "before_cursor_execute", record)
    IaaAnswerRepository(db).answer_page(made.case.run_id, 0)
    event.remove(db.get_bind(), "before_cursor_execute", record)

    ((statement, parameters),) = seen
    explain = "EXPLAIN QUERY PLAN"
    if db.get_bind().dialect.name == "postgresql":
        # Of so few rows it would read all, whatever the index.
        db.execute(text("SET LOCAL enable_seqscan = off"))
        explain = "EXPLAIN"
    plan = db.connection().exec_driver_sql(f"{explain} {statement}", parameters)
    lines = "\n".join(str(row[-1]) for row in plan)
    assert "ix_annotation_record_run_assignment_not_abandoned" in lines, lines
