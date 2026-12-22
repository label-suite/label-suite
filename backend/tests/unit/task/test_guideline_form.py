"""Unit tests for ``guideline_form``, the bounded multipart reader of one ``payload`` part and
the two guideline attachment groups (task-members-settings design D4).

New Task and the guideline save read the same shape: exactly one ``payload`` part, which
validates as the caller's request model, and at most ten ``annotatorAttachments`` and ten
``reviewerAttachments``. An undeclared part, a second ``payload`` and an unsafe file name
are the same ``422`` problem and never echo the part name or file name that was sent; more
than twenty attachments is refused the same way. The request is built in memory, so no
application or database is needed.
"""

import hashlib
import json
from collections.abc import Sequence

import pytest
from fastapi import Request
from fastapi.exceptions import RequestValidationError

from app.core.errors import AppError
from app.core.schemas import RequestModel
from app.modules.task.errors import TaskSettingsRequestTooLargeError
from app.modules.task.multipart_form import (
    FormLimits,
    attachment_groups,
    get_guideline_form_limits,
    guideline_form,
)

CANARY = "canary-7f3e"

Part = tuple[str, str, bytes, str]
"""A file part: field name, file name, content and content type."""


class Note(RequestModel):
    """A stand-in ``payload`` model."""

    note: str


BOUNDARY = "guideline-form-boundary"


def _body(payload: Sequence[str], parts: Sequence[Part]) -> bytes:
    chunks: list[bytes] = []
    for value in payload:
        chunks.append(
            f'--{BOUNDARY}\r\nContent-Disposition: form-data; name="payload"\r\n\r\n'.encode()
            + value.encode()
            + b"\r\n"
        )
    for name, filename, content, kind in parts:
        head = (
            f"--{BOUNDARY}\r\n"
            f'Content-Disposition: form-data; name="{name}"; filename="{filename}"\r\n'
            f"Content-Type: {kind}\r\n\r\n"
        )
        chunks.append(head.encode() + content + b"\r\n")
    chunks.append(f"--{BOUNDARY}--\r\n".encode())
    return b"".join(chunks)


def _request(payload: Sequence[str], parts: Sequence[Part]) -> Request:
    body = _body(payload, parts)
    sent = False

    async def receive() -> dict[str, object]:
        nonlocal sent
        if sent:
            return {"type": "http.disconnect"}
        sent = True
        return {"type": "http.request", "body": body, "more_body": False}

    headers = [
        (b"content-type", f"multipart/form-data; boundary={BOUNDARY}".encode()),
        (b"content-length", str(len(body)).encode()),
    ]
    scope = {"type": "http", "method": "PUT", "path": "/", "headers": headers, "query_string": b""}
    return Request(scope, receive)


def _pdf(name: str, group: str = "annotatorAttachments", content: bytes = b"%PDF-1.4") -> Part:
    return (group, name, content, "application/pdf")


async def _read(
    payload: Sequence[str],
    parts: Sequence[Part],
    *,
    too_large: type[AppError] = TaskSettingsRequestTooLargeError,
    limits: FormLimits | None = None,
) -> tuple[Note, list[tuple[str, int, str, bytes, str]]]:
    async with guideline_form(
        _request(payload, parts),
        Note,
        limits=limits or get_guideline_form_limits(),
        too_large=too_large,
    ) as form:
        return form.fields, [
            (item.group, item.index, item.filename, item.stream.read(), item.sha256)
            for item in form.attachments
        ]


def _assert_refused_without_echo(error: RequestValidationError) -> None:
    problems = error.errors()
    assert problems
    assert all(problem["msg"] == "Invalid form data" for problem in problems)
    assert CANARY not in json.dumps(problems, default=str)


async def test_the_payload_and_both_groups_are_read_in_order() -> None:
    fields, attachments = await _read(
        [json.dumps({"note": "hello"})],
        [
            _pdf("a.pdf", content=b"one"),
            _pdf("b.pdf", content=b"two"),
            _pdf("r.pdf", "reviewerAttachments", b"three"),
        ],
    )

    assert fields == Note(note="hello")
    assert attachments == [
        ("annotatorAttachments", 0, "a.pdf", b"one", hashlib.sha256(b"one").hexdigest()),
        ("annotatorAttachments", 1, "b.pdf", b"two", hashlib.sha256(b"two").hexdigest()),
        ("reviewerAttachments", 0, "r.pdf", b"three", hashlib.sha256(b"three").hexdigest()),
    ]


async def test_ten_attachments_in_each_group_are_read() -> None:
    parts = [_pdf(f"a{i}.pdf") for i in range(10)]
    parts += [_pdf(f"r{i}.pdf", "reviewerAttachments") for i in range(10)]

    _fields, attachments = await _read([json.dumps({"note": ""})], parts)

    assert len(attachments) == 20


async def test_more_than_twenty_attachments_are_refused() -> None:
    parts = [_pdf(f"a{i}.pdf") for i in range(11)]
    parts += [_pdf(f"{CANARY}-{i}.pdf", "reviewerAttachments") for i in range(10)]

    with pytest.raises(RequestValidationError) as caught:
        await _read([json.dumps({"note": ""})], parts)

    _assert_refused_without_echo(caught.value)


async def test_an_undeclared_part_is_refused_without_its_name() -> None:
    with pytest.raises(RequestValidationError) as caught:
        await _read([json.dumps({"note": ""})], [_pdf("a.pdf", group=f"{CANARY}Attachments")])

    _assert_refused_without_echo(caught.value)


async def test_a_second_payload_is_refused() -> None:
    with pytest.raises(RequestValidationError) as caught:
        await _read([json.dumps({"note": ""}), json.dumps({"note": CANARY})], [])

    _assert_refused_without_echo(caught.value)


@pytest.mark.parametrize(
    "name", [f"../{CANARY}.pdf", f"dir\\{CANARY}.pdf", f"{CANARY}:x.pdf", f"{CANARY}\t.pdf"]
)
async def test_an_unsafe_file_name_is_refused_without_the_name(name: str) -> None:
    with pytest.raises(RequestValidationError) as caught:
        await _read([json.dumps({"note": ""})], [_pdf(name)])

    _assert_refused_without_echo(caught.value)


async def test_a_payload_that_does_not_match_the_model_names_only_declared_paths() -> None:
    with pytest.raises(RequestValidationError) as caught:
        await _read([json.dumps({"note": "", CANARY: 1})], [])

    locs = [problem["loc"] for problem in caught.value.errors()]
    assert locs == [("body", "payload")]


async def test_content_over_the_total_raises_the_callers_too_large_error() -> None:
    limits = FormLimits((attachment_groups(8),), payload_max_bytes=64)

    with pytest.raises(TaskSettingsRequestTooLargeError):
        await _read([json.dumps({"note": ""})], [_pdf("a.pdf", content=b"x" * 400)], limits=limits)
