"""What the saves of a draft may read and tell of its imported files, and nothing more (#1200).

The leak scan calls every operation (``test_dataset_leak_scan.py``). Each thing it lets a save
do is one kind of statement or one kind of place; here is what passes, and right next to it
what is still caught (system-design §接上洩漏掃描; Hard Rule 6).
"""

import json
import uuid
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.dataset.models import DatasetImportBatch, DatasetVersion
from app.modules.dataset.models.private_items import DatasetItemPrivate
from app.modules.dataset.repository.json_text import json_member_as_text
from tests.factories.datasets import CANARIES
from tests.support.leak_calls import CALLS, Target, operations
from tests.support.leak_scan import (
    MAY_SELECT,
    Scan,
    forbidden_statement,
    found_in,
    marked_file,
    said_by,
)
from tests.support.leak_scene import DOCUMENT, target_of
from tests.support.publications import ReadyTask, add_team
from tests.support.task_create_dataset import send_dataset
from tests.support.task_list import sign_in

pytestmark = pytest.mark.integration

EMAIL = "leader@example.com"
RECORD = "dataset.files.1.records.2"


@pytest.fixture
async def scene(
    app: FastAPI, audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> tuple[Scan, Target]:
    """A project leader's draft whose file has a public ``note`` that row 2 lacks."""
    leader = await sign_in(audit_client, audit_db, EMAIL)
    file = marked_file(4)
    records = json.loads(file.content)
    for number, record in enumerate(records, start=1):
        record["note"] = None if number == 2 else "a note"
    kinds = dict(file.classification.kinds()) | {"public": ("text", "note")}
    noted = type(file)(
        json.dumps(records).encode(),
        type(file.classification)(**kinds),
        file.name,
        file.review,
        file.evidence,
    )
    created = await send_dataset(leader, [noted])
    assert created.status_code == 201, created.text
    task_id = uuid.UUID(created.json()["data"]["taskId"])
    team, roster = await add_team(audit_db, task_id, annotators=3, reviewers=1, arbiters=1)
    target = await target_of(audit_db, ReadyTask(task_id, leader, team, roster), EMAIL, EMAIL)
    return Scan(leader, audit_db, app.state.engine.sync_engine), target


async def _call(scan: Scan, target: Target, name: str, **changes: Any) -> dict[str, Any]:
    [operation] = [each for each in operations(DOCUMENT) if each.id == name]
    request = await CALLS[name](target)
    request["json"].update(changes)
    body: dict[str, Any] = json.loads(await scan.call(operation, target, request))
    return body


async def test_a_refused_save_tells_the_places_and_nothing_else(
    scene: tuple[Scan, Target],
) -> None:
    scan, target = scene
    names = (CANARIES["answer_column"], "ghost")

    missing = await _call(
        scan, target, "updateTaskBasicInfo", fieldRoles={"note": "input", "text": "evidence"}
    )
    unknown = [
        await _call(scan, target, name, fieldRoles={"text": "input", column: "evidence"})
        for name in ("updateTaskBasicInfo", "createTaskBasicInfoImpact")
        for column in names
    ]

    assert [(e["field"], e["code"]) for e in missing["errors"]] == [
        ("fieldRoles.0", "missing_value"),
        (RECORD, "missing_value"),
    ]
    assert [e["errors"] for e in unknown] == [unknown[0]["errors"]] * 4
    assert scan.leaks == []


@pytest.mark.parametrize(
    ("operation", "field", "code", "caught"),
    [
        ("updateTaskBasicInfo", RECORD, "missing_value", False),
        ("updateTaskBasicInfo", RECORD, "missing_answer", True),
        ("updateTaskBasicInfo", RECORD, "unknown_split", True),
        ("updateTaskBasicInfo", "dataset.files.1", "missing_value", True),
        ("createTaskBasicInfoImpact", RECORD, "missing_value", True),
        ("getTask", RECORD, "missing_value", True),
        ("updateTaskDataset", RECORD, "missing_value", False),
        ("updateTaskDataset", RECORD, "missing_answer", True),
        ("updateTaskDataset", RECORD, "not_a_column", True),
        ("updateTaskDataset", "payload.dataset.files.0", "duplicate", False),
        ("updateTaskDataset", "payload.dataset.files.0.review.basis", "blank", False),
        ("updateTaskDataset", "dataset.files.0.review.basis", "blank", True),
        ("updateTaskDataset", "payload.dataset.files.0.source_name", "blank", True),
        ("updateTaskBasicInfo", "payload.dataset.files.0", "blank", True),
    ],
)
def test_only_a_public_value_that_is_missing_has_its_place_told(
    operation: str, field: str, code: str, caught: bool
) -> None:
    item = {"location": "body", "field": field, "code": code, "message": "x"}
    response = httpx.Response(400, json={"errors": [item]})

    assert bool(found_in(said_by(operation, response), {})) is caught


@pytest.mark.parametrize(
    "statement",
    [
        "SELECT dataset_item_private.hidden_answer FROM dataset_item_private",
        "SELECT count(dataset_item_private.dataset_item_id), dataset_item_private.declared_split"
        " FROM dataset_item_private",
        "SELECT dataset_import_batch.content_digests FROM dataset_import_batch",
        "SELECT dataset_import_batch.source_name FROM dataset_import_batch",
        "SELECT dataset_import_batch.review_basis FROM dataset_import_batch",
        "SELECT dataset_import_batch.missing_answer_rows FROM dataset_import_batch",
        "SELECT dataset_version.digest_salt FROM dataset_version",
        "UPDATE dataset_item_private SET hidden_answer = ?",
    ],
)
def test_a_change_of_the_files_reads_no_protected_value(statement: str) -> None:
    """It may write, copy, count and seal; what it does is scanned with every other operation."""
    assert forbidden_statement(statement, "updateTaskDataset")
    copy = "INSERT INTO dataset_item_private (hidden_answer) SELECT hidden_answer FROM x"
    assert not forbidden_statement(copy, "updateTaskDataset")
    assert forbidden_statement(copy, "updateTaskBasicInfo")


def test_the_impact_reads_the_sizes_and_the_digest_of_the_names_only() -> None:
    """The two it may read pass where they stand; a name or all the digests with them do not."""
    [size, digest] = [
        "SELECT dataset_import_batch.source_byte_size FROM dataset_import_batch",
        "SELECT CAST(replace(replace(CAST(dataset_import_batch.content_digests AS TEXT),"
        r" '\\', '\u005c'), '\u', '\\u') -> 'columns' AS TEXT) FROM dataset_import_batch",
    ]
    for allowed in (size, digest):
        assert not forbidden_statement(allowed, "createTaskDatasetImpact")
        assert forbidden_statement(allowed, "updateTaskBasicInfo")
    for wrong in (
        size.replace("SELECT ", "SELECT dataset_import_batch.source_name, "),
        digest.replace("'columns'", "'protected'"),
        str(select(DatasetImportBatch.content_digests)),
        str(select(DatasetImportBatch.classification_manifest)),
    ):
        assert forbidden_statement(wrong, "createTaskDatasetImpact")


@pytest.mark.parametrize("operation", ["updateTaskBasicInfo", "createTaskBasicInfoImpact"])
@pytest.mark.parametrize(
    "column",
    [
        DatasetImportBatch.classification_manifest,
        DatasetImportBatch.content_digests,
        DatasetImportBatch.source_name,
        DatasetImportBatch.source_byte_size,
    ],
    ids=lambda column: column.key,
)
def test_a_save_that_keeps_the_files_reads_no_more_than_the_public_columns(
    operation: str, column: Any
) -> None:
    assert forbidden_statement(str(select(column)), operation)


BATCH = DatasetImportBatch
PROTECTED = (
    DatasetItemPrivate.hidden_answer,
    DatasetItemPrivate.protected_payload,
    DatasetItemPrivate.declared_split,
    DatasetVersion.digest_salt,
    BATCH.missing_answer_rows,
    BATCH.missing_answer_count,
    BATCH.source_ref,
    BATCH.source_name,
    BATCH.source_byte_size,
    BATCH.source_digest_salt,
    BATCH.classification_manifest,
    BATCH.content_digests,
    BATCH.review_outcome,
    BATCH.review_basis,
    BATCH.review_evidence,
)
"""Every column that holds protected content or tells something of it."""
PLAIN: dict[str, set[Any]] = {
    "getTaskDataset": {BATCH.source_name, BATCH.source_byte_size},
    "createTaskDatasetImpact": {BATCH.source_byte_size},
    "updateTaskDataset": {BATCH.source_byte_size},
}
"""The whole columns an operation may select."""
MEMBERS = {
    "getTaskDataset": {"public"},
    "getTaskLabelPreview": {"public"},
    "createTaskBasicInfoImpact": {"public"},
    "updateTaskBasicInfo": {"public"},
    "createTaskDatasetImpact": {"columns"},
    "updateTaskDataset": {"public", "columns"},
}
"""The one member an operation may take out of the classification or the content digests."""


def test_no_other_operation_may_read_more() -> None:
    assert set(MAY_SELECT) == set(MEMBERS)


@pytest.mark.parametrize("operation", [*MEMBERS, "getTask", "getTaskSettingsDetail"])
def test_each_operation_reads_what_it_is_allowed_and_nothing_next_to_it(operation: str) -> None:
    """Every exception by itself, and then with each protected column selected beside it."""
    kinds = {
        "public": BATCH.classification_manifest,
        "answer": BATCH.classification_manifest,
        "split": BATCH.classification_manifest,
        "other": BATCH.classification_manifest,
        "columns": BATCH.content_digests,
        "protected": BATCH.content_digests,
    }
    taken = {name: str(select(_member(kinds[name], name))) for name in kinds}
    plain = {column: str(select(column)) for column in PROTECTED}

    passed = {name for name, each in taken.items() if not forbidden_statement(each, operation)}
    whole = {column for column, each in plain.items() if not forbidden_statement(each, operation)}

    assert passed == MEMBERS.get(operation, set())
    assert whole == PLAIN.get(operation, set())
    for column in set(PROTECTED) - whole:
        for name in passed:
            both = str(select(_member(kinds[name], name), column))
            assert forbidden_statement(both, operation), column.key


def _member(column: Any, key: Any) -> Any:
    return json_member_as_text(column, key, "sqlite")
