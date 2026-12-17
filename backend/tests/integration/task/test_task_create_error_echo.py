"""``POST /api/v1/tasks`` errors never echo a name the caller sent (design D8 of
task-settings-edit; Hard Rule 6; api-contract §createTask 錯誤).

An undeclared ``payload`` field and a ``fieldRoles`` key are user content: the ``422``
names only the declared field or container they sit in, and the canary never appears in
the body. Nothing is written.
"""

from pathlib import Path

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.profile import assert_error
from tests.support.task_create import assert_nothing_written, form_parts, payload, send_create
from tests.support.task_list import sign_in

pytestmark = pytest.mark.integration

CANARY = "GOLD-CANARY-6610"


async def test_a_422_names_no_field_or_column_the_caller_made_up(
    client: httpx.AsyncClient, account_db: AsyncSession, tmp_path: Path
) -> None:
    member = await sign_in(client, account_db, "a@example.com")
    extra = payload(**{CANARY: 1})
    role = payload(fieldRoles={"text": "input", CANARY: "bogus"})

    responses = [
        await send_create(member, parts=form_parts(extra)),
        await send_create(member, parts=form_parts(role)),
    ]

    fields = [
        {(e["field"], e["code"]) for e in assert_error(r, 422, "VALIDATION_FAILED")["errors"]}
        for r in responses
    ]
    assert fields == [{("payload", "extra_forbidden")}, {("payload.fieldRoles", "literal_error")}]
    for response in responses:
        assert CANARY not in response.text
    await assert_nothing_written(account_db, tmp_path / "uploads")
