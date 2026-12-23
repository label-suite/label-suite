"""The audit records of archiving a task and of changing its members, and their failure.

``audit_events`` reads what one test wrote; the record that sealing a task's dataset leaves is
left out, because every task created through the API has one. ``refusing_audit`` lets the audit
log refuse every record while a request runs, under the real routes and database.
"""

from collections.abc import Callable, Iterator
from contextlib import contextmanager
from typing import Annotated, Any

from fastapi import Depends, FastAPI, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditEvent
from app.core.db import get_db
from app.modules.task.service import (
    TaskArchiveService,
    TaskMemberInvitationService,
    TaskMemberService,
    TaskRoleReader,
    get_task_archive_service,
    get_task_member_invitation_service,
    get_task_member_service,
)
from tests.support.failing_writes import RefusingRecorder

__all__ = ["audit_events", "refusing_audit"]


async def audit_events(db: AsyncSession) -> list[AuditEvent]:
    """Return every audit record as committed now, oldest first, without the sealed datasets.

    Ends the open transaction with a commit, which keeps the objects a test already read.
    """
    await db.commit()
    found = await db.scalars(
        select(AuditEvent)
        .where(AuditEvent.action != "dataset_version.sealed")
        .order_by(AuditEvent.id)
    )
    return list(found)


def _archive(db: Annotated[AsyncSession, Depends(get_db)]) -> TaskArchiveService:
    return TaskArchiveService(db, roles=TaskRoleReader(), recorder=RefusingRecorder())


def _members(db: Annotated[AsyncSession, Depends(get_db)]) -> TaskMemberService:
    return TaskMemberService(db, mail_configured=False, recorder=RefusingRecorder())


def _invitations(
    request: Request, db: Annotated[AsyncSession, Depends(get_db)]
) -> TaskMemberInvitationService:
    return TaskMemberInvitationService(
        db,
        mail=request.app.state.mail_service,
        composer=None,
        mail_configured=False,
        recorder=RefusingRecorder(),
    )


_REFUSING: dict[Callable[..., Any], Callable[..., Any]] = {
    get_task_archive_service: _archive,
    get_task_member_invitation_service: _invitations,
    get_task_member_service: _members,
}


@contextmanager
def refusing_audit(app: FastAPI) -> Iterator[None]:
    """Serve the services that record a change with an audit log that refuses every record."""
    # nosemgrep: label-suite-test-dependency-overrides -- T4 fault injection, design D7
    app.dependency_overrides.update(_REFUSING)
    try:
        yield
    finally:
        for service in _REFUSING:
            # nosemgrep: label-suite-test-dependency-overrides -- T4 fault injection, design D7
            app.dependency_overrides.pop(service, None)
