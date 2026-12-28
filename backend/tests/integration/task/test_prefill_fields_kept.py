"""A declared prefill column survives every save (spec task-settings 「儲存設定時原樣保留宣告的
預填欄位」).

No page can declare one yet, so the tests put it into the stored configuration. Everything else
goes through the real endpoints.
"""

from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.factories.datasets import SourceFile, source_file
from tests.support.agreement import sampling_body
from tests.support.annotation_list import set_config
from tests.support.browser import Browser
from tests.support.dataset_change import Draft, create_draft, problems_of
from tests.support.task_create import config_for
from tests.support.task_list import sign_in
from tests.support.task_settings import (
    basic_info_path,
    category_of,
    entity_source_pair,
    label_config_path,
    read_detail,
    sampling_path,
    send,
    stored_payload,
    version_count,
)

pytestmark = pytest.mark.integration

RELATIONS, ENTITIES, _ = entity_source_pair()
CHOSEN = [ENTITIES, RELATIONS]
DECLARED = {ENTITIES: "marks", RELATIONS: "CANARY-links"}
ROLES = {"text": "input", "marks": "evidence", "note": "evidence"}


def _file(rows: int = 2) -> SourceFile:
    records = [
        {"text": f"t{row}", "marks": [{"start": 0, "end": 1, "label": "x"}], "note": "n"}
        for row in range(rows)
    ]
    return source_file(records, public=["text", "marks", "note"])


@pytest.fixture
async def leader(audit_client: httpx.AsyncClient, audit_db: AsyncSession) -> Browser:
    return await sign_in(audit_client, audit_db, "leader@example.com")


async def _made(leader: Browser) -> Draft:
    return await create_draft(
        leader,
        [_file()],
        categories=list(dict.fromkeys(category_of(key) for key in CHOSEN)),
        outputTypes=CHOSEN,
        config=config_for("single_item", CHOSEN),
        fieldRoles=ROLES,
    )


async def _save_everything(draft: Draft) -> None:
    """Save the basic info, the label settings and the sampling, then replace the files."""
    revision, body = await draft.section(fieldRoles={**ROLES, "note": "unused"})
    del body["rowSource"]
    body.update(revision=revision, acknowledgeResets=True)
    basic = await send(draft.leader, "PUT", basic_info_path(draft.id), body)
    assert basic.status_code == 200, basic.text

    detail = await draft.detail()
    config = detail["config"]
    config["outputs"][0]["config"]["entities"][0]["name"] = "renamed"
    label = {"revision": detail["revision"], "config": config, "configFileName": None}
    saved = await send(draft.leader, "PUT", label_config_path(draft.id), label)
    assert saved.status_code == 200, saved.text

    sampling = sampling_body(await draft.detail(), samplingValue=1)
    sampled = await send(draft.leader, "PUT", sampling_path(draft.id), sampling)
    assert sampled.status_code == 200, sampled.text

    replaced = await draft.replace([], [_file(3)])
    assert replaced.status_code == 200, replaced.text


async def test_the_declaration_is_there_after_every_save(
    leader: Browser, audit_db: AsyncSession
) -> None:
    """Scenario: 儲存之後還在."""
    draft = await _made(leader)
    await set_config(audit_db, draft.id, prefill_fields=DECLARED)

    await _save_everything(draft)

    stored = await stored_payload(audit_db, draft.id)
    assert await version_count(audit_db, draft.id) == 4
    assert stored["prefill_fields"] == DECLARED
    assert stored["field_role_map"] == {"text": "input", "marks": "evidence"}


async def test_nothing_is_declared_where_nothing_was(
    leader: Browser, audit_db: AsyncSession
) -> None:
    """Scenario: 沒有宣告的不會多出來."""
    draft = await _made(leader)
    assert "prefill_fields" not in await stored_payload(audit_db, draft.id)

    await _save_everything(draft)

    assert "prefill_fields" not in await stored_payload(audit_db, draft.id)


async def test_reading_the_settings_does_not_tell_it(
    leader: Browser, audit_db: AsyncSession
) -> None:
    """Scenario: 讀取設定看不到宣告."""
    draft = await _made(leader)
    before = await read_detail(leader, draft.id)

    await set_config(audit_db, draft.id, prefill_fields=DECLARED)

    assert await read_detail(leader, draft.id) == before


@pytest.mark.parametrize("key", ["prefill_fields", "prefillFields"])
async def test_an_uploaded_configuration_cannot_declare_one(
    leader: Browser, audit_db: AsyncSession, key: str
) -> None:
    draft = await _made(leader)
    detail = await draft.detail()
    whole: dict[str, Any] = {**detail["config"], key: DECLARED}
    inside: dict[str, Any] = {**detail["config"]}
    inside["outputs"] = [
        {**each, "config": {**each["config"], key: "marks"}} for each in inside["outputs"]
    ]

    for config in (whole, inside):
        body = {"revision": detail["revision"], "config": config, "configFileName": "c.yaml"}
        response = await send(leader, "PUT", label_config_path(draft.id), body)
        assert "unknown_key" in {code for _, code in problems_of(response)}

    assert "prefill_fields" not in await stored_payload(audit_db, draft.id)
