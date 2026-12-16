"""Shared request content for the task-creation tests (spec task-creation; api-contract
§createTask).

``payload`` returns a valid ``TaskCreateFields`` JSON object for the shipped creation
options, the same shape the New Task page sends; keyword arguments replace top-level
fields. ``fragment`` holds one valid settings fragment per output type the tests use, and
``config_for`` assembles a whole configuration that mirrors a first-step choice. The
content is made up and holds no ground-truth answer (Hard Rule 6).
"""

import copy
import hashlib
import io
import uuid
from collections.abc import Sequence
from typing import Any

from app.modules.task.schemas import AttachmentGroup, TaskCreateAttachment

__all__ = [
    "CREATE",
    "MARKDOWN",
    "PDF",
    "attachment",
    "config_for",
    "fragment",
    "payload",
    "unique_key",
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
    "entity_recognition": {
        "entities": [{"name": "target", "color": "#EC4899"}],
        "snap_unit": "character",
        "allow_overlapping": True,
        "allow_bypass": True,
    },
    "relation_identification": {"relation_types": ["causes"], "allow_bypass": True},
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
