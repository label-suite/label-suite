"""Unit tests for the Google link audit entries (``service/google_audit.py``).

The first link and a change of the linked Google account each write one ``event``
whose two Email fields sit in ``details`` and are personal data (design D3). Nothing
here touches a database: the entry is checked against the shipped registry by building
the record in a plain ``Session`` that is never flushed.
"""

import uuid
from datetime import UTC, datetime

import pytest
from sqlalchemy.orm import Session

from app.core.audit import AuditActor, AuditRecorder
from app.core.audit_registry import AUDIT_REGISTRY, is_forbidden_field_name
from app.modules.account.service.google_audit import (
    GOOGLE_CHANGED_ACTION,
    GOOGLE_LINKED_ACTION,
    google_link_entry,
)

USER_ID = uuid.uuid4()
NOW = datetime(2026, 12, 7, 6, 32, 41, tzinfo=UTC)


def test_the_two_action_names() -> None:
    assert (GOOGLE_LINKED_ACTION, GOOGLE_CHANGED_ACTION) == (
        "user.google_linked",
        "user.google_changed",
    )


@pytest.mark.parametrize("action", [GOOGLE_LINKED_ACTION, GOOGLE_CHANGED_ACTION])
def test_an_entry_targets_the_account_and_names_its_own_actor(action: str) -> None:
    entry = google_link_entry(action, USER_ID, "user", "old.name@gmail.com", "new.name@gmail.com")

    assert (entry.action, entry.target_type, entry.target_id) == (action, "user", str(USER_ID))
    assert entry.actor == AuditActor.user(USER_ID, "user")
    assert entry.task_id is None
    assert (dict(entry.before), dict(entry.after)) == ({}, {})
    assert dict(entry.details) == {
        "previous_google_email": "old.name@gmail.com",
        "new_google_email": "new.name@gmail.com",
    }


@pytest.mark.parametrize("action", [GOOGLE_LINKED_ACTION, GOOGLE_CHANGED_ACTION])
def test_a_recorded_entry_keeps_both_emails_as_personal_data(action: str) -> None:
    entry = google_link_entry(action, USER_ID, "super_admin", "old@gmail.com", "new@gmail.com")
    with Session() as session:
        event = AuditRecorder(clock=lambda: NOW).record(session, entry)

    assert event is not None
    assert (event.actor_user_id, event.actor_role, event.occurred_at) == (
        USER_ID,
        "super_admin",
        NOW,
    )
    assert event.payload_summary["details"] == {
        "previous_google_email": None,
        "new_google_email": None,
    }
    assert sorted(event.payload_summary["pii"]["details"]) == [
        "new_google_email",
        "previous_google_email",
    ]
    assert event.pii_values is not None
    assert event.pii_values["details"] == {
        "previous_google_email": "old@gmail.com",
        "new_google_email": "new@gmail.com",
    }


def test_a_first_link_has_no_previous_email() -> None:
    entry = google_link_entry(GOOGLE_LINKED_ACTION, USER_ID, "user", None, "new@gmail.com")
    with Session() as session:
        event = AuditRecorder(clock=lambda: NOW).record(session, entry)

    assert event is not None
    assert event.payload_summary["details"]["previous_google_email"] is None
    assert event.pii_values is not None
    assert event.pii_values["details"] == {"new_google_email": "new@gmail.com"}


def test_a_long_recorded_email_fits_the_registered_limit() -> None:
    entry = google_link_entry(GOOGLE_CHANGED_ACTION, USER_ID, "user", "a" * 1024, "b" * 1024)
    with Session() as session:
        assert AuditRecorder().record(session, entry) is not None


@pytest.mark.parametrize("action", [GOOGLE_LINKED_ACTION, GOOGLE_CHANGED_ACTION])
def test_no_field_name_holds_a_forbidden_fragment(action: str) -> None:
    spec = AUDIT_REGISTRY.get(action)

    assert spec is not None
    assert not any(is_forbidden_field_name(field.name) for field in spec.fields)
