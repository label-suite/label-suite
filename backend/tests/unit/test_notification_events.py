"""Unit tests for the notification event registry (``app/core/notification_events.py``).

The registry is data only: six configurable events in the order of spec 07-04 rows 1 to 6
(api-contract §通知事件鍵). Their keys are stored in
``account_notification_preference.event_key``, a ``varchar(64)``, and double as the
frontend's language keys, so they are lower-case words joined by underscores.
"""

import re

from app.core.notification_events import (
    NOTIFICATION_EVENTS,
    NotificationEventKey,
    NotificationEventSpec,
    configurable_events,
)

EXPECTED_ORDER = (
    "annotation_completed",
    "review_completed",
    "trial_completed",
    "formal_annotation_completed",
    "annotation_list_assigned",
    "review_list_assigned",
)


def test_01_04_s50_six_configurable_events_in_a_fixed_order() -> None:
    """[01-04-S50] Six configurable events, in the order of the notification table."""
    assert tuple(str(key) for key in configurable_events()) == EXPECTED_ORDER
    assert [str(key) for key in NotificationEventKey] == list(EXPECTED_ORDER)


def test_every_registered_event_is_configurable_and_listed_once() -> None:
    keys = [spec.key for spec in NOTIFICATION_EVENTS]

    assert len(keys) == len(set(keys)) == 6
    assert all(isinstance(spec, NotificationEventSpec) for spec in NOTIFICATION_EVENTS)
    assert all(spec.configurable for spec in NOTIFICATION_EVENTS)
    assert set(keys) == set(NotificationEventKey)


def test_keys_fit_the_column_and_are_lower_case_words() -> None:
    for key in NotificationEventKey:
        assert len(key) <= 64
        assert re.fullmatch(r"[a-z]+(_[a-z]+)*", key), key


def test_the_registry_is_read_only() -> None:
    assert isinstance(NOTIFICATION_EVENTS, tuple)
    assert isinstance(configurable_events(), tuple)
