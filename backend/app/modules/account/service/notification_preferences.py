"""The caller's notification preferences (spec ``notification-preferences``, system-design D7).

The configurable events come from ``core.notification_events``. A missing row means
both channels are on; reading never writes a row. Saving replaces the account's whole
set in one transaction, so after the first save every configurable event has a row.
Neither reading nor saving looks at whether a mail service is configured (01-04 S90).
"""

import uuid
from collections.abc import Mapping, Sequence
from typing import Annotated

from fastapi import Depends
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.core.notification_events import NotificationEventKey, configurable_events
from app.modules.account.models import AccountNotificationPreference
from app.modules.account.repository import NotificationPreferenceRepository
from app.modules.account.schemas import NotificationPreferenceItem, NotificationPreferencesData

__all__ = ["NotificationPreferenceService", "get_notification_preference_service"]

_SAVE_ATTEMPTS = 2
"""A save that collides with a concurrent one on PostgreSQL is redone once (D7)."""


class NotificationPreferenceService:
    """Reads and replaces one account's notification switches; owns the commit.

    Args:
        db: The request's session.
        events: The configurable events in page order; the registry's when omitted.
        preferences: Reads and replaces the rows; over ``db`` when omitted.
    """

    def __init__(
        self,
        db: AsyncSession,
        *,
        events: Sequence[NotificationEventKey] | None = None,
        preferences: NotificationPreferenceRepository | None = None,
    ) -> None:
        self._db = db
        self._events = tuple(events) if events is not None else configurable_events()
        self._preferences = preferences or NotificationPreferenceRepository(db)

    async def get(self, user_id: uuid.UUID) -> NotificationPreferencesData:
        """Return one row per configurable event; a missing row reads as both on."""
        stored = {
            row.event_key: (row.in_app_enabled, row.email_enabled)
            for row in await self._preferences.list_for_user(user_id)
        }
        return self._data(stored)

    async def replace(
        self, user_id: uuid.UUID, items: Sequence[NotificationPreferenceItem]
    ) -> NotificationPreferencesData:
        """Store ``items`` as the account's whole set and return it in page order.

        Args:
            user_id: The caller's account.
            items: Already validated: every configurable event exactly once.

        Side effects:
            Deletes the account's rows and inserts one per item; commits. On a primary
            key collision with a concurrent save, rolls back and redoes it once.

        Raises:
            sqlalchemy.exc.IntegrityError: The redo collided as well.
        """
        wanted = {str(item.event_key): (item.in_app_enabled, item.email_enabled) for item in items}
        for attempt in range(1, _SAVE_ATTEMPTS + 1):
            rows = [
                AccountNotificationPreference(
                    user_id=user_id,
                    event_key=key,
                    in_app_enabled=in_app,
                    email_enabled=email,
                )
                for key, (in_app, email) in wanted.items()
            ]
            try:
                await self._preferences.replace_for_user(user_id, rows)
                await self._db.commit()
            except IntegrityError:
                await self._db.rollback()
                if attempt == _SAVE_ATTEMPTS:
                    raise
            else:
                break
        return self._data(wanted)

    def _data(self, stored: Mapping[str, tuple[bool, bool]]) -> NotificationPreferencesData:
        events = [
            NotificationPreferenceItem.model_validate(
                {
                    "eventKey": key,
                    "inAppEnabled": stored.get(key, (True, True))[0],
                    "emailEnabled": stored.get(key, (True, True))[1],
                }
            )
            for key in self._events
        ]
        return NotificationPreferencesData(events=events)


def get_notification_preference_service(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> NotificationPreferenceService:
    """FastAPI dependency: a ``NotificationPreferenceService`` over the request's session."""
    return NotificationPreferenceService(db)
