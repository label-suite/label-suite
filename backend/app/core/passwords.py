"""Password hashing with argon2id (login-auth-guard system-design T6).

Hashing and verifying take tens of milliseconds of CPU, so both run in a worker thread
instead of blocking the event loop. ``verify_dummy`` does one full verification against a
stand-in hash, so a login for an account that does not exist costs as much as one that
does, and the response time does not reveal which.

``password_meets_policy`` and ``MAX_PASSWORD_LENGTH`` are the composition rule and the
upper limit for a password being set; the Seeder command and the registration request
share them (self-register design D9).
"""

import asyncio
import functools
import re
import secrets
from dataclasses import dataclass

from argon2 import PasswordHasher as Argon2Hasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

__all__ = [
    "MAX_PASSWORD_LENGTH",
    "HashingParameters",
    "PasswordHasher",
    "password_meets_policy",
    "set_hashing_parameters",
]

_MIN_PASSWORD_LENGTH = 8
MAX_PASSWORD_LENGTH = 1024
"""The longest password accepted; the same limit as ``LoginRequest.password``."""


def password_meets_policy(raw: str) -> bool:
    """Return whether ``raw`` meets the account password rule (spec 01-02 Q5).

    At least 8 characters with an upper-case letter, a lower-case letter and a digit.
    The upper limit ``MAX_PASSWORD_LENGTH`` is checked separately by the caller.
    """
    return (
        len(raw) >= _MIN_PASSWORD_LENGTH
        and re.search(r"[A-Z]", raw) is not None
        and re.search(r"[a-z]", raw) is not None
        and re.search(r"[0-9]", raw) is not None
    )


@dataclass(frozen=True)
class HashingParameters:
    """The three argon2id cost parameters.

    Attributes:
        time_cost: Number of passes, at least 1.
        memory_cost: Memory in KiB, at least ``8 * parallelism``.
        parallelism: Number of lanes, at least 1.
    """

    time_cost: int
    memory_cost: int
    parallelism: int


_override: HashingParameters | None = None


def set_hashing_parameters(parameters: HashingParameters | None) -> None:
    """Replace the argon2id cost parameters for this process, or clear the replacement.

    Production never calls this: the parameters are the library defaults (argon2id, RFC 9106
    low memory profile) and no environment variable or setting changes them. Only the test
    process does, to make hashing cheap. Hashes made under other parameters still verify,
    because verification reads the parameters from the stored hash.

    Args:
        parameters: The cost to use from now on, or ``None`` for the library defaults.

    Side effects:
        Drops the cached hasher and stand-in hash, so the next hash or dummy verification
        is built with the new parameters. Not safe to call while a hash is running in
        another thread of the same process.
    """
    global _override
    _override = parameters
    _argon2.cache_clear()
    _dummy_hash.cache_clear()


@functools.cache
def _argon2() -> Argon2Hasher:
    """Return the shared argon2id hasher: the library defaults unless overridden."""
    if _override is None:
        return Argon2Hasher()
    return Argon2Hasher(
        time_cost=_override.time_cost,
        memory_cost=_override.memory_cost,
        parallelism=_override.parallelism,
    )


@functools.cache
def _dummy_hash() -> str:
    """Return a hash of a random value nobody knows, made once per process."""
    return _argon2().hash(secrets.token_urlsafe(32))


def _verify(stored: str, attempt: str) -> bool:
    try:
        return _argon2().verify(stored, attempt)
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


class PasswordHasher:
    """Hash and verify passwords with argon2id, off the event loop.

    The argon2 parameters are the library defaults (argon2id, RFC 9106 low memory
    profile) unless the test process has called ``set_hashing_parameters``.
    """

    async def hash(self, raw: str) -> str:
        """Return the argon2id hash of ``raw``, with a fresh random salt.

        Side effects:
            Runs in a worker thread.
        """
        return await asyncio.to_thread(_argon2().hash, raw)

    async def verify(self, hashed: str, raw: str) -> bool:
        """Return whether ``raw`` matches ``hashed``.

        A malformed or non-argon2 ``hashed`` gives ``False``, never an exception.

        Side effects:
            Runs in a worker thread.
        """
        return await asyncio.to_thread(_verify, hashed, raw)

    async def verify_dummy(self, raw: str) -> None:
        """Spend one full verification of ``raw`` against a stand-in hash and discard it.

        Call it where an account was not found (or has no local password), so the
        failure takes as long as a wrong password would (system-design T6).

        Side effects:
            Runs in a worker thread; the first call in a process also creates the
            stand-in hash.
        """
        await asyncio.to_thread(_verify, await asyncio.to_thread(_dummy_hash), raw)
