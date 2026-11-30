"""The one way an Email is normalised before it is stored or compared (spec 01-05 Q14).

Surrounding whitespace is removed, then the text is NFKC-normalised, case-folded and
NFKC-normalised again (case folding can produce text that is no longer in NFKC, and the
second pass keeps the result stable when normalised again). The format is not checked
here. The 254-character limit is counted on the normalised value, so two spellings of
one address always get the same answer. Storing the normalised value means comparisons
never depend on a database's ``lower()``, so SQLite and PostgreSQL agree.

``email_has_valid_shape`` is the one shape rule for an Email: some text, one ``@`` and
more text, with no whitespace. The Seeder command and the registration request share it
(self-register design D9), and the frontend check uses the same pattern.
"""

import re
import unicodedata

__all__ = [
    "MAX_EMAIL_LENGTH",
    "EmailTooLongError",
    "email_has_valid_shape",
    "fold_email",
    "normalize_email",
]

_EMAIL_SHAPE = re.compile(r"[^@\s]+@[^@\s]+")

MAX_EMAIL_LENGTH = 254
"""The longest normalised Email accepted, in characters."""


class EmailTooLongError(ValueError):
    """The normalised Email is longer than ``MAX_EMAIL_LENGTH``; the message omits it."""


def fold_email(raw: str) -> str:
    """Return the stripped, NFKC-normalised, case-folded form of ``raw``, of any length.

    The same folding ``normalize_email`` applies, without the length check, for keys that
    must exist even for an Email no account can have (the sign-in lockout's count key).
    """
    return unicodedata.normalize("NFKC", unicodedata.normalize("NFKC", raw.strip()).casefold())


def normalize_email(raw: str) -> str:
    """Return the normalised form of ``raw``.

    Args:
        raw: The Email as typed.

    Returns:
        The stripped, NFKC-normalised, case-folded value (``fold_email``).

    Raises:
        EmailTooLongError: When the normalised value exceeds 254 characters.
    """
    folded = fold_email(raw)
    if len(folded) > MAX_EMAIL_LENGTH:
        raise EmailTooLongError(f"the normalised Email exceeds {MAX_EMAIL_LENGTH} characters")
    return folded


def email_has_valid_shape(value: str) -> bool:
    r"""Return whether the whole of ``value`` matches ``[^@\s]+@[^@\s]+``.

    Callers pass the normalised Email; the rule does not strip or normalise.
    """
    return _EMAIL_SHAPE.fullmatch(value) is not None
