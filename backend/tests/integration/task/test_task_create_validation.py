"""``POST /api/v1/tasks``: the request shape and the checks before writing (spec
task-creation "建立請求的形狀", "建立前在平台端再檢查一次", "建立前再驗一次整份設定").

A malformed request is ``422 VALIDATION_FAILED``, an oversized one ``413
TASK_CREATE_REQUEST_TOO_LARGE`` and a well-formed request that breaks a rule ``400
TASK_CREATE_INVALID`` with one ``errors`` item per problem: a path from the form part and
a rule code, never the value or file name that was sent. Nothing is written by any of
them. The outer ``message`` follows ``Accept-Language``.
"""

import json
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.creation_form import (
    TASK_CREATE_PAYLOAD_MAX_BYTES,
    get_task_create_request_limit,
)
from app.modules.task.models import Task
from tests.support.avatars import JPEG, WEBP, png
from tests.support.browser import Browser
from tests.support.profile import assert_error
from tests.support.task_create import (
    MARKDOWN,
    PDF,
    FilePart,
    assert_nothing_written,
    config_for,
    form_parts,
    payload,
    row_counts,
    send_create,
)
from tests.support.task_list import sign_in

pytestmark = pytest.mark.integration


def _invalid(response: httpx.Response) -> list[tuple[str, str, str]]:
    """Assert a ``400 TASK_CREATE_INVALID`` and return its ``(location, field, code)`` items."""
    body: dict[str, Any] = response.json()
    assert (response.status_code, body["code"]) == (400, "TASK_CREATE_INVALID"), response.text
    assert (body["success"], body["data"]) == (False, None)
    assert all(item["message"] for item in body["errors"])
    return [(item["location"], item["field"], item["code"]) for item in body["errors"]]


@pytest.fixture
async def member(client: httpx.AsyncClient, account_db: AsyncSession) -> Browser:
    return await sign_in(client, account_db, "a@example.com")


@pytest.fixture
def uploads(tmp_path: Path) -> Path:
    return tmp_path / "uploads"


@pytest.mark.parametrize("key", [None, "abc"])
async def test_a_missing_or_malformed_idempotency_key_is_invalid(
    member: Browser, account_db: AsyncSession, uploads: Path, key: str | None
) -> None:
    """Scenario: 缺少或寫錯重送識別."""
    response = await send_create(member, key=key, omit_key=key is None)

    body = assert_error(response, 422, "VALIDATION_FAILED")
    assert [(e["location"], e["field"]) for e in body["errors"]] == [("header", "Idempotency-Key")]
    await assert_nothing_written(account_db, uploads)


@pytest.mark.parametrize(
    ("parts", "field"),
    [
        ([("annotatorAttachments", ("guide.pdf", PDF, "application/pdf"))], "payload"),
        (form_parts() + form_parts(), "payload"),
        (form_parts("{not json"), "payload"),
        (form_parts(payload(status="published")), "payload.status"),
        (form_parts(payload(samplingValue=True)), "payload.samplingValue"),
        (form_parts() + [("datasetFile", ("data.csv", b"text", "text/csv"))], ""),
    ],
    ids=["no payload", "two payloads", "not json", "extra field", "boolean", "extra part"],
)
async def test_a_payload_that_breaks_the_contract_is_invalid(
    member: Browser,
    account_db: AsyncSession,
    uploads: Path,
    parts: list[Any],
    field: str,
) -> None:
    """Scenario: payload 不合契約."""
    response = await send_create(member, parts=parts)

    body = assert_error(response, 422, "VALIDATION_FAILED")
    assert body["errors"]
    assert {(e["location"], e["field"]) for e in body["errors"]} == {("body", field)}
    await assert_nothing_written(account_db, uploads)


def _json_part(text: bytes, content_type: str = "application/json") -> list[Any]:
    return [("payload", ("blob", text, content_type))]


async def test_a_payload_sent_as_a_json_file_part_is_accepted(
    member: Browser, account_db: AsyncSession
) -> None:
    """Scenario: the generated client sends payload as a Blob part named blob."""
    response = await send_create(member, parts=_json_part(json.dumps(payload()).encode()))

    assert response.status_code == 201, response.text
    assert (await row_counts(account_db))[Task.__tablename__] == 1


async def test_a_payload_file_part_that_is_not_json_is_invalid(
    member: Browser, account_db: AsyncSession, uploads: Path
) -> None:
    """Scenario: payload as a file part of another content type."""
    parts = _json_part(json.dumps(payload()).encode(), "text/plain")
    response = await send_create(member, parts=parts)

    body = assert_error(response, 422, "VALIDATION_FAILED")
    assert {(e["location"], e["field"]) for e in body["errors"]} == {("body", "payload")}
    await assert_nothing_written(account_db, uploads)


async def test_an_oversized_payload_file_part_fails_like_the_text_field(
    member: Browser, account_db: AsyncSession, uploads: Path
) -> None:
    """Scenario: both forms of an over-limit payload give the same error."""
    big = json.dumps(payload(name="x" * TASK_CREATE_PAYLOAD_MAX_BYTES)).encode()
    as_file = await send_create(member, parts=_json_part(big))
    as_text = await send_create(member, parts=form_parts(big.decode()))

    file_body = assert_error(as_file, 422, "VALIDATION_FAILED")
    text_body = assert_error(as_text, 422, "VALIDATION_FAILED")
    assert file_body["errors"] == text_body["errors"]
    await assert_nothing_written(account_db, uploads)


async def test_an_attachment_name_with_a_path_is_invalid(
    member: Browser, account_db: AsyncSession, uploads: Path
) -> None:
    """Scenario: 附件檔名不合法."""
    response = await send_create(member, files=[("annotatorAttachments", "../evil.pdf", PDF)])

    body = assert_error(response, 422, "VALIDATION_FAILED")
    assert [(e["location"], e["field"]) for e in body["errors"]] == [
        ("body", "annotatorAttachments")
    ]
    assert "evil" not in response.text
    await assert_nothing_written(account_db, uploads)


@pytest.fixture
def small_limit(app: FastAPI) -> Iterator[int]:
    """Lower the total request size so one byte over it is cheap to send."""
    limit = 4096
    # nosemgrep: label-suite-test-dependency-overrides -- T6 the size limit is configuration
    app.dependency_overrides[get_task_create_request_limit] = lambda: limit
    yield limit
    # nosemgrep: label-suite-test-dependency-overrides -- T6 the size limit is configuration
    app.dependency_overrides.pop(get_task_create_request_limit, None)


async def test_a_request_over_the_total_size_is_too_large(
    member: Browser, account_db: AsyncSession, uploads: Path, small_limit: int
) -> None:
    """Scenario: 請求超過總量上限 (one byte over a lowered limit)."""
    empty: list[FilePart] = [("annotatorAttachments", "a.pdf", b"")]
    overhead = len(httpx.Request("POST", "http://t/", files=form_parts(None, empty)).read())
    filler = b"%PDF-" + b"x" * (small_limit - overhead - 5)
    exact = await send_create(member, files=[("annotatorAttachments", "a.pdf", filler)])
    over = await send_create(member, files=[("annotatorAttachments", "a.pdf", filler + b"x")])

    assert exact.status_code != 413, exact.text
    assert_error(over, 413, "TASK_CREATE_REQUEST_TOO_LARGE")


async def test_a_request_over_the_total_size_writes_nothing(
    member: Browser, account_db: AsyncSession, uploads: Path, small_limit: int
) -> None:
    files: list[FilePart] = [("annotatorAttachments", "a.pdf", PDF + b"x" * small_limit)]

    assert_error(await send_create(member, files=files), 413, "TASK_CREATE_REQUEST_TOO_LARGE")
    await assert_nothing_written(account_db, uploads)


@pytest.mark.parametrize("value", [100, 0, -3])
async def test_the_platform_refuses_a_sample_out_of_range(
    member: Browser, account_db: AsyncSession, uploads: Path, value: int
) -> None:
    """Scenario: 平台端擋下不在範圍內的抽樣筆數 (the platform half of 03-02-S185)."""
    response = await send_create(member, payload(datasetRecordCount=100, samplingValue=value))

    assert _invalid(response) == [("body", "payload.samplingValue", "out_of_range")]
    await assert_nothing_written(account_db, uploads)


async def test_the_platform_accepts_a_sample_below_the_record_count(member: Browser) -> None:
    response = await send_create(member, payload(datasetRecordCount=100, samplingValue=99))

    assert response.status_code == 201, response.text


async def test_the_platform_refuses_a_first_step_choice_that_breaks_a_rule(
    member: Browser, account_db: AsyncSession, uploads: Path
) -> None:
    """Scenario: 平台端擋下不合規則的第一步選擇."""
    two = ["single_label", "multi_label"]
    outside = ["single_label", "free_text"]
    bodies = [
        payload(outputTypes=two, config=config_for("single_item", two)),
        payload(outputTypes=outside, config=config_for("single_item", outside)),
        payload(inputType="item_pair", config=config_for("item_pair", ["single_label"])),
    ]

    codes = [[code for _, _, code in _invalid(await send_create(member, b))] for b in bodies]

    assert codes == [
        ["single_selection_exceeded"],
        ["output_outside_category"],
        ["input_count_mismatch"],
    ]
    await assert_nothing_written(account_db, uploads)


async def test_errors_never_echo_what_was_sent(
    member: Browser, account_db: AsyncSession, uploads: Path
) -> None:
    """Scenario: 錯誤不回送來的值."""
    body = payload(name="CANARY-NAME-4417" + "x" * 85, datasetRecordCount=5000, samplingValue=73519)
    files: list[FilePart] = [("annotatorAttachments", "gold-answers-8830.gif", b"GIF89a")]

    response = await send_create(member, body, files)

    assert _invalid(response) == [
        ("body", "payload.name", "too_long"),
        ("body", "payload.samplingValue", "out_of_range"),
        ("body", "annotatorAttachments.0", "unsupported_format"),
    ]
    for word in ("CANARY-NAME-4417", "gold-answers-8830", "73519"):
        assert word not in response.text
    await assert_nothing_written(account_db, uploads)


@pytest.mark.parametrize(
    ("body", "files", "expected"),
    [
        (
            None,
            [("annotatorAttachments", "a.gif", b"GIF89a")],
            ("annotatorAttachments.0", "unsupported_format"),
        ),
        (
            None,
            [("annotatorAttachments", "a.pdf", b"plain text")],
            ("annotatorAttachments.0", "unsupported_format"),
        ),
        (
            None,
            [("reviewerAttachments", "empty.md", b"")],
            ("reviewerAttachments.0", "unsupported_format"),
        ),
        (
            None,
            [("annotatorAttachments", "big.png", png(size=20_971_521))],
            ("annotatorAttachments.0", "too_large"),
        ),
        (
            None,
            [("annotatorAttachments", f"g{i}.pdf", PDF) for i in range(11)],
            ("annotatorAttachments", "too_many_attachments"),
        ),
        (
            payload(reviewerGuidelineText="字" * 10_001),
            [],
            ("payload.reviewerGuidelineText", "too_long"),
        ),
    ],
    ids=["gif", "pdf header", "empty md", "over 20 MB", "eleven files", "long text"],
)
async def test_the_platform_refuses_attachments_and_texts_that_break_a_rule(
    member: Browser,
    account_db: AsyncSession,
    uploads: Path,
    body: dict[str, Any] | None,
    files: list[FilePart],
    expected: tuple[str, str],
) -> None:
    """Scenario: 平台端擋下不合規則的附件."""
    response = await send_create(member, body, files)

    assert _invalid(response) == [("body", *expected)]
    await assert_nothing_written(account_db, uploads)


async def test_the_accepted_attachment_formats(member: Browser) -> None:
    """Scenario: 接受的附件格式."""
    contents = [
        ("guide.pdf", PDF),
        ("guide.PNG", png()),
        ("guide.jpg", JPEG),
        ("guide.jpeg", JPEG),
        ("guide.webp", WEBP),
        ("guide.md", MARKDOWN),
        ("guide.markdown", MARKDOWN),
    ]
    files: list[FilePart] = [
        (group, name, content)
        for group in ("annotatorAttachments", "reviewerAttachments")
        for name, content in contents
    ]

    response = await send_create(member, files=files)

    assert response.status_code == 201, response.text


async def test_the_whole_configuration_is_checked_again(
    member: Browser, account_db: AsyncSession, uploads: Path
) -> None:
    """Scenario: 建立前再驗一次整份設定."""
    config = config_for("single_item", ["multi_label"])
    config["outputs"][0]["config"]["label_options"] = [
        {"id": "a", "name": "A", "color": "#10B981", "children": [{"id": "b", "name": "B"}]}
    ]

    problems = _invalid(
        await send_create(member, payload(outputTypes=["multi_label"], config=config))
    )

    assert ("body", "payload.config.outputs.0.config.label_options.0.color", "branch_color") in (
        problems
    )
    await assert_nothing_written(account_db, uploads)


async def test_an_entity_source_record_without_its_source_is_refused(member: Browser) -> None:
    """Scenario: 實體來源記錄與選擇不一致時建立被擋下."""
    config = config_for("single_item", ["relation_identification"])
    config["outputs"][0]["config"]["source_output"] = "entity_recognition"
    body = payload(categories=["sequence"], outputTypes=["relation_identification"], config=config)

    problems = _invalid(await send_create(member, body))

    assert ("body", "payload.config.outputs.0.config.source_output", "source_mismatch") in (
        problems
    )


async def test_a_configuration_of_other_output_types_is_refused(member: Browser) -> None:
    """Scenario: 設定與第一步的選擇不符時建立被擋下."""
    problems = _invalid(
        await send_create(member, payload(config=config_for("single_item", ["multi_label"])))
    )

    assert any(
        field.startswith("payload.config") and code == "selection_mismatch"
        for _, field, code in problems
    )


@pytest.mark.parametrize(
    ("locale", "message"),
    [("zh-TW", "建立任務的內容沒有通過檢查。"), ("en", "The task content didn't pass the checks.")],
)
async def test_the_outer_message_follows_the_language(
    member: Browser, locale: str, message: str
) -> None:
    response = await send_create(
        member, payload(samplingValue=0), headers={"Accept-Language": locale}
    )

    assert response.json()["message"] == message
    assert response.headers["content-language"] == locale
    assert response.json()["errors"][0]["message"] == (
        "Must be at least 1 and less than datasetRecordCount"
    )
