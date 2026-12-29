"""How a create request is stored and recognised again (system-design §請求摘要).

Pure functions, following system-design §`config_payload` 怎麼組.
``config_payload_of`` turns the request into the dictionary shape of
``task_config_version.config_payload`` through ``build_config_payload``, the one writer of
that shape, which the task settings share: ``outputs`` stays a list of output-type keys and
the fragments go under ``output_configs``, so the task list's "the ``outputs`` subtree
contains ``"key"``" filter never matches a label inside a fragment. ``request_digest`` is
what tells a replay from another request with the same ``Idempotency-Key``.
"""

import copy
import hashlib
import json
from collections.abc import Mapping, Sequence
from typing import Any

from app.core.upload_storage import StoredUpload
from app.modules.task.output_settings import OUTPUT_SETTINGS_CATALOG
from app.modules.task.schemas import (
    ATTACHMENT_GROUPS,
    TaskCreateAttachment,
    TaskCreateDatasetFile,
    TaskCreateFields,
    TaskThreadFields,
)

__all__ = [
    "build_config_payload",
    "config_payload_of",
    "content_digest",
    "guideline_assets_of",
    "request_content",
    "request_digest",
    "thread_field_map_of",
]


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


def thread_field_map_of(thread: TaskThreadFields | None) -> dict[str, str | None] | None:
    """Return the stored ``thread_field_map`` (snake_case keys) of request thread columns."""
    if thread is None:
        return None
    return {
        "column": thread.column,
        "text": thread.text,
        "speaker": thread.speaker,
        "turn_id": thread.turn_id,
        "reply_to": thread.reply_to,
    }


def build_config_payload(
    *,
    categories: Sequence[str],
    input_type: str,
    config: Mapping[str, Any],
    field_roles: Mapping[str, str],
    list_title: str | None,
    thread_field_map: Mapping[str, str | None] | None,
    row_source: Sequence[str | int],
    dataset_record_count: int,
    field_order: Sequence[str] | None,
    config_file_name: str | None = None,
    prefill_fields: Mapping[str, str] | None = None,
) -> dict[str, Any]:
    """Return one configuration version in the shape of ``config_payload``.

    Args:
        categories: The chosen category keys.
        input_type: The chosen input type key.
        config: A whole configuration that passed ``validate_task_config``: an
            ``outputs`` list of ``{"type", "config"}`` objects and, for an input type with
            item names, ``item_names``.
        field_roles: Each column and its role; ``unused`` columns are left out.
        list_title: The list-title column, or ``None`` for automatic.
        thread_field_map: The thread columns with snake_case keys, or ``None``.
        row_source: The path to the records inside the dataset file.
        dataset_record_count: The declared record count.
        field_order: The columns in the order to store; those without a role are left out, and
            a column with one that it lacks comes last. ``None`` stores no order, for a
            configuration that never had one.
        config_file_name: The uploaded configuration file's name; written only when given.
        prefill_fields: The declared prefill columns as stored; written only when there are any.

    Returns:
        ``categories``, ``input_type``, ``item_names`` (only when ``config`` has them),
        ``outputs`` (keys in order), ``output_configs`` (fragment by key, with the switches
        that cannot be turned off on whatever ``config`` says),
        ``field_role_map``, ``list_title``, ``thread_field_map``, ``row_source``,
        ``dataset_record_count`` and, when given, ``config_file_name``, ``prefill_fields`` and
        ``field_order``: exactly the keys of ``field_role_map``, as a list because an object
        loses its order in PostgreSQL's ``jsonb``. A deep copy: no argument is changed or
        shared.
    """
    outputs: list[Mapping[str, Any]] = list(config["outputs"])
    used = {name: role for name, role in field_roles.items() if role != "unused"}
    stored: dict[str, Any] = {"categories": list(categories), "input_type": input_type}
    if "item_names" in config:
        stored["item_names"] = list(config["item_names"])
    stored.update(
        outputs=[str(item["type"]) for item in outputs],
        output_configs=OUTPUT_SETTINGS_CATALOG.keep_always_on(
            {str(item["type"]): item["config"] for item in outputs}
        ),
        field_role_map=used,
        list_title=list_title,
        thread_field_map=None if thread_field_map is None else dict(thread_field_map),
        row_source=list(row_source),
        dataset_record_count=dataset_record_count,
    )
    if field_order is not None:
        ordered = [name for name in field_order if name in used]
        stored["field_order"] = [*ordered, *(name for name in used if name not in ordered)]
    if config_file_name is not None:
        stored["config_file_name"] = config_file_name
    if prefill_fields:
        stored["prefill_fields"] = dict(prefill_fields)
    return copy.deepcopy(stored)


def config_payload_of(
    fields: TaskCreateFields, record_count: int, field_order: Sequence[str]
) -> dict[str, Any]:
    """Return the first configuration version of a request that passed the checks.

    Args:
        fields: The request; ``config`` already passed ``validate_task_config``, so it has
            an ``outputs`` list of ``{"type", "config"}`` objects.
        record_count: The platform's own count of the dataset's records.
        field_order: The public columns of the dataset in its files' order.

    Returns:
        What ``build_config_payload`` returns for the request, without a configuration
        file name (task creation does not keep one).
    """
    return build_config_payload(
        categories=fields.categories,
        input_type=fields.input_type,
        config=fields.config,
        field_roles=fields.field_roles,
        list_title=fields.list_title,
        thread_field_map=thread_field_map_of(fields.thread_fields),
        row_source=fields.row_source,
        dataset_record_count=record_count,
        field_order=field_order,
    )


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


def request_content(
    fields: TaskCreateFields,
    attachments: Sequence[TaskCreateAttachment],
    files: Sequence[TaskCreateDatasetFile] = (),
    evidence: Sequence[TaskCreateDatasetFile] = (),
) -> dict[str, Any]:
    """Return everything that tells two create requests apart, as JSON-compatible data.

    The whole ``payload`` and, per file, its place, name, size and the SHA-256 of its bytes.
    A request without a dataset has the content it had before datasets could be sent, so a
    replay is recognised across that upgrade.

    Args:
        fields: The validated ``payload``.
        attachments: The attachments of both groups.
        files: The source files in source order.
        evidence: The supporting documents in the order sent.
    """
    ordered = sorted(attachments, key=lambda a: (ATTACHMENT_GROUPS.index(a.group), a.index))
    left_out = {"dataset"} if fields.dataset is None else set()
    content: dict[str, Any] = {
        "payload": fields.model_dump(mode="json", by_alias=True, exclude=left_out),
        "attachments": [[a.group, a.index, a.filename, a.byte_size, a.sha256] for a in ordered],
    }
    for name, sent in (("datasetFiles", files), ("reviewEvidence", evidence)):
        if sent:
            content[name] = [[f.index, f.filename, f.byte_size, f.sha256] for f in sent]
    return content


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
    return content_digest(request_content(fields, attachments))
