"""What the leak scan looks for, and where (dataset-import design D8; spec
dataset-protected-content).

``secrets_of`` collects every string that must stay inside: the canaries of the files and what
the database keeps from everyone, such as the stored object keys and the salts. ``found_in``
names what a text holds of them. ``forbidden_statement`` tells a query that selects more of a
dataset than a request may.
"""

import json
import re
from collections.abc import Iterator, Mapping, Sequence
from contextlib import contextmanager
from dataclasses import replace
from typing import Any

import httpx
from celery.signals import before_task_publish, task_prerun
from sqlalchemy import Engine, event, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditEvent
from app.modules.dataset.models import DatasetImportBatch, DatasetVersion
from tests.factories.datasets import CANARIES, SourceFile, canary_file

__all__ = [
    "FILE_NAME",
    "audit_text",
    "forbidden_statement",
    "found_in",
    "marked_file",
    "said",
    "secrets_of",
    "sent_statements",
    "worker_messages",
]

FILE_NAME = "CANARY-SOURCE-NAME.json"
"""The name of every marked source file."""

_HINTS = re.compile(
    r"missing.?answer|incomplete.?records|declared.?split|hidden.?answer|protected.?payload"
    r"|source.?ref|source.?name|dataset\.files|digest.?salt",
    re.IGNORECASE,
)
"""Words that tell a protected column, a test record or a stored file."""

_BATCH = r"dataset_import_batch\.(?:source_ref|source_name|source_byte_size|source_digest_salt"
_FORBIDDEN = re.compile(
    r"dataset_item_private|missing_answer_rows|dataset_version\.digest_salt|"
    + _BATCH
    + r"|classification_manifest|content_digests|review_\w+)"
)


def marked_file(rows: int = 5, missing: Sequence[int] = ()) -> SourceFile:
    """Return a file with every kind of protected data; ``missing`` rows have no answer."""
    file = canary_file(rows)
    records = json.loads(file.content)
    for row in missing:
        records[row - 1][CANARIES["answer_column"]] = ""
    return replace(file, content=json.dumps(records).encode(), name=FILE_NAME)


async def secrets_of(db: AsyncSession) -> dict[str, str]:
    """Return every string no one may read, by what it is.

    A project leader may read the two digests, so those are not in it.
    """
    await db.commit()
    found = {**CANARIES, "file name": FILE_NAME}
    for index, batch in enumerate(await db.scalars(select(DatasetImportBatch))):
        found[f"stored source {index}"] = batch.source_ref
        found[f"stored source key {index}"] = batch.source_ref.rsplit("/", 1)[-1]
        found[f"source salt {index}"] = batch.source_digest_salt
        for kind, digest in dict(batch.content_digests).items():
            found[f"{kind} digest {index}"] = str(digest)
        evidence = batch.review_evidence
        if evidence is not None:
            found[f"stored document {index}"] = str(evidence["object_key"])
    for index, version in enumerate(await db.scalars(select(DatasetVersion))):
        found[f"version salt {index}"] = version.digest_salt
    await db.commit()
    return found


def found_in(text: str, secrets: Mapping[str, str], *, hints: bool = True) -> list[str]:
    """Return the names of the secrets in ``text``, and the words that hint at one."""
    folded = text.casefold()
    found = [name for name, secret in secrets.items() if secret.casefold() in folded]
    return found + (sorted(set(_HINTS.findall(text))) if hints else [])


def said(response: httpx.Response) -> str:
    """Return everything a response says: its status line, headers and body."""
    return f"{response.status_code} {response.headers.multi_items()} {response.text}"


async def audit_text(db: AsyncSession) -> str:
    """Return every column of every audit record as text."""
    await db.commit()
    rows = await db.execute(select(AuditEvent.__table__))
    return "\n".join(str(tuple(row)) for row in rows)


@contextmanager
def sent_statements(engine: Engine) -> Iterator[list[str]]:
    """Collect every statement the engine sends inside the block."""
    seen: list[str] = []

    def record(_conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        seen.append(" ".join(statement.split()))

    event.listen(engine, "before_cursor_execute", record)
    try:
        yield seen
    finally:
        event.remove(engine, "before_cursor_execute", record)


def forbidden_statement(statement: str) -> bool:
    """Whether a request's statement reads protected content, or how many answers are missing."""
    if _FORBIDDEN.search(statement):
        return True
    return "missing_answer_count" in re.sub(r"missing_answer_count > ", "", statement)


@contextmanager
def worker_messages() -> Iterator[list[str]]:
    """Collect every message handed to the queue and every background task that starts."""
    seen: list[str] = []

    def published(sender: object = None, body: object = None, **_: Any) -> None:
        seen.append(f"{sender} {body!r}")

    def started(sender: Any = None, args: object = None, kwargs: object = None, **_: Any) -> None:
        seen.append(f"{getattr(sender, 'name', sender)} {args!r} {kwargs!r}")

    before_task_publish.connect(published, weak=False)
    task_prerun.connect(started, weak=False)
    try:
        yield seen
    finally:
        before_task_publish.disconnect(published)
        task_prerun.disconnect(started)
