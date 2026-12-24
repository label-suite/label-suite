"""The revision that adds the review tables, ``e5a8c1d74f20`` (annotation-review-assignment D9).

Covers the spec ``database-migration`` on SQLite and PostgreSQL. The tests start at the revision
below, whatever that is, so this one can be re-parented. PostgreSQL runs share one database, so
every test starts with ``downgrade base`` and ends with the rows deleted and ``upgrade head``.
Interrupted runs on SQLite are in ``test_review_unit_migration_resume.py``.
"""

import uuid
from collections import Counter
from collections.abc import AsyncIterator
from datetime import timedelta
from typing import Any

import pytest
from alembic.script import ScriptDirectory
from sqlalchemy import Connection, Engine, column, delete, func, inspect, select, table, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.modules.task.models import AnnotationReviewRevision, AnnotationReviewUnit
from app.modules.task.review_distribution import WaitingUnit, distribute
from tests.conftest import alembic_config, run_alembic
from tests.integration.annotation_work_rows import WHEN
from tests.integration.conftest import clear_accounts
from tests.integration.review_board import Board, write_board
from tests.integration.review_rows import REVIEW_TABLES
from tests.integration.revision_rows import write_rows
from tests.support.leak_scan import sent_statements
from tests.support.protected_tables import delete_rows, empty_history
from tests.support.review_units import units_of_other_items

pytestmark = pytest.mark.integration

REVIEW_REVISION = "e5a8c1d74f20"
REVISION_TABLE = "annotation_review_submission_revision"
VERSION = table("alembic_version", column("version_num"))
NAMES = {
    "annotation_review_unit": {
        "pk_annotation_review_unit",
        "fk_annotation_review_unit_assignment",
        "fk_annotation_review_unit_reviewer_membership",
        "ix_annotation_review_unit_run_reviewer_version_item",
        "ck_annotation_review_unit_review_version_nonnegative",
        "ck_annotation_review_unit_reviewed_has_reviewer",
        "ck_annotation_review_unit_reviewed_has_time",
        "ck_annotation_review_unit_settled_was_reviewed",
    },
    "annotation_review_draft": {
        "pk_annotation_review_draft",
        "fk_annotation_review_draft_unit",
        "fk_annotation_review_draft_reviewer_membership",
        "ix_annotation_review_draft_unit_reviewer_valid",
        "ck_annotation_review_draft_version_positive",
    },
    "annotation_review_submission_revision": {
        "pk_annotation_review_submission_revision",
        "fk_annotation_review_submission_revision_unit",
        "uq_annotation_review_submission_revision_unit_version",
        "ck_annotation_review_submission_revision_version_positive",
        "ck_annotation_review_submission_revision_answer_version_valid",
    },
}


def below() -> str:
    """Return the revision right below the one under test."""
    revision = ScriptDirectory.from_config(alembic_config()).get_revision(REVIEW_REVISION)
    assert revision is not None and isinstance(revision.down_revision, str)
    return revision.down_revision


@pytest.fixture
async def review_engine(db_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield the test database empty right below the revision; leave it at an empty head."""
    await empty_history(db_engine)
    await run_alembic(db_engine, "downgrade", "base")
    await run_alembic(db_engine, "upgrade", below())
    try:
        yield db_engine
    finally:
        await run_alembic(db_engine, "upgrade", "head")
        await clear_accounts(db_engine)
        await run_alembic(db_engine, "downgrade", "base")
        await run_alembic(db_engine, "upgrade", "head")


def _shapes(connection: Connection) -> dict[str, Any]:
    """Return the columns and the constraint and index names of every table."""
    inspector = inspect(connection)
    shapes: dict[str, Any] = {}
    for name in inspector.get_table_names():
        items: list[Any] = [
            inspector.get_pk_constraint(name),
            *inspector.get_foreign_keys(name),
            *inspector.get_unique_constraints(name),
            *inspector.get_check_constraints(name),
            *(i for i in inspector.get_indexes(name) if "duplicates_constraint" not in i),
        ]
        columns = [(c["name"], str(c["type"]), c["nullable"]) for c in inspector.get_columns(name)]
        shapes[name] = (columns, {item["name"] for item in items})
    return shapes


async def _structure(engine: AsyncEngine) -> dict[str, Any]:
    async with engine.connect() as conn:
        return await conn.run_sync(_shapes)


async def test_the_three_tables_come_empty_and_go_without_a_trace(
    review_engine: AsyncEngine,
) -> None:
    """Scenario: 升到最新後有三張審核的表."""
    before = await _structure(review_engine)

    await run_alembic(review_engine, "upgrade", REVIEW_REVISION)
    upgraded = await _structure(review_engine)
    async with review_engine.connect() as conn:
        counts = [
            (await conn.execute(select(func.count()).select_from(table(name)))).scalar_one()
            for name in sorted(REVIEW_TABLES)
        ]
    await run_alembic(review_engine, "downgrade", below())
    downgraded = await _structure(review_engine)
    await run_alembic(review_engine, "upgrade", REVIEW_REVISION)

    assert {name: upgraded[name][1] for name in REVIEW_TABLES} == NAMES
    assert counts == [0, 0, 0]
    assert {name: shape for name, shape in upgraded.items() if name not in REVIEW_TABLES} == before
    assert downgraded == before
    assert await _structure(review_engine) == upgraded


def _content() -> dict[str, Any]:
    return {"id": uuid.uuid4(), "decision_payload": {"outputs": []}}


# --- what was submitted before the upgrade ------------------------------------------------


async def test_what_was_submitted_before_is_shared_out_evenly(review_engine: AsyncEngine) -> None:
    """Scenario: 之前送出的單位平均分好."""
    official = await write_board(review_engine, "official", status="official_run_in_progress")
    three = [await official.reviewer(order=order) for order in range(3)]
    run = await official.official()
    # Submitted in the opposite order of the list: the first to submit is handed out first.
    for position in range(7):
        await official.work(run, position, minute=10 - position)
    await official.work(run, 7)
    trial = await write_board(review_engine, "trial", status="dry_run_in_progress")
    two = [await trial.reviewer(order=order) for order in range(2)]
    dry = await trial.round(1)
    for position in range(4):
        for slot in (1, 2):
            await trial.work(dry, position, slot, minute=position)

    await run_alembic(review_engine, "upgrade", REVIEW_REVISION)

    shared = await official.units()
    assert sorted(shared) == [(position, 1) for position in range(7)]
    assert [shared[(6 - turn, 1)] for turn in range(7)] == [three[turn % 3] for turn in range(7)]
    items = await trial.units()
    assert {items[(position, slot)] for position in (0, 2) for slot in (1, 2)} == {two[0]}
    assert {items[(position, slot)] for position in (1, 3) for slot in (1, 2)} == {two[1]}
    # The application, starting from nothing, would give each of them as many.
    for units, reviewers, by in ((shared, three, "unit"), (items, two, "item")):
        waiting = [WaitingUnit(uuid.uuid4(), uuid.UUID(int=item)) for item, _ in sorted(units)]
        given = distribute(waiting, reviewers, {}, {}, by=by)
        assert Counter(units.values()) == Counter(given.values())


@pytest.mark.parametrize("kind", ["official_run", "dry_run"])
async def test_a_long_run_is_shared_out_in_portions(review_engine: AsyncEngine, kind: str) -> None:
    """More work than one portion: the same turns, and no statement brings the run back."""
    items, turns = 1_100, 3
    task = await write_board(review_engine, "long", status=f"{kind}_in_progress", items=items)
    three = [await task.reviewer(order=order) for order in range(turns)]
    slots = 1 if kind == "official_run" else 2
    run = await (task.official() if kind == "official_run" else task.round(1))
    await task.submit_all(run, slots=slots)

    with sent_statements(Engine) as sent:
        await run_alembic(review_engine, "upgrade", REVIEW_REVISION)

    units = await task.units()
    assert len(units) == items * slots
    async with review_engine.connect() as conn:
        assert await units_of_other_items(conn) == 0
    # The last item of the list was submitted first; all annotators' work on it goes together.
    for (position, _), reviewer in units.items():
        assert reviewer == three[(items - 1 - position) % turns]
    given = [each for each in sent if each.startswith("UPDATE annotation_review_unit")]
    assert len(given) == 3 * turns
    read = [each for each in sent if each.startswith("SELECT") and "annotation_record" in each]
    assert read == []
    # Without them PostgreSQL goes through the whole table for every portion: 200,000 units were
    # not done after 14 minutes.
    counted = [each for each in sent if each.startswith("ANALYZE")]
    on_sqlite = review_engine.dialect.name == "sqlite"
    assert counted == (
        [] if on_sqlite else ["ANALYZE annotation_review_unit", "ANALYZE review_hand_out"]
    )


async def test_who_cannot_take_work_gets_none(review_engine: AsyncEngine) -> None:
    """Scenario: 不能接工作的人補分時也不接."""
    task = await write_board(review_engine, "some", status="official_run_in_progress")
    await task.reviewer(order=0, arbiter=True)
    await task.reviewer(order=1, status="disabled")
    await task.reviewer(order=2, is_active=False)
    await task.reviewer(order=3, anonymized_at=WHEN, anonymized_code="ABC234", is_active=False)
    able = await task.reviewer(order=4)
    alone = await write_board(review_engine, "nobody", status="official_run_in_progress")
    await alone.reviewer(order=0, arbiter=True)
    for board in (task, alone):
        run = await board.official()
        for position in range(3):
            await board.work(run, position, minute=position)

    await run_alembic(review_engine, "upgrade", REVIEW_REVISION)

    assert set((await task.units()).values()) == {able}
    assert list((await alone.units()).values()) == [None, None, None]


async def test_reviewers_who_joined_since_are_put_on_the_roster(
    review_engine: AsyncEngine,
) -> None:
    """Scenario: 後來加入的審核員補排進名冊."""
    after = WHEN + timedelta(hours=1)
    task = await write_board(review_engine, "trial", status="dry_run_in_progress")
    arbiter = await task.reviewer(order=0, arbiter=True)
    await task.reviewer(order=None)
    joined = await task.reviewer(order=None, joined=after)
    await task.reviewer(order=None, joined=after, status="disabled")
    await task.work(await task.round(1), 0, minute=1)
    draft = await write_board(review_engine, "draft", status="draft", published=False)
    await draft.reviewer(order=None, joined=after)

    await run_alembic(review_engine, "upgrade", REVIEW_REVISION)

    assert await task.roster() == [(arbiter, True), (joined, False)]
    assert await task.units() == {(0, 1): joined}
    assert await draft.roster() == []


async def test_earlier_rounds_get_units_and_no_reviewers(review_engine: AsyncEngine) -> None:
    """Scenario: 較早的回合只建單位不分派."""
    task = await write_board(review_engine, "rounds", status="dry_run_in_progress")
    reviewer = await task.reviewer(order=0)
    await task.work(await task.round(1, ended=True), 0, minute=1)
    await task.next_cycle()
    await task.work(await task.round(1, ended=True), 1, minute=2)
    await task.work(await task.round(2), 2, minute=3)

    await run_alembic(review_engine, "upgrade", REVIEW_REVISION)

    assert await task.units() == {(0, 1): None, (1, 1): None, (2, 1): reviewer}


async def _review_and_draft(
    engine: AsyncEngine, task: Board, run: uuid.UUID, slots: list[uuid.UUID], reviewer: uuid.UUID
) -> None:
    """Leave a review of the first unit and an unsent draft on the second."""
    sent = {"assignment_id": slots[0], "version": 1, "answer_version": 1}
    draft = {"assignment_id": slots[1], "task_id": task.scope.task_id, "run_id": run}
    async with engine.begin() as conn:
        await write_rows(conn, REVISION_TABLE, [_content() | sent | {"submitted_at": WHEN}])
        own = {"reviewer_membership_id": reviewer, "version": 1, "updated_at": WHEN}
        await write_rows(conn, "annotation_review_draft", [_content() | draft | own])
        await conn.execute(
            update(AnnotationReviewUnit)
            .where(AnnotationReviewUnit.assignment_id == slots[0])
            .values(review_version=1, reviewed_at=WHEN)
        )


async def test_a_stored_review_alone_refuses_the_step_down(review_engine: AsyncEngine) -> None:
    """Scenario: 只有審核內容時也拒絕降版: the unit was not told of its review."""
    task = await write_board(review_engine, "untold", status="official_run_in_progress")
    slot = await task.work(await task.official(), 0, minute=1)
    await run_alembic(review_engine, "upgrade", REVIEW_REVISION)
    sent = {"assignment_id": slot, "version": 1, "answer_version": 1, "submitted_at": WHEN}
    async with review_engine.begin() as conn:
        await write_rows(conn, REVISION_TABLE, [_content() | sent])
    before = await _structure(review_engine)

    with pytest.raises(RuntimeError, match="0 review unit.* 1 review"):
        await run_alembic(review_engine, "downgrade", below())

    assert await _structure(review_engine) == before
    async with review_engine.begin() as conn:
        kept = select(func.count()).select_from(AnnotationReviewRevision)
        assert (await conn.execute(kept)).scalar_one() == 1
        await delete_rows(conn, (AnnotationReviewRevision,))


async def test_the_step_down_is_refused_once_a_review_was_sent(review_engine: AsyncEngine) -> None:
    """Scenario: 有審核紀錄時降版被拒絕."""
    task = await write_board(review_engine, "reviewed", status="official_run_in_progress")
    reviewer = await task.reviewer(order=0)
    run = await task.official()
    slots = [await task.work(run, position, minute=position) for position in range(2)]
    await run_alembic(review_engine, "upgrade", REVIEW_REVISION)
    await _review_and_draft(review_engine, task, run, slots, reviewer)
    before = await _structure(review_engine)

    with pytest.raises(RuntimeError, match="1 review unit.* reviewed already"):
        await run_alembic(review_engine, "downgrade", below())

    assert await _structure(review_engine) == before
    assert await task.units() == {(0, 1): reviewer, (1, 1): reviewer}
    async with review_engine.begin() as conn:
        assert (await conn.execute(select(VERSION))).scalar_one() == REVIEW_REVISION
        with pytest.raises(IntegrityError, match="append-only"):
            await conn.execute(delete(AnnotationReviewRevision))
    async with review_engine.begin() as conn:
        await delete_rows(conn, (AnnotationReviewRevision,))
        await conn.execute(update(AnnotationReviewUnit).values(review_version=0, reviewed_at=None))

    await run_alembic(review_engine, "downgrade", below())

    assert REVIEW_TABLES.isdisjoint(await _structure(review_engine))
    async with review_engine.connect() as conn:
        records = select(func.count()).select_from(table("annotation_record"))
        assert (await conn.execute(records)).scalar_one() == 2
    assert await task.roster() == [(reviewer, False)]
