"""The revision that adds the rulings, up and down (#1350).

Covers the spec ``database-migration`` requirement 「仲裁的兩張表與單位的兩欄可升可降」, with real
rows on both databases. PostgreSQL runs share one database, so every test starts with ``downgrade
base`` and ends at an empty head. What only happens to SQLite is in
``test_arbitration_migration_sqlite.py``.
"""

import asyncio
from collections.abc import AsyncIterator
from typing import Any

import pytest
from alembic.script import ScriptDirectory
from sqlalchemy import Connection, inspect, literal_column, select, table, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

from tests.conftest import TEST_DATABASE_URL, alembic_config, run_alembic
from tests.integration.annotation_work_rows import WHEN, history_row, write_chain
from tests.integration.conftest import clear_accounts
from tests.integration.review_rows import add_reviewer, draft_row, store, unit_row
from tests.integration.ruling_rows import (
    FINAL,
    REVIEW,
    STAMP,
    UNIT,
    VOTE,
    Disputed,
    final_row,
    review_again,
    rule,
    set_unit,
    vote_row,
    write_disputed,
)
from tests.support.protected_tables import empty_history

pytestmark = pytest.mark.integration

REVISION = "c4a7e19d5b83"
BEFORE = "9c1e5b7a3d42"
HISTORY = "annotation_history_event"


def test_there_is_one_head_and_the_revision_sits_on_the_count_of_disputes() -> None:
    script = ScriptDirectory.from_config(alembic_config())
    revision = script.get_revision(REVISION)

    assert len(script.get_heads()) == 1
    assert revision is not None
    assert revision.down_revision == BEFORE


@pytest.fixture
async def engine(db_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield the test database empty at the revision below, and leave it at an empty head."""
    await empty_history(db_engine)
    await run_alembic(db_engine, "downgrade", "base")
    await run_alembic(db_engine, "upgrade", BEFORE)
    try:
        yield db_engine
    finally:
        await run_alembic(db_engine, "upgrade", "head")
        await clear_accounts(db_engine)


# --- what the tests look at -------------------------------------------------------------


def parts(definition: str) -> list[str]:
    """Return what a definition consists of, split at its outer commas, without line breaks."""
    found, depth = [""], 0
    for char in " ".join(definition.split()):
        depth += (char == "(") - (char == ")")
        if char == "," and depth == 1:
            found.append("")
        else:
            found[-1] += char
    name, _, first = found[0].partition("(")
    return [part.strip() for part in (name, first, *found[1:-1], found[-1].removesuffix(")"))]


def _definitions(connection: Connection) -> Any:
    """Return every column, comment, constraint, index, trigger and function as it is stored."""
    if connection.dialect.name == "sqlite":
        found = connection.execute(
            text("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY 1, 2")
        )
        # Alembic writes the constraints of a rebuilt table in no fixed order.
        return [(kind, name, sorted(parts(sql))) for kind, name, sql in found]
    queries = (
        "SELECT table_name, column_name, data_type, is_nullable, column_default,"
        " col_description(format('%I', table_name)::regclass, ordinal_position)"
        " FROM information_schema.columns WHERE table_schema = 'public' ORDER BY 1, 2",
        "SELECT conrelid::regclass::text, conname, pg_get_constraintdef(oid), convalidated"
        " FROM pg_constraint WHERE connamespace = 'public'::regnamespace ORDER BY 1, 2",
        "SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' ORDER BY 1",
        "SELECT tgname, pg_get_triggerdef(oid) FROM pg_trigger WHERE NOT tgisinternal ORDER BY 1",
        "SELECT proname FROM pg_proc WHERE pronamespace = 'public'::regnamespace ORDER BY 1",
    )
    return [[tuple(row) for row in connection.execute(text(query))] for query in queries]


async def _rows(engine: AsyncEngine) -> dict[str, list[str]]:
    """Return every row of every table by its named columns, the revision left out."""
    async with engine.connect() as conn:
        names = await conn.run_sync(lambda sync: inspect(sync).get_table_names())
        found = {}
        for name in set(names) - {"alembic_version"}:
            whole: Any = select(literal_column("*")).select_from(table(name))
            rows = (await conn.execute(whole)).mappings()
            found[name] = sorted(str(sorted((k, str(v)) for k, v in row.items())) for row in rows)
        return found


async def state(engine: AsyncEngine) -> tuple[Any, dict[str, list[str]], str]:
    """Return every definition, every row of every table and the revision."""
    async with engine.connect() as conn:
        definitions = await conn.run_sync(_definitions)
        version = (await conn.execute(text("SELECT version_num FROM alembic_version"))).scalar_one()
    return definitions, await _rows(engine), version


async def _refused(engine: AsyncEngine, sql: str, match: str) -> None:
    with pytest.raises(IntegrityError, match=match):
        async with engine.begin() as conn:
            await conn.execute(text(sql))


async def write_three_units(engine: AsyncEngine) -> None:
    """Write a reviewed unit, a drafted one and one nobody looked at, each in its own task."""
    reviewed = await write_disputed(engine, "reviewed")
    drafted = await write_chain(engine, "drafted@example.test", dataset=True)
    reviewer = await add_reviewer(engine, drafted.scope, "drafting@example.test")
    await store(engine, UNIT, unit_row(drafted, reviewer_membership_id=reviewer))
    await store(engine, "annotation_review_draft", draft_row(drafted, reviewer))
    pending = await write_chain(engine, "pending@example.test", dataset=True)
    await store(engine, UNIT, unit_row(pending))
    for chain in (reviewed.chain, pending):
        event = history_row(
            chain.scope,
            chain.run_id,
            chain.assignment_id,
            event_no=2,
            action="submitted",
            result_snapshot={"outputs": []},
            started_at=WHEN,
            lead_time_ms=60_000,
            annotation_record_id=chain.record_id,
        )
        await store(engine, HISTORY, event)


# --- up, down and up again --------------------------------------------------------------


async def test_every_kind_of_unit_goes_up_down_and_up_again(engine: AsyncEngine) -> None:
    """Scenario: 有票時拒絕降版 (2), with the drafts, the reviews and the history of the units."""
    await write_three_units(engine)
    before = await state(engine)
    assert [len(before[1][name]) for name in (UNIT, REVIEW, HISTORY)] == [3, 1, 5]

    await run_alembic(engine, "upgrade", REVISION)
    upgraded = await state(engine)
    await run_alembic(engine, "downgrade", BEFORE)
    downgraded = await state(engine)
    await run_alembic(engine, "upgrade", REVISION)

    assert downgraded == before
    assert await state(engine) == upgraded
    assert (upgraded[1][VOTE], upgraded[1][FINAL]) == ([], [])
    unchanged = before[1].keys() - {UNIT}
    assert {name: upgraded[1][name] for name in unchanged} == {n: before[1][n] for n in unchanged}
    for old, new in zip(before[1][UNIT], upgraded[1][UNIT], strict=True):
        assert (
            new.replace("('ruled_at', 'None'), ", "").replace(
                "('ruled_by_membership_id', 'None'), ", ""
            )
            == old
        )
    for name in ("task_membership", UNIT):
        await _refused(engine, f"DELETE FROM {name}", r"(?i)foreign key")  # noqa: S608
    await store(engine, UNIT, unit_row(await write_chain(engine, "new@example.test", dataset=True)))


async def test_the_rest_of_the_schema_stays_as_it_was(engine: AsyncEngine) -> None:
    before, _, _ = await state(engine)

    await run_alembic(engine, "upgrade", REVISION)
    after, _, _ = await state(engine)

    if engine.dialect.name == "sqlite":
        old, new = ({name: (kind, sql) for kind, name, sql in each} for each in (before, after))
        assert {name for name in old if new[name] != old[name]} == {UNIT, HISTORY}
        assert not old.keys() - new.keys()
        return
    changed = [
        sorted({row[:2] for row in set(o) ^ set(n)}) for o, n in zip(before, after, strict=True)
    ]
    columns = [row for row in changed[0] if row[0] not in {VOTE, FINAL}]
    assert columns == [
        (HISTORY, "result_snapshot"),
        (UNIT, "ruled_at"),
        (UNIT, "ruled_by_membership_id"),
    ]
    assert [row for row in changed[1] if row[0] not in {VOTE, FINAL}] == [
        (HISTORY, "ck_annotation_history_event_snapshot_for_answer_changes"),
        (UNIT, "ck_annotation_review_unit_ruled_together"),
        (UNIT, "ck_annotation_review_unit_ruled_was_reviewed"),
        (UNIT, "fk_annotation_review_unit_ruled_by_membership"),
    ]
    assert all(row[3] for row in after[1]), "a constraint was never checked against the rows"


# --- what the new schema refuses --------------------------------------------------------


async def test_an_item_is_ruled_on_once_and_a_long_key_fits(engine: AsyncEngine) -> None:
    """Scenario: 升到最新後擋得住第二張票."""
    unit = await write_disputed(engine, "votes")
    await run_alembic(engine, "upgrade", REVISION)
    first = vote_row(unit)
    await store(engine, VOTE, first)

    # SQLite answers before its own keys do, because the insert would take the place of a row.
    taken = "append-only" if engine.dialect.name == "sqlite" else "{}"
    with pytest.raises(IntegrityError, match=taken.format("unit_output_digest")):
        await store(engine, VOTE, first | {"id": unit.review_id, "item_no": 2})
    with pytest.raises(IntegrityError, match=taken.format("unit_item_no")):
        await store(engine, VOTE, vote_row(unit, item_key="another"))
    for wrong, check in (({"choice": "both"}, "choice_allowed"), ({"item_no": 0}, "item_no_pos")):
        with pytest.raises(IntegrityError, match=check):
            await store(engine, VOTE, vote_row(unit, 3) | wrong)
    await store(engine, VOTE, vote_row(unit, 2, item_key="字" * 10_000))
    await store(engine, FINAL, final_row(unit))

    for name, change in (
        (VOTE, "reason = 'x'"),
        (FINAL, "settled_at = NULL"),
        (HISTORY, "reason = 'x'"),
    ):
        await _refused(engine, f"UPDATE {name} SET {change}", f"{name} is append-only")  # noqa: S608
        await _refused(engine, f"DELETE FROM {name}", f"{name} is append-only")  # noqa: S608
    assert [len((await _rows(engine))[name]) for name in (VOTE, FINAL, HISTORY)] == [2, 1, 1]


async def test_when_and_by_whom_come_together_and_after_a_review(engine: AsyncEngine) -> None:
    """Scenario: 兩欄要一起有值."""
    unit = await write_disputed(engine, "together")
    pending = await write_chain(engine, "unseen@example.test", dataset=True)
    await store(engine, UNIT, unit_row(pending))
    await run_alembic(engine, "upgrade", REVISION)
    unseen = Disputed(pending, unit.reviewer, unit.arbiter, unit.review_id)
    own = await add_reviewer(engine, pending.scope, "own-arbiter@example.test")
    cases: tuple[tuple[Disputed, dict[str, Any], str], ...] = (
        (unit, {"ruled_at": STAMP}, "ruled_together"),
        (unit, {"ruled_by_membership_id": unit.arbiter}, "ruled_together"),
        (unseen, {"ruled_at": STAMP, "ruled_by_membership_id": own}, "ruled_was_reviewed"),
        # A member of another task.
        (unit, {"ruled_at": STAMP, "ruled_by_membership_id": own}, r"(?i)foreign key"),
    )

    for target, values, match in cases:
        with pytest.raises(IntegrityError, match=match):
            async with engine.begin() as conn:
                await set_unit(conn, target, **values)

    async with engine.begin() as conn:
        await set_unit(conn, unit, ruled_at=STAMP, ruled_by_membership_id=unit.arbiter)


async def test_a_ruling_may_leave_the_snapshot_out_and_a_modification_not(
    engine: AsyncEngine,
) -> None:
    unit = await write_disputed(engine, "snapshot")
    chain = unit.chain
    by = {"actor_membership_id": unit.arbiter, "actor_task_role": "reviewer"}

    def event(number: int, action: str) -> dict[str, Any]:
        return history_row(
            chain.scope, chain.run_id, chain.assignment_id, event_no=number, action=action, **by
        )

    with pytest.raises(IntegrityError, match="snapshot_for_answer_changes"):
        await store(engine, HISTORY, event(2, "adjudicated"))
    await run_alembic(engine, "upgrade", REVISION)

    await store(engine, HISTORY, event(2, "adjudicated"))
    for action in ("modified", "submitted"):
        with pytest.raises(IntegrityError, match="snapshot_for_answer_changes"):
            await store(engine, HISTORY, event(3, action))


# --- the way back -----------------------------------------------------------------------


@pytest.mark.parametrize("kind", ["votes", "unit", "final", "event"])
async def test_a_ruling_stops_the_way_back_before_anything_changes(
    engine: AsyncEngine, kind: str
) -> None:
    """Scenario: 有票時拒絕降版 (1)."""
    unit = await write_disputed(engine, "stop")
    await run_alembic(engine, "upgrade", REVISION)
    if kind == "votes":
        await store(engine, VOTE, vote_row(unit))
    elif kind == "unit":
        async with engine.begin() as conn:
            await set_unit(conn, unit, ruled_at=STAMP, ruled_by_membership_id=unit.arbiter)
    elif kind == "final":
        await store(engine, FINAL, final_row(unit))
    else:
        chain = unit.chain
        event = history_row(
            chain.scope, chain.run_id, chain.assignment_id, event_no=2, action="adjudicated"
        )
        await store(engine, HISTORY, event)
    before = await state(engine)
    counts = {
        "votes": "^1 ruling.* on 0 unit.* 0 final",
        "unit": "^0 ruling.* on 1 unit.* 0 final",
        "final": "^0 ruling.* on 0 unit.* 1 final",
        "event": "0 final .* and 1 event",
    }

    with pytest.raises(RuntimeError, match=counts[kind]):
        await run_alembic(engine, "downgrade", BEFORE)

    assert await state(engine) == before


# --- an older version of the program ----------------------------------------------------


@pytest.mark.parametrize("settle", [False, True], ids=["left to the leader", "settled"])
async def test_the_program_of_before_cannot_change_what_was_ruled_on(
    engine: AsyncEngine, settle: bool
) -> None:
    """Scenario: 前一版的程式改不了已裁定的審核."""
    unit = await write_disputed(engine, "older")
    free = await write_disputed(engine, "not-ruled")
    await run_alembic(engine, "upgrade", REVISION)
    async with engine.begin() as conn:
        await rule(conn, unit, settle=settle)
    before = await state(engine)

    with pytest.raises(IntegrityError, match="annotation_review_unit was ruled on"):
        async with engine.begin() as conn:
            await review_again(conn, unit)

    assert await state(engine) == before
    async with engine.begin() as conn:
        await review_again(conn, free)
    assert len((await _rows(engine))[REVIEW]) == 3


@pytest.mark.postgres
@pytest.mark.skipif(TEST_DATABASE_URL is None, reason="needs TEST_DATABASE_URL (PostgreSQL)")
@pytest.mark.parametrize("keep", [True, False], ids=["committed", "taken back"])
async def test_a_review_waits_for_a_ruling_that_is_not_committed(
    engine: AsyncEngine, keep: bool
) -> None:
    """前一版的程式改不了已裁定的審核, the ruling still open elsewhere."""
    unit = await write_disputed(engine, "waiting")
    await run_alembic(engine, "upgrade", REVISION)

    async def late() -> None:
        async with engine.begin() as conn:
            await conn.execute(text("SET LOCAL application_name = 'late review'"))
            await review_again(conn, unit)

    async with engine.connect() as first:
        await rule(first, unit, settle=False)
        waiting = asyncio.create_task(late())
        try:
            await _until_it_waits(engine)
            assert not waiting.done()
        finally:
            await (first.commit() if keep else first.rollback())
    if keep:
        with pytest.raises(IntegrityError, match="annotation_review_unit was ruled on"):
            await waiting
    else:
        await waiting

    assert len((await _rows(engine))[REVIEW]) == (1 if keep else 2)


async def _until_it_waits(engine: AsyncEngine) -> None:
    """Return once the late review waits for a lock."""
    query = text(
        "SELECT count(*) FROM pg_stat_activity"
        " WHERE application_name = 'late review' AND wait_event_type = 'Lock'"
    )
    async with asyncio.timeout(10), engine.connect() as conn:
        while not await conn.scalar(query):
            await conn.rollback()
            await asyncio.sleep(0.02)
