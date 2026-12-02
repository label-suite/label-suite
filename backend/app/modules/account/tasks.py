"""The account module's five daily purges (spec ``account-retention``; design D13).

Each task is registered in ``app.worker``'s ``DAILY_JOBS``, takes no argument, keeps no
result and never retries: a run that fails or runs out of time leaves its committed
batches in place, and the next day's run carries on. Each opens one sync session with
``worker_session(self.app)``, hands it to ``AccountRetentionService`` with the default
policy and reference checker, and writes one ``INFO`` line of counts only
(``accountRetention=<kind> removed=… scrubbed=… batches=… complete=…``); the
``dailyJob=`` lines around it come from the scheduler's own log.
"""

import logging
from collections.abc import Callable
from typing import Any

from celery import Task, shared_task

from app.core.celery_app import worker_session
from app.modules.account.service.retention import AccountRetentionService, RetentionOutcome

__all__ = [
    "PURGE_EMAIL_CHANGE_REQUESTS",
    "PURGE_LOGIN_SESSIONS",
    "PURGE_PASSWORD_RESET_REQUESTS",
    "PURGE_REFRESH_TOKENS",
    "PURGE_REGISTRATION_REQUESTS",
    "outcome_line",
    "purge_email_change_requests",
    "purge_login_sessions",
    "purge_password_reset_requests",
    "purge_refresh_tokens",
    "purge_registration_requests",
]

_PREFIX = f"{__name__}."
PURGE_LOGIN_SESSIONS = _PREFIX + "purge_login_sessions"
PURGE_REFRESH_TOKENS = _PREFIX + "purge_refresh_tokens"
PURGE_REGISTRATION_REQUESTS = _PREFIX + "purge_registration_requests"
PURGE_PASSWORD_RESET_REQUESTS = _PREFIX + "purge_password_reset_requests"
PURGE_EMAIL_CHANGE_REQUESTS = _PREFIX + "purge_email_change_requests"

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


def _run(task: Task[Any, Any], kind: str, purge: _Purge) -> None:
    with worker_session(task.app) as db:
        outcome = purge(AccountRetentionService(db))
    _log.info(outcome_line(kind, outcome))


@shared_task(bind=True, name=PURGE_LOGIN_SESSIONS, ignore_result=True, max_retries=0)
def purge_login_sessions(self: Task[Any, Any]) -> None:
    """Purge login sessions ended more than 13 calendar months ago."""
    _run(self, "login_sessions", AccountRetentionService.purge_login_sessions)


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
