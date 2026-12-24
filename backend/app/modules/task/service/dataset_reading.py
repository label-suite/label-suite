"""Reading what a project leader needs of an imported dataset to edit a draft (#1200).

``TaskDatasetReadingService`` runs after the route's grants: ``task.detail.edit``, then
``dataset.ingestion.view``, then the task is a draft. It reads only the version the task is
bound to now, and only its public part.

``get`` walks every public record, so it waits for one of a few places first
(``app.state.dataset_scan_limiter``, apart from the places of the imports). It gives its
connection back before it waits: a queue of readers must not empty the pool.
"""

from dataclasses import asdict
from typing import Annotated

from anyio import CapacityLimiter
from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

import app.modules.dataset.service as dataset_service
from app.core.authz import AccessGrant
from app.core.db import get_db
from app.core.errors import NotFoundError
from app.modules.task.repository import TaskSettingsRepository, TaskSettingsRow
from app.modules.task.schemas import (
    TaskDatasetColumnData,
    TaskDatasetContentData,
    TaskDatasetData,
    TaskDatasetFileData,
    TaskDatasetMissingRecordData,
    TaskDatasetRecordData,
    TaskDatasetThreadColumnData,
    TaskDatasetThreadFieldData,
    TaskDatasetThreadShapeData,
    TaskLabelPreviewData,
    TaskLabelPreviewRecordData,
)
from app.modules.task.service.dataset_rereading import reread_when_replaced
from app.modules.task.service.settings import stored_settings_of

__all__ = ["TaskDatasetReadingService", "get_task_dataset_reading_service"]


def _content(
    preview: dataset_service.VersionPreview, row_source: list[str | int]
) -> TaskDatasetContentData:
    """Return the response's allowlist of a preview, field by field."""
    return TaskDatasetContentData(
        version_no=preview.version_no,
        item_count=sum(source.item_count for source in preview.sources),
        row_source=row_source,
        sources=[
            TaskDatasetFileData(
                ordinal=source.ordinal,
                name=source.name,
                byte_size=source.byte_size,
                item_count=source.item_count,
            )
            for source in preview.sources
        ],
        columns=[
            TaskDatasetColumnData(
                name=column.name,
                types=list(column.types),
                present_count=column.present_count,
                missing_count=column.missing_count,
                empty_list_count=column.empty_list_count,
                missing_records=[
                    TaskDatasetMissingRecordData(
                        source_ordinal=record.source_ordinal,
                        row_no=record.row_no,
                        record_id=record.record_id,
                        is_empty_list=record.is_empty_list,
                    )
                    for record in column.missing_records
                ],
            )
            for column in preview.columns
        ],
        records=[
            TaskDatasetRecordData(
                source_ordinal=record.source_ordinal, row_no=record.row_no, content=record.content
            )
            for record in preview.records
        ],
        thread_shapes=[
            TaskDatasetThreadShapeData(
                columns=[
                    TaskDatasetThreadColumnData(
                        name=column.name,
                        fields=None
                        if column.fields is None
                        else [TaskDatasetThreadFieldData(**asdict(each)) for each in column.fields],
                    )
                    for column in shape
                ]
            )
            for shape in preview.shapes
        ],
    )


class TaskDatasetReadingService:
    """Reads the public part of a draft task's dataset; writes nothing.

    When somebody replaces the files while it reads, it reads the new version from the start.

    Args:
        db: The async session of the current request.
        scans: The places of the scans of imported content, one limiter per process.
    """

    def __init__(self, db: AsyncSession, scans: CapacityLimiter) -> None:
        self._db = db
        self._scans = scans
        self._tasks = TaskSettingsRepository(db)

    async def get(self, grant: AccessGrant) -> TaskDatasetData:
        """Return the imported files, the public columns and the first records.

        Args:
            grant: The grant of ``dataset.ingestion.view`` in one draft task.

        Returns:
            The public part of the bound version; ``dataset`` is ``None`` without one.

        Raises:
            NotFoundError: The task does not exist or was archived after the grant.
            ValueError: The grant is not task-scoped.
            sqlalchemy.exc.SQLAlchemyError: A read failed; it is passed on unchanged.
        """
        return await reread_when_replaced(lambda: self._content(grant))

    async def _content(self, grant: AccessGrant) -> TaskDatasetData:
        task = await self._task(grant)
        if task.dataset_version_id is None:
            return TaskDatasetData(dataset=None)
        row_source = stored_settings_of(task).row_source
        await self._db.rollback()
        async with self._scans:
            preview = await dataset_service.version_preview(self._db, task.dataset_version_id)
        if preview is None:
            raise LookupError("the version a task is bound to cannot be read")
        return TaskDatasetData(dataset=_content(preview, row_source))

    async def label_preview(self, grant: AccessGrant) -> TaskLabelPreviewData:
        """Return the input and evidence columns of the first record.

        Args:
            grant: The grant of ``dataset.ingestion.view`` in one draft task.

        Returns:
            The first record with the columns stored as input or evidence; ``record`` is
            ``None`` without a dataset.

        Raises:
            NotFoundError: The task does not exist or was archived after the grant.
            ValueError: The grant is not task-scoped.
            sqlalchemy.exc.SQLAlchemyError: A read failed; it is passed on unchanged.
        """
        return await reread_when_replaced(lambda: self._first_record(grant))

    async def _first_record(self, grant: AccessGrant) -> TaskLabelPreviewData:
        task = await self._task(grant)
        if task.dataset_version_id is None:
            return TaskLabelPreviewData(record=None)
        roles = {
            name: role
            for name, role in stored_settings_of(task).field_roles.items()
            if role in ("input", "evidence")
        }
        found = await dataset_service.first_public_record(self._db, task.dataset_version_id, roles)
        if found is None:
            return TaskLabelPreviewData(record=None)
        return TaskLabelPreviewData(
            record=TaskLabelPreviewRecordData(
                input_columns=[name for name in found.columns if roles[name] == "input"],
                evidence_columns=[name for name in found.columns if roles[name] == "evidence"],
                content=found.content,
            )
        )

    async def _task(self, grant: AccessGrant) -> TaskSettingsRow:
        if grant.task_id is None:
            raise ValueError("reading a dataset needs a task-scoped grant")
        row = await self._tasks.find_settings(grant.task_id)
        if row is None:
            raise NotFoundError
        return row


def get_task_dataset_reading_service(
    request: Request, db: Annotated[AsyncSession, Depends(get_db)]
) -> TaskDatasetReadingService:
    """FastAPI dependency: the service over the request's session and the process's limiter."""
    return TaskDatasetReadingService(db, request.app.state.dataset_scan_limiter)
