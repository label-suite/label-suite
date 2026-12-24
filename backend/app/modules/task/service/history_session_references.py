"""Which sign-in sessions the annotation history refers to (annotation-history D9).

``app.worker`` registers this class by name for the daily purge of the ``account`` module, on
the worker's sync session. It only asks whether a session is referred to and reads no event, so
nobody's work passes through here.
"""

import uuid
from collections.abc import Sequence

from sqlalchemy.orm import Session

from app.modules.task.repository.history import referenced_sessions

__all__ = ["HistorySessionReferences"]


class HistorySessionReferences:
    """The annotation history as a source of session references."""

    def referenced(self, db: Session, session_ids: Sequence[uuid.UUID]) -> set[uuid.UUID]:
        """Return the sessions among ``session_ids`` that some event was made in.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged, so
                that nothing is purged.
        """
        return referenced_sessions(db, session_ids)
