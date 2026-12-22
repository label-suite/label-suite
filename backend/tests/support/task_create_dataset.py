"""Create requests that hold a dataset (spec task-creation; api-contract §createTask).

The files and their declarations come from ``tests/factories/datasets.py``; here they become
the multipart request a client sends. ``assert_nothing_left`` looks at everything one creation
may write: the task's five tables, the dataset's five, the audit log and the storage.
"""

import json
import uuid
from collections.abc import Sequence
from pathlib import Path
from typing import Any

import httpx
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditEvent
from app.core.db import Base
from app.modules.dataset.models import DatasetImportBatch, DatasetItem
from tests.factories.datasets import CANARIES, SourceFile, canary_file, source_file
from tests.integration.dataset_rows import DATASET_MODELS
from tests.support.browser import Browser
from tests.support.task_create import (
    FilePart,
    assert_nothing_written,
    payload,
    send_create,
)

__all__ = [
    "PLAIN_ROLES",
    "assert_nothing_left",
    "canary_request",
    "dataset_counts",
    "dataset_fields",
    "dataset_parts",
    "assert_no_canary",
    "plain_file",
    "problems_of",
    "send_dataset",
]

PLAIN_ROLES = {"text": "input"}
"""The roles that fit ``plain_file``."""


def plain_file(rows: int = 3, **changes: Any) -> SourceFile:
    """Return a file of ``rows`` records with one public column, ``text``."""
    records = [{"text": f"text {row}"} for row in range(1, rows + 1)]
    return source_file(records, **{"public": ["text"], **changes})


def dataset_fields(files: Sequence[SourceFile]) -> dict[str, Any]:
    """Return ``payload.dataset`` for ``files``."""
    declared: list[dict[str, Any]] = []
    documents = 0
    for file in files:
        index = None
        if file.evidence is not None:
            index, documents = documents, documents + 1
        declared.append(
            {
                "classification": {
                    kind: list(names) for kind, names in file.classification.kinds()
                },
                "review": {
                    "outcome": file.review.outcome,
                    "basis": file.review.basis,
                    "evidenceIndex": index,
                },
            }
        )
    return {"files": declared}


def dataset_parts(files: Sequence[SourceFile]) -> list[FilePart]:
    """Return the file parts of ``files``: the sources, then the supporting documents."""
    parts: list[FilePart] = [("datasetFiles", file.name, file.content) for file in files]
    return parts + [
        ("reviewEvidence", *file.evidence) for file in files if file.evidence is not None
    ]


async def send_dataset(
    browser: Browser,
    files: Sequence[SourceFile],
    *,
    key: str | None = None,
    headers: dict[str, str] | None = None,
    attachments: Sequence[FilePart] = (),
    **fields: Any,
) -> httpx.Response:
    """Send a creation with ``files``; ``fields`` replace top-level keys of the payload.

    The default roles fit ``plain_file`` and the default sample is 1.
    """
    body = payload(
        **{
            "fieldRoles": PLAIN_ROLES,
            "samplingValue": 1,
            "dataset": dataset_fields(files),
            **fields,
        }
    )
    return await send_create(
        browser, body, [*attachments, *dataset_parts(files)], key=key, headers=headers
    )


def canary_request(rows: int = 3) -> tuple[list[SourceFile], dict[str, Any]]:
    """Return a file whose protected parts, names and review all carry a canary, and its roles."""
    file = canary_file(rows)
    unused = [CANARIES[f"{kind}_column"] for kind in ("answer", "split", "other")]
    return [file], {"text": "input", **dict.fromkeys(unused, "unused")}


def problems_of(response: httpx.Response) -> list[tuple[str, str]]:
    """Assert a ``400 TASK_CREATE_INVALID`` and return its ``(field, code)`` items."""
    body = response.json()
    assert (response.status_code, body["code"]) == (400, "TASK_CREATE_INVALID"), response.text
    assert body["data"] is None
    assert all(item["location"] == "body" and item["message"] for item in body["errors"])
    return [(item["field"], item["code"]) for item in body["errors"]]


def assert_no_canary(response: httpx.Response) -> None:
    """Assert that neither the body nor a header of ``response`` holds a canary."""
    sent = response.text + json.dumps(response.json(), ensure_ascii=False) + str(response.headers)
    assert "CANARY" not in sent


async def dataset_counts(db: AsyncSession) -> dict[str, int]:
    """Return how many rows each dataset table and the audit log hold, by table name."""
    await db.rollback()
    counts: dict[str, int] = {}
    models: tuple[type[Base], ...] = (*DATASET_MODELS, AuditEvent)
    for model in models:
        counts[model.__tablename__] = (
            await db.scalar(select(func.count()).select_from(model))
        ) or 0
    return counts


async def assert_nothing_left(db: AsyncSession, root: Path) -> None:
    """Assert that no table a creation writes has a row and no file is stored."""
    assert set((await dataset_counts(db)).values()) == {0}
    await assert_nothing_written(db, root)


async def batches_of(db: AsyncSession, version_id: uuid.UUID) -> list[DatasetImportBatch]:
    """Return the batches of a version in source order."""
    rows = await db.scalars(
        select(DatasetImportBatch)
        .where(DatasetImportBatch.dataset_version_id == version_id)
        .order_by(DatasetImportBatch.source_ordinal)
    )
    return list(rows)


async def item_total(db: AsyncSession) -> int:
    """Return how many dataset items exist."""
    return await db.scalar(select(func.count()).select_from(DatasetItem)) or 0
