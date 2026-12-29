"""Which sign-in sessions other modules still refer to (annotation-history D9).

The daily purge must know it, and those modules import ``account``, so ``account`` cannot
import them. They are registered by name in ``app.worker`` (``SESSION_REFERENCE_SOURCES``) and
loaded here when the purge runs. Not knowing is never the same as "nothing refers to it":
without a registered source, or with one that cannot be loaded, the purge fails before its
first batch.
"""

import importlib
import uuid
from collections.abc import Sequence
from typing import Any, Protocol

from celery import Celery
from sqlalchemy.orm import Session

__all__ = ["CombinedSessionReferences", "SessionReferenceChecker", "load_session_references"]


class SessionReferenceChecker(Protocol):
    """Tells which sign-in sessions something still refers to.

    A registered source is made without arguments. It only reads, on the purge's own session,
    and lets every error through: a purge that cannot ask must not delete.
    """

    def referenced(self, db: Session, session_ids: Sequence[uuid.UUID]) -> set[uuid.UUID]:
        """Return the IDs among ``session_ids`` that must keep their row."""
        ...


class CombinedSessionReferences:
    """Several sources as one: a session is referred to when any of them says so.

    Args:
        sources: At least one source.

    Raises:
        ValueError: No source; that would read as "nothing is referred to".
    """

    def __init__(self, sources: Sequence[SessionReferenceChecker]) -> None:
        if not sources:
            raise ValueError("at least one session reference source is needed")
        self.sources = tuple(sources)

    def referenced(self, db: Session, session_ids: Sequence[uuid.UUID]) -> set[uuid.UUID]:
        """Return what any source refers to; an error of one of them is passed on unchanged."""
        found: set[uuid.UUID] = set()
        for source in self.sources:
            found |= source.referenced(db, session_ids)
        return found


def load_session_references(app: Celery) -> CombinedSessionReferences:
    """Return the sources registered on ``app`` as ``conf.session_reference_sources``.

    Each is named ``"package.module:ClassName"``.

    Args:
        app: The Celery app the purge runs on.

    Raises:
        RuntimeError: No source is registered, or one cannot be loaded or is no source. The
            message holds its registered name.
    """
    names: Sequence[str] = app.conf.get("session_reference_sources") or ()
    if not names:
        raise RuntimeError("no session reference source is registered; refusing to purge")
    return CombinedSessionReferences([_load(name) for name in names])


def _load(name: str) -> SessionReferenceChecker:
    module_name, _, class_name = name.partition(":")
    try:
        source: Any = getattr(importlib.import_module(module_name), class_name)()
    except (ImportError, AttributeError, TypeError) as error:
        raise RuntimeError(f"cannot load the session reference source {name!r}") from error
    if not callable(getattr(source, "referenced", None)):
        raise RuntimeError(f"{name!r} is not a session reference source")
    checked: SessionReferenceChecker = source
    return checked
