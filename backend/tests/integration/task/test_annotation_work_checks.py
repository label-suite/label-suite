"""Integration tests that the nine annotation work tables reject invalid values (D3, D3b).

Covers the spec ``database-migration`` scenario "九張表擋下不合法的值": sixteen direct writes,
three of them an explicit Python ``None`` in a JSON column, are rejected on both tiers, and
``None`` is stored as SQL ``NULL``, not as the JSON ``null`` literal. The structure and the
other constraints are checked in ``test_annotation_work_schema.py``.

Rows are written with Core ``insert`` so nothing in the application stands between the
write and the constraint. A rejected CHECK is matched by its name, which both tiers put in
the message; a rejected NOT NULL by its column name. Every test runs on ``work_engine``
(``conftest.py``): an empty head before and after.
"""

import uuid
from collections.abc import Awaitable, Callable
from typing import Any

import pytest
from sqlalchemy import insert, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine

from app.modules.task.models import (
    AnnotationHistoryEvent,
    AnnotationRecord,
    Submission,
    TaskAnnotationAssignment,
    TaskRun,
    TaskRunCycle,
    TaskSampleSnapshot,
)
from tests.integration.annotation_work_rows import (
    WHEN,
    WorkChain,
    assignment_row,
    cycle_row,
    history_row,
    record_row,
    run_row,
    snapshot_row,
    submission_row,
    write_chain,
)

pytestmark = pytest.mark.integration

Write = Callable[[AsyncConnection, WorkChain], Awaitable[None]]


async def _fresh_snapshot(conn: AsyncConnection, chain: WorkChain) -> uuid.UUID:
    """Write another snapshot, so a run under test does not collide on its unique snapshot."""
    row = snapshot_row(chain.scope, chain.cycle_id)
    await conn.execute(insert(TaskSampleSnapshot), [row])
    return uuid.UUID(str(row["id"]))


async def _fresh_slot(conn: AsyncConnection, chain: WorkChain) -> uuid.UUID:
    """Write another slot of the item, so a record under test has no live record beside it."""
    row = assignment_row(chain.scope, chain.run_id, chain.dataset_item_id, slot_no=2)
    await conn.execute(insert(TaskAnnotationAssignment), [row])
    return uuid.UUID(str(row["id"]))


def _cycle(**values: Any) -> Write:
    async def write(conn: AsyncConnection, chain: WorkChain) -> None:
        await conn.execute(insert(TaskRunCycle), [cycle_row(chain.scope, **values)])

    return write


def _run(**values: Any) -> Write:
    async def write(conn: AsyncConnection, chain: WorkChain) -> None:
        snapshot_id = await _fresh_snapshot(conn, chain)
        row = run_row(chain.scope, chain.cycle_id, chain.trial_round_id, snapshot_id, **values)
        await conn.execute(insert(TaskRun), [row])

    return write


def _slot(**values: Any) -> Write:
    async def write(conn: AsyncConnection, chain: WorkChain) -> None:
        row = assignment_row(chain.scope, chain.run_id, chain.dataset_item_id, **values)
        await conn.execute(insert(TaskAnnotationAssignment), [row])

    return write


def _record(**values: Any) -> Write:
    async def write(conn: AsyncConnection, chain: WorkChain) -> None:
        slot_id = await _fresh_slot(conn, chain)
        row = record_row(chain.scope, chain.run_id, slot_id, **values)
        await conn.execute(insert(AnnotationRecord), [row])

    return write


def _submission(**values: Any) -> Write:
    async def write(conn: AsyncConnection, chain: WorkChain) -> None:
        await conn.execute(
            insert(Submission), [submission_row(chain.scope, chain.run_id, **values)]
        )

    return write


def _event(**values: Any) -> Write:
    async def write(conn: AsyncConnection, chain: WorkChain) -> None:
        row = history_row(chain.scope, chain.run_id, chain.assignment_id, event_no=2, **values)
        await conn.execute(insert(AnnotationHistoryEvent), [row])

    return write


def _snapshot(**values: Any) -> Write:
    async def write(conn: AsyncConnection, chain: WorkChain) -> None:
        row = snapshot_row(chain.scope, chain.cycle_id, **values)
        await conn.execute(insert(TaskSampleSnapshot), [row])

    return write


REJECTED_WRITES: dict[str, tuple[Write, str]] = {
    "cycle closed without a reason": (
        _cycle(cycle_no=2, closed_at=WHEN),
        "ck_task_run_cycle_closed_pair",
    ),
    "cycle closed as cancelled": (
        _cycle(cycle_no=2, closed_at=WHEN, close_reason="cancelled"),
        "ck_task_run_cycle_close_reason_allowed",
    ),
    "run of stage pilot": (_run(run_type="pilot"), "ck_task_run_run_type_allowed"),
    "official run with a trial round": (
        _run(run_type="official_run"),
        "ck_task_run_official_without_round",
    ),
    "run of zero items": (_run(item_count=0), "ck_task_run_item_count_positive"),
    "slot number zero": (_slot(slot_no=0), "ck_task_annotation_assignment_slot_no_positive"),
    "record status deleted": (_record(status="deleted"), "ck_annotation_record_status_allowed"),
    "submitted record without a time": (
        _record(status="submitted"),
        "ck_annotation_record_submitted_has_time",
    ),
    "abandoned record without a time": (
        _record(status="abandoned"),
        "ck_annotation_record_abandoned_has_time",
    ),
    "record version zero": (_record(version=0), "ck_annotation_record_version_positive"),
    "failed job without a code": (
        _submission(status="failed", finished_at=WHEN),
        "ck_submission_failed_has_code",
    ),
    "history action abandoned": (
        _event(action="abandoned"),
        "ck_annotation_history_event_action_allowed",
    ),
    "history event with two sources": (
        _event(annotation_record_id=uuid.uuid4(), review_revision_id=uuid.uuid4()),
        "ck_annotation_history_event_one_source_at_most",
    ),
    "submitted event with a None snapshot": (
        _event(action="submitted", result_snapshot=None),
        "ck_annotation_history_event_snapshot_for_answer_changes",
    ),
    "record with a None answer": (_record(answer_payload=None), "answer_payload"),
    "snapshot with None overrides": (
        _snapshot(target_agreement_overrides=None),
        "target_agreement_overrides",
    ),
}
"""The sixteen writes the spec lists, each with the constraint or column its error names."""


async def test_the_nine_tables_reject_invalid_values(work_engine: AsyncEngine) -> None:
    """九張表擋下不合法的值.

    Each write runs in its own transaction on top of one valid chain. A write is counted as
    rejected only when the database raised and named the expected constraint or column, so
    a write that fails on another constraint does not pass for the one under test.
    """
    chain = await write_chain(work_engine, "invalid-values@example.test", dataset=True)
    outcomes: dict[str, str] = {}
    for case, (write, expected) in REJECTED_WRITES.items():
        try:
            async with work_engine.begin() as conn:
                await write(conn, chain)
        except DBAPIError as error:
            outcomes[case] = "rejected" if expected in str(error.orig) else str(error.orig)
        else:
            outcomes[case] = "accepted"

    assert len(REJECTED_WRITES) == 16
    assert outcomes == dict.fromkeys(REJECTED_WRITES, "rejected")


async def test_a_none_json_value_is_stored_as_sql_null(work_engine: AsyncEngine) -> None:
    """``None`` 存成 SQL 的 ``NULL``，不是 JSON 的 ``null`` 字面值."""
    chain = await write_chain(work_engine, "json-null@example.test", dataset=True)
    async with work_engine.begin() as conn:
        await conn.execute(
            insert(AnnotationHistoryEvent),
            [
                history_row(
                    chain.scope, chain.run_id, chain.assignment_id, event_no=2, result_snapshot=None
                )
            ],
        )
    async with work_engine.connect() as conn:
        null_rows = (
            await conn.execute(
                text(
                    "SELECT count(*) FROM annotation_history_event "
                    "WHERE event_no = 2 AND result_snapshot IS NULL"
                )
            )
        ).scalar_one()

    assert null_rows == 1
