"""The items nobody has submitted yet (spec review-task-summary).

How many there are is a difference of counts, so it is held against asking every single item.
"""

import uuid
from collections.abc import Awaitable, Callable, Mapping
from typing import Any

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import (
    AnnotationRecord,
    TaskAnnotationAssignment,
    TaskAnnotationExclusion,
    TaskRunItem,
)
from tests.factories.datasets import source_file
from tests.support.annotation_list import exclude_slot
from tests.support.history import submit_slot
from tests.support.review_floor import Floor, add_floor
from tests.support.review_list import another, listed
from tests.support.review_summary import UNSUBMITTED, told
from tests.support.review_workspace import Reviewer, as_reviewer
from tests.support.trial_rounds import close_current_cycle

pytestmark = pytest.mark.integration


async def _one_by_one(db: AsyncSession, run_id: uuid.UUID) -> list[str]:
    """Return the items nobody submitted, in list order, by looking at every slot by itself."""
    await db.rollback()
    slot, open_items = TaskAnnotationAssignment, []
    items = await db.scalars(
        select(TaskRunItem.dataset_item_id)
        .where(TaskRunItem.task_run_id == run_id)
        .order_by(TaskRunItem.list_position)
    )
    excluded = set(await db.scalars(select(TaskAnnotationExclusion.assignment_id)))
    submitted = set(
        await db.scalars(
            select(AnnotationRecord.assignment_id).where(AnnotationRecord.status == "submitted")
        )
    )
    for item in items.all():
        own = select(slot.id).where(slot.task_run_id == run_id, slot.dataset_item_id == item)
        left = set(await db.scalars(own)) - excluded
        if left and not left & submitted:
            open_items.append(str(item))
    await db.commit()
    return open_items


async def _entries(who: Reviewer, *, limit: int = 20) -> list[dict[str, Any]]:
    """Return the entries of every page; the total has to agree with them and with the summary."""
    rows: list[dict[str, Any]] = []
    while True:
        page = await told(who, UNSUBMITTED, limit=limit, offset=len(rows))
        rows += page["items"]
        if not page["hasMore"]:
            assert page["total"] == len(rows)
            assert (await told(who))["unsubmittedItemCount"] == len(rows)
            return rows


async def test_an_item_nobody_submitted_is_no_row_but_an_entry(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S133] 沒人提交的樣本不入列: one is untouched, the other has a draft."""
    floor = await add_floor(client, account_db, kind="dry_run", pending=[0, 0], slots=2)
    untouched, drafted = floor.slots
    await submit_slot(account_db, drafted, status="saved")
    who = await as_reviewer(client, floor, floor.reviewers[0])

    page = await listed(who)
    entries = await _entries(who)

    sent = [str(await floor.item_of(slot)) for slot in floor.prepared]
    assert [row["datasetItemId"] for row in page["items"]] == sent
    assert (page["total"], page["unitCount"]) == (2, 2)
    # The entries say what the item is and nothing else: not that there is a draft.
    assert entries == [
        {"datasetItemId": str(await floor.item_of(untouched)), "sampleId": "3"},
        {"datasetItemId": str(await floor.item_of(drafted)), "sampleId": "4"},
    ]


Prepare = Callable[[Floor], Awaitable[None]]


async def _nothing(floor: Floor) -> None:
    """Leave every item as it was published."""


async def _some_sent(floor: Floor) -> None:
    await submit_slot(floor.db, floor.slots[1])
    await submit_slot(floor.db, floor.slots[4])


async def _drafts(floor: Floor) -> None:
    for slot in floor.slots:
        await submit_slot(floor.db, slot, status="saved")


async def _some_excluded(floor: Floor) -> None:
    """One slot of two is gone: once the open one, once the one that was submitted."""
    first, second, third, *_ = floor.slots
    sent, _ = await another(floor, first, "b", None)
    await exclude_slot(floor.db, first)
    lost, _ = await another(floor, second, "c", None)
    await exclude_slot(floor.db, lost)
    await another(floor, third, "d", None, status="saved")
    await exclude_slot(floor.db, third)
    assert sent != lost


async def _all_excluded(floor: Floor) -> None:
    for slot in floor.slots:
        await exclude_slot(floor.db, slot)


async def _sent_then_excluded(floor: Floor) -> None:
    await _some_sent(floor)
    await exclude_slot(floor.db, floor.slots[1])


PREPARED: Mapping[str, tuple[Prepare, int]] = {
    "nothing was submitted": (_nothing, 5),
    "some were": (_some_sent, 3),
    "only drafts": (_drafts, 5),
    "some slots are excluded": (_some_excluded, 4),
    "all are": (_all_excluded, 0),
    "submitted and then excluded": (_sent_then_excluded, 3),
}


@pytest.mark.parametrize("case", PREPARED)
async def test_the_number_is_the_one_every_item_gives_by_itself(
    client: httpx.AsyncClient, account_db: AsyncSession, case: str
) -> None:
    """Scenario: 尚未送出的筆數和逐筆問的相同; what another task excludes changes nothing."""
    prepare, expected = PREPARED[case]
    floor = await add_floor(client, account_db, kind="dry_run", slots=5)
    who = await as_reviewer(client, floor, floor.reviewers[0])
    await prepare(floor)

    entries = await _entries(who, limit=2)
    other = await add_floor(client, account_db, kind="dry_run", name="other", slots=4)
    await _all_excluded(other)
    again = await _entries(who, limit=3)

    asked = await _one_by_one(account_db, floor.work.run_id)
    assert [entry["datasetItemId"] for entry in entries] == asked
    assert len(asked) == expected
    assert again == entries


async def test_forty_five_entries_are_three_pages(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 尚未送出的入口一次列二十個, the platform's half."""
    floor = await add_floor(client, account_db, kind="dry_run", slots=46)
    who = await as_reviewer(client, floor, floor.reviewers[0])
    await exclude_slot(account_db, floor.slots[30])

    pages = [await told(who, UNSUBMITTED, offset=offset) for offset in (0, 20, 40, 60)]

    assert [len(page["items"]) for page in pages] == [20, 20, 5, 0]
    assert [page["hasMore"] for page in pages] == [True, True, False, False]
    assert {page["total"] for page in pages} == {45}
    assert {page["runId"] for page in pages} == {str(floor.work.run_id)}
    shown = [entry["sampleId"] for page in pages for entry in page["items"]]
    assert shown == [str(place) for place in range(1, 47) if place != 31]


async def test_an_item_he_has_to_annotate_himself_is_an_entry_like_any_other(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 自己也要標的那一筆照列, the answer: not a character of it says that he has to."""
    floor = await add_floor(client, account_db, kind="dry_run", slots=2)
    who = await as_reviewer(client, floor, floor.reviewers[0])
    before = await told(who, UNSUBMITTED)
    await who.owes(floor.slots[0], "saved")

    assert await told(who, UNSUBMITTED) == before
    assert before["total"] == 2


@pytest.mark.parametrize("named", [True, False], ids=["by id", "by place"])
async def test_an_entry_is_named_as_the_list_names_it(
    client: httpx.AsyncClient, account_db: AsyncSession, named: bool
) -> None:
    """The same kind of name as in the list's first column, an ``id`` as the file writes it."""
    ids: list[Any] = ["ASP-012", 1.10, "x" * 201]
    records = [{"text": "a", **({"id": each} if named else {})} for each in ids]
    file = source_file(records, public=["text", *(["id"] if named else [])])
    floor = await add_floor(client, account_db, kind="dry_run", pending=[0], slots=2, files=[file])
    who = await as_reviewer(client, floor, floor.reviewers[0])

    [row] = (await listed(who))["items"]
    shown = [entry["sampleId"] for entry in await _entries(who)]

    if named:
        assert [row["sampleId"], *shown] == ["ASP-012", "1.1", "x" * 200 + "…"]
    else:
        assert [row["sampleId"], *shown] == ["1", "2", "3"]


async def test_a_stage_without_a_run_has_no_entries(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    floor = await add_floor(client, account_db, kind="dry_run", slots=2)
    who = await as_reviewer(client, floor, floor.reviewers[0])
    await close_current_cycle(account_db, floor.ready.id)

    for stage in ("dry_run", "official_run"):
        page = await told(who, UNSUBMITTED, runType=stage)
        assert (page["items"], page["total"], page["runId"]) == ([], 0, None)
