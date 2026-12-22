"""Publishing a dry-run round or the official run (system-design §發布的交易)."""

import uuid
from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.db import get_db
from app.modules.task.schemas import TaskPublicationCreate, TaskPublicationData

__all__ = ["PublicationOutcome", "TaskPublicationService", "get_task_publication_service"]


@dataclass(frozen=True)
class PublicationOutcome:
    """The result of one publication request.

    Attributes:
        data: What was published, now or by the first send of the same request.
        replayed: Whether an earlier send had already published it; nothing was written.
    """

    data: TaskPublicationData
    replayed: bool


class TaskPublicationService:
    """Publishes for one granted project leader and owns the transaction.

    Args:
        db: The request's session.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def publish(
        self, grant: AccessGrant, key: uuid.UUID, request: TaskPublicationCreate
    ) -> PublicationOutcome:
        """Publish ``request`` once under ``key``."""
        raise NotImplementedError


def get_task_publication_service(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> TaskPublicationService:
    """FastAPI dependency: a ``TaskPublicationService`` over the request's session."""
    return TaskPublicationService(db)
