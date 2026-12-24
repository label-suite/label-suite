"""A closing action that fails part way leaves nothing (spec task-lifecycle "收尾動作和完成檢查一起
成立"; system-design L1).

The writes of the action that ends a round are counted first; then the same action is done once
per write with that write failing, and once with the commit failing. The failure is raised where
the driver would raise it, under the real runner, session and database.
"""

from collections.abc import Iterator
from pathlib import Path

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.celery_app import LabelSuiteCelery
from tests.conftest import make_test_database_settings
from tests.support.closing import Closer, add_running_task, run_state
from tests.support.failing_writes import failing_commit, writes_of
from tests.support.iaa import worker_app
from tests.support.mail import PublishSpy

pytestmark = pytest.mark.integration

WRITTEN = [
    "task",
    "task_annotation_exclusion",
    "task_trial_round",
    "task",
    "audit_events",
    "submission",
]
"""The lock, the action's own result, then what ending the round writes."""


@pytest.fixture
def celery_app(tmp_path: Path, audit_db: AsyncSession) -> Iterator[LabelSuiteCelery]:
    with worker_app(make_test_database_settings(tmp_path)) as app:
        yield app


async def test_a_failure_at_any_write_or_at_the_commit_undoes_the_action(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    celery_app: LabelSuiteCelery,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Scenario: 檢查途中失敗時收尾動作也不成立."""
    sent = PublishSpy().install(monkeypatch)
    engine = migrated_engine.sync_engine
    counted = await add_running_task(audit_client, audit_db, unassigned=1)
    with writes_of(engine) as writes:
        await (await Closer.of(migrated_engine, celery_app, counted)).exclude(0)
    assert writes == WRITTEN
    assert len(sent.calls) == 1

    task = await add_running_task(audit_client, audit_db, unassigned=1)
    leader = await Closer.of(migrated_engine, celery_app, task)
    before = await run_state(audit_db, task)
    for position in range(1, len(writes) + 1):
        with (
            writes_of(engine, fail_at=position) as reached,
            pytest.raises(RuntimeError, match="lost the connection"),
        ):
            await leader.exclude(0)
        assert reached == writes[:position]
        assert await run_state(audit_db, task) == before, f"write {position}"
    with (
        writes_of(engine) as reached,
        failing_commit(engine),
        pytest.raises(RuntimeError, match="lost the connection"),
    ):
        await leader.exclude(0)
    assert reached == writes
    assert await run_state(audit_db, task) == before
    assert len(sent.calls) == 1

    await leader.exclude(0)

    after = await run_state(audit_db, task)
    assert (after.status, after.exclusions) == ("waiting_iaa_confirmation", 1)
    assert (len(after.records), len(after.jobs), len(sent.calls)) == (1, 1, 2)
