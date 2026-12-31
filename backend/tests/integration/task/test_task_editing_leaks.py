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
from sqlalchemy import bindparam, insert, select, update
from sqlalchemy.dialects import sqlite
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.modules.dataset.models import DatasetImportBatch, DatasetVersion
from app.modules.dataset.models.private_items import DatasetItemPrivate
from app.modules.dataset.repository.json_text import json_member_as_text
from app.modules.task.models import AnnotationReviewRevision
from app.modules.task.models.review_drafts import AnnotationReviewDraft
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
    """It may write, copy, count and seal; which statements do is in ``test_leak_scan_rules.py``."""
    assert forbidden_statement(statement, "updateTaskDataset")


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
    "createTaskPublication": {"public"},
}
"""The one member an operation may take out of the classification or the content digests."""


OWN_DRAFTS = {"getReviewWorkspaceUnit", "updateReviewDraft"}
"""What a reviewer reads his own unsent decisions with (spec 04-02 §決策草稿). It is no content of a
dataset and no answer of anybody else: the exception is one whole statement with his membership."""


OWN_REVIEWS = {"getReviewWorkspaceUnit", "updateReviewSubmission"}
"""What reads the caller's own last review of one unit: the page shows it to him while the unit is
in dispute, and sending compares all of it, because the same review again is no second one (spec
review-submission 「重送得到同一個結果」). It is one whole statement with his account;
``tests/unit/test_leak_scan_rules.py`` has what is refused next to it."""


RULINGS = {
    *("getReviewWorkspaceUnit", "updateReviewArbitration", "updateReviewSubmission"),
    *("getExceptionWorkspace", "listExceptionItems", "getExceptionItem"),
    *("getLeaderRuling", "updateLeaderRuling", "listFinalExceptions"),
    *(
        "updateExceptionResolution",
        "getTaskOverview",
        "getTaskMemberOverview",
        "createTaskCycleClosure",
    ),
}
"""What reads a dispute and its ruling, or counts what was left to the project leader: whole
statements, which ``tests/unit/test_leak_scan_rules.py`` and ``test_leak_scan_exceptions.py`` have
with what is refused next to them. Who may read by it is tested for each: a reviewer's in
``test_arbitration_access.py``, a leader's in ``test_exception_access.py`` and
``test_leader_ruling_access.py``. Of what a project leader rules on, ``listLeaderRulings`` is not
here: it reads neither a review nor a vote."""
OF_REVIEWS = OWN_DRAFTS | OWN_REVIEWS | RULINGS


def test_no_other_operation_may_read_more() -> None:
    assert set(MAY_SELECT) == set(MEMBERS) | OF_REVIEWS
    assert not OF_REVIEWS & set(MEMBERS)


@pytest.mark.parametrize(
    "operation", [*MEMBERS, *sorted(OF_REVIEWS), "getTask", "getTaskSettingsDetail"]
)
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


DRAFT = AnnotationReviewDraft
_READ = select(DRAFT.id, DRAFT.version, DRAFT.decision_payload)
_UNIT, _HIS = DRAFT.assignment_id == bindparam("a"), DRAFT.reviewer_membership_id == bindparam("b")
_VALID = DRAFT.invalidated_at.is_(None)


def _sent(statement: Any) -> str:
    """Return a statement in one line as SQLite gets it."""
    return " ".join(str(statement.compile(dialect=sqlite.dialect())).split())


def _another_name(draft: Any) -> Any:
    """Return his own read with the table called something else, as SQLAlchemy names an alias."""
    return select(draft.id, draft.version, draft.decision_payload).where(
        draft.assignment_id == bindparam("a"),
        draft.reviewer_membership_id == bindparam("b"),
        draft.invalidated_at.is_(None),
    )


@pytest.mark.parametrize("operation", sorted(OWN_DRAFTS))
def test_a_reviewer_reads_his_own_draft_and_nothing_next_to_it(operation: str) -> None:
    own, theirs = _READ.where(_UNIT, _HIS, _VALID), aliased(DRAFT)
    others = {
        "everybody's": _READ,
        "anybody's on the unit": _READ.where(_UNIT, _VALID),
        "one that ended": _READ.where(_UNIT, _HIS),
        "his or another": _READ.where(_UNIT, _HIS | _VALID),
        "the payload alone": select(DRAFT.decision_payload).where(_UNIT, _HIS, _VALID),
        "with whose it is": own.add_columns(DRAFT.reviewer_membership_id),
        "what was sent": select(AnnotationReviewRevision.decision_payload),
        "another name for the table": _another_name(aliased(DRAFT)),
        "another name for what was sent": select(
            aliased(AnnotationReviewRevision).decision_payload
        ),
        "his, joined to everybody's": own.join(
            theirs, theirs.assignment_id == DRAFT.assignment_id
        ).add_columns(theirs.decision_payload),
        "his, with a subquery of everybody's": own.where(
            DRAFT.id.in_(select(theirs.id).where(theirs.decision_payload.is_not(None)))
        ),
    } | {column.key: own.add_columns(column) for column in PROTECTED}

    assert not forbidden_statement(_sent(own), operation)
    for what, each in others.items():
        assert forbidden_statement(_sent(each), operation), what


@pytest.mark.parametrize(
    "statement",
    [
        "SELECT annotation_review_draft_1.decision_payload FROM annotation_review_draft"
        " AS annotation_review_draft_1",
        "SELECT anything.decision_payload FROM annotation_review_submission_revision AS anything",
        'SELECT "d"."decision_payload" FROM annotation_review_draft AS "d"',
        "SELECT decision_payload FROM annotation_review_draft",
        "UPDATE annotation_review_draft SET decision_payload=? RETURNING decision_payload",
    ],
)
def test_the_decisions_are_refused_under_any_name(statement: str) -> None:
    for operation in (
        "",
        "getTask",
        "getAnnotationWorkspaceItem",
        *sorted(OWN_DRAFTS | OWN_REVIEWS),
    ):
        assert forbidden_statement(statement, operation)


def test_a_draft_is_written_by_its_save_alone_and_nothing_comes_back() -> None:
    written = _sent(insert(DRAFT))
    changed = _sent(
        update(DRAFT)
        .where(
            DRAFT.id == bindparam("a"),
            DRAFT.version == bindparam("b"),
            DRAFT.reviewer_membership_id == bindparam("c"),
            _VALID,
        )
        .values(decision_payload=bindparam("d"), version=bindparam("e"), updated_at=bindparam("f"))
    )
    for statement in (written, changed):
        assert not forbidden_statement(statement, "updateReviewDraft")
        assert forbidden_statement(statement, "getReviewWorkspaceUnit")
        assert forbidden_statement(f"{statement} RETURNING decision_payload", "updateReviewDraft")


def test_no_other_operation_reads_a_draft_of_decisions() -> None:
    own = _sent(_READ.where(_UNIT, _HIS, _VALID))
    known = {operation.id for operation in operations(DOCUMENT)}

    assert known > OWN_DRAFTS
    assert {name for name in known if not forbidden_statement(own, name)} == OWN_DRAFTS


def _member(column: Any, key: Any) -> Any:
    return json_member_as_text(column, key, "sqlite")
