"""Tasks that prove ``worker_session`` from inside a Celery task (worker-db-session design D7).

They stand in for a feature's database task: each binds to its app and opens the session with
``worker_session(self.app)``. They are not registered in ``app.worker`` (neither
``TASK_MODULES`` nor ``DAILY_JOBS``); a test imports this module, builds an app with
``create_celery_app`` and runs them with ``app.tasks[NAME].apply(..., throw=True)``. Rows go
into the existing ``users`` table.
"""

import uuid
from typing import Any

from celery import Task, shared_task
from sqlalchemy import select

from app.core.celery_app import worker_session
from app.modules.account.models import User

__all__ = [
    "BATCHES_TASK_NAME",
    "FAILING_TASK_NAME",
    "WRITE_AND_READ_TASK_NAME",
    "ProbeTaskFailed",
    "new_user",
    "write_and_read",
    "write_in_batches",
    "write_then_fail",
]

WRITE_AND_READ_TASK_NAME = "tests.support.worker_db.write_and_read"
FAILING_TASK_NAME = "tests.support.worker_db.write_then_fail"
BATCHES_TASK_NAME = "tests.support.worker_db.write_in_batches"


class ProbeTaskFailed(Exception):
    """The error ``write_then_fail`` raises after its uncommitted write."""


def new_user(email: str) -> User:
    """Return an unsaved account row with every required column set."""
    return User(id=uuid.uuid4(), email=email, name="Worker", role="user", is_active=True)


@shared_task(bind=True, name=WRITE_AND_READ_TASK_NAME)
def write_and_read(self: Task[Any, Any], email: str) -> str:
    """Write one account, commit, and return its e-mail read back in the same session."""
    with worker_session(self.app) as db:
        db.add(new_user(email))
        db.commit()
        return str(db.scalars(select(User.email).where(User.email == email)).one())


@shared_task(bind=True, name=FAILING_TASK_NAME)
def write_then_fail(
    self: Task[Any, Any], committed: list[str], uncommitted: str, message: str
) -> None:
    """Commit ``committed``, write ``uncommitted`` without committing, then raise."""
    with worker_session(self.app) as db:
        db.add_all(new_user(email) for email in committed)
        db.commit()
        db.add(new_user(uncommitted))
        db.flush()
        raise ProbeTaskFailed(message)


@shared_task(bind=True, name=BATCHES_TASK_NAME)
def write_in_batches(self: Task[Any, Any], batches: list[list[str]]) -> list[str]:
    """Commit each batch in turn and return every e-mail read from the committed objects."""
    seen: list[str] = []
    with worker_session(self.app) as db:
        for batch in batches:
            users = [new_user(email) for email in batch]
            db.add_all(users)
            db.commit()
            seen.extend(user.email for user in users)
    return seen
