"""Read one multipart request of the task module within a total size (router helper; B14).

New Task and the guideline save send the same shape: one ``payload`` part validated as the
route's request model, and file parts in named groups. The routes declare no form or file
parameter, so FastAPI never reads the body: the authorization dependencies decide first, and
only then is it read. ``FormLimits`` says which groups a route takes and how much. The total
counts the parts' content bytes, so a request whose parts are each at their own limit always
fits. A file over its own limit, or files over their group's, end the reading at once with the
problem the rules report for it, before more reaches the disk; the stream itself is bounded
before any chunk reaches the parser, at that limit plus ``FRAMING_MAX_BYTES`` for the multipart
boundaries and part headers. The parser takes exactly one ``payload`` part (a plain field, or a
file part typed ``application/json`` whatever its file name) and at most
``FileGroups.max_parts`` files of each kind; one more, any other part, a second ``payload``, a
part of the wrong kind or an unsafe file name is ``422`` without echoing the name sent. Each
file is spooled to a temporary file while its SHA-256 is computed, so the service never reads it
twice. Every spooled file is closed when the context ends. The same bounded reading exists for
the avatar in the account module; modules do not import each other (system-design T6).
``declared_size`` and ``bounded_chunks`` are public: the task settings read their JSON bodies
through them too, with their own too-large error.
"""

import hashlib
from collections.abc import AsyncGenerator, AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from email.message import Message
from typing import Any, BinaryIO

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
from app.modules.task.errors import TaskCreateInvalidError, TaskCreateRequestTooLargeError
from app.modules.task.request_paths import declared_loc
from app.modules.task.schemas import ATTACHMENT_GROUPS, TaskCreateAttachment
from app.modules.task.service.problems import problem_detail
from app.modules.task.task_create_rules import CreateProblem

__all__ = [
    "FRAMING_MAX_BYTES",
    "PAYLOAD_MAX_BYTES",
    "FileGroups",
    "FormLimits",
    "GuidelineFormParts",
    "ReceivedFile",
    "attachment_groups",
    "bounded_chunks",
    "declared_size",
    "get_guideline_form_limits",
    "guideline_attachments",
    "guideline_form",
    "invalid_form",
    "multipart_form",
]

PAYLOAD_MAX_BYTES = 2 * 1024 * 1024
"""The largest ``payload`` part, in bytes."""

FRAMING_MAX_BYTES = 1024 * 1024
"""What the multipart boundaries and part headers may add to the content on the wire."""

_PAYLOAD = "payload"
_JSON = "application/json"


@dataclass(frozen=True)
class FileGroups:
    """File parts that share one limit.

    Attributes:
        names: The form parts.
        max_parts: The most files of all of them together; one more is ``422``.
        max_bytes: The most content bytes of all of them together; counts toward the total.
        file_max_bytes: The most content bytes of one file.
    """

    names: tuple[str, ...]
    max_parts: int
    max_bytes: int
    file_max_bytes: int


@dataclass(frozen=True)
class FormLimits:
    """What one route's multipart request may hold.

    Attributes:
        groups: The file parts it takes, by shared limit; a part has one group only.
        payload_max_bytes: The largest ``payload`` part.
    """

    groups: tuple[FileGroups, ...]
    payload_max_bytes: int = PAYLOAD_MAX_BYTES

    @property
    def content_max_bytes(self) -> int:
        """The payload limit plus every group's limit."""
        return self.payload_max_bytes + sum(group.max_bytes for group in self.groups)

    @property
    def stream_max_bytes(self) -> int:
        """The content limit plus the multipart framing allowance."""
        return self.content_max_bytes + FRAMING_MAX_BYTES

    def group_of(self, name: str) -> FileGroups | None:
        """Return the group that takes the part ``name``, or ``None``."""
        return next((group for group in self.groups if name in group.names), None)


@dataclass(frozen=True)
class ReceivedFile:
    """One spooled file part; its name stays out of the ``repr``.

    Attributes:
        group: The form part it was sent in.
        index: Its place in that part, from 0.
        filename: The original file name; metadata only and never echoed in an error.
        stream: The spooled file, at position 0; closed with the form.
        byte_size: How many bytes it has.
        sha256: The hex SHA-256 of its bytes, computed while it was read.
    """

    group: str
    index: int
    filename: str = field(repr=False)
    stream: BinaryIO = field(repr=False)
    byte_size: int
    sha256: str = field(repr=False)


def attachment_groups(max_bytes: int = GUIDELINE_ATTACHMENT_MAX_BYTES) -> FileGroups:
    """Return the two guideline attachment groups, each file at most ``max_bytes``."""
    count = len(ATTACHMENT_GROUPS) * GUIDELINE_ATTACHMENTS_MAX_COUNT
    return FileGroups(ATTACHMENT_GROUPS, count, count * max_bytes, max_bytes)


def get_guideline_form_limits() -> FormLimits:
    """FastAPI dependency: the limits of one guideline save."""
    return FormLimits((attachment_groups(),))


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


def invalid_form(field: str = "") -> RequestValidationError:
    """Report malformed multipart input without reflecting the text that was sent."""
    return RequestValidationError(
        [{"loc": ("body", field), "type": "value_error", "msg": "Invalid form data"}]
    )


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


class _FilesTooLargeError(Exception):
    """Reading stopped at a file or a group over its limit; its argument is the problem."""


class _CreateParser(MultiPartParser):
    """Starlette's parser, refusing unknown parts and hashing each file as it arrives."""

    complete = False

    def __init__(
        self,
        headers: Headers,
        stream: AsyncGenerator[bytes, None],
        limits: FormLimits,
        too_large: type[AppError],
    ) -> None:
        super().__init__(
            headers,
            stream,
            max_files=sum(group.max_parts for group in limits.groups) + 1,
            max_fields=1,
            max_part_size=limits.payload_max_bytes,
        )
        self.digests: dict[int, Any] = {}
        self._limits = limits
        self._too_large = too_large
        self._payload_bytes = 0
        self._file_bytes = 0
        self._content_bytes = 0
        self._parts: dict[tuple[str, ...], int] = {}
        self._index: dict[str, int] = {}
        self._group_bytes: dict[tuple[str, ...], int] = {}

    def on_headers_finished(self) -> None:
        self._refuse_windows_paths()
        try:
            super().on_headers_finished()
        except MultiPartException:
            raise invalid_form(self._known(self._current_part.field_name)) from None
        name = self._current_part.field_name
        file = self._current_part.file
        group = self._limits.group_of(name)
        if name != _PAYLOAD and group is None:
            raise invalid_form()
        if group is None:
            # A client may send the JSON ``payload`` as a plain field or as a file part
            # (``filename="blob"``) typed ``application/json``; the name is ignored.
            self._payload_bytes = 0
            if file is not None and _media_type(file.headers.get("content-type")) != _JSON:
                raise invalid_form(name)
            return
        self._parts[group.names] = self._parts.get(group.names, 0) + 1
        if file is None or self._parts[group.names] > group.max_parts:
            raise invalid_form(name)
        try:
            validate_upload_filename(file.filename or "")
        except UploadValidationError:
            raise invalid_form(name) from None
        self._index[name] = self._index.get(name, -1) + 1
        self._file_bytes = 0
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
            self._count_file(self._current_part.field_name, end - start)
            self.digests[id(file)].update(data[start:end])
        elif file is not None:
            self._payload_bytes += end - start
            if self._payload_bytes > self._limits.payload_max_bytes:
                raise invalid_form()
        super().on_part_data(data, start, end)

    def _count_file(self, name: str, size: int) -> None:
        """Count one more piece of the current file.

        Raises:
            _FilesTooLargeError: The file or its group is over its limit now.
        """
        group = self._limits.group_of(name)
        if group is None:
            return
        self._file_bytes += size
        self._group_bytes[group.names] = self._group_bytes.get(group.names, 0) + size
        if self._file_bytes > group.file_max_bytes:
            raise _FilesTooLargeError(CreateProblem((name, self._index[name]), "too_large"))
        if self._group_bytes[group.names] > group.max_bytes:
            raise _FilesTooLargeError(CreateProblem((name,), "total_too_large"))

    def on_end(self) -> None:
        self.complete = True

    def _known(self, name: str) -> str:
        return name if name == _PAYLOAD or self._limits.group_of(name) else ""


def _fields[M: RequestModel](form: FormData, limits: FormLimits, model: type[M]) -> M:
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


def _files(
    form: FormData, parser: _CreateParser, limits: FormLimits
) -> dict[str, tuple[ReceivedFile, ...]]:
    files: dict[str, tuple[ReceivedFile, ...]] = {}
    for name in (name for group in limits.groups for name in group.names):
        received: list[ReceivedFile] = []
        for index, value in enumerate(form.getlist(name)):
            if not isinstance(value, UploadFile):
                raise invalid_form(name)
            received.append(
                ReceivedFile(
                    group=name,
                    index=index,
                    filename=value.filename or "",
                    stream=value.file,
                    byte_size=value.size or 0,
                    sha256=parser.digests[id(value)].hexdigest(),
                )
            )
        files[name] = tuple(received)
    return files


def guideline_attachments(
    files: dict[str, tuple[ReceivedFile, ...]],
) -> tuple[TaskCreateAttachment, ...]:
    """Return both attachment groups as the services take them, annotator group first."""
    return tuple(
        TaskCreateAttachment(
            group=group,
            index=file.index,
            filename=file.filename,
            stream=file.stream,
            byte_size=file.byte_size,
            sha256=file.sha256,
        )
        for group in ATTACHMENT_GROUPS
        for file in files[group]
    )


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
async def multipart_form[M: RequestModel](
    request: Request,
    model: type[M],
    *,
    limits: FormLimits,
    too_large: type[AppError] = TaskCreateRequestTooLargeError,
    invalid: type[AppError] = TaskCreateInvalidError,
) -> AsyncIterator[tuple[M, dict[str, tuple[ReceivedFile, ...]]]]:
    """Read one bounded multipart request and close its spooled files on every exit.

    Args:
        request: The authorized request; its body has not been read.
        model: The request model the ``payload`` part validates as.
        limits: The file parts the route takes and the size limits.
        too_large: The route's error for a request over its limits.
        invalid: The route's error for a file or a group of files over its limit.

    Yields:
        The validated ``payload`` and the files by part name, each in the order sent with its
        stream at position 0; every part of ``limits`` has an entry.

    Raises:
        AppError: ``too_large``, when the parts' content is over
            ``limits.content_max_bytes``, or the declared or read body is over
            ``limits.stream_max_bytes``. ``invalid``, naming the first file over its own
            limit (``too_large``) or the part whose files are over theirs together
            (``total_too_large``); the rest is not read.
        fastapi.exceptions.RequestValidationError: The body is not multipart, has an
            unknown, repeated or wrongly typed part, more files than a group takes, an
            unsafe file name, or a ``payload`` that is not JSON or does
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
    except _FilesTooLargeError as error:
        raise invalid(errors=[problem_detail(error.args[0])]) from None
    try:
        if not parser.complete:
            raise invalid_form()
        yield _fields(form, limits, model), _files(form, parser, limits)
    finally:
        with CancelScope(shield=True):
            await form.close()


@asynccontextmanager
async def guideline_form[M: RequestModel](
    request: Request,
    model: type[M],
    *,
    limits: FormLimits,
    too_large: type[AppError] = TaskCreateRequestTooLargeError,
    invalid: type[AppError] = TaskCreateInvalidError,
) -> AsyncIterator[GuidelineFormParts[M]]:
    """Read one request of a ``payload`` and the two guideline attachment groups.

    Arguments and errors are those of ``multipart_form``; ``limits`` has the attachment
    groups.

    Yields:
        The validated ``payload`` and the attachments, annotator group first.
    """
    async with multipart_form(
        request, model, limits=limits, too_large=too_large, invalid=invalid
    ) as parts:
        fields, files = parts
        yield GuidelineFormParts(fields=fields, attachments=guideline_attachments(files))
