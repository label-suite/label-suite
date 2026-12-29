"""What a reviewer reads and decides in the workspace gives nothing protected away
(annotation-review-unit; Hard Rule 6).

Everything protected in the files is a canary, as in ``test_dataset_leak_scan.py``, which calls
these endpoints for people who have no review. Here one is assigned to the caller.
"""

import io
import json
import logging
import tempfile
from collections.abc import Callable, Iterator
from pathlib import Path

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from tests.factories.datasets import CANARIES
from tests.support.annotation_list import set_task
from tests.support.browser import Browser
from tests.support.leak_scan import Scan, Watch, worker_messages
from tests.support.leak_scene import (
    REVIEWS,
    annotate,
    marked_task,
    owe,
    plain_task,
    read_pages,
    review,
    review_refused,
    shape_of,
    target_of,
    with_reviewer,
)
from tests.support.publications import published
from tests.support.task_list import Role, sign_in

pytestmark = pytest.mark.integration


@pytest.fixture
def watch(
    app: FastAPI,
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    capture_logs: Callable[[Settings], io.StringIO],
) -> Iterator[Watch]:
    """Watch the logs, the audit table, the worker's messages and the temporary directory."""
    spool = tmp_path / "spool"
    spool.mkdir()
    monkeypatch.setattr(tempfile, "tempdir", str(spool))
    log = capture_logs(app.state.settings.model_copy(update={"log_level": "DEBUG"}))
    caplog.set_level(logging.DEBUG)
    with worker_messages() as messages:
        yield Watch(app.state.engine.sync_engine, audit_db, spool, log, caplog, messages)


@pytest.fixture
async def owner(audit_client: httpx.AsyncClient, audit_db: AsyncSession) -> Browser:
    return await sign_in(audit_client, audit_db, "owner@example.com")


@pytest.mark.parametrize("talks", [False, True], ids=["a text", "a dialogue"])
async def test_an_assigned_reviewer_reads_and_decides_like_any_other(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    owner: Browser,
    watch: Watch,
    talks: bool,
) -> None:
    """Scenario: 全部端點的掃描: somebody whose review it is reaches all five, with the keys
    of a task without a test set. Once he has the item to annotate himself, three are refused, and
    the refusals and their statements give nothing away either."""
    http, db = audit_client, audit_db
    marked, shapes = await marked_task(owner, db, talks=talks, prefilled=True), []
    for task in (marked, await plain_task(owner, db, talks=talks)):
        annotator, email = f"a{task.id.hex}@example.com", f"r{task.id.hex}@example.com"
        writing = await sign_in(http, db, annotator, Role(task.id, "annotator"))
        reviewing = await sign_in(http, db, email, Role(task.id, "reviewer"))
        await set_task(db, task.id, min_annotators=4)
        await published(task)
        target = await target_of(db, task, annotator)
        by_annotator = Scan(writing, db, watch.engine)
        pages = await read_pages(by_annotator, target)
        await annotate(by_annotator, target, pages)
        target = await with_reviewer(db, await target_of(db, task, annotator), email)

        scan = Scan(reviewing, db, watch.engine)
        told = await review(scan, target)
        owing = Scan(reviewing, db, watch.engine)
        await owe(db, target, email)
        refused = await review_refused(owing, target)

        assert set(scan.statuses) == set(owing.statuses) == set(REVIEWS)
        assert set(scan.statuses.values()) == {200}
        assert (scan.leaks, owing.leaks) == ([], [])
        assert refused == {
            "getReviewWorkspace": 409,
            "listReviewWorkspaceUnits": 200,
            "getReviewWorkspaceUnit": 409,
            "updateReviewDraft": 409,
            "getReviewGuidelineFile": 200,
            "listReviewUnits": 200,
            "getReviewItem": 409,
        }
        unit = told["getReviewWorkspaceUnit"]
        assert (unit["branch"], unit["unitId"]) == ("reviewable", str(target.unit))
        assert unit["fields"] == pages["getAnnotationWorkspaceItem"]["fields"]
        assert unit["draft"] is not None
        assert "CANARY" not in json.dumps(told)
        shapes.append(shape_of(told))
    assert await watch.leaks() == []

    assert shapes[0] == shapes[1]


async def test_a_reviewers_page_that_gives_something_away_is_named(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, owner: Browser, watch: Watch
) -> None:
    """The scan is worth something there as well: a protected value in an answer is found."""
    http, db = audit_client, audit_db
    task = await marked_task(owner, db, prefilled=True)
    writing = await sign_in(http, db, "a@example.com", Role(task.id, "annotator"))
    reviewing = await sign_in(http, db, "r@example.com", Role(task.id, "reviewer"))
    await set_task(db, task.id, min_annotators=4)
    await published(task)
    target = await target_of(db, task, "a@example.com")
    by_annotator = Scan(writing, db, watch.engine)
    await annotate(by_annotator, target, await read_pages(by_annotator, target))
    target = await with_reviewer(db, await target_of(db, task, "a@example.com"), "r@example.com")

    async def give_away(response: httpx.Response) -> None:
        response.headers["X-Trace"] = CANARIES["answer"]

    http.event_hooks["response"].append(give_away)
    scan = Scan(reviewing, db, watch.engine)
    await review(scan, target)

    assert {leak.split(":")[0] for leak in scan.leaks} == set(REVIEWS)
