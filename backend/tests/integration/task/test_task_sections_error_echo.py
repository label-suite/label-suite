"""The settings-section errors never echo what the caller sent (design D3; Hard Rule 6;
api-contract §共用契約「錯誤外層」).

The canary is planted in values, file names, undeclared keys and part names; a ``422``
names only declared fields or containers, a ``400`` only declared fields and list indexes,
and no response body carries the canary.
"""

import uuid

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.browser import Browser
from tests.support.task_authz import assert_status
from tests.support.task_create import PDF
from tests.support.task_settings import (
    create_task,
    guideline_fields,
    guideline_path,
    read_detail,
    send_guideline,
)

pytestmark = pytest.mark.integration

CANARY = "GOLD-CANARY-6610"


async def _guideline_task(client: httpx.AsyncClient, db: AsyncSession) -> tuple[Browser, uuid.UUID]:
    return await create_task(client, db)


async def test_the_guideline_save_never_echoes_a_key_value_part_or_file_name(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    leader, task_id = await _guideline_task(client, account_db)
    detail = await read_detail(leader, task_id)

    extra_key = await send_guideline(leader, task_id, guideline_fields(detail, **{CANARY: 1}))
    bad_value = await send_guideline(
        leader, task_id, guideline_fields(detail, keptAnnotatorAttachments=[CANARY])
    )
    unsafe_name = await send_guideline(
        leader,
        task_id,
        guideline_fields(detail),
        [("annotatorAttachments", f"../{CANARY}.pdf", PDF)],
    )
    unknown_part = await leader.request(
        "PUT",
        guideline_path(task_id),
        csrf=True,
        files=[
            ("payload", (None, b"{}", "application/json")),
            (CANARY, (f"{CANARY}.pdf", PDF, "application/pdf")),
        ],
    )
    refused_file = await send_guideline(
        leader,
        task_id,
        guideline_fields(detail),
        [("reviewerAttachments", f"{CANARY}.gif", b"GIF89a")],
    )

    for response in (extra_key, bad_value, unsafe_name, unknown_part):
        assert_status(response, 422, "VALIDATION_FAILED")
        assert CANARY not in response.text
    body = assert_status(refused_file, 400, "TASK_SETTINGS_INVALID")
    assert [(e["field"], e["code"]) for e in body["errors"]] == [
        ("reviewerAttachments.0", "unsupported_format")
    ]
    assert CANARY not in refused_file.text
    assert await read_detail(leader, task_id) == detail
