"""Bound the entire multipart stream before handing any chunk to the file parser."""

from collections.abc import AsyncGenerator, AsyncIterator
from contextlib import asynccontextmanager
from email.message import Message
from typing import BinaryIO

from anyio import CancelScope
from fastapi import Request
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError
from starlette.datastructures import FormData, UploadFile
from starlette.formparsers import MultiPartException, MultiPartParser

from app.core.upload_storage import UploadValidationError, validate_upload_filename
from app.modules.account.schemas import AvatarFields
from app.modules.account.service.errors import AvatarRequestTooLargeError

_MAX_REQUEST = 6 * 1024 * 1024


def invalid_form(field: str = "") -> RequestValidationError:
    """Report malformed multipart input without reflecting attacker-supplied text."""
    return RequestValidationError(
        [{"loc": ("body", field), "type": "value_error", "msg": "Invalid form data"}]
    )


def multipart_schema() -> dict[str, object]:
    """Describe the manually streamed request, including the conditional file requirement."""
    schema = AvatarFields.model_json_schema()
    schema["properties"]["avatar"] = {"type": "string", "format": "binary"}
    schema["if"] = {"properties": {"avatarAction": {"const": "replace"}}}
    schema["then"] = {"required": ["avatar"]}
    schema["else"] = {"not": {"required": ["avatar"]}}
    return {
        "requestBody": {"required": True, "content": {"multipart/form-data": {"schema": schema}}}
    }


async def _bounded_chunks(request: Request) -> AsyncGenerator[bytes, None]:
    total = 0
    async for chunk in request.stream():
        total += len(chunk)
        if total > _MAX_REQUEST:
            raise AvatarRequestTooLargeError
        yield chunk


class _AvatarParser(MultiPartParser):
    complete = False

    def on_headers_finished(self) -> None:
        # python-multipart strips legacy Windows paths; apply the filename policy first.
        disposition = self._current_part.content_disposition
        if disposition and b"\\" in disposition:
            header = Message()
            header["Content-Disposition"] = disposition.decode("latin-1")
            filename = header.get_filename()
            if filename is not None:
                try:
                    validate_upload_filename(filename)
                except UploadValidationError:
                    raise invalid_form("avatar") from None
        try:
            super().on_headers_finished()
        except MultiPartException:
            # Starlette has already decoded the field name when a part count is exceeded.
            key = self._current_part.field_name
            raise invalid_form(
                key if key in {"name", "contactInfo", "avatarAction", "avatar"} else ""
            ) from None

    def on_end(self) -> None:
        self.complete = True


def _validate(form: FormData) -> tuple[AvatarFields, tuple[BinaryIO, str] | None]:
    values: dict[str, str] = {}
    file = None
    for key, value in form.multi_items():
        if key == "avatar":
            if file is not None or not isinstance(value, UploadFile):
                raise invalid_form("avatar")
            file = (value.file, value.filename or "")
        elif key in {"name", "contactInfo", "avatarAction"}:
            if key in values or not isinstance(value, str):
                raise invalid_form(key)
            values[key] = value
        else:
            raise invalid_form()
    try:
        fields = AvatarFields.model_validate(values)
    except ValidationError as exc:
        raise RequestValidationError(
            [
                {"loc": ("body", *error["loc"]), "msg": error["msg"], "type": error["type"]}
                for error in exc.errors()
            ]
        ) from None
    if (fields.avatar_action == "replace") != (file is not None):
        raise invalid_form("avatar")
    return fields, file


@asynccontextmanager
async def avatar_form(
    request: Request,
) -> AsyncIterator[tuple[AvatarFields, tuple[BinaryIO, str] | None]]:
    """Parse one bounded multipart body and close its spooled file on every exit."""
    content_type = request.headers.get("content-type", "").partition(";")[0].strip().lower()
    if content_type != "multipart/form-data":
        raise invalid_form()
    declared = request.headers.get("content-length")
    if declared is not None:
        if not declared.isascii() or not declared.isdecimal():
            raise invalid_form()
        digits = declared.lstrip("0")
        if len(digits) > len(str(_MAX_REQUEST)) or int(digits or "0") > _MAX_REQUEST:
            raise AvatarRequestTooLargeError
    parser = _AvatarParser(request.headers, _bounded_chunks(request), max_files=1, max_fields=3)
    try:
        form = await parser.parse()
    except MultiPartException:
        raise invalid_form() from None
    try:
        if not parser.complete:
            raise invalid_form()
        yield _validate(form)
    finally:
        with CancelScope(shield=True):
            await form.close()
