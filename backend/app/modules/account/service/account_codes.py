"""The six characters that tell two accounts apart where a name does not (spec 06-01 §帳號列表).

A deleted account keeps the random code its deletion drew. An account in use has one worked out
from its identifier, which is not stored: it is the same every time, and another one than the
account gets on deletion, so a code that was seen before does not tell who was deleted.
"""

import hashlib
import secrets
import uuid

__all__ = ["code_of", "random_code"]

_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"
"""31 characters, without the ones that are read as another."""
_LENGTH = 6


def random_code() -> str:
    """Return a random code."""
    return "".join(secrets.choice(_ALPHABET) for _ in range(_LENGTH))


def code_of(user_id: uuid.UUID) -> str:
    """Return the code of an account in use.

    Two accounts share one about once in 900 million pairs, and that is taken into account
    nowhere: it is only shown next to a name that two people have.
    """
    number = int.from_bytes(hashlib.sha256(user_id.bytes).digest())
    places = [number // len(_ALPHABET) ** place % len(_ALPHABET) for place in range(_LENGTH)]
    return "".join(_ALPHABET[place] for place in places)
