"""What a reviewer reads and decides in the workspace gives nothing protected away, and what the
annotator is told after it neither (annotation-review-unit, annotation-answer-lock; Hard Rule 6).

Everything protected in the files is a canary, as in ``test_dataset_leak_scan.py``, which calls
these endpoints for people who have no review. Here one is assigned to the caller.
"""

import io
import json
import logging
import tempfile
import uuid
from collections.abc import Callable, Iterator
from dataclasses import replace
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.modules.task.models import (
    AnnotationReviewUnit,
    TaskAnnotationAssignment,
    TaskReviewerRosterMember,
)
from app.modules.task.work_states import RunType
from tests.factories.datasets import CANARIES
from tests.support.annotation_list import member_of, set_task
from tests.support.browser import Browser
from tests.support.leak_calls import CALLS, Target, operations
from tests.support.leak_review import (
    REVIEWS,
    owe,
    read_list,
    resolve_all,
    review,
    review_refused,
    rule,
    rule_as_leader,
    send,
    with_arbiter,
    with_reviewer,
)
from tests.support.leak_scan import Scan, Watch, worker_messages
from tests.support.leak_scene import (
    DOCUMENT,
    annotate,
    marked_task,
    plain_task,
    read_pages,
    shape_of,
    target_of,
    write_once_reviewed,
)
from tests.support.publications import ReadyTask, published
from tests.support.task_list import Role, sign_in
from tests.support.trial_rounds import add_official_run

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


async def _settle(scan: Scan, target: Target, told: dict[str, Any]) -> list[dict[str, Any]]:
    """Leave the unit in dispute, then settle it, and read everything of it after both reviews.

    The list says of the answers what it said before, and nothing of the lock.
    """
    [before] = told["listReviewUnits"]["items"]
    assert before["state"] == "pending"
    everything = []
    for state in ("disputed", "finalized"):
        sent = await send(scan, target, settled=state == "finalized")
        listed = await read_list(scan, target, state=state)
        [row] = listed["listReviewUnits"]["items"]
        # The time the review took is new; the answers are not.
        time = {"totalTime": before["review"]["totalTime"]}
        assert (row["state"], row["review"] | time) == (state, before["review"])
        assert "lock" not in json.dumps([listed["listReviewUnits"], listed["getReviewItem"]])
        everything.append(sent | listed)
    disputed, finalized = (each["getReviewWorkspaceUnit"] for each in everything)
    assert disputed["review"] is not None
    assert finalized["finalCard"] is not None
    return everything


@pytest.mark.parametrize("talks", [False, True], ids=["a text", "a dialogue"])
async def test_an_assigned_reviewer_reads_and_decides_like_any_other(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    owner: Browser,
    watch: Watch,
    talks: bool,
) -> None:
    """Scenario: 全部端點的掃描: somebody whose review it is reaches every one, with the keys
    of a task without a test set. Once he has the item to annotate himself, four are refused, and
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
        settled = await _settle(scan, target, told)
        owing = Scan(reviewing, db, watch.engine)
        await owe(db, target, email)
        refused = await review_refused(owing, target)

        assert scan.statuses == dict.fromkeys(REVIEWS, 200)
        assert (scan.leaks, owing.leaks) == ([], [])
        assert refused == {
            "getReviewWorkspace": 409,
            "listReviewWorkspaceUnits": 200,
            "getReviewWorkspaceUnit": 409,
            "updateReviewDraft": 409,
            "updateReviewSubmission": 409,
            "getReviewGuidelineFile": 200,
            "getReviewSummary": 200,
            "listUnsubmittedItems": 200,
            "getNextReviewUnit": 200,
            "listReviewUnits": 200,
            "getReviewItem": 409,
        }
        unit = told["getReviewWorkspaceUnit"]
        assert (unit["branch"], unit["unitId"]) == ("reviewable", str(target.unit))
        assert unit["fields"] == pages["getAnnotationWorkspaceItem"]["fields"]
        assert unit["draft"] is not None
        assert "CANARY" not in json.dumps([told, settled])
        shapes.append(shape_of([told, settled]))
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
    await send(scan, target, settled=False)

    assert {leak.split(":")[0] for leak in scan.leaks} == set(REVIEWS)


async def test_an_annotator_whose_answer_was_reviewed_learns_nothing_more(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, owner: Browser, watch: Watch
) -> None:
    """Scenario: 全部端點的掃描: his pages and both refusals, in review and once it is settled."""
    http, db = audit_client, audit_db
    task = await marked_task(owner, db, prefilled=True)
    browser = await sign_in(http, db, "a@example.com", Role(task.id, "annotator"))
    member = await member_of(db, task.id, "a@example.com")
    by_reviewer = await sign_in(http, db, "r@example.com", Role(task.id, "reviewer"))
    reviewing = Scan(by_reviewer, db, watch.engine)
    await set_task(db, task.id, min_annotators=4, sampling_value=2)
    await published(task)

    async def scanned(target: Target, run_type: RunType, *, settled: bool) -> tuple[Any, list[str]]:
        scan = Scan(browser, db, watch.engine)
        await annotate(scan, target, await read_pages(scan, target, run_type), run_type)
        unit = await db.scalar(
            select(AnnotationReviewUnit.assignment_id).where(
                AnnotationReviewUnit.dataset_item_id == target.item
            )
        )
        assert unit is not None
        target = await with_reviewer(db, replace(target, unit=unit), "r@example.com")
        await send(reviewing, target, settled=settled, run_type=run_type)
        told = await read_pages(scan, target, run_type)
        codes = await write_once_reviewed(scan, target, told, run_type)
        assert (scan.leaks, reviewing.leaks) == ([], [])
        return told["getAnnotationWorkspaceItem"]["answer"]["lock"], codes

    drawn = await target_of(db, task, "a@example.com")
    assert await scanned(drawn, "dry_run", settled=False) == (
        "in_review",
        ["ANNOTATION_IN_REVIEW"] * 2,
    )

    run = await add_official_run(db, task.id, round_id=uuid.uuid4(), holders=[member])
    await set_task(db, task.id, status="official_run_in_progress")
    item = (await db.get_one(TaskAnnotationAssignment, run.slots[0])).dataset_item_id
    assert await scanned(replace(drawn, item=item), "official_run", settled=True) == (
        "finalized",
        ["ANNOTATION_FINALIZED"] * 2,
    )
    assert await watch.leaks() == []


async def _resolved(
    scans: dict[str, Scan], target: Target, pages: dict[str, Any]
) -> list[dict[str, Any]]:
    """Resolve what the arbiter left and return what the leader and both reviewers are told; the
    annotator is told what he was told before."""
    told = [await resolve_all(scans["leader"], target, "exclude")]
    told += [await read_list(scans[who], target, state="finalized") for who in "rj"]
    assert await read_pages(scans["a"], target) == pages
    return told


async def _reviewed_by_people(
    http: httpx.AsyncClient, db: AsyncSession, watch: Watch, task: ReadyTask
) -> tuple[dict[str, Scan], Target, dict[str, str]]:
    """Publish a task whose annotator (``a``) has submitted an item and whose reviewer (``r``) has
    it to review; ``j`` is another reviewer. Return their scans, the unit and their Emails."""
    mails = {who: f"{who}{task.id.hex}@example.com" for who in ("a", "r", "j")}
    people = {
        who: await sign_in(http, db, mail, Role(task.id, "annotator" if who == "a" else "reviewer"))
        for who, mail in mails.items()
    }
    await set_task(db, task.id, min_annotators=4)
    await published(task)
    scans = {who: Scan(browser, db, watch.engine) for who, browser in people.items()}
    target = await target_of(db, task, mails["a"])
    await annotate(scans["a"], target, await read_pages(scans["a"], target))
    target = await with_reviewer(db, await target_of(db, task, mails["a"]), mails["r"])
    return scans, target, mails


@pytest.mark.parametrize("choice", ["neither", "reviewer"])
async def test_an_arbiter_rules_like_any_other(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    owner: Browser,
    watch: Watch,
    choice: str,
) -> None:
    """Scenario: 記號找不到, every operation on a unit that was really ruled on: the arbiter reads,
    rules, sends it again and is refused another ruling, with the keys of a task without a test
    set. Afterwards the reviewer and the annotator go through everything of theirs. What the arbiter
    left goes to the project leader, who resolves it, and they go through everything again."""
    http, db = audit_client, audit_db
    marked, shapes = await marked_task(owner, db, prefilled=True), []
    for task in (marked, await plain_task(owner, db)):
        scans, target, mails = await _reviewed_by_people(http, db, watch, task)
        await with_arbiter(db, target, mails["j"])
        await send(scans["r"], target, settled=False)

        told = await rule(scans["j"], target, choice)
        refused = await scans["j"].call(
            next(each for each in operations(DOCUMENT) if each.id == "updateReviewArbitration"),
            target,
            await CALLS["updateReviewArbitration"](target),
        )
        pages = await read_pages(scans["a"], target)
        listed = [await read_list(scans[who], target, state=told["after"]["state"]) for who in "rj"]
        codes = await write_once_reviewed(scans["a"], target, pages)

        assert json.loads(refused)["code"] == "ARBITRATION_ALREADY_RULED"
        assert told["after"]["state"] == ("finalized" if choice == "reviewer" else "disputed")
        assert codes == ["ANNOTATION_IN_REVIEW"] * 2
        if choice == "neither":
            scans["leader"] = Scan(owner, db, watch.engine)
            listed += await _resolved(scans, target, pages)
        assert [scan.leaks for scan in scans.values()] == [[]] * len(scans)
        assert "CANARY" not in json.dumps([told, pages, listed])
        shapes.append(shape_of([told, pages, listed]))
    assert await watch.leaks() == []
    assert shapes[0] == shapes[1]


@pytest.mark.parametrize("choice", ["neither", "reviewer"])
async def test_a_project_leader_rules_like_any_other(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    owner: Browser,
    watch: Watch,
    choice: str,
) -> None:
    """Scenario: 哪一個角色都看不出測試集, every operation of a leader on a unit nobody can
    arbitrate: he reads the list and the unit, rules, sends it again, is refused another ruling and
    reads the pool, with the keys of a task without a test set. What he left he resolves, and the
    reviewers and the annotator go through everything of theirs."""
    http, db = audit_client, audit_db
    marked, shapes = await marked_task(owner, db, prefilled=True), []
    for task in (marked, await plain_task(owner, db)):
        scans, target, _ = await _reviewed_by_people(http, db, watch, task)
        scans["leader"] = Scan(owner, db, watch.engine)
        roster = TaskReviewerRosterMember
        await db.execute(
            update(roster).where(roster.task_id == task.id).values(can_arbitrate=False)
        )
        await db.commit()
        await send(scans["r"], target, settled=False)

        told = await rule_as_leader(scans["leader"], target, choice)
        pages = await read_pages(scans["a"], target)
        state = "finalized" if choice == "reviewer" else "disputed"
        listed = [await read_list(scans["r"], target, state=state)]
        assert told["ruling"]["state"] == state
        if choice == "neither":
            listed.append(await resolve_all(scans["leader"], target, "exclude"))
            listed.append(await read_list(scans["r"], target, state="finalized"))
            assert await read_pages(scans["a"], target) == pages

        assert [scan.leaks for scan in scans.values()] == [[]] * len(scans)
        assert "CANARY" not in json.dumps([told, pages, listed])
        shapes.append(shape_of([told, pages, listed]))
    assert await watch.leaks() == []
    assert shapes[0] == shapes[1]
