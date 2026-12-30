"""Who gets what of a review unit, cell by cell (api-contract §誰拿到什麼).

One row is one kind of caller and one column one of the six operations. Each cell says the status
and, where something is given, exactly which keys have a value; nothing here is a sample.
"""

from collections.abc import Callable, Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import httpx
import pytest
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import Task, TaskRun
from app.modules.task.models.review_drafts import AnnotationReviewDraft
from tests.support.annotation_guideline import stored_asset
from tests.support.annotation_workspace import save_guideline
from tests.support.annotation_writes import label
from tests.support.browser import Browser
from tests.support.history import Person, add_person, membership_status
from tests.support.review_floor import Floor, add_floor
from tests.support.review_sending import really_review
from tests.support.review_units import give_unit
from tests.support.review_workspace import (
    DRAFT,
    FILE,
    FRAME,
    NOT_REVIEWED,
    SUBMISSION,
    UNIT,
    UNITS,
    as_reviewer,
    call,
    decision,
    draft_body,
    review_body,
    reviewed,
)
from tests.support.task_create import PDF
from tests.support.task_list import Role, sign_in

pytestmark = pytest.mark.integration

LOOKS = frozenset({"unitId", "datasetItemId", "state", "branch", "fields", "answer"})
"""What of a unit has a value for everybody who may open it."""
DECIDES = LOOKS | {"draft", "answerMark", "reviewRevision"}
CHANGES = LOOKS | {"review", "reviewRevision"}
"""What whoever sent the review of a unit in dispute gets on top."""
RULES = LOOKS | {"arbitration", "reviewRevision"}
"""What an arbiter who is no party to a unit in dispute gets on top."""
SETTLED = LOOKS | {"route", "finalCard"}
FRAME_KEYS = frozenset(
    {
        "taskName",
        "outputTypes",
        "itemNames",
        "roundNo",
        "unitCount",
        "submittedCount",
        "guidelineId",
        "guidelineGroups",
        "current",
    }
)
ROW_KEYS = frozenset({"unitId", "position", "annotator", "state", "blocked", "sample"})

type Got = tuple[int, object]
"""The status, and what was given or the code of the refusal."""


@dataclass(frozen=True)
class _Row:
    """What one kind of caller gets of the six operations."""

    frame: Got
    column: Got
    unit: Got
    save: Got
    send: Got
    files: Got


def _all(status: int, code: str) -> _Row:
    return _Row(*[(status, code)] * 6)


def _reviewer(
    unit: Got, save: Got, send: Got, *, listed: str | None, frame: Got = (200, FRAME_KEYS)
) -> _Row:
    """Return the row of somebody who reviews in the task.

    Args:
        unit: What reading the unit gives.
        save: What saving a draft gives.
        send: What sending a review of what was read gives.
        listed: The state of the unit in his left column, with ``blocked`` behind it when it
            waits for his own annotation; ``None`` when it is not in there.
        frame: What opening the unit's address gives.
    """
    return _Row(frame, (200, listed), unit, save, send, (200, 2))


CLOSED: Got = (409, "REVIEW_UNIT_NOT_REVIEWABLE")
OWN: Got = (409, "REVIEW_OWN_ITEM_PENDING")
READS: Got = (200, LOOKS)
SAVED: Got = (200, frozenset({"revision"}))
SENT: Got = (200, frozenset({"state", "actionable"}))
MATRIX: Mapping[str, _Row] = {
    "not signed in": _all(401, "AUTH_REQUIRED"),
    "an annotator": _all(404, "NOT_FOUND"),
    "the annotator of the unit": _all(404, "NOT_FOUND"),
    "only a project leader": _all(404, "NOT_FOUND"),
    "without a role in the task": _all(404, "NOT_FOUND"),
    "a disabled reviewer": _all(404, "NOT_FOUND"),
    "a removed reviewer": _all(404, "NOT_FOUND"),
    "its reviewer": _reviewer((200, DECIDES), SAVED, SENT, listed="pending"),
    "a reviewer who leads too": _reviewer((200, DECIDES), SAVED, SENT, listed="pending"),
    "another reviewer": _reviewer(READS, CLOSED, CLOSED, listed=None),
    "a reviewer, nobody took it": _reviewer(READS, CLOSED, CLOSED, listed=None),
    "not on the roster": _reviewer(READS, CLOSED, CLOSED, listed=None),
    "its reviewer, in dispute": _reviewer((200, CHANGES), CLOSED, SENT, listed="disputed"),
    "an arbiter, in dispute": _reviewer((200, RULES), CLOSED, CLOSED, listed="disputed"),
    "another reviewer, in dispute": _reviewer(READS, CLOSED, CLOSED, listed=None),
    "its reviewer, finalized": _reviewer((200, SETTLED), CLOSED, CLOSED, listed="finalized"),
    "its reviewer, his own is open": _reviewer(OWN, OWN, OWN, listed="pending blocked", frame=OWN),
    "an arbiter, his own is open": _reviewer(OWN, OWN, OWN, listed="disputed blocked", frame=OWN),
}


async def _set_unit(floor: Floor, kind: str) -> None:
    """Leave the unit as the row has it."""
    slot, jia = floor.slots[0], floor.reviewers[0]
    await give_unit(floor.db, slot, None if "nobody" in kind else jia)
    if "in dispute" in kind or kind == "an arbiter, his own is open":
        await really_review(floor, slot, jia)
    if "finalized" in kind:
        await really_review(floor, slot, jia, settled=True)


async def _outsider(client: httpx.AsyncClient, floor: Floor, kind: str) -> Browser:
    """Make a caller of the rows that are refused altogether."""
    db, task_id = floor.db, floor.ready.id
    if kind in ("a disabled reviewer", "a removed reviewer"):
        who = await as_reviewer(client, floor, floor.reviewers[1])
        person = Person(who.user_id, "", who.member, "reviewer")
        await membership_status(db, person, kind.split()[1])
        return who.browser
    if kind in ("an annotator", "without a role in the task"):
        roles = [Role(task_id, "annotator")] if kind == "an annotator" else []
        return await sign_in(client, db, "x@example.com", *roles)
    return {
        "not signed in": Browser(client),
        "the annotator of the unit": floor.annotators[0].browser,
        "only a project leader": floor.ready.leader,
    }[kind]


async def _reviewer_of(client: httpx.AsyncClient, floor: Floor, kind: str) -> Browser:
    """Make a caller of the rows of reviewers."""
    db, task_id = floor.db, floor.ready.id
    jia, yi, arbiter = floor.reviewers
    member = arbiter if "arbiter" in kind else jia
    if kind.startswith("another reviewer") or "nobody" in kind:
        member = yi
    if kind == "not on the roster":
        member = (await add_person(db, task_id, "reviewer")).membership_id
    who = await as_reviewer(client, floor, member)
    if kind == "a reviewer who leads too":
        await add_person(db, task_id, "project_leader", user_id=who.user_id)
    if kind.endswith("his own is open"):
        await who.owes(floor.slots[0])
    return who.browser


def _refused(response: httpx.Response) -> Got:
    body = response.json()
    assert body["data"] is None
    return response.status_code, body["code"]


def _keys(data: Mapping[str, Any]) -> frozenset[str]:
    """Return the keys of a unit that have a value, ``answerMark`` among them."""
    marks = {each["answerMark"] is not None for each in data["answer"]["outputs"]}
    assert len(marks) == 1
    filled = {key for key, value in data.items() if value not in (None, [])}
    return frozenset(filled | ({"answerMark"} if True in marks else set()))


async def _gets(floor: Floor, browser: Browser, version: str) -> _Row:
    """Send the six operations and say what each gave; the review is sent last."""
    slot, task_id = floor.slots[0], floor.ready.id
    item, writer = await floor.item_of(slot), floor.annotators[0].member

    async def ask(operation: str, **how: Any) -> httpx.Response:
        return await call(browser, task_id, operation, unit=slot, **how)

    def given(response: httpx.Response, keys: Callable[[Any], object]) -> Got:
        if response.status_code != 200:
            return _refused(response)
        return 200, keys(response.json()["data"])

    def listed(data: Any) -> str | None:
        for row in data["items"]:
            assert set(row) == ROW_KEYS
            if row["unitId"] == str(slot):
                return str(row["state"]) + (" blocked" if row["blocked"] else "")
        return None

    files = [
        await ask(FILE, group=group, guidelineId=version) for group in ("annotator", "reviewer")
    ]
    read = [each.content for each in files if each.status_code == 200]
    assert read in ([], CONTENTS)
    seen = (await ask(UNIT)).json()["data"]
    # Whoever cannot read the unit is refused whatever he names. A settled one tells no number any
    # more; the window that was open before knows it.
    versions: tuple[str, ...] = ()
    if seen:
        none_told = "1" if seen["state"] == "finalized" else NOT_REVIEWED
        versions = (seen["answer"]["revision"], seen["reviewRevision"] or none_told)
    review = review_body([reviewed(chosen="bypass", reason="new")], *versions)
    return _Row(
        frame=given(await ask(FRAME, datasetItemId=str(item), annotatorId=str(writer)), frozenset),
        column=given(await ask(UNITS), listed),
        unit=given(await ask(UNIT), _keys),
        save=given(await ask(DRAFT, content=draft_body([decision()])), frozenset),
        send=given(await ask(SUBMISSION, content=review), frozenset),
        files=(200, len(read)) if read else _refused(files[0]),
    )


CONTENTS = [PDF, PDF + b"% reviewers"]
"""The file of each group."""


async def _with_files(db: AsyncSession, floor: Floor, root: Path) -> str:
    """Give the round instructions with a file for each group; return their version."""
    ours, theirs = [
        [stored_asset(root, floor.ready.id, "guide.pdf", content)] for content in CONTENTS
    ]
    await save_guideline(
        db,
        floor.ready.id,
        annotator="",
        annotator_guideline_assets=ours,
        reviewer_guideline_assets=theirs,
    )
    task = await db.get_one(Task, floor.ready.id, populate_existing=True)
    version = task.current_guideline_version_id
    await db.execute(
        update(TaskRun).where(TaskRun.id == floor.work.run_id).values(guideline_version_id=version)
    )
    await db.commit()
    return str(version)


async def _drafts(db: AsyncSession) -> int | None:
    await db.rollback()
    return await db.scalar(select(func.count()).select_from(AnnotationReviewDraft))


@pytest.mark.parametrize("kind", MATRIX)
async def test_every_cell_of_the_table(
    client: httpx.AsyncClient, account_db: AsyncSession, tmp_path: Path, kind: str
) -> None:
    """The whole table, a row at a time; only the one cell that says so writes anything."""
    floor = await add_floor(client, account_db, reviewers=2, arbiters=1, slots=2, kind="dry_run")
    version = await _with_files(account_db, floor, tmp_path / "uploads")
    assert (await floor.write(floor.slots[0], label())).status_code == 200
    await _set_unit(floor, kind)
    is_outside = MATRIX[kind].column[0] != 200
    browser = await (_outsider if is_outside else _reviewer_of)(client, floor, kind)

    assert await _gets(floor, browser, version) == MATRIX[kind]

    assert await _drafts(account_db) == (1 if MATRIX[kind].save[0] == 200 else 0)
