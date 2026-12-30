"""What the leak scan looks for, and where (dataset-import design D8; spec
dataset-protected-content).

``secrets_of`` collects every string that must stay inside: the canaries of the files and what
the database keeps from everyone, such as the stored object keys and the salts. ``found_in``
names what a text holds of them. ``reviewers_of`` collects who reviews what, which no page of an
annotator may tell. ``forbidden_statement`` tells a query that selects more of a dataset than a
request may, or what a reviewer decided. ``Scan`` checks the responses and queries of one caller,
``Watch`` everything else the application writes.
"""

import io
import json
import re
from collections.abc import Iterator, Mapping, Sequence
from contextlib import contextmanager
from dataclasses import dataclass, field, replace
from pathlib import Path
from typing import Any

import httpx
import pytest
from celery.signals import before_task_publish, task_prerun
from sqlalchemy import Engine, event, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditEvent
from app.modules.dataset.models import DatasetImportBatch, DatasetVersion
from app.modules.task.models import AnnotationReviewUnit, TaskMembership
from tests.factories.datasets import CANARIES, SourceFile, canary_file
from tests.support.browser import Browser
from tests.support.leak_calls import Operation, Target

__all__ = [
    "FILE_NAME",
    "MAY_SELECT",
    "Scan",
    "Watch",
    "audit_text",
    "forbidden_statement",
    "found_in",
    "marked_file",
    "reviewers_of",
    "said",
    "said_by",
    "secrets_of",
    "sent_statements",
    "worker_messages",
]

FILE_NAME = "CANARY-SOURCE-NAME.json"
"""The name of every marked source file."""

ANNOTATORS = "/acting-roles/annotator/"
"""What the path of every page of an annotator holds."""

_HINTS = re.compile(
    r"missing.?answer|incomplete.?records|declared.?split|hidden.?answer|protected.?payload"
    r"|source.?ref|source.?name|dataset\.files|digest.?salt",
    re.IGNORECASE,
)
"""Words that tell a protected column, a test record or a stored file."""

_BATCH = r"dataset_import_batch\.(?:source_ref|source_name|source_byte_size|source_digest_salt"
_FORBIDDEN = re.compile(
    r"dataset_item_private|missing_answer_rows|dataset_version\.digest_salt|"
    + _BATCH
    + r"|classification_manifest|content_digests|review_\w+)"
    r"|\bdecision_payload\b"
    r"|annotation_final_answer|annotation_arbitration_vote"
)
"""``decision_payload`` is refused by its name alone, whatever the table is called in the statement:
what may be done with it is said as whole statements below. The same goes for the final answers and
the votes."""

_PUBLIC_LIST = re.compile(
    r"CAST\((?:CAST\()?replace\(replace\(CAST\(dataset_import_batch\.classification_manifest"
    r" AS TEXT\), '\\\\', '\\u005c'\), '\\u', '\\\\u'\)(?: AS JSON\))? -> 'public' AS TEXT\)"
)
"""The classification with nothing taken out of it but the ``public`` list, exactly as
``json_member_as_text`` writes it; another key, or the whole column, does not match."""
_COLUMNS_DIGEST = re.compile(
    r"CAST\((?:CAST\()?replace\(replace\(CAST\(dataset_import_batch\.content_digests"
    r" AS TEXT\), '\\\\', '\\u005c'\), '\\u', '\\\\u'\)(?: AS JSON\))? -> 'columns' AS TEXT\)"
)
"""The content digests with nothing taken out of them but the one of the column names, which
tells whether a new file has the same columns."""
_SIZE = re.compile(r"dataset_import_batch\.source_byte_size\b")
_NAME_AND_SIZE = re.compile(r"dataset_import_batch\.source_(?:name|byte_size)\b")

_BOUND = r"(?:\?|\$\d+::[A-Z][A-Z ]*)"
"""One bound value as SQLite and as PostgreSQL gets it; ``:v`` in the statements below."""

_DRAFT = "annotation_review_draft"
_OWN_DRAFT = re.compile(
    r"^SELECT :d\.id, :d\.version, :d\.decision_payload FROM :d WHERE :d\.assignment_id = :v"
    r" AND :d\.reviewer_membership_id = :v AND :d\.invalidated_at IS NULL$".replace(
        ":d", _DRAFT
    ).replace(":v", _BOUND)
)
_SAVES_DRAFT = tuple(
    re.compile(rf"^{statement.replace(':d', _DRAFT).replace(':v', _BOUND)}$")
    for statement in (
        # No value comes back: nothing may follow, a RETURNING least of all.
        r"INSERT INTO :d \([\w, ]+\) VALUES \(:v(?:, :v)*\)",
        r"UPDATE :d SET decision_payload=:v, version=:v, updated_at=:v WHERE :d\.id = :v"
        r" AND :d\.version = :v AND :d\.reviewer_membership_id = :v AND :d\.invalidated_at IS NULL",
    )
)
"""What a reviewer writes his own draft with."""
"""What one reviewer decided on one unit and has not sent, whole: without his membership in the
condition it does not match (spec 04-02 §決策草稿 第 1、2 條: a reviewer gets his own back).
Which file may read it is held by ``tests/lint/test_review_draft_access.py``; that nobody else
learns of it is shown by ``test_review_draft_blind.py``."""

_SENT = "annotation_review_submission_revision"
_OWN_REVIEW = re.compile(
    r"^SELECT :s\.version, :s\.decision_payload FROM :s"
    r" JOIN annotation_review_unit ON annotation_review_unit\.assignment_id = :s\.assignment_id"
    r" JOIN task_membership"
    r" ON task_membership\.id = annotation_review_unit\.reviewer_membership_id"
    r" WHERE :s\.assignment_id = :v AND task_membership\.user_id = :v"
    r" ORDER BY :s\.version DESC LIMIT :v(?: OFFSET :v)?$".replace(":s", _SENT).replace(
        ":v", _BOUND
    )
)
"""The last review of one unit when the caller sent it, whole: without his account in the
condition it does not match (spec review-submission 「別人看不出審核的內容」)."""
_SENDS_REVIEW = re.compile(
    r"^INSERT INTO :s \([\w, ]+\) VALUES \(:v(?:, :v)*\)$".replace(":s", _SENT).replace(
        ":v", _BOUND
    )
)
"""What adds a review; no value comes back, so nothing may follow."""

_LAST_REVIEW, _VOTES, _FINAL_ANSWER = (
    re.compile(rf"^{statement.replace(':t', table).replace(':v', _BOUND)}$")
    for table, statement in (
        (
            _SENT,
            r"SELECT :t\.id, :t\.version, :t\.decision_payload FROM :t"
            r" WHERE :t\.assignment_id = :v ORDER BY :t\.version DESC LIMIT :v(?: OFFSET :v)?",
        ),
        (
            "annotation_arbitration_vote",
            r"SELECT :t\.id, :t\.output_key, :t\.item_key, :t\.choice, :t\.reason FROM :t"
            r" WHERE :t\.assignment_id = :v ORDER BY :t\.item_no",
        ),
        (
            "annotation_final_answer",
            r"SELECT :t\.assignment_id, :t\.payload FROM :t WHERE :t\.assignment_id IN \(:v\)",
        ),
    )
)
"""What is in dispute in one unit, how it was ruled on and the answer it ended with, each whole:
without the unit it does not match (#1350). Who may see any of it is shown by
``test_arbitration_isolation.py``; the reason of a ruling is only compared with one sent again."""
_LEFT_TO_LEADER = re.compile(
    r"^SELECT count\(CASE WHEN \(:e\.id IS NULL\) THEN votes\.assignment_id END\) AS \w+"
    r" FROM \(SELECT :t\.assignment_id AS assignment_id FROM :t"
    r" WHERE :t\.run_id IN \(:v(?:, :v)*\) AND :t\.choice = 'neither'\) AS votes"
    r" FULL OUTER JOIN :e ON :e\.assignment_id = votes\.assignment_id$".replace(
        ":t", "annotation_arbitration_vote"
    )
    .replace(":e", "task_annotation_exclusion")
    .replace(":v", _BOUND)
)
"""How many items of some runs were left to the project leader, whole: one number and nothing of
which they are. It is for whoever shows that number or has to know whether a round is over."""
_RULES_ON_IT = re.compile(
    r"^INSERT INTO annotation_(?:arbitration_vote|final_answer) \([\w, ]+\)"
    r" VALUES \(:v(?:, :v)*\)$".replace(":v", _BOUND)
)
"""What a ruling adds; no value comes back, so nothing may follow."""

_REPLACING = tuple(
    re.compile(rf"^{statement.replace(':v', _BOUND)}$")
    for statement in (
        # New files, and kept ones copied inside the database: no value comes back, so nothing
        # may follow, a RETURNING least of all.
        r"INSERT INTO dataset_(?:import_batch|item_private) \([\w, ]+\) VALUES \(:v(?:, :v)*\)",
        r"INSERT INTO dataset_import_batch \([\w, ]+\) SELECT (?::v AS \w+, )+"
        r"dataset_import_batch\.\w+(?:, dataset_import_batch\.\w+)* FROM dataset_import_batch"
        r" WHERE dataset_import_batch\.id = :v",
        r"INSERT INTO dataset_item_private \([\w, ]+\) SELECT (\w+)\.id, :v AS \w+"
        r"(?:, dataset_item_private\.\w+)+ FROM dataset_item_private"
        r" JOIN dataset_item AS (\w+) ON \2\.id = dataset_item_private\.dataset_item_id"
        r" JOIN dataset_item AS \1 ON \1\.source_row_no = \2\.source_row_no"
        r" WHERE \2\.dataset_import_batch_id = :v AND \1\.dataset_import_batch_id = :v",
        # Sealing counts the protected rows and reads what its digest covers, as for a new task.
        r"SELECT dataset_item\.dataset_import_batch_id,"
        r" count\(dataset_item_private\.dataset_item_id\) AS \w+ FROM .*",
        r"SELECT dataset_version\.id, dataset_version\.dataset_id, dataset_version\.version_no,"
        r" dataset_version\.state, dataset_version\.content_digest, dataset_version\.digest_salt,"
        r" dataset_version\.sealed_at FROM dataset_version WHERE dataset_version\.id = \S+",
        r"SELECT dataset_import_batch\.id, dataset_import_batch\.source_ordinal,"
        r" dataset_import_batch\.source_digest, dataset_import_batch\.record_path,"
        r" dataset_import_batch\.preprocessing_version, dataset_import_batch\.item_count,"
        r" dataset_import_batch\.classification_manifest, dataset_import_batch\.content_digests,"
        r" dataset_import_batch\.review_outcome, dataset_import_batch\.review_basis,"
        r" dataset_import_batch\.public_column_facts"
        r" FROM dataset_import_batch WHERE dataset_import_batch\.dataset_version_id = \S+"
        r" ORDER BY dataset_import_batch\.source_ordinal",
    )
)
"""The whole statements that write and seal the next version of a dataset."""

MAY_SELECT: Mapping[str, tuple[re.Pattern[str], ...]] = {
    "getTaskDataset": (_PUBLIC_LIST, _NAME_AND_SIZE),
    "getTaskLabelPreview": (_PUBLIC_LIST,),
    "createTaskBasicInfoImpact": (_PUBLIC_LIST,),
    "updateTaskBasicInfo": (_PUBLIC_LIST,),
    "createTaskDatasetImpact": (_COLUMNS_DIGEST, _SIZE),
    "createTaskPublication": (_PUBLIC_LIST,),
    "getReviewWorkspaceUnit": (_OWN_DRAFT, _OWN_REVIEW, _LAST_REVIEW, _VOTES, _FINAL_ANSWER),
    "updateReviewDraft": (_OWN_DRAFT, *_SAVES_DRAFT),
    "updateReviewSubmission": (_OWN_REVIEW, _SENDS_REVIEW, _LEFT_TO_LEADER),
    "updateReviewArbitration": (_LAST_REVIEW, _VOTES, _RULES_ON_IT, _LEFT_TO_LEADER),
    "getTaskOverview": (_LEFT_TO_LEADER,),
    "getTaskMemberOverview": (_LEFT_TO_LEADER,),
    "createTaskCycleClosure": (_LEFT_TO_LEADER,),
    # The whole statements first: the others take a part out, after which they match no more.
    "updateTaskDataset": (*_REPLACING, _PUBLIC_LIST, _COLUMNS_DIGEST, _SIZE),
}
"""What single operations may select on top of the others: the columns a project leader may see
or use while editing a draft and, only for ``getTaskDataset``, the name and size of its files
(spec 05-03-S68, #1200). A change of the files needs the sizes for the limit of them all, and
a publication has to know whether the items' ``id`` is public in every file, because it prepares
how the annotation list names them and what it is searched by (#1338). A reviewer reads and saves
his own unsent decisions (#1228), and sends them and gets back what he sent (#1229); an
arbiter reads both sides of a unit in dispute and rules on it (#1350). None of their operations
may select anything of a dataset."""

_NAMES_RECORDS = frozenset({"updateTaskBasicInfo", "updateTaskDataset"})
_DECLARED = re.compile(r"payload\.dataset\.files\.\d+(?=\.|$)")
_RECORD = re.compile(r"dataset\.files\.[1-9]\d*\.records\.[1-9]\d*")


def marked_file(rows: int = 5, missing: Sequence[int] = ()) -> SourceFile:
    """Return a file with every kind of protected data; ``missing`` rows have no answer."""
    file = canary_file(rows)
    records = json.loads(file.content)
    for row in missing:
        records[row - 1][CANARIES["answer_column"]] = ""
    return replace(file, content=json.dumps(records).encode(), name=FILE_NAME)


async def secrets_of(db: AsyncSession) -> dict[str, str]:
    """Return every string no one may read, by what it is.

    A project leader may read the two digests, so those are not in it.
    """
    await db.commit()
    found = {**CANARIES, "file name": FILE_NAME}
    # The session may hold these rows from before; what the database has now is what counts.
    now = {"populate_existing": True}
    for batch in await db.scalars(select(DatasetImportBatch).execution_options(**now)):
        found[f"stored source {batch.id}"] = batch.source_ref
        found[f"stored source key {batch.id}"] = batch.source_ref.rsplit("/", 1)[-1]
        found[f"source salt {batch.id}"] = batch.source_digest_salt
        for kind, digest in dict(batch.content_digests).items():
            found[f"{kind} digest {batch.id}"] = str(digest)
        evidence = batch.review_evidence
        if evidence is not None:
            found[f"stored document {batch.id}"] = str(evidence["object_key"])
    for version in await db.scalars(select(DatasetVersion).execution_options(**now)):
        if version.digest_salt is not None:  # It goes with the content.
            found[f"version salt {version.id}"] = version.digest_salt
    await db.commit()
    return found


async def reviewers_of(db: AsyncSession) -> dict[str, str]:
    """Return the membership and the account of whoever has a review unit, by its slot."""
    await db.commit()
    unit, member = AnnotationReviewUnit, TaskMembership
    rows = await db.execute(
        select(unit.assignment_id, member.id, member.user_id).join(
            member, member.id == unit.reviewer_membership_id
        )
    )
    found = {}
    for slot, membership, account in rows.tuples():
        found[f"reviewer of {slot}"] = str(membership)
        found[f"reviewer's account of {slot}"] = str(account)
    await db.commit()
    return found


def found_in(text: str, secrets: Mapping[str, str], *, hints: bool = True) -> list[str]:
    """Return the names of the secrets in ``text``, and the words that hint at one."""
    folded = text.casefold()
    found = [name for name, secret in secrets.items() if secret.casefold() in folded]
    return found + (sorted(set(_HINTS.findall(text))) if hints else [])


def said(response: httpx.Response) -> str:
    """Return everything a response says: its status line, headers and body."""
    return f"{response.status_code} {response.headers.multi_items()} {response.text}"


def said_by(operation: str, response: httpx.Response) -> str:
    """Return what a response says, without the one thing the operation may tell.

    ``getTaskDataset`` tells the name of the source files (spec 05-03-S68). A refused save tells
    which imported records have no value in a **public** column, at the place where a refused
    publication tells which have no answer; so the place is left out only next to the code
    ``missing_value`` (#1200). A refused change of the files also names places in the
    declarations it was sent, which start with ``payload``. All the rest of the response is
    still looked at.
    """
    if operation == "getTaskDataset" and response.status_code == 200:
        return said(response).replace(FILE_NAME, "")
    if operation in _NAMES_RECORDS and response.status_code == 400:
        body = response.json()
        for item in body["errors"]:
            if item["code"] == "missing_value" and _RECORD.fullmatch(item["field"]):
                item["field"] = ""
            if operation == "updateTaskDataset":
                item["field"] = _DECLARED.sub("", item["field"])
        told = json.dumps(body, ensure_ascii=False)
        return f"{response.status_code} {response.headers.multi_items()} {told}"
    return said(response)


async def audit_text(db: AsyncSession) -> str:
    """Return every column of every audit record as text."""
    await db.commit()
    rows = await db.execute(select(AuditEvent.__table__))
    return "\n".join(str(tuple(row)) for row in rows)


@contextmanager
def sent_statements(engine: Engine) -> Iterator[list[str]]:
    """Collect every statement the engine sends inside the block."""
    seen: list[str] = []

    def record(_conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        seen.append(" ".join(statement.split()))

    event.listen(engine, "before_cursor_execute", record)
    try:
        yield seen
    finally:
        event.remove(engine, "before_cursor_execute", record)


def forbidden_statement(statement: str, operation: str = "") -> bool:
    """Whether a request's statement reads protected content, or how many answers are missing.

    Args:
        statement: The statement, in one line.
        operation: The operation that sent it; its ``MAY_SELECT`` is overlooked.
    """
    for allowed in MAY_SELECT.get(operation, ()):
        statement = allowed.sub("", statement)
    if _FORBIDDEN.search(statement):
        return True
    return "missing_answer_count" in re.sub(r"missing_answer_count > ", "", statement)


@contextmanager
def worker_messages() -> Iterator[list[str]]:
    """Collect every message handed to the queue and every background task that starts."""
    seen: list[str] = []

    def published(sender: object = None, body: object = None, **_: Any) -> None:
        seen.append(f"{sender} {body!r}")

    def started(sender: Any = None, args: object = None, kwargs: object = None, **_: Any) -> None:
        seen.append(f"{getattr(sender, 'name', sender)} {args!r} {kwargs!r}")

    before_task_publish.connect(published, weak=False)
    task_prerun.connect(started, weak=False)
    try:
        yield seen
    finally:
        before_task_publish.disconnect(published)
        task_prerun.disconnect(started)


@dataclass
class Scan:
    """Calls operations as one person and keeps what each response and query gave away.

    Attributes:
        secrets: What was looked for so far. A request can make secrets and delete them, so they
            are read before and after every request, and what was known stays known. Those of a
            creation that was rolled back are not in it: nothing is protected with them.
        leaks: What was given away, by operation.
        statuses: The lowest status each operation answered, so whether it ever succeeded.
        reviewers: Who reviews what, looked for in everything an annotator's page says.
    """

    caller: Browser
    db: AsyncSession
    engine: Engine
    secrets: dict[str, str] = field(default_factory=dict)
    leaks: list[str] = field(default_factory=list)
    statuses: dict[str, int] = field(default_factory=dict)
    reviewers: dict[str, str] = field(default_factory=dict)

    async def call(self, operation: Operation, target: Target, request: dict[str, Any]) -> str:
        """Send one request, check it, and return the response's body."""
        self.secrets |= await secrets_of(self.db)
        with sent_statements(self.engine) as sent:
            response = await self.caller.request(
                operation.method,
                operation.url(target),
                csrf=operation.method != "GET",
                **request,
            )
        self.secrets |= await secrets_of(self.db)
        best = self.statuses.get(operation.id, response.status_code)
        self.statuses[operation.id] = min(best, response.status_code)
        self._note(operation.id, response, sent)
        if ANNOTATORS in operation.url(target):
            self.reviewers |= await reviewers_of(self.db)
            told = found_in(said(response), self.reviewers, hints=False)
            self.leaks += [f"{operation.id}: {name}" for name in told]
        return response.text

    def _note(self, name: str, response: httpx.Response, sent: list[str]) -> None:
        refused = name == "createTaskPublication" and "missing_answer_total" in response.text
        text = said_by(name, response)
        self.leaks += [
            f"{name}: {secret}" for secret in found_in(text, self.secrets, hints=not refused)
        ]
        # Creating a task writes the protected half itself, and the refused publication is the
        # one request that may ask which answers are missing (spec 05-03 Q21).
        if name != "createTask" and not refused:
            self.leaks += [
                f"{name}: {each[:80]}" for each in sent if forbidden_statement(each, name)
            ]


@dataclass
class Watch:
    """Everything the application wrote while a test ran, apart from its responses."""

    engine: Engine
    db: AsyncSession
    spool: Path
    log: io.StringIO
    records: pytest.LogCaptureFixture
    messages: list[str]

    async def leaks(self) -> list[str]:
        """Return what leaked, each with the place it leaked to."""
        secrets = await secrets_of(self.db)
        lines = [f"{record.getMessage()} {record.__dict__}" for record in self.records.records]
        places = {
            "log": self.log.getvalue() + "\n".join(lines),
            "audit": await audit_text(self.db),
            "worker": "\n".join(self.messages),
            "temporary directory": "\n".join(str(path) for path in self.spool.rglob("*")),
        }
        # Statements are logged with their column names, so the log is not read for hints.
        found = [
            f"{place}: {name}"
            for place, text in places.items()
            for name in found_in(text, secrets, hints=place in {"audit", "worker"})
        ]
        return found + [f"left behind: {path.name}" for path in self.spool.iterdir()]
