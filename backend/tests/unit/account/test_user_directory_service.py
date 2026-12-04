"""Unit tests for the two flags user management derives for each account (design D3).

``passwordSetupPending`` is "no local password and no Google link" (clarification Q2);
``setupMailUnsent`` additionally needs the account to be active and the deployment to
have no mail service (Q5). The decision table covers every combination of the four
inputs, plus the nine-field shape of ``ManagedUserData``.
"""

import uuid
from datetime import UTC, datetime
from itertools import product

import pytest

from app.modules.account.models import User
from app.modules.account.service import managed_user_data, password_setup_pending

CREATED = datetime(2026, 11, 4, 1, 0, tzinfo=UTC)


def _user(*, password: bool, google: bool, active: bool, seeder: bool = False) -> User:
    return User(
        id=uuid.uuid4(),
        email="ann@example.com",
        name="Ann Lin",
        hashed_password="$argon2id$stand-in" if password else None,
        google_subject="google-sub-1" if google else None,
        role="user",
        is_active=active,
        is_seeder=seeder,
        created_at=CREATED,
        contact_info="",
        credential_version=0,
    )


CASES = list(product([True, False], repeat=4))
"""Every combination of (password, google, active, mail_configured)."""


@pytest.mark.parametrize(("password", "google", "active", "configured"), CASES)
def test_the_two_flags_follow_the_decision_table(
    password: bool, google: bool, active: bool, configured: bool
) -> None:
    user = _user(password=password, google=google, active=active)

    data = managed_user_data(user, mail_configured=configured)

    pending = not password and not google
    assert password_setup_pending(user) is pending
    assert data.password_setup_pending is pending
    assert data.setup_mail_unsent is (pending and active and not configured)


def test_a_google_only_account_is_not_waiting_for_a_setup_link() -> None:
    user = _user(password=False, google=True, active=True)

    data = managed_user_data(user, mail_configured=False)

    assert (data.password_setup_pending, data.setup_mail_unsent) == (False, False)


def test_the_data_holds_exactly_the_nine_fields_with_status_from_is_active() -> None:
    user = _user(password=False, google=False, active=False, seeder=True)

    dumped = managed_user_data(user, mail_configured=True).model_dump(mode="json")

    assert dumped == {
        "id": str(user.id),
        "name": "Ann Lin",
        "email": "ann@example.com",
        "role": "user",
        "status": "inactive",
        "createdAt": "2026-11-04T01:00:00.000Z",
        "isSeeder": True,
        "passwordSetupPending": True,
        "setupMailUnsent": False,
    }
