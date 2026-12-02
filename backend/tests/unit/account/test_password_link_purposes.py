"""Unit tests for the password-link purpose values (reset-password design D2).

The purposes are defined once in ``app.modules.account.schemas``; the ORM CHECK on
``account_password_token.purpose`` is built from that tuple, so the two cannot drift.
The migration writes the same values as literals; the integration tests in
``tests/integration/account/test_password_tables_schema.py`` prove the database accepts
exactly these two.
"""

from typing import get_args

from sqlalchemy import CheckConstraint

from app.modules.account.models import AccountPasswordToken
from app.modules.account.schemas import PASSWORD_LINK_PURPOSES, PasswordLinkPurpose


def test_the_purposes_are_reset_and_invite() -> None:
    assert PASSWORD_LINK_PURPOSES == ("reset", "invite")


def test_the_tuple_is_taken_from_the_literal_type() -> None:
    assert PASSWORD_LINK_PURPOSES == get_args(PasswordLinkPurpose)


def test_the_model_check_lists_exactly_the_shared_purposes() -> None:
    checks = [
        constraint
        for constraint in AccountPasswordToken.__table__.constraints
        if isinstance(constraint, CheckConstraint)
        and constraint.name == "ck_account_password_token_purpose_allowed"
    ]

    assert len(checks) == 1
    assert str(checks[0].sqltext) == "purpose IN ('reset', 'invite')"
