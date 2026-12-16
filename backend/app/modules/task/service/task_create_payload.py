"""How a create request is stored and recognised again (system-design §請求摘要).

Pure functions, following system-design §`config_payload` 怎麼組.
``config_payload_of`` turns the request into the dictionary shape of
``task_config_version.config_payload``: ``outputs`` stays a list of output-type keys and
the fragments go under ``output_configs``, so the task list's "the ``outputs`` subtree
contains ``"key"``" filter never matches a label inside a fragment. ``request_digest`` is
what tells a replay from another request with the same ``Idempotency-Key``.
"""

import copy
import hashlib
import json
from collections.abc import Sequence
from typing import Any

from app.core.upload_storage import StoredUpload
from app.modules.task.schemas import ATTACHMENT_GROUPS, TaskCreateAttachment, TaskCreateFields

__all__ = ["config_payload_of", "content_digest", "guideline_assets_of", "request_digest"]


def content_digest(value: object) -> str:
    """Return the hex SHA-256 of ``value`` as normalised JSON.

    Keys are sorted and no space is written, so only the content decides the digest.

    Args:
        value: A JSON-compatible value.

    Returns:
        64 lower-case hex digits.

    Raises:
        TypeError: ``value`` holds something JSON cannot encode.
    """
    text = json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def config_payload_of(fields: TaskCreateFields) -> dict[str, Any]:
    """Return the first configuration version of a request that passed the checks.

    Args:
        fields: The request; ``config`` already passed ``validate_task_config``, so it has
            an ``outputs`` list of ``{"type", "config"}`` objects.

    Returns:
        ``categories``, ``input_type``, ``item_names`` (only when the configuration has
        them), ``outputs`` (keys in order), ``output_configs`` (fragment by key),
        ``field_role_map`` (columns whose role is not ``unused``), ``list_title``,
        ``thread_field_map`` (snake_case keys, or ``None``), ``row_source`` and
        ``dataset_record_count``. A deep copy: the request is not changed or shared.
    """
    outputs: list[dict[str, Any]] = list(fields.config["outputs"])
    stored: dict[str, Any] = {
        "categories": list(fields.categories),
        "input_type": fields.input_type,
    }
    if "item_names" in fields.config:
        stored["item_names"] = list(fields.config["item_names"])
    thread = fields.thread_fields
    stored.update(
        outputs=[str(item["type"]) for item in outputs],
        output_configs={str(item["type"]): item["config"] for item in outputs},
        field_role_map={
            name: role for name, role in fields.field_roles.items() if role != "unused"
        },
        list_title=fields.list_title,
        thread_field_map=None
        if thread is None
        else {
            "column": thread.column,
            "text": thread.text,
            "speaker": thread.speaker,
            "turn_id": thread.turn_id,
            "reply_to": thread.reply_to,
        },
        row_source=list(fields.row_source),
        dataset_record_count=fields.dataset_record_count,
    )
    return copy.deepcopy(stored)


def guideline_assets_of(uploads: Sequence[StoredUpload]) -> list[dict[str, Any]]:
    """Return one group's attachment list as stored in the guideline version.

    Args:
        uploads: The staged attachments of the group, in upload order.

    Returns:
        One ``{"object_key", "filename", "media_type", "byte_size"}`` per attachment: a
        reference into the upload storage, never the file's bytes.
    """
    return [
        {
            "object_key": upload.object_key,
            "filename": upload.filename,
            "media_type": upload.media_type,
            "byte_size": upload.byte_size,
        }
        for upload in uploads
    ]


def request_digest(fields: TaskCreateFields, attachments: Sequence[TaskCreateAttachment]) -> str:
    """Return the digest that tells a replay of a create request from a different request.

    It covers the whole ``payload`` and, per attachment by group and index, the group, the
    index, the file name, the size and the SHA-256 of the bytes. The ``Idempotency-Key``
    is not part of it: the digest only reflects the content.

    Args:
        fields: The validated ``payload``.
        attachments: The attachments of both groups.

    Returns:
        64 lower-case hex digits.
    """
    ordered = sorted(attachments, key=lambda a: (ATTACHMENT_GROUPS.index(a.group), a.index))
    return content_digest(
        {
            "payload": fields.model_dump(mode="json", by_alias=True),
            "attachments": [[a.group, a.index, a.filename, a.byte_size, a.sha256] for a in ordered],
        }
    )
