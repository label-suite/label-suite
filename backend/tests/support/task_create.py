"""Shared request content for the task-creation tests (spec task-creation; api-contract
§createTask).

``payload`` returns a valid ``TaskCreateFields`` JSON object for the shipped creation
options, the same shape the New Task page sends; keyword arguments replace top-level
fields. ``fragment`` holds one valid settings fragment per output type the tests use, and
``config_for`` assembles a whole configuration that mirrors a first-step choice.
``send_create`` adds a small dataset that suits the payload unless a test sends its own. The
content is made up and holds no ground-truth answer (Hard Rule 6).
"""

import copy
import hashlib
import io
import json
import uuid
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

import httpx
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import (
    Task,
    TaskConfigVersion,
    TaskCreationRequest,
    TaskGuidelineVersion,
    TaskMembership,
)
from app.modules.task.schemas import AttachmentGroup, TaskCreateAttachment
from tests.factories.datasets import SourceFile, source_file
from tests.support.browser import Browser

__all__ = [
    "CREATE",
    "MARKDOWN",
    "PDF",
    "FilePart",
    "assert_nothing_written",
    "attachment",
    "config_for",
    "dataset_fields",
    "dataset_parts",
    "fitting_file",
    "form_parts",
    "fragment",
    "payload",
    "row_counts",
    "send_create",
    "stored_files",
    "unique_key",
    "with_dataset",
]

CREATE = "/api/v1/tasks"

PDF = b"%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n"
"""A tiny file that starts like a PDF."""

MARKDOWN = "# 標記指引\n\nRead the whole sentence first.\n".encode()
"""A tiny Markdown file with non-ASCII UTF-8 text."""

_FRAGMENTS: dict[str, dict[str, Any]] = {
    "single_label": {
        "label_options": [
            {"name": "positive", "color": "#10B981"},
            {"name": "negative", "color": "#EF4444"},
        ],
        "allow_bypass": True,
    },
    "multi_label": {
        "label_options": [{"id": "a", "name": "A", "color": "#10B981", "children": []}],
        "max_selections": 0,
        "allow_bypass": True,
    },
    "sequence_tagging": {
        "entities": [{"name": "PER", "color": "#6366F1"}],
        "snap_unit": "character",
        "allow_bypass": True,
    },
    "entity_recognition": {
        "entities": [{"name": "target", "color": "#EC4899"}],
        "snap_unit": "character",
        "allow_overlapping": True,
        "allow_bypass": True,
    },
    "relation_identification": {"relation_types": ["causes"], "allow_bypass": True},
    "single_dimension": {
        "dimension_name": "fluency",
        "min": 1,
        "max": 6,
        "step": 1,
        "allow_bypass": True,
    },
    "free_text": {
        "input_instruction": "Read the following content",
        "output_instruction": "Enter your response",
        "max_length": 512,
        "allow_bypass": True,
    },
}


def fragment(output_type: str) -> dict[str, Any]:
    """Return a fresh valid settings fragment of ``output_type``."""
    return copy.deepcopy(_FRAGMENTS[output_type])


def config_for(input_type: str, output_types: Sequence[str]) -> dict[str, Any]:
    """Return a valid whole configuration for the first-step choice.

    ``item_pair`` gets two item names; a relation output records ``entity_recognition`` as
    its entity source when both are chosen.
    """
    outputs: list[dict[str, Any]] = []
    for key in output_types:
        config = fragment(key)
        if key == "relation_identification" and "entity_recognition" in output_types:
            config["source_output"] = "entity_recognition"
        outputs.append({"type": key, "config": config})
    document: dict[str, Any] = {"input_type": input_type, "outputs": outputs}
    if input_type == "item_pair":
        document["item_names"] = ["Sentence A", "Sentence B"]
    return document


def payload(**fields: Any) -> dict[str, Any]:
    """Return a valid ``payload`` JSON object; ``fields`` replace top-level keys.

    The default is the contract's example: one category, one output type, 100 records
    and a sample of 12.
    """
    body: dict[str, Any] = {
        "name": "Sentiment review",
        "categories": ["classification"],
        "inputType": "single_item",
        "outputTypes": ["single_label"],
        "config": config_for("single_item", ["single_label"]),
        "fieldRoles": {"text": "input", "label": "output", "source": "unused"},
        "listTitle": None,
        "threadFields": None,
        "rowSource": [],
        "datasetRecordCount": 100,
        "samplingValue": 12,
        "isolationEnabled": True,
        "annotatorGuidelineText": "Read the whole sentence before choosing a label.",
        "reviewerGuidelineText": "",
        "forceGuideline": False,
    }
    body.update(fields)
    return body


def attachment(
    group: AttachmentGroup,
    index: int,
    filename: str,
    content: bytes = PDF,
    *,
    byte_size: int | None = None,
) -> TaskCreateAttachment:
    """Return one attachment over an in-memory stream, as the multipart reader hands it on.

    Args:
        group: The attachment group.
        index: Its place in the group, from 0.
        filename: The original file name.
        content: The file's bytes.
        byte_size: The size to report instead of ``len(content)``, to test a limit without
            holding that many bytes.
    """
    return TaskCreateAttachment(
        group=group,
        index=index,
        filename=filename,
        stream=io.BytesIO(content),
        byte_size=len(content) if byte_size is None else byte_size,
        sha256=hashlib.sha256(content).hexdigest(),
    )


def unique_key() -> str:
    """Return a fresh ``Idempotency-Key`` value."""
    return str(uuid.uuid4())


FilePart = tuple[str, str, bytes]
"""One attachment to send: the form part (group), the file name and the bytes."""

FormParts = list[tuple[str, tuple[str | None, bytes, str]]]

TABLES = (Task, TaskConfigVersion, TaskGuidelineVersion, TaskMembership, TaskCreationRequest)
"""The five tables a creation writes."""


def form_parts(body: object = None, files: Sequence[FilePart] = ()) -> FormParts:
    """Return the multipart parts: ``payload`` first, then the files in order.

    Args:
        body: The ``payload``: a JSON object to encode, a ``str`` sent as it is, or
            ``None`` for ``payload()``.
        files: The attachments to send.
    """
    text = body if isinstance(body, str) else json.dumps(payload() if body is None else body)
    parts: FormParts = [("payload", (None, text.encode(), "application/json"))]
    parts.extend(
        (group, (name, content, "application/octet-stream")) for group, name, content in files
    )
    return parts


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


def fitting_file(body: Mapping[str, Any]) -> SourceFile:
    """Return a file that suits a ``payload``: its columns, all public, and its record count.

    Every column of ``fieldRoles`` has a value in every record, and the thread column a list
    of turns with the fields the payload names. The records are where ``rowSource`` says.
    """
    thread = body.get("threadFields") or {}
    turn = {name: "words" for key, name in thread.items() if key != "column" and name is not None}
    columns = list(body["fieldRoles"])
    records: Any = [
        {name: [turn] if name == thread.get("column") else f"{name} {row}" for name in columns}
        for row in range(1, body["datasetRecordCount"] + 1)
    ]
    for step in reversed(body["rowSource"]):
        records = {step: records} if isinstance(step, str) else [*[None] * step, records]
    return source_file(json.dumps(records).encode(), public=columns)


def with_dataset(
    body: Mapping[str, Any], files: Sequence[FilePart] = ()
) -> tuple[dict[str, Any], list[FilePart]]:
    """Return a ``payload`` and its files with ``fitting_file`` declared and added."""
    file = fitting_file(body)
    return {**body, "dataset": dataset_fields([file])}, [*files, *dataset_parts([file])]


async def send_create(
    browser: Browser,
    body: object = None,
    files: Sequence[FilePart] = (),
    *,
    key: str | None = None,
    omit_key: bool = False,
    parts: FormParts | None = None,
    headers: Mapping[str, str] | None = None,
    csrf: bool = True,
) -> httpx.Response:
    """Send ``POST /api/v1/tasks`` as the New Task page does, with a dataset that suits it.

    A ``body`` that has ``dataset`` itself is sent as it is, and so are raw ``parts``: that is
    how a test sends a request without a dataset.

    Args:
        browser: The signed-in device.
        body: The ``payload``; ``None`` for ``payload()``.
        files: The attachments.
        key: The ``Idempotency-Key``; a fresh one when omitted.
        omit_key: Send no ``Idempotency-Key`` at all.
        parts: Raw parts to send instead of ``body`` and ``files``.
        headers: More request headers.
        csrf: Whether to copy the CSRF cookie into the header.
    """
    fields: Any = payload() if body is None else body
    if parts is None:
        if isinstance(fields, dict) and "dataset" not in fields:
            fields, files = with_dataset(fields, files)
        parts = form_parts(fields, files)
    sent = dict(headers or {})
    if not omit_key:
        sent["Idempotency-Key"] = key if key is not None else unique_key()
    return await browser.request(
        "POST",
        CREATE,
        csrf=csrf,
        files=parts,
        headers=sent,
    )


async def row_counts(db: AsyncSession) -> dict[str, int]:
    """Return how many rows each of the five creation tables holds, by table name."""
    await db.rollback()
    counts: dict[str, int] = {}
    for model in TABLES:
        counts[model.__tablename__] = (
            await db.scalar(select(func.count()).select_from(model))
        ) or 0
    return counts


def stored_files(root: Path) -> list[Path]:
    """Return every regular file under the upload storage root."""
    return [path for path in root.rglob("*") if path.is_file()] if root.exists() else []


async def assert_nothing_written(db: AsyncSession, root: Path) -> None:
    """Assert that no creation table has a row and the upload storage holds no file."""
    assert set((await row_counts(db)).values()) == {0}
    assert stored_files(root) == []
