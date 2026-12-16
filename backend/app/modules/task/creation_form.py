"""Read one create-task multipart request within a total size (router helper; B14).

The route declares no form or file parameter, so FastAPI never reads the body: the
authorization dependencies decide first, and only then does ``task_create_form`` read
it. The stream is bounded before any chunk reaches the parser: more than
``TASK_CREATE_REQUEST_MAX_BYTES`` in total is ``413``. The parser takes exactly one
``payload`` part (a plain field, or a file part typed ``application/json`` whatever its
file name; at most ``TASK_CREATE_PAYLOAD_MAX_BYTES``) and up to two groups of
attachments; any other part, a second ``payload``, a part of the wrong kind or an unsafe
file name is ``422`` without echoing the name sent. Each attachment is spooled to a
temporary file while its SHA-256 is computed, so the service never reads it twice. Every
spooled file is closed when the context ends. The same bounded reading exists for the
avatar in the account module; modules do not import each other (system-design T6).
"""

import hashlib
from collections.abc import AsyncGenerator, AsyncIterator
from contextlib import asynccontextmanager
from email.message import Message
from typing import Any

from anyio import CancelScope
from fastapi import Request
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError
from starlette.datastructures import FormData, Headers, UploadFile
from starlette.formparsers import MultiPartException, MultiPartParser

from app.core.upload_storage import UploadValidationError, validate_upload_filename
from app.modules.task.creation_options import (
    GUIDELINE_ATTACHMENT_MAX_BYTES,
    GUIDELINE_ATTACHMENTS_MAX_COUNT,
)
from app.modules.task.errors import TaskCreateRequestTooLargeError
from app.modules.task.schemas import (
    ATTACHMENT_GROUPS,
    TaskCreateAttachment,
    TaskCreateFields,
    TaskCreateForm,
)

__all__ = [
    "TASK_CREATE_PAYLOAD_MAX_BYTES",
    "TASK_CREATE_REQUEST_MAX_BYTES",
    "get_task_create_request_limit",
    "invalid_form",
    "task_create_form",
    "task_create_multipart_schema",
]

TASK_CREATE_PAYLOAD_MAX_BYTES = 2 * 1024 * 1024
"""The largest ``payload`` part, in bytes."""

TASK_CREATE_REQUEST_MAX_BYTES = (
    TASK_CREATE_PAYLOAD_MAX_BYTES
    + len(ATTACHMENT_GROUPS) * GUIDELINE_ATTACHMENTS_MAX_COUNT * GUIDELINE_ATTACHMENT_MAX_BYTES
)
"""The largest whole request: the payload limit plus both groups' attachment limits."""

_PAYLOAD = "payload"
_JSON = "application/json"
_MAX_FILES = len(ATTACHMENT_GROUPS) * GUIDELINE_ATTACHMENTS_MAX_COUNT


def _media_type(value: str | None) -> str:
    return (value or "").partition(";")[0].strip().lower()


def get_task_create_request_limit() -> int:
    """FastAPI dependency: the total size of one create request, in bytes."""
    return TASK_CREATE_REQUEST_MAX_BYTES


def invalid_form(field: str = "") -> RequestValidationError:
    """Report malformed multipart input without reflecting the text that was sent."""
    return RequestValidationError(
        [{"loc": ("body", field), "type": "value_error", "msg": "Invalid form data"}]
    )


def task_create_multipart_schema() -> dict[str, object]:
    """Describe the streamed request body and the required ``Idempotency-Key`` header.

    ``payload`` refers to the ``TaskCreateFields`` component, which the router
    registers through ``OPENAPI_COMPONENT_MODELS``.
    """
    files: dict[str, object] = {
        "type": "array",
        "items": {"type": "string", "format": "binary"},
        "maxItems": GUIDELINE_ATTACHMENTS_MAX_COUNT,
    }
    properties: dict[str, object] = {
        _PAYLOAD: {
            "type": "string",
            "contentMediaType": "application/json",
            "contentSchema": {"$ref": "#/components/schemas/TaskCreateFields"},
        },
    }
    properties.update({group: files for group in ATTACHMENT_GROUPS})
    return {
        "parameters": [
            {
                "name": "Idempotency-Key",
                "in": "header",
                "required": True,
                "description": "The same UUID for every send of one creation.",
                "schema": {"type": "string", "format": "uuid"},
            }
        ],
        "requestBody": {
            "required": True,
            "content": {
                "multipart/form-data": {
                    "schema": {
                        "type": "object",
                        "additionalProperties": False,
                        "properties": properties,
                        "required": [_PAYLOAD],
                    },
                    "encoding": {_PAYLOAD: {"contentType": "application/json"}},
                }
            },
        },
    }


async def _bounded_chunks(request: Request, limit: int) -> AsyncGenerator[bytes, None]:
    total = 0
    async for chunk in request.stream():
        total += len(chunk)
        if total > limit:
            raise TaskCreateRequestTooLargeError
        yield chunk


class _CreateParser(MultiPartParser):
    """Starlette's parser, refusing unknown parts and hashing each file as it arrives."""

    complete = False

    def __init__(self, headers: Headers, stream: AsyncGenerator[bytes, None]) -> None:
        super().__init__(
            headers,
            stream,
            max_files=_MAX_FILES + 1,
            max_fields=1,
            max_part_size=TASK_CREATE_PAYLOAD_MAX_BYTES,
        )
        self.digests: dict[int, Any] = {}
        self._payload_bytes = 0

    def on_headers_finished(self) -> None:
        # python-multipart strips legacy Windows paths; apply the filename policy first.
        disposition = self._current_part.content_disposition
        if disposition and b"\\" in disposition:
            header = Message()
            header["Content-Disposition"] = disposition.decode("latin-1")
            if header.get_filename() is not None:
                raise invalid_form()
        try:
            super().on_headers_finished()
        except MultiPartException:
            raise invalid_form(self._known(self._current_part.field_name)) from None
        name = self._current_part.field_name
        file = self._current_part.file
        if name not in (_PAYLOAD, *ATTACHMENT_GROUPS):
            raise invalid_form()
        if name == _PAYLOAD:
            # A client may send the JSON ``payload`` as a plain field or as a file part
            # (``filename="blob"``) typed ``application/json``; the name is ignored.
            self._payload_bytes = 0
            if file is not None and _media_type(file.headers.get("content-type")) != _JSON:
                raise invalid_form(name)
            return
        if file is None:
            raise invalid_form(name)
        if file is not None:
            try:
                validate_upload_filename(file.filename or "")
            except UploadValidationError:
                raise invalid_form(name) from None
            self.digests[id(file)] = hashlib.sha256()

    def on_part_data(self, data: bytes, start: int, end: int) -> None:
        file = self._current_part.file
        if file is not None and id(file) in self.digests:
            self.digests[id(file)].update(data[start:end])
        elif file is not None:
            self._payload_bytes += end - start
            if self._payload_bytes > TASK_CREATE_PAYLOAD_MAX_BYTES:
                raise invalid_form()
        super().on_part_data(data, start, end)

    def on_end(self) -> None:
        self.complete = True

    @staticmethod
    def _known(name: str) -> str:
        return name if name in (_PAYLOAD, *ATTACHMENT_GROUPS) else ""


def _fields(form: FormData) -> TaskCreateFields:
    values = form.getlist(_PAYLOAD)
    if len(values) != 1:
        raise invalid_form(_PAYLOAD)
    sent = values[0]
    if isinstance(sent, UploadFile):
        sent.file.seek(0)
        text: str | bytes = sent.file.read(TASK_CREATE_PAYLOAD_MAX_BYTES + 1)
    else:
        text = sent
    try:
        return TaskCreateFields.model_validate_json(text)
    except ValidationError as exc:
        raise RequestValidationError(
            [
                {
                    "loc": ("body", _PAYLOAD, *error["loc"]),
                    "msg": error["msg"],
                    "type": error["type"],
                }
                for error in exc.errors()
            ]
        ) from None


def _attachments(form: FormData, parser: _CreateParser) -> tuple[TaskCreateAttachment, ...]:
    attachments: list[TaskCreateAttachment] = []
    for group in ATTACHMENT_GROUPS:
        for index, value in enumerate(form.getlist(group)):
            if not isinstance(value, UploadFile):
                raise invalid_form(group)
            attachments.append(
                TaskCreateAttachment(
                    group=group,
                    index=index,
                    filename=value.filename or "",
                    stream=value.file,
                    byte_size=value.size or 0,
                    sha256=parser.digests[id(value)].hexdigest(),
                )
            )
    return tuple(attachments)


def _declared_size(request: Request, limit: int) -> None:
    declared = request.headers.get("content-length")
    if declared is None:
        return
    if not declared.isascii() or not declared.isdecimal():
        raise invalid_form()
    digits = declared.lstrip("0")
    if len(digits) > len(str(limit)) or int(digits or "0") > limit:
        raise TaskCreateRequestTooLargeError


@asynccontextmanager
async def task_create_form(request: Request, *, limit: int) -> AsyncIterator[TaskCreateForm]:
    """Read one bounded create request and close its spooled files on every exit.

    Args:
        request: The authorized request; its body has not been read.
        limit: The most bytes the whole body may have.

    Yields:
        The validated ``payload`` and the attachments, annotator group first, each in the
        order sent with its stream at position 0.

    Raises:
        TaskCreateRequestTooLargeError: The declared or read body is over ``limit``.
        fastapi.exceptions.RequestValidationError: The body is not multipart, has an
            unknown, repeated or wrongly typed part, an unsafe file name, or a
            ``payload`` that is not JSON or does not match ``TaskCreateFields``.
    """
    content_type = request.headers.get("content-type", "").partition(";")[0].strip().lower()
    if content_type != "multipart/form-data":
        raise invalid_form()
    _declared_size(request, limit)
    parser = _CreateParser(request.headers, _bounded_chunks(request, limit))
    try:
        form = await parser.parse()
    except MultiPartException:
        raise invalid_form() from None
    try:
        if not parser.complete:
            raise invalid_form()
        yield TaskCreateForm(fields=_fields(form), attachments=_attachments(form, parser))
    finally:
        with CancelScope(shield=True):
            await form.close()
