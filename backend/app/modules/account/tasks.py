"""The account module's six daily maintenance tasks (``account-retention``).

Each task is registered in ``app.worker``'s ``DAILY_JOBS``, takes no argument, keeps no
result and never retries: a run that fails or runs out of time leaves its committed
batches in place, and the next day's run carries on. Each opens one sync session with
``worker_session(self.app)`` and writes one ``INFO`` line of fixed counts only; the
``dailyJob=`` lines around it come from the scheduler's own log.
"""

import logging
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

from celery import Task, shared_task
from sqlalchemy.orm import Session

from app.core.celery_app import settings_of, worker_session
from app.core.clock import Clock, MonotonicClock, utc_now
from app.core.upload_listing import UploadListing
from app.core.upload_storage import UploadStorage
from app.modules.account.service.avatar_orphan_sweep import (
    AvatarOrphanSweepOutcome,
    AvatarOrphanSweepPolicy,
    AvatarOrphanSweepService,
)
from app.modules.account.service.avatar_reclaim import (
    AvatarReclaimOutcome,
    AvatarReclaimPolicy,
    AvatarReclaimService,
)
from app.modules.account.service.retention import AccountRetentionService, RetentionOutcome
from app.modules.account.service.session_references import load_session_references

__all__ = [
    "PURGE_EMAIL_CHANGE_REQUESTS",
    "RECLAIM_AVATAR_FILES",
    "PURGE_LOGIN_SESSIONS",
    "PURGE_PASSWORD_RESET_REQUESTS",
    "PURGE_REFRESH_TOKENS",
    "PURGE_REGISTRATION_REQUESTS",
    "outcome_line",
    "avatar_reclaim_line",
    "purge_email_change_requests",
    "purge_login_sessions",
    "purge_password_reset_requests",
    "purge_refresh_tokens",
    "purge_registration_requests",
    "reclaim_avatar_files",
    "reclaim_avatar_objects",
]

_PREFIX = f"{__name__}."
PURGE_LOGIN_SESSIONS = _PREFIX + "purge_login_sessions"
PURGE_REFRESH_TOKENS = _PREFIX + "purge_refresh_tokens"
PURGE_REGISTRATION_REQUESTS = _PREFIX + "purge_registration_requests"
PURGE_PASSWORD_RESET_REQUESTS = _PREFIX + "purge_password_reset_requests"
PURGE_EMAIL_CHANGE_REQUESTS = _PREFIX + "purge_email_change_requests"
RECLAIM_AVATAR_FILES = _PREFIX + "reclaim_avatar_files"

_log = logging.getLogger(__name__)

_Purge = Callable[[AccountRetentionService], RetentionOutcome]


def outcome_line(kind: str, outcome: RetentionOutcome) -> str:
    """Return the run's log line: the kind and the four counts, nothing else.

    Args:
        kind: Which records were purged (``login_sessions``, ``refresh_tokens``, ...).
        outcome: What the run did.
    """
    complete = "true" if outcome.complete else "false"
    return (
        f"accountRetention={kind} removed={outcome.removed} scrubbed={outcome.scrubbed} "
        f"batches={outcome.batches} complete={complete}"
    )


def _flag(value: bool) -> str:
    return "true" if value else "false"


def avatar_reclaim_line(outcome: AvatarReclaimOutcome, sweep: AvatarOrphanSweepOutcome) -> str:
    """Return the avatar run's fixed count-only log line.

    Args:
        outcome: What the reclaim service confirmed.
        sweep: What the orphan sweep that followed it confirmed.

    Returns:
        The fixed fourteen-field line without identifiers, paths, or error details.
    """
    return (
        f"avatarReclaim processed={outcome.processed} deleted={outcome.deleted} "
        f"missing={outcome.missing} still_referenced={outcome.still_referenced} "
        f"failed={outcome.failed} batches={outcome.batches} "
        f"complete={_flag(outcome.complete)} scanProcessed={sweep.processed} "
        f"scanReferenced={sweep.referenced} scanConfirmed={sweep.confirmed} "
        f"scanUnknownOwner={sweep.unknown_owner} scanPages={sweep.pages} "
        f"scanFailed={sweep.failed} scanComplete={_flag(sweep.complete)}"
    )


def reclaim_avatar_objects(
    db: Session,
    root: Path,
    *,
    clock: Clock = utc_now,
    timer: MonotonicClock = time.monotonic,
    sweep_policy: AvatarOrphanSweepPolicy | None = None,
) -> tuple[AvatarReclaimOutcome, AvatarOrphanSweepOutcome]:
    """Reclaim due candidates, then sweep for orphans until one shared deadline.

    The deadline is one ``timer`` reading plus the reclaim time budget, taken once and
    handed to both services together with the same ``clock`` and ``timer``.

    Args:
        db: The task's worker session; each service commits per object.
        root: The private upload storage root.
        clock: Injectable wall clock for due checks and confirmation times (B13).
        timer: Monotonic seconds that measure the shared time budget.
        sweep_policy: Sweep run bounds; ``AvatarOrphanSweepPolicy`` when omitted.

    Returns:
        The reclaim outcome and the sweep outcome, in that order.
    """
    policy = AvatarReclaimPolicy()
    deadline = timer() + policy.time_budget.total_seconds()
    reclaimed = AvatarReclaimService(
        db, storage=UploadStorage(root), policy=policy, clock=clock, timer=timer
    ).reclaim(deadline=deadline)
    swept = AvatarOrphanSweepService(
        db, listing=UploadListing(root), policy=sweep_policy, clock=clock, timer=timer
    ).sweep(deadline)
    return reclaimed, swept


def _run(task: Task[Any, Any], kind: str, purge: _Purge) -> None:
    with worker_session(task.app) as db:
        outcome = purge(AccountRetentionService(db))
    _log.info(outcome_line(kind, outcome))


@shared_task(bind=True, name=PURGE_LOGIN_SESSIONS, ignore_result=True, max_retries=0)
def purge_login_sessions(self: Task[Any, Any]) -> None:
    """Purge login sessions ended more than 13 calendar months ago.

    Raises:
        RuntimeError: What still refers to the sessions cannot be asked; nothing is purged.
    """
    references = load_session_references(self.app)
    _run(self, "login_sessions", lambda service: service.purge_login_sessions(references))


@shared_task(bind=True, name=PURGE_REFRESH_TOKENS, ignore_result=True, max_retries=0)
def purge_refresh_tokens(self: Task[Any, Any]) -> None:
    """Purge the refresh tokens of ended login sessions."""
    _run(self, "refresh_tokens", AccountRetentionService.purge_refresh_tokens)


@shared_task(bind=True, name=PURGE_REGISTRATION_REQUESTS, ignore_result=True, max_retries=0)
def purge_registration_requests(self: Task[Any, Any]) -> None:
    """Purge registration requests expired past their retention."""
    _run(self, "registration_requests", AccountRetentionService.purge_registration_requests)


@shared_task(bind=True, name=PURGE_PASSWORD_RESET_REQUESTS, ignore_result=True, max_retries=0)
def purge_password_reset_requests(self: Task[Any, Any]) -> None:
    """Purge password-reset requests older than an hour."""
    _run(self, "password_reset_requests", AccountRetentionService.purge_password_reset_requests)


@shared_task(bind=True, name=PURGE_EMAIL_CHANGE_REQUESTS, ignore_result=True, max_retries=0)
def purge_email_change_requests(self: Task[Any, Any]) -> None:
    """Purge pending Email changes whose verification link has expired."""
    _run(self, "email_change_requests", AccountRetentionService.purge_email_change_requests)


@shared_task(bind=True, name=RECLAIM_AVATAR_FILES, ignore_result=True, max_retries=0)
def reclaim_avatar_files(self: Task[Any, Any]) -> None:
    """Reclaim due avatar candidates, then continue the orphan sweep in the same budget.

    Returns:
        None. The task writes one fixed-field count-only log line.

    Raises:
        RuntimeError: The worker was assembled without validated settings.
        Exception: An unexpected database or programming failure stops the task.
    """
    settings = settings_of(self.app)
    if settings is None:
        raise RuntimeError("reclaim_avatar_files needs configured worker settings")
    with worker_session(self.app) as db:
        outcome, sweep = reclaim_avatar_objects(db, settings.upload_storage_root)
    _log.info(avatar_reclaim_line(outcome, sweep))
