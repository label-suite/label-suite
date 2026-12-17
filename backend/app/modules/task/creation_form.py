"""Read one guideline multipart request within a total size (router helper; B14).

New Task and the guideline save send the same shape, read by ``guideline_form``: one
``payload`` part validated as the route's request model, and the two guideline attachment
groups. ``task_create_form`` is New Task's use of it. The routes declare no form or file
parameter, so FastAPI never reads the body: the authorization dependencies decide first,
and only then is it read. The total limit counts the parts' content bytes: more than
``TASK_CREATE_REQUEST_MAX_BYTES`` of content is ``413``, so a request whose parts are
each at their own limit always fits. The stream itself is bounded before any chunk
reaches the parser, at that limit plus ``TASK_CREATE_FRAMING_MAX_BYTES`` for the
multipart boundaries and part headers. The parser takes exactly one ``payload`` part (a
plain field, or a file part typed ``application/json`` whatever its file name; at most
``TASK_CREATE_PAYLOAD_MAX_BYTES``) and at most twenty attachments in two groups; more
parts than that, any other part, a second ``payload``, a part of the wrong kind or an
unsafe file name is ``422`` without echoing the name sent. Each attachment is spooled to a
temporary file while its SHA-256 is computed, so the service never reads it twice. Every
spooled file is closed when the context ends. The same bounded reading exists for the
avatar in the account module; modules do not import each other (system-design T6).
``declared_size`` and ``bounded_chunks`` are public: the task settings read their JSON
bodies through them too, with their own too-large error.
"""

import hashlib
from collections.abc import AsyncGenerator, AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from email.message import Message
from typing import Any

from anyio import CancelScope
from fastapi import Request
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError
from starlette.datastructures import FormData, Headers, UploadFile
from starlette.formparsers import MultiPartException, MultiPartParser

from app.core.errors import AppError
from app.core.schemas import RequestModel
from app.core.upload_storage import UploadValidationError, validate_upload_filename
from app.modules.task.creation_options import (
    GUIDELINE_ATTACHMENT_MAX_BYTES,
    GUIDELINE_ATTACHMENTS_MAX_COUNT,
)
from app.modules.task.errors import TaskCreateRequestTooLargeError
from app.modules.task.request_paths import declared_loc
from app.modules.task.schemas import (
    ATTACHMENT_GROUPS,
    TaskCreateAttachment,
    TaskCreateFields,
    TaskCreateForm,
)

__all__ = [
    "TASK_CREATE_FRAMING_MAX_BYTES",
    "TASK_CREATE_PAYLOAD_MAX_BYTES",
    "TASK_CREATE_REQUEST_MAX_BYTES",
    "GuidelineFormParts",
    "TaskCreateRequestLimits",
    "bounded_chunks",
    "declared_size",
    "get_task_create_request_limits",
    "guideline_form",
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
"""The most content bytes of one request: the payload limit plus both groups' limits."""

TASK_CREATE_FRAMING_MAX_BYTES = 1024 * 1024
"""What the multipart boundaries and part headers may add to the content on the wire.

The public entry's ``client_max_body_size 410m`` covers the content limit plus this.
"""

_PAYLOAD = "payload"
_JSON = "application/json"
_MAX_FILES = len(ATTACHMENT_GROUPS) * GUIDELINE_ATTACHMENTS_MAX_COUNT
_MAX_PARTS = 1 + _MAX_FILES


@dataclass(frozen=True)
class TaskCreateRequestLimits:
    """The size limits one create request is read under.

    Attributes:
        payload_max_bytes: The largest ``payload`` part.
        attachment_max_bytes: The largest attachment the total allows for.
    """

    payload_max_bytes: int = TASK_CREATE_PAYLOAD_MAX_BYTES
    attachment_max_bytes: int = GUIDELINE_ATTACHMENT_MAX_BYTES

    @property
    def content_max_bytes(self) -> int:
        """The payload limit plus twenty attachments at their limit."""
        return self.payload_max_bytes + _MAX_FILES * self.attachment_max_bytes

    @property
    def stream_max_bytes(self) -> int:
        """The content limit plus the multipart framing allowance."""
        return self.content_max_bytes + TASK_CREATE_FRAMING_MAX_BYTES


@dataclass(frozen=True)
class GuidelineFormParts[M: RequestModel]:
    """One read guideline multipart request.

    Attributes:
        fields: The validated ``payload``.
        attachments: The attachments, annotator group first, each in the order sent with
            its stream at position 0.
    """

    fields: M
    attachments: tuple[TaskCreateAttachment, ...]


def _media_type(value: str | None) -> str:
    return (value or "").partition(";")[0].strip().lower()


def get_task_create_request_limits() -> TaskCreateRequestLimits:
    """FastAPI dependency: the size limits of one create request."""
    return TaskCreateRequestLimits()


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


async def bounded_chunks(
    request: Request,
    limit: int,
    *,
    too_large: type[AppError] = TaskCreateRequestTooLargeError,
) -> AsyncGenerator[bytes, None]:
    """Yield the request body's chunks, stopping once more than ``limit`` bytes arrived.

    Raises:
        AppError: ``too_large`` once the bytes read go over ``limit``.
    """
    total = 0
    async for chunk in request.stream():
        total += len(chunk)
        if total > limit:
            raise too_large
        yield chunk


class _CreateParser(MultiPartParser):
    """Starlette's parser, refusing unknown parts and hashing each file as it arrives."""

    complete = False

    def __init__(
        self,
        headers: Headers,
        stream: AsyncGenerator[bytes, None],
        limits: TaskCreateRequestLimits,
        too_large: type[AppError],
    ) -> None:
        super().__init__(
            headers,
            stream,
            max_files=_MAX_FILES + 1,
            max_fields=1,
            max_part_size=limits.payload_max_bytes,
        )
        self.digests: dict[int, Any] = {}
        self._limits = limits
        self._too_large = too_large
        self._payload_bytes = 0
        self._content_bytes = 0
        self._parts = 0

    def on_headers_finished(self) -> None:
        self._parts += 1
        if self._parts > _MAX_PARTS:
            raise invalid_form()
        self._refuse_windows_paths()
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
        try:
            validate_upload_filename(file.filename or "")
        except UploadValidationError:
            raise invalid_form(name) from None
        self.digests[id(file)] = hashlib.sha256()

    def _refuse_windows_paths(self) -> None:
        """Refuse a file name with a backslash; python-multipart would strip the path."""
        disposition = self._current_part.content_disposition
        if disposition and b"\\" in disposition:
            header = Message()
            header["Content-Disposition"] = disposition.decode("latin-1")
            if header.get_filename() is not None:
                raise invalid_form()

    def on_part_data(self, data: bytes, start: int, end: int) -> None:
        self._content_bytes += end - start
        if self._content_bytes > self._limits.content_max_bytes:
            raise self._too_large
        file = self._current_part.file
        if file is not None and id(file) in self.digests:
            self.digests[id(file)].update(data[start:end])
        elif file is not None:
            self._payload_bytes += end - start
            if self._payload_bytes > self._limits.payload_max_bytes:
                raise invalid_form()
        super().on_part_data(data, start, end)

    def on_end(self) -> None:
        self.complete = True

    @staticmethod
    def _known(name: str) -> str:
        return name if name in (_PAYLOAD, *ATTACHMENT_GROUPS) else ""


def _fields[M: RequestModel](form: FormData, limits: TaskCreateRequestLimits, model: type[M]) -> M:
    values = form.getlist(_PAYLOAD)
    if len(values) != 1:
        raise invalid_form(_PAYLOAD)
    sent = values[0]
    if isinstance(sent, UploadFile):
        sent.file.seek(0)
        text: str | bytes = sent.file.read(limits.payload_max_bytes + 1)
    else:
        text = sent
    try:
        return model.model_validate_json(text)
    except ValidationError as exc:
        raise RequestValidationError(
            [
                {
                    "loc": ("body", _PAYLOAD, *declared_loc(model, error["loc"])),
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


def declared_size(
    request: Request,
    limit: int,
    *,
    too_large: type[AppError] = TaskCreateRequestTooLargeError,
) -> None:
    """Refuse a request whose declared ``Content-Length`` is over ``limit``; none passes.

    Raises:
        fastapi.exceptions.RequestValidationError: The header is not a decimal number.
        AppError: ``too_large`` when the declared length is over ``limit``.
    """
    declared = request.headers.get("content-length")
    if declared is None:
        return
    if not declared.isascii() or not declared.isdecimal():
        raise invalid_form()
    digits = declared.lstrip("0")
    if len(digits) > len(str(limit)) or int(digits or "0") > limit:
        raise too_large


@asynccontextmanager
async def guideline_form[M: RequestModel](
    request: Request,
    model: type[M],
    *,
    limits: TaskCreateRequestLimits,
    too_large: type[AppError] = TaskCreateRequestTooLargeError,
) -> AsyncIterator[GuidelineFormParts[M]]:
    """Read one bounded guideline request and close its spooled files on every exit.

    Args:
        request: The authorized request; its body has not been read.
        model: The request model the ``payload`` part validates as.
        limits: The payload, content and stream size limits.
        too_large: The route's error for a request over its limits.

    Yields:
        The validated ``payload`` and the attachments, annotator group first, each in the
        order sent with its stream at position 0.

    Raises:
        AppError: ``too_large``, when the parts' content is over
            ``limits.content_max_bytes``, or the declared or read body is over
            ``limits.stream_max_bytes``.
        fastapi.exceptions.RequestValidationError: The body is not multipart, has an
            unknown, repeated or wrongly typed part, more than one ``payload`` and twenty
            attachments, an unsafe file name, or a ``payload`` that is not JSON or does
            not match ``model``; no part name or file name that was sent is named.
    """
    content_type = request.headers.get("content-type", "").partition(";")[0].strip().lower()
    if content_type != "multipart/form-data":
        raise invalid_form()
    declared_size(request, limits.stream_max_bytes, too_large=too_large)
    parser = _CreateParser(
        request.headers,
        bounded_chunks(request, limits.stream_max_bytes, too_large=too_large),
        limits,
        too_large,
    )
    try:
        form = await parser.parse()
    except MultiPartException:
        raise invalid_form() from None
    try:
        if not parser.complete:
            raise invalid_form()
        yield GuidelineFormParts(
            fields=_fields(form, limits, model), attachments=_attachments(form, parser)
        )
    finally:
        with CancelScope(shield=True):
            await form.close()


@asynccontextmanager
async def task_create_form(
    request: Request, *, limits: TaskCreateRequestLimits
) -> AsyncIterator[TaskCreateForm]:
    """Read one bounded create request and close its spooled files on every exit.

    ``guideline_form`` with ``TaskCreateFields`` as the ``payload`` and
    ``TaskCreateRequestTooLargeError`` for a request over the limits.

    Args:
        request: The authorized request; its body has not been read.
        limits: The payload, content and stream size limits.

    Yields:
        The validated ``payload`` and the attachments, as ``guideline_form`` yields them.

    Raises:
        TaskCreateRequestTooLargeError: The request is over ``limits``.
        fastapi.exceptions.RequestValidationError: As ``guideline_form``.
    """
    async with guideline_form(request, TaskCreateFields, limits=limits) as form:
        yield TaskCreateForm(fields=form.fields, attachments=form.attachments)
