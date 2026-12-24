"""Whether an annotator has to read the instructions first, and which files the frame lists (spec
annotation-guideline-gate "需要先讀時才出現一次", "確認跟任務一起保留而且別人看不到";
annotation-guideline-files "只有 PDF 可以在頁面裡直接載入").

A confirmation is written straight to the table here; the route that records it has its own tests.
"""

import uuid
from datetime import timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import utc_now
from app.modules.task.models import TaskMembership
from tests.factories.tasks import add_membership
from tests.support.annotation_guideline import asset, confirm, current_guideline
from tests.support.annotation_list import member_of, set_task
from tests.support.annotation_workspace import Workspace, add_workspace, save_guideline
from tests.support.browser import Browser
from tests.support.task_list import Role, sign_in, user_id_of
from tests.support.trial_rounds import add_trial_round

pytestmark = pytest.mark.integration

CALLER = "caller@example.com"


async def _asked(mine: Workspace) -> bool:
    required: bool = (await mine.frame())["guidelineConfirmationRequired"]
    return required


async def _demanding(
    client: httpx.AsyncClient, db: AsyncSession, **guideline: Any
) -> tuple[Workspace, uuid.UUID]:
    """Return the caller's workspace in a round that demands reading, and the version it pins."""
    mine = await add_workspace(client, db, email=CALLER)
    await set_task(db, mine.task.id, force_guideline=True)
    await save_guideline(db, mine.task.id, **{"annotator": "Read it.", **guideline})
    await add_trial_round(db, mine.task.id, holders=[mine.member])
    return mine, await current_guideline(db, mine.task.id)


async def test_the_frame_lists_the_files_of_the_annotators_group(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """In upload order, with nothing but place, name and type."""
    files = [asset("標記準則.md", "text/markdown"), asset("examples.pdf")]
    mine, version = await _demanding(
        client,
        account_db,
        annotator_guideline_assets=files,
        reviewer_guideline_assets=[asset("CANARY-notes.md", "text/markdown")],
    )

    frame = await mine.frame()

    assert frame["guidelineId"] == str(version)
    assert frame["guidelineFiles"] == [
        {"index": 0, "fileName": "標記準則.md", "mediaType": "text/markdown"},
        {"index": 1, "fileName": "examples.pdf", "mediaType": "application/pdf"},
    ]
    assert frame["guidelineConfirmationRequired"] is True


async def test_a_type_nobody_knows_leaves_the_frame_whole(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 不認得的類型: it is listed as plain bytes."""
    mine, _ = await _demanding(
        client, account_db, annotator_guideline_assets=[asset("page.html", "text/html")]
    )

    assert (await mine.frame())["guidelineFiles"] == [
        {"index": 0, "fileName": "page.html", "mediaType": "application/octet-stream"}
    ]


async def test_it_is_asked_until_confirmed_and_only_when_the_task_demands_it(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenarios: 沒開先讀說明就不彈; 確認過不再彈."""
    mine, version = await _demanding(client, account_db)

    demanded = await _asked(mine)
    await set_task(account_db, mine.task.id, force_guideline=False)
    not_demanded = await _asked(mine)
    await set_task(account_db, mine.task.id, force_guideline=True)
    await confirm(account_db, await user_id_of(account_db, CALLER), version)

    assert (demanded, not_demanded, await _asked(mine)) == (True, False, False)


async def test_a_confirmation_belongs_to_the_account(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S39] Scenario: 指引確認綁帳號: 14 months later, on another computer."""
    mine, version = await _demanding(client, account_db)
    user_id = await user_id_of(account_db, CALLER)
    await confirm(account_db, user_id, version, utc_now() - timedelta(days=425))
    elsewhere = Browser(client)
    assert (await elsewhere.sign_in(CALLER)).status_code == 201

    assert not await _asked(Workspace(mine.task, elsewhere, mine.member))


async def test_a_round_with_another_version_asks_again(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S66] Scenario: 換指引版本要重新確認; a round with the same version does not."""
    mine, version = await _demanding(client, account_db)
    await confirm(account_db, await user_id_of(account_db, CALLER), version)

    await add_trial_round(account_db, mine.task.id, holders=[mine.member])
    same = await mine.frame()
    await save_guideline(account_db, mine.task.id, annotator="Read it anew.")
    await add_trial_round(account_db, mine.task.id, holders=[mine.member])
    other = await mine.frame()

    assert (same["guidelineId"], same["guidelineConfirmationRequired"]) == (str(version), False)
    assert other["guidelineId"] == str(await current_guideline(account_db, mine.task.id))
    assert (other["guidelineText"], other["guidelineConfirmationRequired"]) == (
        "Read it anew.",
        True,
    )


async def test_a_new_version_leaves_the_round_and_its_confirmation_alone(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S67] Scenario: 舊版本的確認不失效."""
    mine, version = await _demanding(
        client, account_db, annotator_guideline_assets=[asset("old.pdf")]
    )
    await confirm(account_db, await user_id_of(account_db, CALLER), version)
    before = await mine.frame()

    await save_guideline(
        account_db,
        mine.task.id,
        annotator="CANARY-new",
        annotator_guideline_assets=[asset("CANARY-new.pdf")],
    )

    assert before["guidelineConfirmationRequired"] is False
    assert await mine.frame() == before


async def test_without_anything_for_annotators_nothing_is_asked(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S380] Scenario: 沒有任何說明就不彈: the reviewers' instructions do not count."""
    mine, _ = await _demanding(
        client,
        account_db,
        annotator=" \n",
        reviewer="CANARY-review",
        reviewer_guideline_assets=[asset("CANARY-review.pdf")],
    )

    frame = await mine.frame()

    assert (frame["guidelineConfirmationRequired"], frame["guidelineFiles"]) == (False, [])
    assert "CANARY" not in repr(frame)


async def test_somebody_who_comes_back_need_not_confirm_again(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 移出再加回來: a new membership with new items, the same account."""
    mine, version = await _demanding(client, account_db)
    user_id = await user_id_of(account_db, CALLER)
    await confirm(account_db, user_id, version)
    await account_db.execute(
        update(TaskMembership)
        .where(TaskMembership.id == mine.member)
        .values(membership_status="removed")
    )
    await account_db.commit()
    await add_membership(account_db, task_id=mine.task.id, user_id=user_id)
    back = await member_of(account_db, mine.task.id, CALLER)
    await add_trial_round(account_db, mine.task.id, holders=[back])

    frame = await mine.frame()

    assert back != mine.member
    assert (frame["itemCount"], frame["guidelineId"]) == (1, str(version))
    assert frame["guidelineConfirmationRequired"] is False


async def test_what_somebody_else_confirmed_changes_nothing_for_me(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 別人確認不影響我."""
    mine, version = await _demanding(client, account_db)
    await sign_in(client, account_db, "b@example.com", Role(mine.task.id, "annotator"))
    before = await mine.frame()

    await confirm(account_db, await user_id_of(account_db, "b@example.com"), version)

    assert before["guidelineConfirmationRequired"] is True
    assert await mine.frame() == before
