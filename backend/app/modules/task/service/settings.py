"""Reading a task's settings (spec 03-03 §調整任務設定; system-design §元件清單).

``TaskSettingsService.detail`` runs after ``require_permission(task.detail.view)`` has
granted the request. It reads the open task and its current configuration version once
more, because the task may have been archived since the grant, and names the creator
through ``account``'s public ``actor_names`` (ADR-003 D12): the current name, or the
deletion code of a deleted account, never an Email or account ID. The response lists its
fields explicitly. The service only reads and never commits; a failed read is a server
fault and is passed on.
"""

from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

import app.modules.account.service as account_service
from app.core.authz import AccessGrant
from app.core.db import get_db
from app.core.errors import NotFoundError
from app.modules.task.repository import TaskSettingsRepository, TaskSettingsRow
from app.modules.task.schemas import (
    StoredFieldRole,
    TaskCreatorData,
    TaskSettingsDetailData,
    TaskThreadFields,
)
from app.modules.task.task_settings_rules import StoredSettings, revision_of

__all__ = ["TaskSettingsService", "get_task_settings_service", "stored_settings_of"]


def _stored_roles(stored: StoredSettings) -> dict[str, StoredFieldRole]:
    """Return the stored columns whose role is a stored one; ``unused`` is never stored."""
    roles: dict[str, StoredFieldRole] = {}
    for name, role in stored.field_roles.items():
        if role != "unused":
            roles[name] = role
    return roles


def stored_settings_of(row: TaskSettingsRow) -> StoredSettings:
    """Return the rules' view of a settings row."""
    return StoredSettings.from_payload(
        name=row.name, sampling_value=row.sampling_value, payload=row.config_payload
    )


def _thread(stored: StoredSettings) -> TaskThreadFields | None:
    thread = stored.thread_field_map
    if thread is None:
        return None
    return TaskThreadFields.model_validate(
        {
            "column": thread.get("column"),
            "text": thread.get("text"),
            "speaker": thread.get("speaker"),
            "turnId": thread.get("turn_id"),
            "replyTo": thread.get("reply_to"),
        }
    )


class TaskSettingsService:
    """Answers a task's settings for one granted caller; reads only.

    Args:
        db: The request's session; only read.
        tasks: Reads the task and its configuration; built over ``db`` when omitted.
    """

    def __init__(self, db: AsyncSession, *, tasks: TaskSettingsRepository | None = None) -> None:
        self._db = db
        self._tasks = tasks or TaskSettingsRepository(db)

    async def detail(self, grant: AccessGrant) -> TaskSettingsDetailData:
        """Return the granted task's basic info and label settings with their revision.

        Args:
            grant: A task-scoped grant (``task.detail.view`` or ``task.detail.edit``).

        Returns:
            The thirteen fields of the allowlist.

        Raises:
            NotFoundError: The task does not exist or was archived after the grant.
            ValueError: The grant is not task-scoped.
            LookupError: The creator's account cannot be read (its foreign key forbids
                it); a server fault.
            Exception: Whatever reading the task or the creator raises, unchanged.
        """
        if grant.task_id is None:
            raise ValueError("the task settings need a task-scoped grant")
        row = await self._tasks.find_settings(grant.task_id)
        if row is None:
            raise NotFoundError
        creator = (await account_service.actor_names(self._db, {row.created_by_user_id})).get(
            row.created_by_user_id
        )
        if creator is None:
            raise LookupError("the task's creator cannot be read")
        stored = stored_settings_of(row)
        selection = stored.selection
        return TaskSettingsDetailData(
            name=row.name,
            categories=list(selection.categories),
            input_type=selection.input_type,
            output_types=list(selection.output_types),
            field_roles=_stored_roles(stored),
            list_title=stored.list_title,
            thread_fields=_thread(stored),
            config=stored.config(),
            config_file_name=stored.config_file_name,
            created_by=TaskCreatorData(name=creator.name, deleted_code=creator.deleted_code),
            created_at=row.created_at,
            updated_at=row.updated_at,
            revision=revision_of(row.updated_at),
        )


def get_task_settings_service(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> TaskSettingsService:
    """FastAPI dependency: a ``TaskSettingsService`` over the request's session."""
    return TaskSettingsService(db)
