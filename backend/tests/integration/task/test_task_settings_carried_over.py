"""A draft whose stored label settings break a rule that is newer than they are (api-contract
§端點總覽 of the step limit).

Saving the basic info or replacing the files carries the label settings over, so an old problem
in them is no reason to refuse that. It still is once the output types change, and always when
the label settings themselves are saved. Every request goes through the real endpoints.
"""

from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.browser import Browser
from tests.support.dataset_change import Draft, create_draft, problems_of
from tests.support.task_create import config_for
from tests.support.task_create_dataset import plain_file
from tests.support.task_list import sign_in, stored_task
from tests.support.task_settings import (
    basic_info_path,
    category_of,
    impact_path,
    label_config_path,
    send,
    store_fragments,
    stored_payload,
    version_count,
)

pytestmark = pytest.mark.integration

STEP = "config.outputs.0.config.step"


@pytest.fixture
async def leader(audit_client: httpx.AsyncClient, audit_db: AsyncSession) -> Browser:
    return await sign_in(audit_client, audit_db, "leader@example.com")


@pytest.fixture
async def draft(leader: Browser, audit_db: AsyncSession) -> Draft:
    """Return a draft from 1 to 6 with a stored step of 7, as made before the rule."""
    chosen = ["single_dimension"]
    made = await create_draft(
        leader,
        [plain_file()],
        categories=[category_of(chosen[0])],
        outputTypes=chosen,
        config=config_for("single_item", chosen),
    )
    await store_fragments(audit_db, made.id, single_dimension={"step": 7})
    return made


async def _basic_info(draft: Draft, **changes: Any) -> httpx.Response:
    revision, body = await draft.section(**changes)
    del body["rowSource"]
    body.update(revision=revision, acknowledgeResets=True)
    return await send(draft.leader, "PUT", basic_info_path(draft.id), body)


def _more_types(draft_types: list[str]) -> dict[str, Any]:
    chosen = [*draft_types, "free_text"]
    return {"outputTypes": chosen, "categories": [category_of(key) for key in chosen]}


async def test_such_a_draft_can_be_renamed(draft: Draft, audit_db: AsyncSession) -> None:
    before = await stored_payload(audit_db, draft.id)

    response = await _basic_info(draft, name="A better name")

    assert response.status_code == 200, response.text
    assert response.json()["data"]["name"] == "A better name"
    assert await stored_payload(audit_db, draft.id) == before
    assert before["output_configs"]["single_dimension"]["step"] == 7
    assert await version_count(audit_db, draft.id) == 1


async def test_its_impact_can_be_asked(draft: Draft) -> None:
    revision, body = await draft.section()
    del body["rowSource"]

    response = await send(
        draft.leader, "POST", impact_path(draft.id), {**body, "revision": revision}
    )

    assert response.status_code == 200, response.text


async def test_other_output_types_are_checked_with_all_settings(
    draft: Draft, audit_db: AsyncSession
) -> None:
    changes = _more_types(["single_dimension"])

    saved = await _basic_info(draft, **changes)
    replaced = await draft.replace([], [plain_file(3)], **changes)

    assert problems_of(saved) == problems_of(replaced) == [(STEP, "step_exceeds_range")]
    assert await version_count(audit_db, draft.id) == 1


async def test_a_problem_of_the_request_itself_is_still_refused(draft: Draft) -> None:
    saved = await _basic_info(draft, name="", fieldRoles={"text": "unused"})

    assert problems_of(saved) == [("name", "blank"), ("fieldRoles", "input_count_mismatch")]


async def test_its_files_can_be_replaced(draft: Draft, audit_db: AsyncSession) -> None:
    before = await stored_task(audit_db, draft.id)
    old = before.dataset_version_id

    response = await draft.replace([], [plain_file(3)])

    assert response.status_code == 200, response.text
    assert response.json()["data"]["totalItemCount"] == 3
    assert (await stored_task(audit_db, draft.id)).dataset_version_id != old
    stored = await stored_payload(audit_db, draft.id)
    assert stored["output_configs"]["single_dimension"]["step"] == 7


async def test_saving_the_label_settings_still_refuses_it(draft: Draft) -> None:
    detail = await draft.detail()
    body = {"revision": detail["revision"], "config": detail["config"], "configFileName": None}

    response = await send(draft.leader, "PUT", label_config_path(draft.id), body)

    assert problems_of(response) == [(STEP, "step_exceeds_range")]
