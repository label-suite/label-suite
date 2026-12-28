"""What the committed ``openapi.json`` must not offer (login-state-security 2.6, 3.5).

Spec ``login-lockout`` "沒有查看或解除擋住的端點" and spec ``account-retention``
"沒有觸發或查看清除的端點" and "沒有觸發或查看頭像回收的端點": read the committed
document (the contract the frontend is generated from) and check that only
``createSession``, the current-password checks of the profile and the two Email-change
writes declare a ``429``, and that no operation,
parameter or schema touches attempt counts, the lock, the daily purges, or the avatar
reclaim, orphan sweep, scan position and its candidates.
"""

import json
import re
from pathlib import Path
from typing import Any

import pytest

DOCUMENT = Path(__file__).resolve().parents[3] / "openapi.json"
LOCKOUT_WORDS = ("lockout", "locked", "unlock", "attempt", "failurecount")
PURGE_WORDS = ("purge", "retention", "cleanup", "dailyjob", "daily-job")
AVATAR_RECLAIM_WORDS = ("reclaim", "orphan", "sweep", "candidate", "scancursor")


@pytest.fixture(scope="module")
def document() -> dict[str, Any]:
    loaded: dict[str, Any] = json.loads(DOCUMENT.read_text(encoding="utf-8"))
    return loaded


def _operations(document: dict[str, Any]) -> list[tuple[str, str, dict[str, Any]]]:
    return [
        (path, method, operation)
        for path, item in document["paths"].items()
        for method, operation in item.items()
    ]


def _surface(path: str, operation: dict[str, Any]) -> str:
    """Path, operationId, parameters and request body: what a caller could send."""
    parts = [path, operation.get("operationId", ""), json.dumps(operation.get("parameters", []))]
    parts.append(json.dumps(operation.get("requestBody", {})))
    return " ".join(parts).lower()


LIMITED_OPERATIONS = {
    "createSession",
    "updateCurrentPassword",
    "createGoogleLinkAuthorization",
    "createGoogleLinkChangeAuthorization",
    "createEmailChange",
    "createEmailChangeResend",
}
"""The sign-in lockout, the per-session current-password limit (spec 01-04 Q38) and the
hourly Email-change limit with the resend cooldown (spec 01-04 Q42, Q47)."""


def test_only_sign_in_and_the_counted_profile_writes_declare_a_429(
    document: dict[str, Any],
) -> None:
    declaring = {
        operation["operationId"]: operation
        for _, _, operation in _operations(document)
        if "429" in operation.get("responses", {})
    }

    assert set(declaring) == LIMITED_OPERATIONS
    for operation in declaring.values():
        assert operation["responses"]["429"]["content"]["application/json"]["schema"] == {
            "$ref": "#/components/schemas/ErrorResponse"
        }


@pytest.mark.parametrize(
    "words",
    [LOCKOUT_WORDS, PURGE_WORDS, AVATAR_RECLAIM_WORDS],
    ids=["lockout", "purge", "avatar-reclaim"],
)
def test_no_operation_lets_anyone_see_or_drive_it(
    document: dict[str, Any], words: tuple[str, ...]
) -> None:
    for path, method, operation in _operations(document):
        surface = _surface(path, operation)
        for word in words:
            assert word not in surface, (path, method, word)


_PART = re.compile(r"[A-Z]+(?![a-z])|[A-Z]?[a-z]+|\d+")
"""One word of a camelCase or snake_case name."""


def _says(name: str, word: str) -> bool:
    """Whether a word of ``name`` begins with ``word``, also when that runs over several words.

    ``lockedUntil``, ``isLocked`` and ``failureCount`` say theirs; ``blocked`` does not say locked.
    """
    parts = [part.lower() for part in _PART.findall(name)]
    return any("".join(parts[start:]).startswith(word) for start in range(len(parts)))


@pytest.mark.parametrize(
    ("name", "word"),
    [
        ("lockedUntil", "locked"),
        ("isLocked", "locked"),
        ("locked", "locked"),
        ("is_locked", "locked"),
        ("isIPLocked", "locked"),
        ("LoginLockoutData", "lockout"),
        ("unlockedAt", "unlock"),
        ("loginAttempts", "attempt"),
        ("signInFailureCount", "failurecount"),
        ("lastPurgedAt", "purge"),
        ("DailyJobRunData", "dailyjob"),
        ("avatarScanCursor", "scancursor"),
    ],
)
def test_a_name_that_says_it_is_found(name: str, word: str) -> None:
    assert _says(name, word)


@pytest.mark.parametrize("name", ["blocked", "isBlocked", "blockedReason", "blocker", "lock"])
def test_a_word_that_only_holds_the_letters_is_not(name: str) -> None:
    assert not any(_says(name, word) for word in LOCKOUT_WORDS)


@pytest.mark.parametrize(
    "words",
    [LOCKOUT_WORDS, PURGE_WORDS, AVATAR_RECLAIM_WORDS],
    ids=["lockout", "purge", "avatar-reclaim"],
)
def test_no_schema_carries_a_count_a_lock_or_a_purge(
    document: dict[str, Any], words: tuple[str, ...]
) -> None:
    for name, schema in document["components"]["schemas"].items():
        for field in (name, *schema.get("properties", {})):
            for word in words:
                assert not _says(field, word), (name, field, word)
