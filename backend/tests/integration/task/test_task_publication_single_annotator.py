"""Publishing a task whose items each go to one annotator (single-annotator 3.2).

Spec ``task-publication`` 「試標的每一筆剛好指派給最少標記者數位」 and 「發布當下的人數不夠就
擋下」 with the least number of 1. No product code knows about the 1: these are the rules for any
number. Going on to the official run after a real computation is in
``test_iaa_single_annotator.py``.
"""

from collections import Counter
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import TaskReviewerRosterMember
from tests.support.annotation_list import member_of
from tests.support.publications import (
    FIRST_ROUND,
    NOTHING,
    ReadyTask,
    add_ready_task,
    left_behind,
    overview_path,
    published,
    send_publication,
    stored_runs,
)
from tests.support.task_authz import assert_status
from tests.support.task_list import Role, sign_in, stored_task

pytestmark = pytest.mark.integration


async def _codes(task: ReadyTask, body: object) -> tuple[int, str, list[tuple[str, str]]]:
    """Publish; return the status, the code and what each error says."""
    response = await send_publication(task.leader, task.id, body)
    told: dict[str, Any] = response.json()
    errors = [(error["field"], error["code"]) for error in told["errors"] or ()]
    return response.status_code, told["code"], errors


async def test_each_item_of_a_trial_goes_to_one_of_three_annotators(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-03-S454] Scenario: 最少一位時試標每一筆只給一個人."""
    task = await add_ready_task(
        client, account_db, sampling_value=6, min_annotators=1, annotators=3
    )

    await published(task)

    [run] = await stored_runs(account_db, task.id)
    assert len(run.items) == len(run.assignees) == 6
    assert Counter(run.assignees) == dict.fromkeys(task.annotators, 2)
    overview = await task.leader.request("GET", overview_path(task.id))
    [trial] = overview.json()["data"]["rounds"]
    assert (trial["annotatorsPerItem"], trial["itemCount"]) == (1, 6)


async def test_one_person_in_all_three_roles_can_publish_the_trial(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-03-S455] (1) Scenario: 一個人兼三種角色時發布試標."""
    ready = await add_ready_task(
        client,
        account_db,
        sampling_value=6,
        min_annotators=1,
        annotators=0,
        reviewers=0,
        arbiters=0,
    )
    email = "all-three@example.com"
    roles = [Role(ready.id, role) for role in ("project_leader", "annotator", "reviewer")]
    alone = await sign_in(client, account_db, email, *roles)
    reviewer = await member_of(account_db, ready.id, email, "reviewer")
    account_db.add(
        TaskReviewerRosterMember(
            task_id=ready.id, reviewer_membership_id=reviewer, can_arbitrate=False, sort_order=0
        )
    )
    await account_db.commit()

    await published(ReadyTask(ready.id, alone, (), (reviewer,)))

    assert (await stored_task(account_db, ready.id)).status == "dry_run_in_progress"
    [run] = await stored_runs(account_db, ready.id)
    own = await member_of(account_db, ready.id, email, "annotator")
    assert list(run.assignees) == [own] * 6


async def test_the_least_of_one_still_needs_one(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-03-S456] Scenario: 下限是 1 時人數檢查照舊."""
    nobody = await add_ready_task(client, account_db, min_annotators=1, annotators=0)
    response = await send_publication(nobody.leader, nobody.id)
    body = assert_status(response, 400, "TASK_PUBLICATION_INVALID")
    assert [error["code"] for error in body["errors"]] == ["annotators_short"]
    assert await left_behind(account_db) == NOTHING
    assert (await stored_task(account_db, nobody.id)).status == "draft"

    one = await add_ready_task(client, account_db, min_annotators=1, annotators=1)
    await published(one)

    assert (await stored_task(account_db, one.id)).status == "dry_run_in_progress"


OFFICIAL_FIRST = {**FIRST_ROUND, "kind": "official_run"}


@pytest.mark.parametrize(
    ("reviewers", "body"), [(1, OFFICIAL_FIRST), (0, FIRST_ROUND)], ids=["no trial", "no reviewer"]
)
async def test_a_trial_and_a_reviewer_are_needed_as_ever(
    client: httpx.AsyncClient, account_db: AsyncSession, reviewers: int, body: object
) -> None:
    """Scenario: 一位標記員時仍要先試標也要有審核員: the answer is that of a task for two."""
    answers = []
    for number in (1, 2):
        task = await add_ready_task(
            client,
            account_db,
            min_annotators=number,
            annotators=number,
            reviewers=reviewers,
            arbiters=0,
        )
        answers.append(await _codes(task, body))
        assert (await stored_task(account_db, task.id)).status == "draft"

    assert answers[0] == answers[1]
    assert answers[0][0] in (400, 409)
    assert await left_behind(account_db) == NOTHING
    if not reviewers:
        assert "reviewers_short" in [code for _, code in answers[0][2]]
