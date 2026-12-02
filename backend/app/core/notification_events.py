"""The notification event registry: which events a person can switch on or off.

The list is spec 07-04's event table, rows 1 to 6, in the order the profile page shows
them (api-contract §通知事件鍵). It is data only, with no business logic, so both the
account module (whose preference table has one row per configurable event) and the
future sender of notifications can import it without depending on each other. A new
event is one reviewed entry here and never a change to the code that reads the list
(Hard Rule 5); an event every person always receives is registered with
``configurable=False`` and stays out of ``configurable_events()``.
"""

from dataclasses import dataclass
from enum import StrEnum

__all__ = [
    "NOTIFICATION_EVENTS",
    "NotificationEventKey",
    "NotificationEventSpec",
    "configurable_events",
]


class NotificationEventKey(StrEnum):
    """The event keys; stored in ``account_notification_preference.event_key``."""

    ANNOTATION_COMPLETED = "annotation_completed"
    REVIEW_COMPLETED = "review_completed"
    TRIAL_COMPLETED = "trial_completed"
    FORMAL_ANNOTATION_COMPLETED = "formal_annotation_completed"
    ANNOTATION_LIST_ASSIGNED = "annotation_list_assigned"
    REVIEW_LIST_ASSIGNED = "review_list_assigned"


@dataclass(frozen=True)
class NotificationEventSpec:
    """One registered event.

    Attributes:
        key: The event key.
        configurable: Whether a person may switch its channels; ``False`` means it is
            always delivered and has no row on the profile page.
    """

    key: NotificationEventKey
    configurable: bool


NOTIFICATION_EVENTS: tuple[NotificationEventSpec, ...] = (
    NotificationEventSpec(NotificationEventKey.ANNOTATION_COMPLETED, configurable=True),
    NotificationEventSpec(NotificationEventKey.REVIEW_COMPLETED, configurable=True),
    NotificationEventSpec(NotificationEventKey.TRIAL_COMPLETED, configurable=True),
    NotificationEventSpec(NotificationEventKey.FORMAL_ANNOTATION_COMPLETED, configurable=True),
    NotificationEventSpec(NotificationEventKey.ANNOTATION_LIST_ASSIGNED, configurable=True),
    NotificationEventSpec(NotificationEventKey.REVIEW_LIST_ASSIGNED, configurable=True),
)
"""Every registered event, in page order."""


def configurable_events() -> tuple[NotificationEventKey, ...]:
    """Return the keys a person may switch, in page order."""
    return tuple(spec.key for spec in NOTIFICATION_EVENTS if spec.configurable)
