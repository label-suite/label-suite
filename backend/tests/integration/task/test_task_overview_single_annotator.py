"""Whether the overview says that really only one person annotates (single-annotator 3.1).

Spec ``task-overview`` 「概覽說出是不是只有一位標記員」. The answers are written straight to the
tables; that a round of one person is computed without a value is in ``test_iaa_single_annotator``.
"""

import json
import uuid
from collections.abc import Iterator, Mapping, Sequence
from contextlib import contextmanager
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import Engine, event, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import Principal
from app.core.authz import AccessGrant
from app.core.permissions import PermissionKey
from app.modules.task.models import TaskMembership, TaskSampleSnapshot, TaskTrialRound
from app.modules.task.output_types import CATALOG_FILE, OutputTypeCatalog
from app.modules.task.service.dataset_sources import BoundDatasetSource
from app.modules.task.service.overview import TaskOverviewService
from tests.factories.accounts import add_user
from tests.factories.datasets import stored_items
from tests.factories.tasks import add_membership
from tests.support.browser import Browser
from tests.support.iaa_answers import AnsweredRound, Sent, add_answered_round, add_answers, paths
from tests.support.publications import ReadyTask, add_ready_task, overview_path
from tests.support.task_list import Role, sign_in, stored_task
from tests.support.task_members import add_invitation

pytestmark = pytest.mark.integration

LEADER = "overview-leader@example.com"
YES = Sent({"single_label": paths("positive")})
PEOPLE = "annotation_record"
"""What only the question who submitted reads from a task that waits for confirmation."""


async def _publications(leader: Browser, task_id: uuid.UUID) -> list[dict[str, Any]]:
    response = await leader.request("GET", overview_path(task_id))
    assert response.status_code == 200, response.text
    data: list[dict[str, Any]] = response.json()["data"]["publications"]
    return data


async def _said(leader: Browser, task_id: uuid.UUID) -> bool:
    """Return the one value every option has."""
    (told,) = {option["singleAnnotator"] for option in await _publications(leader, task_id)}
    assert isinstance(told, bool)
    return told


# --- a draft ----------------------------------------------------------------------------


async def _draft(
    client: httpx.AsyncClient, db: AsyncSession, minimum: int, annotators: int, output: str
) -> ReadyTask:
    return await add_ready_task(
        client, db, min_annotators=minimum, annotators=annotators, outputs=(output,)
    )


@pytest.mark.parametrize(
    ("minimum", "annotators", "output", "told"),
    [
        (1, 1, "single_label", True),
        (1, 3, "single_label", False),
        (1, 0, "single_label", False),
        (2, 1, "single_label", False),
        (1, 1, "free_text", False),
    ],
)
async def test_a_draft_says_it_with_one_annotator_and_a_minimum_of_one(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    minimum: int,
    annotators: int,
    output: str,
    told: bool,
) -> None:
    """[03-03-S451] Scenario: 草稿時是不是只有一位標記員, the platform's half."""
    task = await _draft(client, account_db, minimum, annotators, output)

    (option,) = await _publications(task.leader, task.id)

    assert option["singleAnnotator"] is told
    assert option["canPublish"] is (annotators >= minimum)
    assert [each["key"] for each in option["conditions"]] == [
        "annotators",
        "reviewers",
        "nonArbiterReviewers",
        "officialPoolAfterSampling",
    ]


async def test_who_was_deactivated_or_has_not_joined_does_not_count(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-03-S451] Scenario: 草稿時是不是只有一位標記員 (2)."""
    task = await _draft(client, account_db, 1, 1, "single_label")
    gone = await add_user(account_db, email="gone@example.com", plain=None)
    await add_membership(account_db, task_id=task.id, user_id=gone.id, membership_status="disabled")
    await add_invitation(account_db, task.id, "invited@example.com", "annotator", gone.id)

    assert await _said(task.leader, task.id) is True


# --- waiting for confirmation -----------------------------------------------------------


async def _ended(db: AsyncSession, made: AnsweredRound, status: str = "done") -> None:
    values = update(TaskTrialRound).where(TaskTrialRound.id == made.case.trial_round_id)
    await db.execute(values.values(iaa_computation_status=status))
    await db.commit()


async def _answered(
    client: httpx.AsyncClient,
    db: AsyncSession,
    answers: Sequence[Mapping[str, Sent]],
    *,
    status: str = "done",
    **more: Any,
) -> tuple[Browser, AnsweredRound]:
    """Write a round of these answers, and sign its project leader in."""
    made = await add_answered_round(db, answers, **{"per_item": 1, **more})
    await _ended(db, made, status)
    return await _leader(client, db, made.case.task_id), made


async def _leader(client: httpx.AsyncClient, db: AsyncSession, task_id: uuid.UUID) -> Browser:
    return await sign_in(client, db, LEADER, Role(task_id, "project_leader"))


async def test_a_round_one_person_submitted_says_it(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-03-S452] Scenario: 等待確認時看送出過的人 (1)."""
    leader, made = await _answered(client, account_db, [{"a": YES}] * 3)

    options = await _publications(leader, made.case.task_id)

    assert [(each["kind"], each["singleAnnotator"]) for each in options] == [
        ("official_run", True),
        ("dry_run", True),
    ]


async def test_whoever_joined_again_is_still_one_person(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 等待確認時看送出過的人 (2)."""
    answers = [{"a": YES}, {"a again": YES}]
    leader, made = await _answered(client, account_db, answers, rejoined={"a again": "a"})

    assert await _said(leader, made.case.task_id) is True


async def test_whoever_was_deactivated_since_still_counts(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-03-S458] Scenario: 等待確認時看送出過的人 (3)."""
    leader, made = await _answered(client, account_db, [{"a": YES}, {"b": YES}])
    first = TaskMembership.id == made.annotators["a"].membership_id
    await account_db.execute(
        update(TaskMembership).where(first).values(membership_status="disabled")
    )
    await account_db.commit()

    assert await _said(leader, made.case.task_id) is False


async def test_nobody_is_not_one_person(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 等待確認時看送出過的人 (4): a draft of somebody whose slot was excluded."""
    left = Sent({"single_label": paths("positive")}, status="saved", excluded=True)
    leader, made = await _answered(client, account_db, [{"a": left}, {"a": left}])

    assert await _said(leader, made.case.task_id) is False


@pytest.mark.parametrize("status", ["pending", "failed"])
async def test_nothing_is_said_before_it_was_computed(
    client: httpx.AsyncClient, account_db: AsyncSession, status: str
) -> None:
    """Scenario: 還沒算完或一筆不只一個人時不說 (1) and (2)."""
    leader, made = await _answered(client, account_db, [{"a": YES}] * 2, status=status)

    assert await _said(leader, made.case.task_id) is False


async def test_a_list_for_two_people_says_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 還沒算完或一筆不只一個人時不說 (3): the other one's slots were excluded."""
    left = Sent({"single_label": paths("positive")}, status="saved", excluded=True)
    leader, made = await _answered(client, account_db, [{"a": YES, "b": left}] * 2, per_item=2)

    assert await _said(leader, made.case.task_id) is False


async def test_only_the_latest_round_counts(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 較早的回合不影響, and the other way round."""
    texts = [{"text": f"made-up text {number}"} for number in range(6)]
    both = [{"a": YES, "b": YES}] * 2
    leader, first = await _answered(client, account_db, both, records=texts, per_item=2)
    task_id, people = first.case.task_id, first.annotators
    version_id = (await stored_task(account_db, task_id)).dataset_version_id
    assert version_id is not None
    left = [each.item_id for each in await stored_items(account_db, version_id)][2:]

    async def next_round(answers: Sequence[Mapping[str, Sent]]) -> bool:
        items = [left.pop(0) for _ in answers]
        made = await add_answers(
            account_db,
            task_id,
            first.case.membership_id,
            people,
            items,
            answers,
            ("single_label",),
            per_item=1,
        )
        await _ended(account_db, made)
        return await _said(leader, task_id)

    assert await _said(leader, task_id) is False
    assert await next_round([{"a": YES}]) is True
    assert await next_round([{"a": YES}, {"b": YES}]) is False


# --- who gets it, and what it costs -----------------------------------------------------


@pytest.mark.parametrize(("role", "status"), [("reviewer", 200), ("annotator", 403), (None, 404)])
async def test_nobody_but_a_project_leader_gets_it(
    client: httpx.AsyncClient, account_db: AsyncSession, role: Any, status: int
) -> None:
    """Scenario: 沒有專案負責人角色的人拿不到."""
    made = await add_answered_round(account_db, [{"a": YES}] * 2, per_item=1)
    await _ended(account_db, made)
    roles = [] if role is None else [Role(made.case.task_id, role)]
    caller = await sign_in(client, account_db, "caller@example.com", *roles)

    response = await caller.request("GET", overview_path(made.case.task_id))

    assert response.status_code == status
    assert "singleAnnotator" not in response.text
    if status == 200:
        assert response.json()["data"]["publications"] is None


@contextmanager
def _statements(app: FastAPI) -> Iterator[list[str]]:
    engine: Engine = app.state.engine.sync_engine
    seen: list[str] = []

    def record(_conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        seen.append(statement)

    event.listen(engine, "before_cursor_execute", record)
    try:
        yield seen
    finally:
        event.remove(engine, "before_cursor_execute", record)


async def test_a_task_for_two_asks_nobody_who_submitted(
    client: httpx.AsyncClient, app: FastAPI, account_db: AsyncSession
) -> None:
    """[03-03-S457] 最少標記者數是 2 的任務不多一句查詢; with 1 it is one more."""
    asked = {}
    for per_item in (1, 2):
        made = await add_answered_round(
            account_db, [{name: YES for name in "ab"[:per_item]}] * 2, per_item=per_item
        )
        await _ended(account_db, made)
        email = f"leader-{per_item}@example.com"
        role = Role(made.case.task_id, "project_leader")
        leader = await sign_in(client, account_db, email, role)
        with _statements(app) as statements:
            assert await _said(leader, made.case.task_id) is (per_item == 1)
        asked[per_item] = len(statements), sum(PEOPLE in each for each in statements)

    assert asked[2][1] == 0
    assert asked[1] == (asked[2][0] + 1, 1)


# --- an output type the platform does not have --------------------------------------------


MADE_UP = "made_up_type"


def _catalog(like: str) -> OutputTypeCatalog:
    """Return the shipped output types and one more, registered like ``like``."""
    entries = json.loads(CATALOG_FILE.read_text("utf-8"))
    [entry] = [each for each in entries if each["key"] == like]
    return OutputTypeCatalog.from_entries([*entries, {**entry, "key": MADE_UP}])


def _grant(task_id: uuid.UUID) -> AccessGrant:
    leads = frozenset({"project_leader"})
    return AccessGrant(
        principal=Principal(user_id=uuid.uuid4(), session_id=uuid.uuid4(), role="user"),
        key=PermissionKey.TASK_DETAIL_VIEW,
        task_id=task_id,
        task_roles=frozenset({"project_leader"}),
        effective_roles=leads,
        acting_role=None,
        matrix_version=1,
    )


@pytest.mark.parametrize(("like", "told"), [("single_label", True), ("free_text", False)])
async def test_it_is_the_metric_that_counts_and_not_the_type(
    client: httpx.AsyncClient, account_db: AsyncSession, like: str, told: bool
) -> None:
    """Hard Rule 5: a type registered for this test only, in a draft and in a published round."""
    catalog = _catalog(like)
    draft = await _draft(client, account_db, 1, 1, MADE_UP)
    answer = Sent({MADE_UP: paths("positive")})
    made = await add_answered_round(account_db, [{"a": answer}] * 2, outputs=(MADE_UP,), per_item=1)
    await _ended(account_db, made)
    # What publishing freezes for a type that is registered.
    metric = catalog.iaa_metric(MADE_UP)
    frozen = {"metric": None if metric is None else dict(metric.names), "threshold": None}
    await account_db.execute(
        update(TaskSampleSnapshot).values(target_agreement_overrides={MADE_UP: frozen})
    )
    await account_db.commit()
    service = TaskOverviewService(account_db, source=BoundDatasetSource(), catalog=catalog)

    for task_id in (draft.id, made.case.task_id):
        options = (await service.get(_grant(task_id), "en")).publications
        assert options is not None
        assert {each.single_annotator for each in options} == {told}
