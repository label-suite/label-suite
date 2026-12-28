"""The rules of an export: fixed values, state, limits and the checks of what is stored.

Everything here is pure (export-files design D14). Messages of a refusal name a field and never
quote a value: a snapshot or a file name may hold what must not reach a log.

The CHECKs of ``task_export`` are built from these lists, and their texts must stay equal to the
migration's literals (``tests/unit/test_check_constraints_match_migrations.py``), so another value
needs a new migration. Nothing here says what a format holds: the files are never read (Hard
Rule 5).
"""

import hashlib
import json
import re
import uuid
from collections.abc import Callable, Iterable, Mapping
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any, Literal

from app.core.clock import months_before

__all__ = [
    "EXPORT_FORMATS",
    "EXPORT_SCOPES",
    "EXPORT_STATUSES",
    "EXPORT_TYPES",
    "MAX_SNAPSHOT_BYTES",
    "OVERDUE",
    "STORE_FAILED",
    "TOO_LARGE",
    "ExportContent",
    "ExportFormat",
    "ExportRequest",
    "ExportResult",
    "ExportScope",
    "ExportState",
    "ExportStatus",
    "ExportTicket",
    "ExportType",
    "PendingExport",
    "check_exported_at",
    "check_failure_code",
    "check_file_name",
    "check_request",
    "expiry_of",
    "export_state",
    "is_overdue",
    "overdue_limit",
    "request_digest",
    "retention_limit",
]

ExportStatus = Literal["processing", "ready", "failed"]
"""The stored status. Expired, revoked and "the source is gone" are none: they are worked out."""

EXPORT_STATUSES: tuple[ExportStatus, ...] = ("processing", "ready", "failed")
"""Allowed values of ``task_export.status``; a new export is ``processing``."""

ExportFormat = Literal["json", "json-min"]
"""How the file is laid out."""

EXPORT_FORMATS: tuple[ExportFormat, ...] = ("json", "json-min")
"""Allowed values of ``task_export.export_format``."""

ExportType = Literal["all", "filtered"]
"""Whether the filters of the screen were applied."""

EXPORT_TYPES: tuple[ExportType, ...] = ("all", "filtered")
"""Allowed values of ``task_export.export_type``."""

ExportScope = Literal["task", "annotators"]
"""Whether the whole task was exported or some of its annotators."""

EXPORT_SCOPES: tuple[ExportScope, ...] = ("task", "annotators")
"""Allowed values of ``task_export.scope_type``."""

ExportState = Literal["revoked", "source_deleted", "expired", "processing", "failed", "ready"]
"""What a record means right now, in the order the reasons are looked at."""

TOO_LARGE = "too_large"
"""Failure code of a file over the size limit."""

STORE_FAILED = "store_failed"
"""Failure code of a file the platform could not store."""

OVERDUE = "overdue"
"""Failure code of an export that was still processing after ``_PROCESSING_TIME``."""

MAX_SNAPSHOT_BYTES = 256 * 1024
"""Limit of the conditions as compact JSON in UTF-8."""

_PROCESSING_TIME = timedelta(hours=1)
_DOWNLOAD_TIME = timedelta(hours=30 * 24)
_FILE_NAME = re.compile(r"[A-Za-z0-9_-][A-Za-z0-9._-]{0,119}\.json")
"""At most 125 characters. A leading dot would leave a name such as ``.json`` no extension."""

_FAILURE_CODE = re.compile(r"[a-z][a-z0-9_]{0,63}")


@dataclass(frozen=True)
class ExportRequest:
    """What an export is asked to hold; it never changes once the export has begun.

    Attributes:
        idempotency_key: One per export the user asks for; sending it again gives the same one.
        is_background: Whether a background job makes the file. The first request decides.
        export_format: One of ``EXPORT_FORMATS``.
        export_format_version: Version of the file layout, from 1.
        conditions_version: Version of the rules the conditions were checked with, from 1.
        conditions_snapshot: The conditions; neither a name nor an Email nor protected content.
        export_type: One of ``EXPORT_TYPES``.
        scope_type: One of ``EXPORT_SCOPES``.
        run_ids: The runs of the task it covers, in the order of the file.
    """

    idempotency_key: uuid.UUID
    is_background: bool
    export_format: str
    export_format_version: int
    conditions_version: int
    conditions_snapshot: Mapping[str, Any] = field(repr=False)
    export_type: str
    scope_type: str
    run_ids: tuple[uuid.UUID, ...]


@dataclass(frozen=True)
class ExportTicket:
    """The export a request leads to: a new one, or the one its retry key already made."""

    export_id: uuid.UUID
    created: bool
    state: ExportState


@dataclass(frozen=True)
class ExportContent:
    """The file of an export, as its producer hands it over.

    Attributes:
        file_name: The name every download gives it; it must not hold a person's name.
        exported_at: When the results were read.
        chunks: The bytes, read once; an exception of the producer reaches the caller as it is.
        row_count: Tells the number of rows; asked only once ``chunks`` is used up.
    """

    file_name: str = field(repr=False)
    exported_at: datetime
    chunks: Iterable[bytes]
    row_count: Callable[[], int]


@dataclass(frozen=True)
class ExportResult:
    """How storing ended.

    Attributes:
        export_id: The export.
        state: ``ready`` or ``failed``.
        failure_code: Why it failed, otherwise ``None``.
        is_revoked: Whether it counted as revoked at that moment; then nobody is notified.
    """

    export_id: uuid.UUID
    state: Literal["ready", "failed"]
    failure_code: str | None
    is_revoked: bool


@dataclass(frozen=True)
class PendingExport:
    """An export that waits for its file: the request, and whose it is."""

    export_id: uuid.UUID
    task_id: uuid.UUID
    requested_by_user_id: uuid.UUID
    requested_at: datetime
    request: ExportRequest


def export_state(
    *,
    status: str,
    requested_at: datetime,
    expires_at: datetime | None,
    source_deleted_at: datetime | None,
    is_revoked: bool,
    now: datetime,
) -> ExportState:
    """Return what a record means at ``now``; the first reason that applies decides.

    Args:
        status: The stored status.
        requested_at: When it was asked for.
        expires_at: When its downloads end; ``None`` until it is ready.
        source_deleted_at: When a deleted source ended them, or ``None``.
        is_revoked: What ``export_is_revoked()`` answered for the record; not asked here.
        now: The moment it is judged at.
    """
    if is_revoked:
        return "revoked"
    if source_deleted_at is not None:
        return "source_deleted"
    if expires_at is not None and expires_at <= now:
        return "expired"
    if status == "processing":
        return "failed" if is_overdue(requested_at, now) else "processing"
    return "ready" if status == "ready" else "failed"


def overdue_limit(now: datetime) -> datetime:
    """Return the latest request time at which an export still processing has failed."""
    return now - _PROCESSING_TIME


def is_overdue(requested_at: datetime, now: datetime) -> bool:
    """Whether the hour an export may take is over; exactly an hour is."""
    return requested_at <= overdue_limit(now)


def expiry_of(exported_at: datetime) -> datetime:
    """Return when the downloads end; at that very moment they have."""
    return exported_at + _DOWNLOAD_TIME


def retention_limit(now: datetime) -> datetime:
    """Return the latest start of a record that is kept no longer, a calendar year ago.

    On 29 February that is the end of 28 February of last year, all day long. Going back a year
    from there would land on the 28th at the same time of day, which is earlier than the limit
    was the evening before, and records already gone would come back.

    Args:
        now: The present moment in UTC.
    """
    if (now.month, now.day) != (2, 29):
        return months_before(now, 12)
    return months_before(now, 12).replace(hour=23, minute=59, second=59, microsecond=999_999)


def _fixed_json(value: object) -> bytes:
    """Return ``value`` as compact JSON whose keys are sorted.

    Raises:
        ValueError: It is no JSON, or holds text that is no Unicode.
    """
    try:
        text = json.dumps(
            value, ensure_ascii=False, allow_nan=False, sort_keys=True, separators=(",", ":")
        )
        return text.encode()
    except (TypeError, ValueError, RecursionError):
        raise ValueError("not a JSON value") from None


def request_digest(request: ExportRequest) -> str:
    """Return the hex SHA-256 that tells whether a retry key is sent with the same content.

    Everything but the key itself and ``is_background`` counts; the order of the keys of the
    conditions does not. It says nothing about the file.

    Raises:
        ValueError: The conditions are no JSON.
    """
    content = {
        "export_format": request.export_format,
        "export_format_version": request.export_format_version,
        "conditions_version": request.conditions_version,
        "conditions_snapshot": dict(request.conditions_snapshot),
        "export_type": request.export_type,
        "scope_type": request.scope_type,
        "run_ids": [str(run_id) for run_id in request.run_ids],
    }
    return hashlib.sha256(_fixed_json(content)).hexdigest()


def _snapshot_fits(snapshot: Mapping[str, Any]) -> bool:
    try:
        return len(_fixed_json(dict(snapshot))) <= MAX_SNAPSHOT_BYTES
    except ValueError:
        return False


def check_request(request: ExportRequest) -> None:
    """Check everything of a request that needs no database.

    Raises:
        ValueError: A field is against the rules: a mistake of the calling code.
    """
    rules = (
        ("export_format", request.export_format in EXPORT_FORMATS),
        ("export_format_version", request.export_format_version >= 1),
        ("conditions_version", request.conditions_version >= 1),
        ("export_type", request.export_type in EXPORT_TYPES),
        ("scope_type", request.scope_type in EXPORT_SCOPES),
        ("run_ids", 0 < len(request.run_ids) == len(set(request.run_ids))),
        ("conditions_snapshot", _snapshot_fits(request.conditions_snapshot)),
    )
    for name, holds in rules:
        if not holds:
            raise ValueError(f"invalid export request: {name}")


def check_file_name(file_name: str) -> None:
    """Check the name of the file; whether it names a person cannot be told here.

    Raises:
        ValueError: It is not letters, digits, ``.``, ``_`` and ``-`` ending in ``.json``, is
            over 125 characters, or begins with a dot.
    """
    if _FILE_NAME.fullmatch(file_name) is None:
        raise ValueError("invalid export content: file_name")


def check_exported_at(exported_at: datetime, *, requested_at: datetime, now: datetime) -> None:
    """Check that the results were read after the request and not in the future.

    Raises:
        ValueError: They were not, or the time has no zone.
    """
    if exported_at.tzinfo is None or not requested_at <= exported_at <= now:
        raise ValueError("invalid export content: exported_at")


def check_failure_code(code: str) -> None:
    """Check a failure code, an identifier and never a sentence.

    Raises:
        ValueError: It is not ``^[a-z][a-z0-9_]{0,63}$``.
    """
    if _FAILURE_CODE.fullmatch(code) is None:
        raise ValueError("invalid failure code")
