"""What a round's agreement costs does not grow with its items, but for the pages (iaa-computing
design D2).

How long the largest rounds take was measured by hand and stands in the change's system design.
Here is what keeps those numbers true: one more page is a fixed number of statements, and only
the answers of one page are in memory at a time.
"""

import gc
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import event, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.celery_app import LabelSuiteCelery, worker_session
from app.modules.task.models import TaskMembership
from app.modules.task.repository import IaaAnswerRow
from app.modules.task.service import IaaComputationService, IaaRunOutcome
from tests.conftest import make_test_database_settings
from tests.support.iaa import RoundCase, add_job, round_state, worker_app
from tests.support.iaa_answers import real_selector
from tests.support.iaa_volume import IaaVolume, add_iaa_volume

pytestmark = pytest.mark.integration

PAGE, PER_ITEM = 100, 3


@pytest.fixture
def worker(tmp_path: Path, account_db: AsyncSession) -> Iterator[LabelSuiteCelery]:
    with worker_app(make_test_database_settings(tmp_path)) as app:
        yield app


def _rows_in_memory() -> int:
    return sum(isinstance(each, IaaAnswerRow) for each in gc.get_objects())


async def _cost(
    db: AsyncSession, app: LabelSuiteCelery, output_type: str, items: int
) -> tuple[int, int]:
    """Compute a round; return its statements and the most answers alive at a statement."""
    volume = IaaVolume(
        output_type, items=items, per_item=PER_ITEM, annotators=PER_ITEM, marks=2, characters=50
    )
    written = await add_iaa_volume(db, volume)
    members = select(TaskMembership.id).where(TaskMembership.task_id == written.task_id)
    member = (await db.scalars(members.limit(1))).one()
    case = RoundCase(written.task_id, written.round_id, written.run_id, member)
    job_id = await add_job(db, case)
    alive: list[int] = []

    def look(_conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        alive.append(_rows_in_memory())

    with worker_session(app) as session:
        engine = app.worker_database.engine
        assert engine is not None
        event.listen(engine, "before_cursor_execute", look)
        try:
            outcome = IaaComputationService(session, real_selector()).run(job_id, "message-1")
        finally:
            event.remove(engine, "before_cursor_execute", look)
    assert outcome is IaaRunOutcome.DONE
    state = await round_state(db, case)
    assert state.result is not None
    assert state.result.outputs[0]["item_count"] == items
    return len(alive), max(alive)


@pytest.mark.parametrize(
    ("output_type", "per_page"),
    [("single_label", 1), ("relation_identification", 1), ("sequence_tagging", 2)],
)
async def test_a_page_more_costs_the_same_statements_and_no_memory(
    account_db: AsyncSession, worker: LabelSuiteCelery, output_type: str, per_page: int
) -> None:
    """Ten times as many items: eighteen pages more, and never more than a page of answers."""
    few, few_alive = await _cost(account_db, worker, output_type, 200)
    many, many_alive = await _cost(account_db, worker, output_type, 2_000)

    assert many - few == 18 * per_page
    assert 0 < few_alive <= PAGE * PER_ITEM
    assert many_alive <= PAGE * PER_ITEM
