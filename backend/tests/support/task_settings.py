"""Shared content for the task-settings tests (spec task-settings; api-contract.md).

``stored_settings`` builds the ``StoredSettings`` of a task created from
``tests/support/task_create.payload``, the way the settings service reads it back;
``RULES`` is the shipped creation options and declarations. ``create_task`` creates a real
task through ``POST /api/v1/tasks`` as a newly signed-in project leader, so the settings
endpoints read a real ``config_payload``; ``detail_path`` and friends name the
settings endpoints. ``declared_keys`` and
``entity_source_pair`` read output-type keys from the shipped declarations, so the tests
name no output type of their own (Hard Rule 5). The data is made up and holds no
ground-truth answer (Hard Rule 6).
"""

import uuid
from collections.abc import Mapping, Sequence
from typing import Any

import httpx
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.creation_options import TASK_CREATION_OPTIONS
from app.modules.task.models import Task, TaskConfigVersion
from app.modules.task.output_settings import OUTPUT_SETTINGS_CATALOG
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG
from app.modules.task.schemas import TaskCreateFields
from app.modules.task.service.task_create_payload import config_payload_of
from app.modules.task.statuses import TaskStatus
from app.modules.task.task_create_rules import TaskCreateRules
from app.modules.task.task_settings_rules import StoredSettings
from tests.support.browser import Browser
from tests.support.task_create import FilePart, form_parts, payload, send_create
from tests.support.task_list import sign_in, stored_task

__all__ = [
    "DETAIL_KEYS",
    "RULES",
    "attachment_path",
    "basic_info_path",
    "create_task",
    "detail_path",
    "guideline_path",
    "impact_path",
    "label_config_path",
    "options_path",
    "read_detail",
    "roster_path",
    "sampling_path",
    "send",
    "set_sampling",
    "set_status",
    "version_count",
    "category_of",
    "declared_keys",
    "entity_source_pair",
    "fragments",
    "guideline_fields",
    "send_guideline",
    "store_fragments",
    "stored_payload",
    "stored_settings",
]

RULES = TaskCreateRules.from_configuration(
    TASK_CREATION_OPTIONS, OUTPUT_SETTINGS_CATALOG, OUTPUT_TYPE_CATALOG
)
"""The rules over the shipped configuration."""


def stored_settings(
    *,
    sampling_value: int = 12,
    agreement_overrides: Mapping[str, float] | None = None,
    reset_setting_keys: Sequence[str] = (),
    **fields: Any,
) -> StoredSettings:
    """Return the stored settings of a task created from ``payload(**fields)``."""
    body = TaskCreateFields.model_validate(payload(**fields))
    return StoredSettings.from_payload(
        name=body.name,
        sampling_value=sampling_value,
        payload=config_payload_of(body, body.dataset_record_count, list(body.field_roles)),
        agreement_overrides=agreement_overrides or {},
        reset_setting_keys=reset_setting_keys,
    )


def declared_keys() -> tuple[str, ...]:
    """Return every output-type key the shipped declarations hold, in catalog order."""
    return tuple(OUTPUT_TYPE_CATALOG.keys())


def category_of(output_type: str) -> str:
    """Return the key of the category ``output_type`` belongs to."""
    for category in TASK_CREATION_OPTIONS.categories():
        if output_type in category.output_types:
            return category.key
    raise KeyError(output_type)


def entity_source_pair() -> tuple[str, str, str]:
    """Return ``(output type, its source output type, the fragment key)`` of a declaration
    with an entity source."""
    for key in declared_keys():
        source = OUTPUT_SETTINGS_CATALOG.declaration(key).entity_source
        if source is not None:
            return key, source.output_type, source.key
    raise LookupError("no declaration has an entity source")


def fragments(config: Mapping[str, Any]) -> dict[str, Any]:
    """Return a whole configuration's fragments by output type."""
    return {item["type"]: item["config"] for item in config["outputs"]}


DETAIL_KEYS = {
    "name",
    "categories",
    "inputType",
    "outputTypes",
    "fieldRoles",
    "fieldOrder",
    "listTitle",
    "threadFields",
    "config",
    "configFileName",
    "createdBy",
    "createdAt",
    "updatedAt",
    "revision",
    "guideline",
    "sampling",
    "review",
    "resetSettings",
    "totalItemCount",
}
"""The nineteen keys of ``getTaskSettingsDetail``'s ``data``."""


def detail_path(task_id: uuid.UUID | str) -> str:
    """The path of ``getTaskSettingsDetail``."""
    return f"/api/v1/tasks/{task_id}/task-settings-detail"


def options_path(task_id: uuid.UUID | str) -> str:
    """The path of ``getTaskSettingsOptions``."""
    return f"/api/v1/tasks/{task_id}/task-settings-options"


def guideline_path(task_id: uuid.UUID | str) -> str:
    """The path of ``updateTaskGuideline``."""
    return f"/api/v1/tasks/{task_id}/task-guideline"


def attachment_path(
    task_id: uuid.UUID | str, version_no: int | str, group: str, index: int | str
) -> str:
    """The path of ``getTaskGuidelineAttachment``."""
    return f"/api/v1/tasks/{task_id}/task-guideline-attachments/{version_no}/{group}/{index}"


def sampling_path(task_id: uuid.UUID | str) -> str:
    """The path of ``updateTaskSampling``."""
    return f"/api/v1/tasks/{task_id}/task-sampling"


def roster_path(task_id: uuid.UUID | str) -> str:
    """The path of ``getTaskReviewRoster`` and ``updateTaskReviewRoster``."""
    return f"/api/v1/tasks/{task_id}/task-review-roster"


def impact_path(task_id: uuid.UUID | str) -> str:
    """The path of ``createTaskBasicInfoImpact``."""
    return f"/api/v1/tasks/{task_id}/task-basic-info-impacts"


def basic_info_path(task_id: uuid.UUID | str) -> str:
    """The path of ``updateTaskBasicInfo``."""
    return f"/api/v1/tasks/{task_id}/task-basic-info"


def label_config_path(task_id: uuid.UUID | str) -> str:
    """The path of ``updateTaskLabelConfig``."""
    return f"/api/v1/tasks/{task_id}/task-label-config"


async def create_task(
    client: httpx.AsyncClient,
    db: AsyncSession,
    email: str = "leader@example.com",
    files: Sequence[FilePart] = (),
    **fields: Any,
) -> tuple[Browser, uuid.UUID]:
    """Sign in a new account and create a draft task from ``payload(**fields)``, with a dataset.

    Returns:
        The signed-in creator, now the task's project leader, and the task ID.
    """
    leader = await sign_in(client, db, email)
    response = await send_create(leader, payload(**fields), files)
    assert response.status_code == 201, response.text
    return leader, uuid.UUID(response.json()["data"]["taskId"])


async def read_detail(browser: Browser, task_id: uuid.UUID) -> dict[str, Any]:
    """Read the task settings and return ``data``; the read must succeed."""
    response = await browser.request("GET", detail_path(task_id))
    assert response.status_code == 200, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


async def version_count(db: AsyncSession, task_id: uuid.UUID) -> int:
    """Return how many configuration versions the task has, as committed now."""
    await db.rollback()
    count = await db.scalar(
        select(func.count())
        .select_from(TaskConfigVersion)
        .where(TaskConfigVersion.task_id == task_id)
    )
    return count or 0


async def send(
    browser: Browser,
    method: str,
    path: str,
    body: object,
    *,
    csrf: bool = True,
    headers: Mapping[str, str] | None = None,
) -> httpx.Response:
    """Send ``body`` as JSON to a settings write, with the CSRF header unless ``csrf`` is off."""
    return await browser.request(method, path, csrf=csrf, json=body, headers=dict(headers or {}))


async def set_status(db: AsyncSession, task_id: uuid.UUID, status: TaskStatus) -> None:
    """Store ``status`` on the task directly, as test set-up (no transition runs)."""
    await db.execute(update(Task).where(Task.id == task_id).values(status=status))
    await db.commit()


async def set_sampling(db: AsyncSession, task_id: uuid.UUID, value: int) -> None:
    """Store the sample of a round on the task directly, as test set-up."""
    await db.execute(update(Task).where(Task.id == task_id).values(sampling_value=value))
    await db.commit()


async def store_fragments(
    db: AsyncSession, task_id: uuid.UUID, **changes: Mapping[str, Any]
) -> None:
    """Change stored settings fragments directly, by output type, as an old version held them.

    ``build_config_payload`` turns on the switches that cannot be turned off, so no endpoint
    stores a configuration that has one off.
    """
    version = await _current_version(db, task_id)
    configs = version.config_payload["output_configs"]
    changed = {key: {**configs[key], **fragment} for key, fragment in changes.items()}
    version.config_payload = {**version.config_payload, "output_configs": {**configs, **changed}}
    await db.commit()


async def stored_payload(db: AsyncSession, task_id: uuid.UUID) -> dict[str, Any]:
    """Return the ``config_payload`` of the task's current version, as committed now."""
    return dict((await _current_version(db, task_id)).config_payload)


async def _current_version(db: AsyncSession, task_id: uuid.UUID) -> TaskConfigVersion:
    task = await stored_task(db, task_id)
    return await db.get_one(
        TaskConfigVersion, task.current_config_version_id, populate_existing=True
    )


def guideline_fields(detail: Mapping[str, Any], **changes: Any) -> dict[str, Any]:
    """Return the guideline save's ``payload`` that keeps everything ``detail`` read."""
    guideline = detail["guideline"]
    body: dict[str, Any] = {
        "revision": detail["revision"],
        "annotatorGuidelineText": guideline["annotator"]["text"],
        "reviewerGuidelineText": guideline["reviewer"]["text"],
        "keptAnnotatorAttachments": [a["index"] for a in guideline["annotator"]["attachments"]],
        "keptReviewerAttachments": [a["index"] for a in guideline["reviewer"]["attachments"]],
        "forceGuideline": guideline["forceGuideline"],
    }
    body.update(changes)
    return body


async def send_guideline(
    browser: Browser,
    task_id: uuid.UUID | str,
    fields: object,
    files: Sequence[FilePart] = (),
    *,
    csrf: bool = True,
    headers: Mapping[str, str] | None = None,
) -> httpx.Response:
    """Send ``updateTaskGuideline`` as the settings tab does: ``payload`` and the files."""
    return await browser.request(
        "PUT",
        guideline_path(task_id),
        csrf=csrf,
        files=form_parts(fields, files),
        headers=dict(headers or {}),
    )
