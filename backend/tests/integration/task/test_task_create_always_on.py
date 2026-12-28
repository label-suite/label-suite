"""``POST /api/v1/tasks``: a switch that cannot be turned off is stored as on (spec
task-creation "建立任務時固定開啟的類型一律存成開啟").

Sending it as off is no error and the response does not mention it; every other output type
keeps what was sent. Real login, real authorization and the real matrix.
"""

import uuid

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import TaskConfigVersion
from tests.support.task_create import config_for, payload, send_create
from tests.support.task_list import sign_in
from tests.support.task_settings import category_of, fragments, read_detail

pytestmark = pytest.mark.integration


async def test_bypass_sent_as_off_is_stored_as_on(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 直接送關閉也存成開啟."""
    member = await sign_in(client, account_db, "a@example.com")
    chosen = ["single_label", "entity_recognition"]
    config = config_for("single_item", chosen)
    for output in config["outputs"]:
        output["config"]["allow_bypass"] = False

    response = await send_create(
        member,
        payload(categories=[category_of(k) for k in chosen], outputTypes=chosen, config=config),
    )

    assert response.status_code == 201, response.text
    assert set(response.json()["data"]) == {"taskId", "datasetRecordCount"}
    task_id = uuid.UUID(response.json()["data"]["taskId"])
    stored = await account_db.scalar(
        select(TaskConfigVersion.config_payload).where(TaskConfigVersion.task_id == task_id)
    )
    assert stored is not None
    read = fragments((await read_detail(member, task_id))["config"])
    for configs in (stored["output_configs"], read):
        assert configs["single_label"]["allow_bypass"] is False
        assert configs["entity_recognition"]["allow_bypass"] is True
