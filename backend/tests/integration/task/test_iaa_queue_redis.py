"""The IAA task through a real Redis and a real worker (design D8, D11).

The worker runs in this process and consumes ``scoring`` as the deployed one does; the
database is a SQLite file. Every broker key gets a random prefix, so the test shares no
queue with anything else on that Redis and removes exactly what it wrote. Without
``TEST_REDIS_URL`` the test is skipped; with it set but unreachable it fails.
"""

import asyncio
import os
import secrets
from collections.abc import AsyncIterator
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

import pytest
from celery.contrib.testing.worker import start_worker
from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.modules.task.service import IaaDispatchStatus, IaaScheduleService
from tests.support.iaa import add_iaa_task, add_round, lite_engine, round_state, worker_app

TEST_REDIS_URL = os.environ.get("TEST_REDIS_URL") or None

pytestmark = [
    pytest.mark.integration,
    pytest.mark.redis,
    pytest.mark.skipif(TEST_REDIS_URL is None, reason="needs TEST_REDIS_URL (a Redis server)"),
]

WAIT_SECONDS = 30.0


@pytest.fixture
def server_url() -> str:
    """``TEST_REDIS_URL`` without a database number, which ``REDIS_URL`` refuses."""
    assert TEST_REDIS_URL is not None
    return urlunsplit(urlsplit(TEST_REDIS_URL)._replace(path=""))


@pytest.fixture
async def key_prefix(server_url: str) -> AsyncIterator[str]:
    prefix = f"iaa-test-{secrets.token_hex(8)}:"
    yield prefix
    client = Redis.from_url(f"{server_url}/0")
    try:
        async for key in client.scan_iter(match=f"{prefix}*"):
            await client.delete(key)
    finally:
        await client.aclose()


async def test_a_real_worker_takes_the_job_from_scoring_and_computes_the_round(
    tmp_path: Path, server_url: str, key_prefix: str
) -> None:
    """Scenario: 經真的佇列算完."""
    async with lite_engine(tmp_path) as (engine, database):
        with worker_app(database, stand_in=True, redis_url=server_url) as app:
            app.conf.broker_transport_options = {
                **app.conf.broker_transport_options,
                "global_keyprefix": key_prefix,
            }
            async with async_sessionmaker(engine, expire_on_commit=False)() as db:
                task_id, member_id = await add_iaa_task(db)
                case = await add_round(db, task_id, member_id)
                service = IaaScheduleService(db, app)
                ticket = await service.request(task_id, case.trial_round_id, member_id)
                await db.commit()

                assert await service.dispatch(ticket) is IaaDispatchStatus.QUEUED
                assert (await round_state(db, case)).job.status == "pending"

                with start_worker(app, queues=["scoring"], pool="solo", perform_ping_check=False):
                    deadline = asyncio.get_running_loop().time() + WAIT_SECONDS
                    while (state := await round_state(db, case)).status == "pending":
                        if asyncio.get_running_loop().time() > deadline:
                            pytest.fail(f"still {state.job.status} after {WAIT_SECONDS} seconds")
                        await asyncio.sleep(0.1)

    assert (state.status, state.job.status) == ("done", "done")
    assert state.job.celery_task_id == str(ticket.submission_id)
    assert state.result is not None
