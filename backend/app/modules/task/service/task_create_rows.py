"""The five rows of a new task (system-design §一個交易 step 7).

Kept apart from ``task_create`` so that module stays within the file-size limit (B11). Pure:
it builds the rows and leaves writing them to the repository.
"""

import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from app.core.auth import Principal
from app.core.upload_storage import StoredUpload
from app.modules.task.models import (
    Task,
    TaskConfigVersion,
    TaskCreationRequest,
    TaskGuidelineVersion,
    TaskMembership,
)
from app.modules.task.schemas import TaskCreateFields
from app.modules.task.service.task_create_payload import (
    config_payload_of,
    content_digest,
    guideline_assets_of,
)

__all__ = ["NewTask", "TaskIds", "TaskRows", "task_rows"]

type TaskRows = tuple[
    Task, TaskConfigVersion, TaskGuidelineVersion, TaskMembership, TaskCreationRequest
]


@dataclass(frozen=True)
class TaskIds:
    """The identifiers that refer to each other, chosen before anything is written."""

    task: uuid.UUID = field(default_factory=uuid.uuid4)
    config: uuid.UUID = field(default_factory=uuid.uuid4)
    guideline: uuid.UUID = field(default_factory=uuid.uuid4)


@dataclass(frozen=True)
class NewTask:
    """One creation that passed the checks.

    Attributes:
        principal: The creator, who becomes the project leader.
        key: The ``Idempotency-Key``.
        digest: What recognises a replay.
        fields: The validated ``payload``.
        record_count: The platform's own count, or ``None`` to keep the declared one.
        field_order: The dataset's public columns in order, or ``None`` without a dataset.
        now: The one time of the whole creation.
        ids: The new identifiers.
    """

    principal: Principal
    key: uuid.UUID
    digest: str = field(repr=False)
    fields: TaskCreateFields = field(repr=False)
    record_count: int | None
    field_order: tuple[str, ...] | None = field(repr=False)
    now: datetime
    ids: TaskIds = field(default_factory=TaskIds)


def task_rows(
    new: NewTask, stored: Mapping[str, Sequence[StoredUpload]], replay_window: timedelta
) -> TaskRows:
    """Return the task, its first two versions, its leader and its replay record.

    The task is written without its dataset; binding it is the last step of the creation.

    Args:
        new: The creation.
        stored: The stored attachments by group.
        replay_window: How long the replay record is good for.
    """
    payload = config_payload_of(new.fields, new.record_count, new.field_order)
    guideline = {
        "annotator_guideline_text": new.fields.annotator_guideline_text,
        "annotator_guideline_assets": guideline_assets_of(stored["annotatorAttachments"]),
        "reviewer_guideline_text": new.fields.reviewer_guideline_text,
        "reviewer_guideline_assets": guideline_assets_of(stored["reviewerAttachments"]),
    }
    return (
        Task(
            id=new.ids.task,
            created_by_user_id=new.principal.user_id,
            current_config_version_id=new.ids.config,
            current_guideline_version_id=new.ids.guideline,
            sampling_value=new.fields.sampling_value,
            isolation_enabled=new.fields.isolation_enabled,
            force_guideline=new.fields.force_guideline,
            name=new.fields.name,
            status="draft",
            created_at=new.now,
            updated_at=new.now,
        ),
        TaskConfigVersion(
            id=new.ids.config,
            task_id=new.ids.task,
            version_no=1,
            config_payload=payload,
            content_digest=content_digest(payload),
            created_at=new.now,
        ),
        TaskGuidelineVersion(
            id=new.ids.guideline,
            task_id=new.ids.task,
            version_no=1,
            content_digest=content_digest(guideline),
            created_at=new.now,
            **guideline,
        ),
        TaskMembership(
            id=uuid.uuid4(),
            task_id=new.ids.task,
            user_id=new.principal.user_id,
            task_role="project_leader",
            membership_status="active",
            created_at=new.now,
            updated_at=new.now,
        ),
        TaskCreationRequest(
            id=uuid.uuid4(),
            user_id=new.principal.user_id,
            idempotency_key=new.key,
            request_digest=new.digest,
            task_id=new.ids.task,
            created_at=new.now,
            expires_at=new.now + replay_window,
        ),
    )
