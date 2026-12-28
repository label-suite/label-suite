"""The IAA task through a real Redis and a real worker (design D8, D11).

The worker runs in this process and consumes ``scoring`` as the deployed one does; the
database is a SQLite file. Every broker key gets a random prefix, so the test shares no
queue with anything else on that Redis and removes exactly what it wrote. Without
``TEST_REDIS_URL`` the test is skipped; with it set but unreachable it fails.
"""

import asyncio
import base64
import json
import os
import secrets
from collections.abc import AsyncIterator, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any, NamedTuple
from urllib.parse import urlsplit, urlunsplit

import pytest
from celery.contrib.testing.worker import start_worker
from redis.asyncio import Redis
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.celery_app import LabelSuiteCelery
from app.core.config import DatabaseSettings
from app.modules.task.models import TaskMembership
from app.modules.task.service import IaaDispatchStatus, IaaScheduleService
from tests.support.iaa import (
    RoundCase,
    RoundState,
    add_iaa_task,
    add_round,
    lite_engine,
    round_state,
    worker_app,
)
from tests.support.iaa_answers import Sent, add_answered_round, paths

TEST_REDIS_URL = os.environ.get("TEST_REDIS_URL") or None

pytestmark = [
    pytest.mark.integration,
    pytest.mark.redis,
    pytest.mark.skipif(TEST_REDIS_URL is None, reason="needs TEST_REDIS_URL (a Redis server)"),
]

WAIT_SECONDS = 30.0


class Queued(NamedTuple):
    """A job that went through the queue: its id, the message as Redis held it, the end."""

    job_id: str
    message: dict[str, Any]
    state: RoundState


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


async def _computed_by_a_worker(
    app: LabelSuiteCelery, db: AsyncSession, case: RoundCase, server_url: str, key_prefix: str
) -> Queued:
    """Queue the round, look at the message, let a real worker take it and wait for the end."""
    service = IaaScheduleService(db, app)
    ticket = await service.request(case.task_id, case.trial_round_id, case.membership_id)
    await db.commit()

    assert await service.dispatch(ticket) is IaaDispatchStatus.QUEUED
    assert (await round_state(db, case)).job.status == "pending"
    async with Redis.from_url(f"{server_url}/0") as redis:
        [message] = await redis.lrange(f"{key_prefix}scoring", 0, -1)

    with start_worker(app, queues=["scoring"], pool="solo", perform_ping_check=False):
        deadline = asyncio.get_running_loop().time() + WAIT_SECONDS
        while (state := await round_state(db, case)).status == "pending":
            if asyncio.get_running_loop().time() > deadline:
                pytest.fail(f"still {state.job.status} after {WAIT_SECONDS} seconds")
            await asyncio.sleep(0.1)
    return Queued(str(ticket.submission_id), json.loads(message), state)


@contextmanager
def _app(
    database: DatabaseSettings, server_url: str, key_prefix: str, *, stand_in: bool
) -> Iterator[LabelSuiteCelery]:
    with worker_app(database, stand_in=stand_in, redis_url=server_url) as app:
        app.conf.broker_transport_options = {
            **app.conf.broker_transport_options,
            "global_keyprefix": key_prefix,
        }
        yield app


async def test_a_real_worker_takes_the_job_from_scoring_and_computes_the_round(
    tmp_path: Path, server_url: str, key_prefix: str
) -> None:
    """Scenario: 經真的佇列算完."""
    async with lite_engine(tmp_path) as (engine, database):
        with _app(database, server_url, key_prefix, stand_in=True) as app:
            async with async_sessionmaker(engine, expire_on_commit=False)() as db:
                task_id, member_id = await add_iaa_task(db)
                case = await add_round(db, task_id, member_id)
                job_id, _, state = await _computed_by_a_worker(
                    app, db, case, server_url, key_prefix
                )

    assert (state.status, state.job.status) == ("done", "done")
    assert state.job.celery_task_id == job_id
    assert state.result is not None


async def test_a_real_worker_computes_the_answers(
    tmp_path: Path, server_url: str, key_prefix: str
) -> None:
    """Scenario: 真正的算法經真的佇列算完: the answers of three annotators, one of them removed."""
    labels = (("positive",) * 3, ("negative", "negative", "positive"), ("negative", "negative"))
    answers = [
        {
            name: Sent({"single_label": paths(label), "free_text": {"text": "CANARY-answer"}})
            for name, label in zip("abc", item, strict=False)
        }
        for item in labels
    ]
    async with lite_engine(tmp_path) as (engine, database):
        with _app(database, server_url, key_prefix, stand_in=False) as app:
            async with async_sessionmaker(engine, expire_on_commit=False)() as db:
                made = await add_answered_round(db, answers, outputs=("single_label", "free_text"))
                await db.execute(
                    update(TaskMembership)
                    .where(TaskMembership.id == made.annotators["c"].membership_id)
                    .values(membership_status="removed")
                )
                await db.commit()
                job_id, message, state = await _computed_by_a_worker(
                    app, db, made.case, server_url, key_prefix
                )

    assert (state.status, state.job.status) == ("done", "done")
    assert state.result is not None
    [entry] = state.result.outputs
    assert (entry["output_key"], entry["algorithm_version"]) == ("single_label", "nominal-alpha/1")
    assert (entry["value"], entry["std"]) == (0.5625, 0.57735026919)
    assert state.result.algorithm_version == "nominal-alpha/1"
    # What went through the queue: the job's identifier and nothing else.
    arguments, keywords, _ = json.loads(base64.b64decode(message["body"]))
    assert (arguments, keywords) == ([job_id], {})
    assert message["headers"]["argsrepr"] == f"('{job_id}',)"
