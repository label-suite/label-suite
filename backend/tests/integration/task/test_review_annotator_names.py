"""What a reviewer calls an annotator (spec review-workspace-access "標記員只給姓名";
clarification Q3).

A name is enough unless two who both submitted the item share it. The code of an account is worked
out and not stored; once the account is deleted it is the one the deletion gave, which is another.
"""

import dataclasses
import re
import uuid

import pytest
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import User
from app.modules.account.service import member_accounts
from app.modules.task.models import TaskAnnotationAssignment
from app.modules.task.repository.review_viewers import ReviewViewerRepository
from app.modules.task.service.member_directory import AnnotatorName, annotator_names
from tests.factories.accounts import DELETION_CODE_ALPHABET, add_user
from tests.support.annotation_list import exclude_slot
from tests.support.history import (
    HistoryScene,
    Person,
    add_person,
    add_scene,
    add_slot_on,
    membership_status,
    submit_slot,
)
from tests.support.publications import close_account

pytestmark = pytest.mark.integration

CODE = re.compile(f"[{DELETION_CODE_ALPHABET}]{{6}}")
WANG = "王小明"


async def _named(db: AsyncSession, scene: HistoryScene) -> dict[uuid.UUID, AnnotatorName]:
    """Return what everybody who submitted the scene's item is called, by membership."""
    item = (await db.get_one(TaskAnnotationAssignment, scene.slots[0])).dataset_item_id
    submitters = await ReviewViewerRepository(db).submitters(scene.run_id, [item])
    found = await annotator_names(db, submitters)
    await db.commit()
    return {member: name for (_, member), name in found.items()}


async def _submits(db: AsyncSession, scene: HistoryScene, name: str) -> Person:
    person = await add_person(db, scene.task_id, "annotator", name)
    await submit_slot(db, await add_slot_on(db, scene.slots[0], person.membership_id))
    return person


async def test_four_kinds_of_annotators(account_db: AsyncSession) -> None:
    """Scenario: 四種標記員, the data."""
    db, scene = account_db, await add_scene(account_db)
    alone, one, two, gone = [
        await _submits(db, scene, name) for name in ("李小華", WANG, WANG, "被刪除")
    ]
    await close_account(db, gone.membership_id, deleted=True)

    named = await _named(db, scene)

    assert set(named) == {each.membership_id for each in (alone, one, two, gone)}
    assert named[alone.membership_id] == AnnotatorName("李小華", None)
    first, second = named[one.membership_id], named[two.membership_id]
    assert first.name == second.name == WANG
    assert first.code and second.code and first.code != second.code
    assert CODE.fullmatch(first.code) and CODE.fullmatch(second.code)
    assert named[gone.membership_id] == AnnotatorName(None, "ABC234")
    assert {each.name for each in dataclasses.fields(AnnotatorName)} == {"name", "code"}


async def test_only_those_who_submitted_and_were_not_excluded_count(
    account_db: AsyncSession,
) -> None:
    db, scene = account_db, await add_scene(account_db)
    one = await _submits(db, scene, WANG)
    waiting = await add_person(db, scene.task_id, "annotator", WANG)
    draft = await add_slot_on(db, scene.slots[0], waiting.membership_id)
    await submit_slot(db, draft, status="saved")
    out = await add_person(db, scene.task_id, "annotator", WANG)
    excluded = await add_slot_on(db, scene.slots[0], out.membership_id)
    await submit_slot(db, excluded)
    await exclude_slot(db, excluded)

    assert await _named(db, scene) == {one.membership_id: AnnotatorName(WANG, None)}


async def test_one_account_with_two_memberships_is_not_two_people(
    account_db: AsyncSession,
) -> None:
    db, scene = account_db, await add_scene(account_db)
    before = await _submits(db, scene, WANG)
    await membership_status(db, before, "removed")
    again = await add_person(db, scene.task_id, "annotator", WANG, user_id=before.user_id)
    await submit_slot(db, await add_slot_on(db, scene.slots[0], again.membership_id))

    assert set((await _named(db, scene)).values()) == {AnnotatorName(WANG, None)}


async def test_the_code_of_an_account_stays_until_it_is_deleted(account_db: AsyncSession) -> None:
    """使用中的短碼每次相同、和刪除之後的不同, so nobody can tell who the deleted one was."""
    user = await add_user(account_db, name=WANG, plain=None)

    async def code() -> str:
        [account] = (await member_accounts(account_db, [user.id])).values()
        await account_db.commit()
        return account.code

    first = await code()
    await account_db.execute(
        update(User).where(User.id == user.id).values(name="改名", email="n@x.y")
    )
    await account_db.commit()

    assert CODE.fullmatch(first)
    assert await code() == first
    await account_db.execute(
        update(User)
        .where(User.id == user.id)
        .values(is_active=False, anonymized_code="ABC234", anonymized_at=user.created_at)
    )
    await account_db.commit()
    assert await code() == "ABC234" != first
