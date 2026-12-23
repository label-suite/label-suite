"""``POST /api/v1/tasks`` with a dataset that is refused (spec task-creation, dataset-ingestion;
api-contract §createTask 錯誤).

Each problem is a position and a code. Every file here names its columns, values, file names
and reasons with ``CANARY``, so an answer or a log line that repeats any of them fails, in
both languages; and each refusal leaves no row and no file.
"""

import io
import json
from collections.abc import Callable
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.modules.task.service.problems import DATASET_PROBLEM_MESSAGES
from tests.factories.datasets import SourceFile, source_file
from tests.support.browser import Browser
from tests.support.task_create_dataset import (
    assert_no_canary,
    assert_nothing_left,
    canary_request,
    plain_file,
    problems_of,
    send_dataset,
)
from tests.support.task_list import sign_in

pytestmark = pytest.mark.integration

COL = "CANARY-COL"
ROLES = {COL: "input"}


def _file(records: Any, **kinds: Any) -> SourceFile:
    """Return a file whose one public column, file name and reasons are canaries."""
    return source_file(
        records, **{"public": [COL], "basis": "CANARY basis", "name": "CANARY.json", **kinds}
    )


GOOD = _file([{COL: "a"}, {COL: "b"}])


def _records(*records: str) -> bytes:
    return ("[" + ",".join(records) + "]").encode()


@pytest.fixture
async def member(audit_client: httpx.AsyncClient, audit_db: AsyncSession) -> Browser:
    return await sign_in(audit_client, audit_db, "a@example.com")


type Refuse = Callable[..., Any]


@pytest.fixture
def refused(
    member: Browser,
    audit_db: AsyncSession,
    tmp_path: Path,
    app: FastAPI,
    capture_logs: Callable[[Settings], io.StringIO],
) -> Refuse:
    """Return a function that sends a creation in both languages and checks the refusal."""
    logs = capture_logs(app.state.settings.model_copy(update={"log_level": "DEBUG"}))

    async def send(files: list[SourceFile], **fields: Any) -> list[tuple[str, str]]:
        found = []
        for locale in ("en", "zh-TW"):
            response = await send_dataset(
                member,
                files,
                headers={"Accept-Language": locale},
                **{"fieldRoles": ROLES, **fields},
            )
            assert response.headers["Content-Language"] == locale
            assert_no_canary(response)
            found.append(problems_of(response))
        assert found[0] == found[1]
        assert "CANARY" not in logs.getvalue()
        await assert_nothing_left(audit_db, tmp_path / "uploads")
        return found[0]

    return send


# --- declarations ----------------------------------------------------------------------


async def test_an_empty_file_needs_a_review_too(refused: Refuse) -> None:
    """[05-03-S65] Scenario: 空的檔案也要有個資審查."""
    problems = await refused([GOOD, source_file(b"[]", basis=" ", name="CANARY-2.json")])

    assert problems == [("payload.dataset.files.1.review.basis", "blank")]


@pytest.mark.parametrize(
    ("changes", "field", "code"),
    [
        ({"basis": "據" * 501}, "payload.dataset.files.0.review.basis", "too_long"),
        ({"basis": "CANARY\x00"}, "payload.dataset.files.0.review.basis", "invalid_characters"),
        (
            {"outcome": "sensitive_fields_protected"},
            "payload.dataset.files.0.review.outcome",
            "review_contradicts_classification",
        ),
        ({"public": [COL, COL]}, "payload.dataset.files.0.classification.public.1", "duplicate"),
        (
            {"split": ["CANARY-1", "CANARY-2"]},
            "payload.dataset.files.0.classification.split",
            "several_split_columns",
        ),
        ({"name": "CANARY.txt"}, "datasetFiles.0", "unsupported_format"),
        ({"evidence": ("CANARY.exe", b"CANARY")}, "reviewEvidence.0", "unsupported_format"),
        ({"evidence": ("CANARY.md", b"")}, "reviewEvidence.0", "unsupported_format"),
        ({"evidence": ("CANARY.pdf", b"CANARY, no PDF")}, "reviewEvidence.0", "unsupported_format"),
    ],
    ids=[
        "long-reasons",
        "nul-in-reasons",
        "contradiction",
        "named-twice",
        "two-splits",
        "not-json",
        "document-type",
        "empty-document",
        "document-content",
    ],
)
async def test_declarations_that_do_not_hold(
    refused: Refuse, changes: dict[str, Any], field: str, code: str
) -> None:
    """Scenario: 審查不完整或矛盾; Scenario: 分類不完整或互相矛盾 (before a file is read)."""
    assert await refused([_file([{COL: "a"}, {COL: "b"}], **changes)]) == [(field, code)]


async def test_a_document_two_files_claim(member: Browser, audit_db: AsyncSession) -> None:
    dataset = {
        "files": [
            {
                "classification": {"public": ["text"], "answer": [], "split": [], "other": []},
                "review": {
                    "outcome": "no_sensitive_content",
                    "basis": "CANARY",
                    "evidenceIndex": index,
                },
            }
            for index in (0, 0, 5)
        ]
    }
    files = [plain_file(evidence=("CANARY.md", b"CANARY")), plain_file(), plain_file()]

    response = await send_dataset(member, files, dataset=dataset)

    assert problems_of(response) == [
        ("payload.dataset.files.1.review.evidenceIndex", "evidence_mismatch"),
        ("payload.dataset.files.2.review.evidenceIndex", "evidence_mismatch"),
    ]
    assert_no_canary(response)


async def test_what_needs_no_file_is_reported_before_one_is_read(refused: Refuse) -> None:
    problems = await refused(
        [_file(b"CANARY, not JSON", basis="")], name="", samplingValue=0, datasetRecordCount=0
    )

    assert problems == [
        ("payload.name", "blank"),
        ("payload.samplingValue", "out_of_range"),
        ("payload.dataset.files.0.review.basis", "blank"),
    ]


# --- the files -------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("record", "code"),
    [
        ('{"x":{"CANARY-COL":1,"CANARY-COL":2},"CANARY-COL":"a"}', "duplicate_field"),
        ('{"CANARY-COL":1e400}', "unsupported_number"),
        ('{"CANARY-COL":' + "[" * 100 + "]" * 100 + "}", "too_deep"),
    ],
)
async def test_a_record_that_cannot_be_read(refused: Refuse, record: str, code: str) -> None:
    """[03-02-S265] Scenario: 讀不了的紀錄整次拒絕."""
    seventh = _file(_records(*['{"CANARY-COL":"a"}'] * 6, record))

    assert await refused([GOOD, seventh]) == [("datasetFiles.1.records.7", code)]


async def test_what_is_no_record_counts_for_the_place_of_the_next(refused: Refuse) -> None:
    """Scenario: 不是物件的紀錄不影響第幾筆."""
    good, twice = '{"CANARY-COL":"a"}', '{"CANARY-COL":"a","CANARY-COL":"b"}'

    problems = await refused([_file(_records(good, "5", good, twice))])

    assert problems == [("datasetFiles.0.records.4", "duplicate_field")]


async def test_a_name_that_comes_twice_around_the_records(refused: Refuse) -> None:
    """[03-02-S265] Scenario: 紀錄外面的物件有同名欄位."""
    first = _file(b'{"data":[{"CANARY-COL":"a"}]}')
    second = _file(b'{"CANARY-DUP":1,"CANARY-DUP":2,"data":[{"CANARY-COL":"b"}]}')

    assert await refused([first, second], rowSource=["data"]) == [
        ("datasetFiles.1", "duplicate_field")
    ]


@pytest.mark.parametrize(
    ("content", "public", "field", "code"),
    [
        (b'[{"CANARY-COL":"\xa4\xa4"}]', [COL], "datasetFiles.1", "not_utf8"),
        (b" \n", [COL], "datasetFiles.1", "invalid_json"),
        (b'{"CANARY-COL":1}\nCANARY\n', [COL], "datasetFiles.1.records.2", "invalid_json"),
        (b'{"CANARY-COL":[]}', [COL], "datasetFiles.1", "record_source_missing"),
        (
            b'[{"CANARY-COL":"a","CANARY-B":1}]',
            [COL, "CANARY-B"],
            "datasetFiles.1",
            "columns_differ",
        ),
        (
            json.dumps([{"CANARY" * 200: 1}]).encode(),
            [COL],
            "datasetFiles.1",
            "column_name_too_long",
        ),
    ],
    ids=["not-utf8", "blank", "broken-line", "no-list", "other-columns", "long-name"],
)
async def test_a_file_that_cannot_be_used(
    refused: Refuse, content: bytes, public: list[str], field: str, code: str
) -> None:
    """Scenario: 檔案本身讀不了, through the endpoint."""
    assert await refused([GOOD, _file(content, public=public)]) == [(field, code)]


async def test_an_unknown_split_and_a_missing_value_name_the_row_only(refused: Refuse) -> None:
    rows = [
        {COL: "a", "CANARY-S": "test"},
        {COL: "", "CANARY-S": "test"},
        {COL: "c", "CANARY-S": "CANARY"},
    ]

    problems = await refused([_file(rows, split=["CANARY-S"])])

    assert problems == [
        ("datasetFiles.0.records.2", "missing_value"),
        ("datasetFiles.0.records.3", "unknown_split"),
    ]


async def test_a_refused_creation_says_nothing_about_the_protected_data(
    member: Browser, audit_db: AsyncSession, tmp_path: Path
) -> None:
    """Scenario: 帶資料集建立時回應只有總筆數 (the refused half)."""
    files, roles = canary_request()
    content = files[0].content.replace(b'"test"', b'"CANARY-SPLIT"', 1)

    response = await send_dataset(
        member,
        [SourceFile(content, files[0].classification, review=files[0].review)],
        fieldRoles=roles,
    )

    assert problems_of(response) == [("datasetFiles.0.records.1", "unknown_split")]
    assert_no_canary(response)
    await assert_nothing_left(audit_db, tmp_path / "uploads")


# --- columns the request uses ----------------------------------------------------------


@pytest.mark.parametrize(
    ("kind", "fields", "code"),
    [
        ("answer", {"fieldRoles": {"text": "input"}}, "role_not_public"),
        (
            "other",
            {"listTitle": "id", "fieldRoles": {"text": "input", "id": "unused"}},
            "list_title_not_public",
        ),
        (
            "other",
            {
                "fieldRoles": {"text": "input", "turns": "unused"},
                "threadFields": {
                    "column": "turns",
                    "text": "t",
                    "speaker": None,
                    "turnId": None,
                    "replyTo": None,
                },
            },
            "thread_field_not_public",
        ),
    ],
    ids=["role", "list-title", "thread"],
)
async def test_a_column_in_use_that_one_file_protects(
    refused: Refuse, kind: str, fields: dict[str, Any], code: str
) -> None:
    """Scenario: 有用途的欄位標成受保護."""
    column = {"role_not_public": "text", "list_title_not_public": "id"}.get(code, "turns")
    names = ["text", "id", "turns"]
    rows = [{"text": "a", "id": row, "turns": [{"t": "x"}]} for row in (1, 2)]
    first = source_file(rows, public=names, name="CANARY.json")
    kinds: dict[str, Any] = {kind: [column], "public": [n for n in names if n != column]}
    second = source_file(rows, name="CANARY.json", **kinds)

    problems = await refused([first, second], **fields)

    assert problems == [(f"payload.dataset.files.1.classification.{kind}.0", code)]


THREAD = {"column": "utterances", "text": "t", "speaker": None, "turnId": None, "replyTo": None}


@pytest.mark.parametrize(
    ("fields", "field"),
    [
        (
            {"fieldRoles": {"text": "input", "id": "evidence", COL: "evidence"}},
            "payload.fieldRoles.2",
        ),
        (
            {
                "threadFields": {**THREAD, "column": COL},
                "fieldRoles": {"text": "input", COL: "unused"},
            },
            "payload.threadFields.column",
        ),
        (
            {
                "threadFields": {**THREAD, "speaker": COL},
                "fieldRoles": {"text": "input", "utterances": "evidence"},
            },
            "payload.threadFields.speaker",
        ),
    ],
    ids=["role", "thread", "inside-the-thread"],
)
async def test_a_column_in_use_that_no_file_has(
    refused: Refuse, fields: dict[str, Any], field: str
) -> None:
    """Scenario: 有用途的欄位不在檔案裡."""
    rows = [{"text": "a", "id": n, "utterances": [{"t": "x"}, "y"]} for n in (1, 2)]
    file = source_file(rows, public=["text", "id", "utterances"], name="CANARY.json")

    assert await refused([file], **fields) == [(field, "not_a_column")]


async def test_only_an_id_that_a_file_has_can_be_the_list_title_without_a_role(
    refused: Refuse,
) -> None:
    file = source_file([{"text": "a"}, {"text": "b"}], public=["text"], name="CANARY.json")
    fields = {"listTitle": "id", "fieldRoles": {"text": "input", "id": "unused"}}

    assert await refused([file], **fields) == [("payload.listTitle", "not_a_column")]


async def test_a_thread_field_in_any_turn_is_enough(member: Browser) -> None:
    rows = [{"u": [{"t": "x"}]}, {"u": []}, {"u": [{"t": "y"}, {"t": "z", "s": "A"}]}]
    thread = {"column": "u", "text": "t", "speaker": "s", "turnId": None, "replyTo": None}

    response = await send_dataset(
        member,
        [source_file([rows[0], rows[2]], public=["u"])],
        fieldRoles={"u": "input"},
        threadFields=thread,
    )

    assert response.status_code == 201, response.text


async def test_an_empty_file_is_not_asked_for_the_columns(member: Browser) -> None:
    """Scenario: 零筆的檔案不檢查有用途的欄位."""
    response = await send_dataset(member, [plain_file(3), source_file(b"[]")])

    assert response.status_code == 201, response.text
    assert response.json()["data"]["datasetRecordCount"] == 3


async def test_an_unused_column_may_be_absent(member: Browser) -> None:
    response = await send_dataset(
        member, [plain_file()], fieldRoles={"text": "input", "gone": "unused"}
    )

    assert response.status_code == 201, response.text


# --- the sample ------------------------------------------------------------------------


async def test_the_sample_is_compared_with_the_platforms_count(refused: Refuse) -> None:
    """[03-02-S267] Scenario: 總筆數以平台數的為準 (the refused half)."""
    fifty = _file([{COL: row} for row in range(50)])

    problems = await refused([fifty], datasetRecordCount=100, samplingValue=50)

    assert problems == [("payload.samplingValue", "out_of_range")]


async def test_the_sample_is_reported_with_the_files_problems(refused: Refuse) -> None:
    rows = [{COL: "a"}, {COL: ""}, {COL: "c"}]

    problems = await refused([_file(rows)], samplingValue=3)

    assert problems == [
        ("payload.samplingValue", "out_of_range"),
        ("datasetFiles.0.records.2", "missing_value"),
    ]


async def test_too_few_records(refused: Refuse) -> None:
    problems = await refused([_file([{COL: "a"}, "CANARY"]), _file(b"[]", public=[])])

    assert ("datasetFiles", "too_few_records") in problems


def test_every_message_is_fixed_and_names_nothing() -> None:
    for code, message in DATASET_PROBLEM_MESSAGES.items():
        assert message and message.isascii() and "{" not in message, code
