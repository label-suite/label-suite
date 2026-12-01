"""Field types shared by the account module's request schemas.

``DisplayName`` is the one rule for a person's name wherever it is entered (spec 01-04
Q3): registration and the profile both use it.
"""

from typing import Annotated

from pydantic import StringConstraints
from pydantic_core import PydanticCustomError

from app.core.passwords import password_meets_policy

__all__ = ["DisplayName", "check_password_policy"]

DisplayName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
"""A display name: 1 to 100 characters once surrounding whitespace is removed; stored trimmed."""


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
