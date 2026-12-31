"""Which statements the leak scan lets through, and that it lets nothing else through.

``tests/support/leak_scan.py`` holds the rules and ``tests/integration/test_dataset_leak_scan.py``
applies them to every request. Each exception here has its counter-example (#1200 system-design
§接上洩漏掃描; annotation-list-shell system-design §共用部分由本單建).
"""

import re
import uuid
from itertools import count
from typing import cast

import pytest
from sqlalchemy import Select, func, insert, select
from sqlalchemy.dialects import postgresql, sqlite
from sqlalchemy.engine import Dialect
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import constant
from app.modules.task.models import AnnotationReviewUnit, TaskMembership
from app.modules.task.models.review_revisions import AnnotationReviewRevision
from app.modules.task.models.rulings import AnnotationArbitrationVote, AnnotationFinalAnswer
from app.modules.task.repository.rulings import RulingCounts
from tests.support.leak_calls import operations
from tests.support.leak_scan import forbidden_statement
from tests.support.leak_scene import DOCUMENT

BATCH = "dataset_import_batch"
MANIFEST = f"{BATCH}.classification_manifest"
READS_PUBLIC = (
    *("getTaskDataset", "getTaskLabelPreview"),
    "createTaskPublication",
)
"""The operations that have to know which columns are public."""


def _select(expression: str, table: str = BATCH) -> str:
    return " ".join(("SELECT", expression, "FROM", table))


def _member(key: str, cast_to_json: bool) -> str:
    """Return the query that cuts one list out of the classification, as it is sent."""
    guarded = rf"replace(replace(CAST({MANIFEST} AS TEXT), '\\', '\u005c'), '\u', '\\u')"
    value = f"CAST({guarded} AS JSON)" if cast_to_json else guarded
    return _select(f"CAST({value} -> '{key}' AS TEXT)")


def test_a_query_of_the_protected_half_is_found() -> None:
    allowed = (f"{BATCH}.missing_answer_count > ?", f"{BATCH}.source_digest")
    refused = (
        f"sum({BATCH}.missing_answer_count)",
        f"{BATCH}.missing_answer_rows",
        f"{BATCH}.source_ref",
        f"{BATCH}.source_name",
        f"{BATCH}.source_byte_size",
        f"{BATCH}.review_basis",
        f"{BATCH}.content_digests",
        MANIFEST,
        "dataset_version.digest_salt",
        "dataset_item_private.hidden_answer",
    )

    assert not any(forbidden_statement(_select(each)) for each in allowed)
    assert all(forbidden_statement(_select(each)) for each in refused)
    assert forbidden_statement(_select("1", "dataset_item_private"))


@pytest.mark.parametrize("cast_to_json", [True, False], ids=["postgresql", "sqlite"])
def test_only_the_public_list_may_be_cut_out_and_only_where_it_is_needed(
    cast_to_json: bool,
) -> None:
    public = _member("public", cast_to_json)

    assert forbidden_statement(public, "getTaskOverview")
    for operation in READS_PUBLIC:
        assert not forbidden_statement(public, operation)
        assert forbidden_statement(_select(MANIFEST), operation)
        assert forbidden_statement(public.replace(" FROM", f", {MANIFEST} FROM"), operation)
        for key in ("answer", "split", "other", "moved_to_other", "public_"):
            assert forbidden_statement(_member(key, cast_to_json), operation)


@pytest.mark.parametrize("column", ["source_name", "source_byte_size"])
def test_only_the_dataset_read_may_select_the_name_and_size_of_a_file(column: str) -> None:
    statement = _select(f"{BATCH}.{column}")

    assert not forbidden_statement(statement, "getTaskDataset")
    for other in ("getTaskDatasetLineage", "getTaskLabelPreview", "getTaskSettingsDetail"):
        assert forbidden_statement(statement, other)


def test_the_dataset_read_may_select_nothing_else_of_a_file() -> None:
    for column in ("source_ref", "source_digest_salt", "review_basis", "missing_answer_rows"):
        assert forbidden_statement(_select(f"{BATCH}.{column}"), "getTaskDataset")
    joined = f"{BATCH}.source_name, dataset_item_private.hidden_answer"
    assert forbidden_statement(_select(joined), "getTaskDataset")


PRIVATE = "dataset_item_private"
WRITTEN = {
    "new batch": "INSERT INTO dataset_import_batch (id, classification_manifest, review_basis,"
    " missing_answer_count) VALUES (?, ?, ?, ?)",
    "new records": "INSERT INTO dataset_item_private (dataset_item_id, declared_split,"
    " hidden_answer, protected_payload, created_at) VALUES (?, ?, ?, ?, ?)",
    "kept batch": "INSERT INTO dataset_import_batch (id, dataset_version_id, source_ordinal,"
    " created_at, classification_manifest, content_digests, missing_answer_count)"
    " SELECT ? AS anon_1, ? AS anon_2, ? AS anon_3, ? AS anon_4,"
    " dataset_import_batch.classification_manifest, dataset_import_batch.content_digests,"
    " dataset_import_batch.missing_answer_count"
    " FROM dataset_import_batch WHERE dataset_import_batch.id = ?",
    "kept records": "INSERT INTO dataset_item_private (dataset_item_id, created_at,"
    " declared_split, hidden_answer, protected_payload)"
    " SELECT dataset_item_1.id, ? AS anon_1, dataset_item_private.declared_split,"
    " dataset_item_private.hidden_answer, dataset_item_private.protected_payload"
    " FROM dataset_item_private"
    " JOIN dataset_item AS dataset_item_2"
    " ON dataset_item_2.id = dataset_item_private.dataset_item_id"
    " JOIN dataset_item AS dataset_item_1"
    " ON dataset_item_1.source_row_no = dataset_item_2.source_row_no"
    " WHERE dataset_item_2.dataset_import_batch_id = ?"
    " AND dataset_item_1.dataset_import_batch_id = ?",
}
"""What a change of the files sends to write protected content; the batch has more columns."""


def _as_postgresql(statement: str) -> str:
    """Return the statement with its values as asyncpg gets them, a type in two words included."""
    numbers = count(1)
    return re.sub(r"\?", lambda _: f"${next(numbers)}::TIMESTAMP WITH TIME ZONE", statement)


@pytest.mark.parametrize("postgresql", [True, False], ids=["postgresql", "sqlite"])
@pytest.mark.parametrize("what", sorted(WRITTEN))
def test_a_change_of_the_files_may_write_and_copy_but_get_nothing_back(
    what: str, postgresql: bool
) -> None:
    statement = _as_postgresql(WRITTEN[what]) if postgresql else WRITTEN[what]
    protected = [f"{PRIVATE}.{name}" for name in ("hidden_answer", "protected_payload")]
    protected += [MANIFEST, f"{BATCH}.review_basis", f"{BATCH}.missing_answer_count"]

    assert not forbidden_statement(statement, "updateTaskDataset")
    assert forbidden_statement(statement, "updateTaskBasicInfo")
    for each in (*protected, "hidden_answer", "missing_answer_count", "*"):
        assert forbidden_statement(f"{statement} RETURNING {each}", "updateTaskDataset"), each


def test_protected_content_may_not_be_copied_to_another_place() -> None:
    kept = WRITTEN
    into_public = kept["kept records"].replace(f"INTO {PRIVATE} ", "INTO dataset_item ")
    moved = kept["kept batch"].replace(f"{BATCH}.content_digests", f"{PRIVATE}.hidden_answer")
    joined = kept["kept batch"].replace(" WHERE", f" JOIN {PRIVATE} ON true WHERE")
    nested = " ".join(("WITH x AS (", kept["new records"], ") SELECT * FROM x"))
    two = f"{kept['new records']}; {_select(f'{PRIVATE}.hidden_answer', PRIVATE)}"

    for statement in (into_public, moved, joined, nested, two):
        assert forbidden_statement(statement, "updateTaskDataset"), statement


def test_the_list_may_select_nothing_else_of_a_file() -> None:
    for column in ("source_ref", "source_name", "source_digest_salt", "missing_answer_rows"):
        assert forbidden_statement(_select(f"{BATCH}.{column}"), "listAnnotationItems")
    protected = _select("dataset_item_private.hidden_answer", "dataset_item_private")
    assert forbidden_statement(protected, "listAnnotationItems")


REVIEWS = (
    "getReviewWorkspace",
    "listReviewWorkspaceUnits",
    "getReviewWorkspaceUnit",
    "updateReviewDraft",
    "getReviewGuidelineFile",
    "listReviewUnits",
    "getReviewItem",
    "getReviewSummary",
    "listUnsubmittedItems",
    "getNextReviewUnit",
)
"""What a reviewer does with review units."""
DRAFT = "annotation_review_draft"


@pytest.mark.parametrize("operation", REVIEWS)
def test_only_reading_a_unit_and_saving_may_select_the_callers_own_draft(operation: str) -> None:
    """The decisions somebody has sent, and everything of a dataset, stay closed to all of them."""
    read = _select(f"{DRAFT}.id, {DRAFT}.version, {DRAFT}.decision_payload", DRAFT)
    of_the_unit = f"{read} WHERE {DRAFT}.assignment_id = ?"
    own = f"{of_the_unit} AND {DRAFT}.reviewer_membership_id = ? AND {DRAFT}.invalidated_at IS NULL"
    sent = "annotation_review_submission_revision"

    may = operation in ("getReviewWorkspaceUnit", "updateReviewDraft")
    assert forbidden_statement(own, operation) is not may
    assert forbidden_statement(read, operation)
    assert forbidden_statement(of_the_unit, operation)
    assert forbidden_statement(_select(f"{sent}.decision_payload", sent), operation)
    assert forbidden_statement(
        _select(f"{DRAFT}.decision_payload, {sent}.decision_payload", DRAFT), operation
    )
    for column in (MANIFEST, f"{BATCH}.source_name", "dataset_item_private.hidden_answer"):
        assert forbidden_statement(_select(column), operation)
    for cast_to_json in (True, False):
        assert forbidden_statement(_member("public", cast_to_json), operation)


@pytest.mark.parametrize("operation", ["", "getAnnotationWorkspaceItem", "getTaskOverview"])
def test_nobody_else_may_select_a_draft(operation: str) -> None:
    assert forbidden_statement(_select(f"{DRAFT}.decision_payload", DRAFT), operation)


# --- What somebody has sent (#1229) -------------------------------------------------------

SENT, UNIT, MEMBER = AnnotationReviewRevision, AnnotationReviewUnit, TaskMembership
DIALECTS = [postgresql.asyncpg.dialect(), sqlite.dialect()]
TWO = ("getReviewWorkspaceUnit", "updateReviewSubmission")
ELSE = sorted({each.id for each in operations(DOCUMENT)} - set(TWO))


def _said(statement: object, dialect: Dialect) -> str:
    whole = {"render_postcompile": True}
    text = str(statement.compile(dialect=dialect, compile_kwargs=whole))  # type: ignore[attr-defined]
    return " ".join(text.split())


def _own() -> Select[tuple[int, dict[str, object]]]:
    """Return the statement that reads somebody's own last review."""
    return (
        select(SENT.version, SENT.decision_payload)
        .join(UNIT, UNIT.assignment_id == SENT.assignment_id)
        .join(MEMBER, MEMBER.id == UNIT.reviewer_membership_id)
        .where(SENT.assignment_id == uuid.uuid4(), MEMBER.user_id == uuid.uuid4())
        .order_by(SENT.version.desc())
        .limit(1)
    )


@pytest.mark.parametrize("dialect", DIALECTS, ids=lambda each: each.name)
@pytest.mark.parametrize("operation", TWO)
def test_the_two_may_read_the_callers_own_last_review_and_nothing_less(
    operation: str, dialect: Dialect
) -> None:
    """Without the account in the condition, or with one more column or table, it is refused."""
    own = _said(_own(), dialect)
    wider = _said(select(SENT.version, SENT.decision_payload), dialect)

    assert not forbidden_statement(own, operation)
    assert forbidden_statement(wider, operation)
    assert forbidden_statement(re.sub(r" AND task_membership\.user_id = \S+", "", own), operation)
    assert forbidden_statement(own.replace("task_membership.user_id =", "1 ="), operation)
    assert forbidden_statement(own + " UNION " + wider, operation)
    assert forbidden_statement(own.replace("SELECT ", "SELECT 1, "), operation)


@pytest.mark.parametrize("dialect", DIALECTS, ids=lambda each: each.name)
@pytest.mark.parametrize("operation", ELSE)
def test_nobody_else_may_read_one(operation: str, dialect: Dialect) -> None:
    """The left column, the frame, saving a draft and every other operation of the contract."""
    assert forbidden_statement(_said(_own(), dialect), operation)
    assert forbidden_statement(_said(insert(SENT), dialect), operation)


@pytest.mark.parametrize("dialect", DIALECTS, ids=lambda each: each.name)
def test_only_sending_may_write_one_and_gets_nothing_back(dialect: Dialect) -> None:
    written = _said(insert(SENT), dialect)

    assert not forbidden_statement(written, "updateReviewSubmission")
    assert forbidden_statement(written, "getReviewWorkspaceUnit")
    back = f"{written} RETURNING annotation_review_submission_revision.decision_payload"
    assert forbidden_statement(back, "updateReviewSubmission")


# --- What an arbiter reads and writes (#1350) ---------------------------------------------

VOTE, FINAL = AnnotationArbitrationVote, AnnotationFinalAnswer
RULES_ON = (
    *("getReviewWorkspaceUnit", "updateReviewArbitration"),
    *("getLeaderRuling", "updateLeaderRuling"),
)
"""Who opens a unit in dispute or rules on it, an arbiter or a project leader (#1259)."""
WRITES_RULING = ("updateReviewArbitration", "updateLeaderRuling")
RESOLVES = ("getExceptionItem", "updateExceptionResolution")
"""What a project leader opens and resolves an exception with; both read one unit (#1517). What else
they may is in ``test_leak_scan_exceptions.py``."""
NO_RULING = sorted({each.id for each in operations(DOCUMENT)} - set(RULES_ON))


def _last_review() -> Select[tuple[uuid.UUID, int, dict[str, object]]]:
    """Return the statement that reads the last review of a unit, whoever sent it."""
    return (
        select(SENT.id, SENT.version, SENT.decision_payload)
        .where(SENT.assignment_id == uuid.uuid4())
        .order_by(SENT.version.desc())
        .limit(1)
    )


def _votes() -> Select[tuple[uuid.UUID, str, str, str, str, str]]:
    return (
        select(VOTE.id, VOTE.output_key, VOTE.item_key, VOTE.choice, VOTE.reason, VOTE.ruled_as)
        .where(VOTE.assignment_id == uuid.uuid4())
        .order_by(VOTE.item_no)
    )


def _finals() -> Select[tuple[uuid.UUID, dict[str, object]]]:
    ids = FINAL.assignment_id.in_([uuid.uuid4()])
    return select(FINAL.assignment_id, FINAL.payload).where(ids)


@pytest.mark.parametrize("dialect", DIALECTS, ids=lambda each: each.name)
@pytest.mark.parametrize("operation", RULES_ON)
def test_whoever_opens_or_rules_on_a_unit_may_read_that_one(
    operation: str, dialect: Dialect
) -> None:
    """Each as a whole statement: without the unit in it, or with more in it, it is refused."""
    review, votes = _said(_last_review(), dialect), _said(_votes(), dialect)
    one = r" WHERE \S+\.assignment_id = \S+"

    for each in (review, votes):
        assert not forbidden_statement(each, operation)
        assert forbidden_statement(re.sub(one, "", each), operation)
        assert forbidden_statement(each.replace("assignment_id =", "assignment_id >"), operation)
        assert forbidden_statement(each.replace("SELECT ", "SELECT 1, "), operation)
        assert forbidden_statement(f"{each} UNION {each}", operation)


@pytest.mark.parametrize("dialect", DIALECTS, ids=lambda each: each.name)
def test_only_the_card_of_a_unit_may_read_its_final_answer(dialect: Dialect) -> None:
    final = _said(_finals(), dialect)

    assert not forbidden_statement(final, "getReviewWorkspaceUnit")
    for operation in RULES_ON[1:]:
        assert forbidden_statement(final, operation)
    assert forbidden_statement(re.sub(r" WHERE .*", "", final), "getReviewWorkspaceUnit")
    assert forbidden_statement(final + " OR 1 = 1", "getReviewWorkspaceUnit")


@pytest.mark.parametrize("dialect", DIALECTS, ids=lambda each: each.name)
@pytest.mark.parametrize("table", [VOTE, FINAL])
def test_only_ruling_may_write_one_and_gets_nothing_back(
    table: type[VOTE | FINAL], dialect: Dialect
) -> None:
    written = _said(insert(table), dialect)

    for operation in WRITES_RULING:
        assert not forbidden_statement(written, operation)
        assert forbidden_statement(f"{written} RETURNING *", operation)
    for operation in ("getReviewWorkspaceUnit", "getLeaderRuling", "listLeaderRulings"):
        assert forbidden_statement(written, operation)


@pytest.mark.parametrize("dialect", DIALECTS, ids=lambda each: each.name)
@pytest.mark.parametrize("operation", NO_RULING)
def test_nobody_else_may_read_a_ruling(operation: str, dialect: Dialect) -> None:
    """The left column, the frame, both drafts, sending a review, the list, the annotators' own
    pages and every other operation of the contract."""
    read = () if operation in RESOLVES else (_last_review(), _votes())
    write = () if operation == RESOLVES[1] else (insert(FINAL),)
    for statement in (*read, _finals(), insert(VOTE), *write):
        assert forbidden_statement(_said(statement, dialect), operation) or (
            statement.is_insert and operation == RESOLVES[1]
        )


COUNT_THEM = (
    *("getTaskOverview", "getTaskMemberOverview", "createTaskCycleClosure"),
    *("updateReviewSubmission", "updateReviewArbitration", "updateLeaderRuling"),
    *("getExceptionWorkspace", "listExceptionItems", "updateExceptionResolution"),
    "listFinalExceptions",
)
"""Who shows how many items were left to the leader, or has to know whether a run is over."""


async def _counted(runs: int) -> object:
    """Return the statement the application counts them with."""
    asked: list[object] = []

    class Session:
        async def scalar(self, statement: object) -> int:
            asked.append(statement)
            return 0

    await RulingCounts(cast(AsyncSession, Session())).open_exceptions(
        [uuid.uuid4() for _ in range(runs)]
    )
    [statement] = asked
    return statement


@pytest.mark.parametrize("dialect", DIALECTS, ids=lambda each: each.name)
async def test_how_many_were_left_to_the_leader_is_told_and_not_which(dialect: Dialect) -> None:
    """The whole statement and by operation; the votes with that choice, one by one, by nobody."""
    left = VOTE.choice == constant("neither")
    rows = [
        _said(select(column).where(left), dialect)
        for column in (VOTE.choice, VOTE.assignment_id, VOTE.reason, func.count(VOTE.assignment_id))
    ]
    every = sorted({each.id for each in operations(DOCUMENT)})
    assert set(COUNT_THEM) <= set(every)

    for runs in (1, 2):
        counted = _said(await _counted(runs), dialect)
        allowed = [name for name in every if not forbidden_statement(counted, name)]
        assert allowed == sorted(COUNT_THEM)
        for name in COUNT_THEM:
            assert forbidden_statement(re.sub(r"count\((.*?) END\)", r"\1 END", counted), name)
            assert forbidden_statement(f"{counted} WHERE 1 = 1", name)
    assert all(forbidden_statement(each, name) for each in rows for name in every)
