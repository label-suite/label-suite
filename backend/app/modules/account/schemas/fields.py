"""Field types shared by the account module's request schemas.

``DisplayName`` is the one rule for a person's name wherever it is entered (spec 01-04
Q3): registration and the profile both use it. ``CurrentPassword`` is the one shape of a
current password, shared by changing the password and starting a Google link.
"""

from typing import Annotated

from pydantic import Field, StringConstraints
from pydantic_core import PydanticCustomError

from app.core.passwords import MAX_PASSWORD_LENGTH, password_meets_policy

__all__ = ["CurrentPassword", "DisplayName", "NewPassword", "check_password_policy"]

DisplayName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
"""A display name: 1 to 100 characters once surrounding whitespace is removed; stored trimmed."""

CurrentPassword = Annotated[str, Field(min_length=1, max_length=MAX_PASSWORD_LENGTH)]
"""A current password as typed: 1 to 1024 characters, never trimmed."""

NewPassword = Annotated[str, Field(min_length=8, max_length=MAX_PASSWORD_LENGTH)]
"""A new password's length: 8 to 1024 characters, never trimmed; pair it with
``check_password_policy`` for the composition rule."""


def check_password_policy(value: str) -> str:
    """Return ``value``, or raise ``password_policy`` unless it has an upper, a lower and a digit.

    The custom error message never repeats the password.

    Raises:
        PydanticCustomError: ``password_policy`` when the composition rule fails.
    """
    if not password_meets_policy(value):
        raise PydanticCustomError(
            "password_policy",
            "Password needs an upper-case letter, a lower-case letter and a digit",
        )
    return value
