"""Changes of the source files that are refused as a whole, and what the refusal says.

Spec task-dataset-replacement "資料集至少留一個檔案", "新檔案要分類與審查才能儲存",
"拿錯誤問不出哪一欄受保護", "對話串的子欄位看換檔之後的全部檔案",
"有已匯入的檔案時不能換資料列來源", "上限把保留的檔案算進去" and "儲存前先說會重設什麼";
api-contract §updateTaskDataset 錯誤. Every test compares everything a change may write with what
was there before it.
"""

from collections.abc import AsyncIterator, Sequence
from dataclasses import replace
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.dataset.classification import FileClassification, FileReview
from app.modules.task.creation_form import dataset_file_groups
from app.modules.task.dataset_form import get_task_dataset_form_limits
from app.modules.task.multipart_form import FormLimits
from tests.factories.datasets import SourceFile, source_file
from tests.factories.tasks import add_draft_without_dataset, add_membership
from tests.support.browser import Browser
from tests.support.dataset_change import Draft, create_draft, problems_of, state_of
from tests.support.profile import assert_error
from tests.support.task_create import PDF
from tests.support.task_create_dataset import plain_file
from tests.support.task_list import sign_in, user_id_of

pytestmark = pytest.mark.integration

type Found = list[tuple[str, str]]
THREAD = {"column": "turns", "text": "text", "speaker": "speaker", "turnId": None, "replyTo": None}


@pytest.fixture
async def leader(audit_client: httpx.AsyncClient, audit_db: AsyncSession) -> Browser:
    return await sign_in(audit_client, audit_db, "leader@example.com")


def _guarded(rows: int = 2, **changes: Any) -> SourceFile:
    """Return a file with a public ``text`` and ``note`` and a protected ``label``."""
    records = [{"text": f"t {n}", "note": "n", "label": "CANARY"} for n in range(rows)]
    return source_file(records, **{"public": ["text", "note"], "answer": ["label"], **changes})


@pytest.fixture
async def draft(leader: Browser) -> Draft:
    return await create_draft(leader, [_guarded()])


@pytest.fixture
async def unchanged(draft: Draft, audit_db: AsyncSession, tmp_path: Path) -> AsyncIterator[None]:
    """Compare everything a change may write before and after the test."""
    before = await state_of(audit_db, draft.id, tmp_path / "uploads")
    yield
    assert await state_of(audit_db, draft.id, tmp_path / "uploads") == before


# --- which files stay -----------------------------------------------------------------


@pytest.mark.parametrize(
    ("kept", "count", "changes", "problems"),
    [
        ([], 0, {}, [("payload.dataset", "dataset_required")]),
        ([1], 0, {}, [("payload.dataset", "dataset_unchanged")]),
        ([2], 1, {}, [("payload.dataset.keptSources", "unknown_source")]),
        ([1, 1], 1, {}, [("payload.dataset.keptSources", "unknown_source")]),
        ([1], 1, {"rowSource": ["data"]}, [("payload.rowSource", "row_source_fixed")]),
        ([1], 10, {}, [("payload.dataset", "too_many_files")]),
        ([1], 1, {"name": ""}, [("payload.name", "blank")]),
    ],
    ids=["none", "all", "unknown", "twice", "row-source", "files", "name"],
)
@pytest.mark.usefixtures("unchanged")
async def test_the_files_that_stay(
    draft: Draft, kept: Sequence[int], count: int, changes: dict[str, Any], problems: Found
) -> None:
    """Scenarios: 資料集至少要留一個 (the platform's half of [03-03-S95]); 檔案清單沒有改變;
    繞過畫面換來源; 檔案數與合計大小."""
    response = await draft.replace(kept, [_guarded()] * count, **changes)

    assert problems_of(response) == problems


async def test_a_draft_without_a_dataset_stays_without_one(
    leader: Browser, audit_db: AsyncSession, tmp_path: Path
) -> None:
    """Scenario: 繞過畫面送出沒有檔案的儲存."""
    user = await user_id_of(audit_db, "leader@example.com")
    draft = Draft(leader, (await add_draft_without_dataset(audit_db, user)).id)
    before = await state_of(audit_db, draft.id, tmp_path / "uploads")

    refused = await draft.replace([], name="Renamed")

    assert problems_of(refused) == [("payload.dataset", "dataset_required")]
    assert await state_of(audit_db, draft.id, tmp_path / "uploads") == before


@pytest.mark.usefixtures("unchanged")
async def test_a_save_nobody_confirmed(draft: Draft) -> None:
    """Scenario: 沒有確認的換檔被拒絕; it is told before a file is read, and after the rest."""
    broken = replace(_guarded(), content=b"not json")

    refused = await draft.replace([1], [broken], acknowledgeResets=False)
    assert_error(refused, 409, "TASK_SETTINGS_RESET_UNCONFIRMED")
    both = await draft.replace([1], [broken], acknowledgeResets=False, name="")
    assert problems_of(both) == [("payload.name", "blank")]


# --- the new files --------------------------------------------------------------------


@pytest.mark.parametrize(
    ("change", "problems"),
    [
        (
            {"classification": FileClassification(("text", "note"))},
            [("payload.dataset.files.0.classification", "unclassified_column")],
        ),
        (
            {"review": FileReview("deidentified_before_upload", " ")},
            [("payload.dataset.files.0.review.basis", "blank")],
        ),
        (
            {"classification": FileClassification(("note",), other=("text", "label"))},
            [("payload.dataset.files.0.classification.other.0", "role_not_public")],
        ),
        ({"name": "b.csv"}, [("datasetFiles.0", "unsupported_format")]),
        ({"content": b"[{"}, [("datasetFiles.0", "invalid_json")]),
        (
            {"content": b'[{"text":"a","note":"b","label":1},{"text":"","note":"b","label":1}]'},
            [("datasetFiles.0.records.2", "missing_value")],
        ),
        ({"evidence": ("e.pdf", b"no pdf")}, [("reviewEvidence.0", "unsupported_format")]),
        ({"evidence": ("e.exe", PDF)}, [("reviewEvidence.0", "unsupported_format")]),
    ],
    ids=["kinds", "review", "input", "name", "json", "value", "document", "document-name"],
)
@pytest.mark.usefixtures("unchanged")
async def test_a_new_file_that_cannot_be_used(
    draft: Draft, change: dict[str, Any], problems: Found
) -> None:
    """Scenario: 繞過畫面也要分類與審查."""
    response = await draft.replace([1], [replace(_guarded(), **change)])

    assert problems_of(response) == problems
    assert "CANARY" not in response.text and "label" not in response.text


@pytest.mark.usefixtures("unchanged")
async def test_parts_that_do_not_belong_together(draft: Draft) -> None:
    revision, parts = await draft.request([1], [replace(_guarded(), evidence=("e.pdf", PDF))])
    for name in ("datasetFiles", "reviewEvidence"):
        fewer = [part for part in parts if part[0] != name]
        problems = problems_of(await draft.send(revision, fewer))
        assert ("payload.dataset", "incomplete_dataset") in problems or problems == [
            ("payload.dataset.files.0.review.evidenceIndex", "evidence_mismatch")
        ]
    alone = await draft.request([1])
    stray = await draft.send(alone[0], [*alone[1], parts[-1]])
    assert ("payload.dataset", "incomplete_dataset") in problems_of(stray)


async def test_too_few_records_are_left(
    leader: Browser, audit_db: AsyncSession, tmp_path: Path
) -> None:
    """[03-03-S384] Scenario: 平台數出來少於兩筆時不能換檔案 (the platform's half)."""
    draft = await create_draft(leader, [plain_file(1), plain_file(3)])
    assert (await draft.impact([], files=1, records=3)).status_code == 200
    before = await state_of(audit_db, draft.id, tmp_path / "uploads")

    assert problems_of(await draft.replace([], [plain_file(1)])) == [
        ("datasetFiles", "too_few_records")
    ]
    assert problems_of(await draft.replace([1])) == [("datasetFiles", "too_few_records")]
    assert await state_of(audit_db, draft.id, tmp_path / "uploads") == before
    assert (await draft.replace([1], [plain_file(1)])).status_code == 200


# --- no error tells which column is protected -----------------------------------------


def _uses(name: str) -> list[dict[str, Any]]:
    thread = {**dict.fromkeys(("speaker", "turnId", "replyTo")), "column": name, "text": "text"}
    return [
        {"fieldRoles": {"text": "input", name: "evidence"}},
        {"listTitle": name},
        {"threadFields": thread},
        {"fieldRoles": {"text": "input", name: "input"}, "threadFields": thread},
    ]


@pytest.mark.usefixtures("unchanged")
async def test_a_protected_column_and_none_get_one_answer(
    draft: Draft, audit_db: AsyncSession
) -> None:
    """Scenario: 不存在與受保護的欄位得到同一個答案."""
    told = []
    user = await user_id_of(audit_db, "leader@example.com")
    for as_annotator in (False, True):
        if as_annotator:
            await add_membership(audit_db, task_id=draft.id, user_id=user, task_role="annotator")
        for name in ("label", "ghost"):
            answers = [await draft.replace([1], [_guarded()], **use) for use in _uses(name)]
            for answer in answers:
                assert "not_a_column" in {code for _, code in problems_of(answer)}
                assert name not in answer.text and "CANARY" not in answer.text
            told.append([answer.json()["errors"] for answer in answers])

    assert told == [told[0]] * 4


@pytest.mark.parametrize("change", ["less", "more", "renamed"])
@pytest.mark.usefixtures("unchanged")
async def test_a_file_with_other_columns(draft: Draft, change: str) -> None:
    """Scenario: 追加的檔案欄位不同; it only says that they differ."""
    record = {"text": "t", "note": "n", "label": "x"}
    if change != "more":
        del record["label"]
    if change != "less":
        record["other"] = "x"
    other = [name for name in record if name in ("label", "other")]
    file = source_file([record] * 2, public=["text", "note"], other=other)

    response = await draft.replace([1], [file])

    assert problems_of(response) == [("datasetFiles.0", "columns_differ")]


async def test_a_kept_column_without_a_value(
    leader: Browser, audit_db: AsyncSession, tmp_path: Path
) -> None:
    rows = [{"text": "t", "note": note} for note in ("n", None, "")]
    file = source_file(rows, public=["text", "note"])
    draft = await create_draft(leader, [file, file])
    before = await state_of(audit_db, draft.id, tmp_path / "uploads")
    roles = {"text": "evidence", "note": "input"}
    full = source_file([{"text": "t", "note": "n"}], public=["text", "note"])

    response = await draft.replace([2], [full], fieldRoles=roles)

    assert problems_of(response) == [
        ("payload.fieldRoles.1", "missing_value"),
        ("dataset.files.2.records.2", "missing_value"),
        ("dataset.files.2.records.3", "missing_value"),
    ]
    assert await state_of(audit_db, draft.id, tmp_path / "uploads") == before


# --- the fields inside a conversation -------------------------------------------------


def _talk(*names: str) -> SourceFile:
    return source_file([{"turns": [dict.fromkeys(names, "x")]}] * 2, public=["turns"])


async def test_the_fields_of_a_conversation_after_the_change(
    leader: Browser, audit_db: AsyncSession, tmp_path: Path
) -> None:
    """Scenarios: 移除唯一有發言者的檔案; 同時移除與追加."""
    files = [_talk("text", "speaker"), _talk("text")]
    fields = {"fieldRoles": {"turns": "input"}, "threadFields": THREAD}
    draft = await create_draft(leader, files, **fields)
    before = await state_of(audit_db, draft.id, tmp_path / "uploads")
    absent = [("payload.threadFields.speaker", "not_a_column")]

    assert problems_of(await draft.replace([2])) == absent
    assert problems_of(await draft.replace([2], [_talk("text")])) == absent
    assert await state_of(audit_db, draft.id, tmp_path / "uploads") == before
    without = await draft.replace([2], threadFields={**THREAD, "speaker": None})
    assert without.status_code == 200, without.text
    back = await draft.replace([1], [_talk("speaker")], threadFields=THREAD)
    assert back.status_code == 200, back.text


async def test_a_new_file_brings_the_field_that_goes(leader: Browser) -> None:
    fields = {"fieldRoles": {"turns": "input"}, "threadFields": THREAD}
    draft = await create_draft(leader, [_talk("text", "speaker"), _talk("text")], **fields)

    saved = await draft.replace([2], [_talk("speaker")])

    assert saved.status_code == 200, saved.text
    assert saved.json()["data"]["threadFields"] == THREAD


async def test_other_files_may_have_another_row_source(draft: Draft) -> None:
    """Scenario: 移除已匯入的檔案後可以換資料列來源 (the platform's half)."""
    file = source_file(b'{"data":[{"text":"a"},{"text":"b"}]}', public=["text"])

    saved = await draft.replace([], [file], rowSource=["data"], fieldRoles={"text": "input"})

    assert saved.status_code == 200, saved.text
    assert (await draft.dataset())["rowSource"] == ["data"]


# --- the form -------------------------------------------------------------------------


@pytest.mark.usefixtures("unchanged")
async def test_a_form_of_another_shape(draft: Draft) -> None:
    revision, parts = await draft.request([1], [_guarded()])
    payload = parts[0]
    eleven = [payload, *[parts[1]] * 11]
    stray = [*parts, ("annotatorAttachments", ("a.pdf", PDF, "application/pdf"))]
    broken = [("payload", (None, b"{", "application/json"))]
    for wrong in (eleven, stray, broken, parts[1:], [payload, *parts]):
        assert_error(await draft.send(revision, wrong), 422, "VALIDATION_FAILED")
    nul = await draft.replace([1], [_guarded()], name="a\x00b", listTitle="x\x00")
    errors = assert_error(nul, 422, "VALIDATION_FAILED")["errors"]
    assert {(e["field"], e["code"]) for e in errors} == {
        ("payload.name", "invalid_characters"),
        ("payload.listTitle", "invalid_characters"),
    }


@pytest.mark.usefixtures("unchanged")
async def test_a_file_over_a_limit_ends_the_reading(app: FastAPI, draft: Draft) -> None:
    def limits() -> FormLimits:
        groups = dataset_file_groups(
            dataset_max_bytes=300, dataset_file_max_bytes=200, evidence_max_bytes=20
        )
        return FormLimits(groups, payload_max_bytes=4_096)

    assert get_task_dataset_form_limits().content_max_bytes == 602 * 1024 * 1024
    # nosemgrep: label-suite-test-dependency-overrides -- T4 smaller limits, not another behaviour
    app.dependency_overrides[get_task_dataset_form_limits] = limits
    try:
        small, large = [replace(_guarded(), content=b"[" + b" " * n + b"]") for n in (160, 210)]
        answers = [
            await draft.replace([1], [large]),
            await draft.replace([1], [small, small]),
            await draft.replace([1], [replace(small, evidence=("e.pdf", PDF))]),
        ]
        huge = await draft.replace([1], [small], name="x" * 5_000)
    finally:
        # nosemgrep: label-suite-test-dependency-overrides -- T4 smaller limits
        app.dependency_overrides.pop(get_task_dataset_form_limits)

    assert [problems_of(answer) for answer in answers] == [
        [("datasetFiles.0", "too_large")],
        [("datasetFiles", "total_too_large")],
        [("reviewEvidence.0", "too_large")],
    ]
    assert_error(huge, 413, "TASK_SETTINGS_REQUEST_TOO_LARGE")
