"""What a change of the source files says and writes, whatever becomes of it (spec
dataset-protected-content "新的出口都不給受保護的內容"; Hard Rule 6).

The leak scan sends one change that succeeds (``test_dataset_leak_scan.py``). Here are the ones
that do not: every way to be refused, every write that fails, and a commit whose result nobody
knows. Everything protected in the files, and the names in the wrong requests, are canaries.
"""

import io
import json
import logging
import tempfile
from collections.abc import Callable, Iterator, Sequence
from contextlib import contextmanager
from dataclasses import dataclass, field, replace
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditEvent
from app.core.config import Settings
from app.modules.dataset.classification import FileClassification, FileReview
from tests.factories.datasets import CANARIES, SourceFile
from tests.support.browser import Browser
from tests.support.dataset_change import Draft, create_draft, state_of
from tests.support.leak_calls import Target, operations
from tests.support.leak_scan import FILE_NAME, Scan, Watch, marked_file, worker_messages
from tests.support.leak_scene import DOCUMENT, target_of
from tests.support.profile import assert_error
from tests.support.publications import ReadyTask, add_team
from tests.support.task_list import Role, sign_in
from tests.support.version_removal import run_daily, versions_of
from tests.support.write_points import write_faults

pytestmark = pytest.mark.integration

OWNER = "leader@example.com"
ANSWER, SPLIT, OTHER = [CANARIES[f"{kind}_column"] for kind in ("answer", "split", "other")]
READS = ("getTaskDataset", "getTaskLabelPreview", "getTaskDatasetLineage")


def _file(rows: int = 4, *, gap: bool = False, **changes: Any) -> SourceFile:
    """Return a marked file with a public ``note``; with ``gap`` the second record lacks it."""
    file = marked_file(rows)
    records = json.loads(file.content)
    for number, record in enumerate(records, start=1):
        record["note"] = None if gap and number == 2 else "a note"
    kinds = FileClassification(("text", "note"), (ANSWER,), (SPLIT,), (OTHER,))
    noted = replace(file, content=json.dumps(records).encode(), classification=kinds)
    return replace(noted, **changes)


def _kinds(**changes: tuple[str, ...]) -> SourceFile:
    file = _file()
    return replace(file, classification=replace(file.classification, **changes))


def _records(**changes: Any) -> SourceFile:
    """Return a file whose second record has other values, or more columns."""
    file = _file()
    records = json.loads(file.content)
    records[1].update(changes)
    return replace(file, content=json.dumps(records).encode())


@dataclass(frozen=True)
class Refused:
    """A change that is refused, and the code that says why."""

    code: str
    files: Sequence[SourceFile] = field(default_factory=lambda: [_file()])
    kept: Sequence[int] = (1,)
    changes: dict[str, Any] = field(default_factory=dict)
    status: int = 400


THREAD = {**dict.fromkeys(("speaker", "turnId", "replyTo")), "column": "text", "text": ANSWER}
REFUSED = {
    "no file left": Refused("dataset_required", [], ()),
    "the same files": Refused("dataset_unchanged", []),
    "another source": Refused("unknown_source", kept=(7,)),
    "another place of the records": Refused("row_source_fixed", changes={"rowSource": [ANSWER]}),
    "too many files": Refused("too_many_files", [_file()] * 10),
    "a kept column without a value": Refused(
        "missing_value", changes={"fieldRoles": {"text": "evidence", "note": "input"}}
    ),
    "a protected column as input": Refused(
        "not_a_column", changes={"fieldRoles": {ANSWER: "input"}}
    ),
    "a protected title": Refused("not_a_column", changes={"listTitle": OTHER}),
    "a protected field of the turns": Refused("not_a_column", changes={"threadFields": THREAD}),
    "nobody said it is protected": Refused("unclassified_column", [_kinds(other=())]),
    "a column that is not there": Refused(
        "not_a_column", [_kinds(public=("text", "note", "CANARY"))]
    ),
    "one column twice": Refused("duplicate", [_kinds(answer=(ANSWER, ANSWER))]),
    "two split columns": Refused("several_split_columns", [_kinds(split=(SPLIT, OTHER), other=())]),
    "an input that is protected": Refused(
        "role_not_public", [_kinds(public=("note",), other=(OTHER, "text"))]
    ),
    "a review against its file": Refused(
        "review_contradicts_classification",
        [_kinds(public=("text", "note", ANSWER, SPLIT, OTHER), answer=(), split=(), other=())],
    ),
    "a review without a reason": Refused(
        "blank", [_file(review=FileReview("sensitive_fields_protected", " "))]
    ),
    "a document of another kind": Refused(
        "unsupported_format", [_file(evidence=("CANARY.exe", b"CANARY"))]
    ),
    "a document that is not one": Refused(
        "unsupported_format", [_file(evidence=("CANARY.pdf", b"CANARY"))]
    ),
    "a file of another kind": Refused("unsupported_format", [_file(name="CANARY.csv")]),
    "not JSON": Refused("invalid_json", [_file(content=_file().content[:-3])]),
    "not UTF-8": Refused("not_utf8", [_file(content=b'[{"CANARY":"\xff"}]')]),
    "a name twice": Refused(
        "duplicate_field",
        [_file(content=_file().content.replace(b'"note"', f'"{ANSWER}"'.encode(), 1))],
    ),
    "a part that is unknown": Refused("unknown_split", [_records(**{SPLIT: "CANARY-PART"})]),
    "an input without a value": Refused("missing_value", [_records(text="")]),
    "other columns": Refused(
        "columns_differ",
        [
            replace(
                _records(**{"CANARY-MORE": 1}),
                classification=_kinds(other=(OTHER, "CANARY-MORE")).classification,
            )
        ],
    ),
    "nobody confirmed": Refused(
        "TASK_SETTINGS_RESET_UNCONFIRMED", changes={"acknowledgeResets": False}, status=409
    ),
    "a key nobody knows": Refused("extra_forbidden", changes={ANSWER: OTHER}, status=422),
}


@pytest.fixture
def spool(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """Give the process a temporary directory of its own."""
    directory = tmp_path / "spool"
    directory.mkdir()
    monkeypatch.setattr(tempfile, "tempdir", str(directory))
    return directory


@pytest.fixture
def watch(
    app: FastAPI,
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    spool: Path,
    caplog: pytest.LogCaptureFixture,
    capture_logs: Callable[[Settings], io.StringIO],
) -> Iterator[Watch]:
    """Watch the logs, the audit table, the worker's messages and the temporary directory."""
    log = capture_logs(app.state.settings.model_copy(update={"log_level": "DEBUG"}))
    caplog.set_level(logging.DEBUG)
    with worker_messages() as messages:
        yield Watch(app.state.engine.sync_engine, audit_db, spool, log, caplog, messages)


@pytest.fixture
async def draft(audit_client: httpx.AsyncClient, audit_db: AsyncSession) -> Draft:
    leader = await sign_in(audit_client, audit_db, OWNER)
    return await create_draft(leader, [_file(gap=True)])


@pytest.fixture
async def target(draft: Draft, audit_db: AsyncSession) -> Target:
    team, roster = await add_team(audit_db, draft.id, annotators=3, reviewers=1, arbiters=1)
    return await target_of(audit_db, ReadyTask(draft.id, draft.leader, team, roster), OWNER, OWNER)


async def _call(scan: Scan, target: Target, name: str, request: dict[str, Any]) -> dict[str, Any]:
    """Call an operation and return its body without the two parts that differ every time."""
    [operation] = [each for each in operations(DOCUMENT) if each.id == name]
    body: dict[str, Any] = json.loads(await scan.call(operation, target, request))
    return {key: value for key, value in body.items() if key not in ("timestamp", "traceId")}


async def _change(draft: Draft, refused: Refused) -> dict[str, Any]:
    revision, parts = await draft.request(refused.kept, refused.files, **refused.changes)
    return {"files": parts, "headers": {"X-Expected-Revision": revision}}


# --- every way to be refused ------------------------------------------------------------


@pytest.fixture
async def leaders(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, draft: Draft
) -> tuple[Browser, Browser]:
    """The project leader, and another one who also annotates."""
    lead, annotate = Role(draft.id, "project_leader"), Role(draft.id, "annotator")
    return draft.leader, await sign_in(audit_client, audit_db, "both@example.com", lead, annotate)


@pytest.mark.parametrize("why", REFUSED)
async def test_a_refused_change_gives_nothing_away(
    draft: Draft,
    target: Target,
    leaders: tuple[Browser, Browser],
    watch: Watch,
    tmp_path: Path,
    why: str,
) -> None:
    """Scenario: 專案負責人也拿不到 (every change that fails); 換檔的紀錄沒有內容 (refused)."""
    case = REFUSED[why]
    request = await _change(draft, case)
    before = await state_of(watch.db, draft.id, tmp_path / "uploads")
    told = []

    for leader in leaders:
        scan = Scan(leader, watch.db, watch.engine)
        told.append(await _call(scan, target, "updateTaskDataset", request))
        assert scan.statuses == {"updateTaskDataset": case.status}, told
        assert scan.leaks == []

    assert told[0] == told[1]
    codes = {told[0]["code"], *(error["code"] for error in told[0].get("errors") or ())}
    assert case.code in codes
    assert await state_of(watch.db, draft.id, tmp_path / "uploads") == before
    assert await watch.leaks() == []


@pytest.mark.parametrize(
    ("said_too_much", "leak"),
    [
        (CANARIES["basis"], "basis"),
        (CANARIES["evidence_name"], "evidence_name"),
        (OTHER, "other_column"),
        (FILE_NAME, "file name"),
        ("dataset.files.1.records.2", "dataset.files"),
    ],
)
async def test_a_refusal_that_says_more_is_caught(
    draft: Draft,
    target: Target,
    audit_client: httpx.AsyncClient,
    watch: Watch,
    said_too_much: str,
    leak: str,
) -> None:
    """What a refused change may tell of its places excuses nothing else in the answer."""
    request = await _change(draft, REFUSED["a kept column without a value"])

    async def give_away(response: httpx.Response) -> None:
        response.headers["X-Trace"] = said_too_much

    audit_client.event_hooks["response"].append(give_away)
    scan = Scan(draft.leader, watch.db, watch.engine)
    await _call(scan, target, "updateTaskDataset", request)

    assert f"updateTaskDataset: {leak}" in scan.leaks


async def test_a_change_that_keeps_a_file_reads_nothing_back(
    draft: Draft, target: Target, watch: Watch
) -> None:
    """The copies of the kept records and the new ones are the statements the scan lets pass."""
    scan = Scan(draft.leader, watch.db, watch.engine)

    await _call(scan, target, "updateTaskDataset", await _change(draft, Refused("")))

    assert scan.statuses == {"updateTaskDataset": 200}
    assert scan.leaks == []


async def test_both_leaders_read_the_same_of_the_dataset(
    target: Target, leaders: tuple[Browser, Browser], watch: Watch
) -> None:
    """Scenario: 專案負責人也拿不到 (the same content for the one who annotates)."""
    told = []
    for leader in leaders:
        scan = Scan(leader, watch.db, watch.engine)
        told.append([await _call(scan, target, name, {}) for name in READS])
        assert scan.statuses == dict.fromkeys(READS, 200)
        assert scan.leaks == []

    assert told[0] == told[1]


async def test_a_column_that_is_protected_and_none_get_one_answer(
    draft: Draft, target: Target, watch: Watch
) -> None:
    """Scenario: 不存在與受保護的欄位得到同一個答案 (the change, its impact and the save)."""
    scan = Scan(draft.leader, watch.db, watch.engine)
    kept = {"keptSources": [1], "newFileCount": 1, "newRecordCount": 4, "newByteSize": 9}
    told: dict[str, list[dict[str, Any]]] = {}
    for column in (ANSWER, SPLIT, OTHER, "ghost"):
        roles = {"text": "input", column: "evidence"}
        revision, section = await draft.section(fieldRoles=roles)
        impact = {"revision": revision, **section, "dataset": kept}
        del section["rowSource"]
        requests = {
            "updateTaskDataset": await _change(draft, Refused("", changes={"fieldRoles": roles})),
            "createTaskDatasetImpact": {"json": impact},
            "updateTaskBasicInfo": {
                "json": {"revision": revision, **section, "acknowledgeResets": False}
            },
            "createTaskBasicInfoImpact": {"json": {"revision": revision, **section}},
        }
        told[column] = [
            await _call(scan, target, name, request) for name, request in requests.items()
        ]

    assert all(answers == told["ghost"] for answers in told.values())
    codes = [[error["code"] for error in a.get("errors") or ()] for a in told["ghost"]]
    assert codes == [["not_a_column"], [], ["not_a_column"], ["not_a_column"]]
    assert scan.leaks == []


# --- what is written, whatever becomes of it ----------------------------------------------


@contextmanager
def _lost_commit(patched: pytest.MonkeyPatch, *, applied: bool) -> Iterator[None]:
    """Lose the connection at the commit, after or before the database applied it."""
    commit = AsyncSession.commit

    async def lost(self: AsyncSession) -> None:
        if applied:
            await commit(self)
        said = CANARIES["answer"]
        raise OperationalError(said, {}, Exception(said), connection_invalidated=True)

    with patched.context() as only_here:
        only_here.setattr(AsyncSession, "commit", lost)
        yield


async def _audited(db: AsyncSession) -> dict[str, set[str]]:
    """Return what each action was written for, which is nothing twice."""
    await db.rollback()
    events = (await db.scalars(select(AuditEvent))).all()
    told: dict[str, set[str]] = {}
    for each in events:
        told.setdefault(each.action, set()).add(str(each.target_id))
    assert sum(map(len, told.values())) == len(events)
    return told


async def test_no_record_of_a_change_holds_protected_content(
    app: FastAPI, draft: Draft, watch: Watch, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Scenario: 換檔的紀錄沒有內容 (the application's; the database's own log is looked at by
    ``scripts/check-dataset-db-log.sh``)."""
    answers = []
    with write_faults(watch.engine) as faults:
        for _ in range(2):
            # The first one also stores a configuration, which does not change after that.
            faults.arm(None)
            done = await draft.replace([1], [_file()])
            assert done.status_code == 200, done.text
        points = len(faults.points)
        revision, parts = await draft.request([1], [_file()])
        for fail_at in range(1, points + 1):
            faults.arm(fail_at)
            answers.append(await draft.send(revision, parts))
            assert len(faults.points) == fail_at
        faults.arm(None)
    for applied in (False, True):
        with _lost_commit(monkeypatch, applied=applied):
            answers.append(await draft.send(revision, parts))
    answers.append(await draft.send(revision, parts))

    for failed in answers[:-1]:
        assert_error(failed, 500, "INTERNAL_ERROR")
    assert points > 10
    assert_error(answers[-1], 409, "TASK_SETTINGS_CONFLICT")
    for answer in (done, *answers):
        assert "CANARY" not in answer.text + str(answer.headers)
    assert await watch.leaks() == []
    versions = [each.id for each in await versions_of(watch.db, draft.id)]
    # One message for each change that was answered, with the version before it and nothing else.
    sent = [each for each in watch.messages if "remove_replaced_dataset " in each]
    assert sent == watch.messages
    assert [str(each) in message for each, message in zip(versions, sent, strict=False)] == [
        True,
        True,
    ]
    await run_daily(app)
    assert await watch.leaks() == []
    assert len(versions) == 4, "the task's first, two changes and the one whose answer was lost"
    assert await _audited(watch.db) == {
        "dataset_version.sealed": set(map(str, versions)),
        "dataset_version.content_deleted": set(map(str, versions[:-1])),
    }
