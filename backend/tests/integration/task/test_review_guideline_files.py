"""Opening a file of either group of instructions as a reviewer (spec review-workspace-access
"說明檔案給兩組而且只給釘住的那一版"; annotation-guideline-files "只有 PDF 可以在頁面裡直接載入").

The files are in the real storage. The rules of the headers are those of
``test_annotation_guideline_files.py``, because both routes send the same response.
"""

import os
import uuid
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import Task
from tests.support.annotation_guideline import stored_asset
from tests.support.annotation_workspace import part_path, save_guideline
from tests.support.avatars import png
from tests.support.history import add_person
from tests.support.leak_scan import sent_statements
from tests.support.review_floor import add_floor
from tests.support.review_workspace import FILE, Reviewer, as_reviewer, call
from tests.support.task_authz import assert_status
from tests.support.task_create import PDF, stored_files
from tests.support.trial_rounds import add_trial_round, close_current_cycle

pytestmark = pytest.mark.integration

PAGE = b"<script>1</script>"
SECRET = PDF + b"% for reviewers"


@pytest.fixture
def uploads(tmp_path: Path) -> Path:
    """Return the upload storage's root of the app under test."""
    return tmp_path / "uploads"


async def _reviewer(
    client: httpx.AsyncClient, db: AsyncSession, root: Path
) -> tuple[Reviewer, str]:
    """Return a reviewer without any unit in a round with files, and their version."""
    floor = await add_floor(client, db, reviewers=1, slots=0, kind="dry_run")
    task_id = floor.ready.id
    page = stored_asset(root, task_id, "x.md", PAGE)
    page |= {"filename": "x.html", "media_type": "text/html"}
    await save_guideline(
        db,
        task_id,
        annotator="",
        annotator_guideline_assets=[stored_asset(root, task_id, "a.pdf", PDF)],
        reviewer_guideline_assets=[
            stored_asset(root, task_id, "r.pdf", SECRET),
            stored_asset(root, task_id, "圖.png", png()),
            page,
        ],
    )
    await close_current_cycle(db, task_id)
    await add_trial_round(db, task_id, holders=[floor.annotators[0].member])
    jia = await as_reviewer(client, floor, floor.reviewers[0])
    return jia, (await jia.frame())["guidelineId"]


async def _open(
    jia: Reviewer, version: str | None, group: str, index: object, **how: Any
) -> httpx.Response:
    return await jia.ask(FILE, guidelineId=version, group=group, index=index, **how)


async def test_both_groups_can_be_read_with_the_headers_an_annotator_gets(
    client: httpx.AsyncClient, account_db: AsyncSession, uploads: Path
) -> None:
    """Scenarios: 兩組檔案各讀一次; 審核員讀檔案的規則相同."""
    jia, version = await _reviewer(client, account_db, uploads)

    told = [
        await _open(jia, version, group, index)
        for group, index in (("annotator", 0), ("reviewer", 0), ("reviewer", 1), ("reviewer", 2))
    ]

    assert [each.content for each in told] == [PDF, SECRET, png(), PAGE]
    assert [each.headers["Content-Type"] for each in told] == [
        "application/pdf",
        "application/pdf",
        "image/png",
        "application/octet-stream",
    ]
    assert [each.headers["Content-Disposition"].split(";")[0] for each in told] == [
        "inline",
        "inline",
        "attachment",
        "attachment",
    ]
    for each in told:
        assert each.headers["X-Content-Type-Options"] == "nosniff"
        assert each.headers["Cache-Control"] == "private, no-store"
        assert each.headers["Content-Length"] == str(len(each.content))


async def test_whatever_cannot_be_read_is_the_same_not_found(
    client: httpx.AsyncClient, account_db: AsyncSession, uploads: Path
) -> None:
    """另存新版之後的版本、``owner`` 這一組、超過個數的位置, and the annotators' own route."""
    db = account_db
    jia, version = await _reviewer(client, db, uploads)
    floor, task_id = jia.floor, jia.floor.ready.id
    later = stored_asset(uploads, task_id, "later.pdf", PDF)
    await save_guideline(db, task_id, annotator="", annotator_guideline_assets=[later])
    stored = await _next_version(jia, task_id)
    assert stored != version

    told = [
        await _open(jia, asked, group, index)
        for asked, group, index in (
            (stored, "annotator", 0),
            (str(uuid.uuid4()), "annotator", 0),
            ("CANARY", "annotator", 0),
            (None, "annotator", 0),
            (version, "owner", 0),
            (version, "annotators", 0),
            (version, "annotator", 1),
            (version, "reviewer", 3),
            (version, "reviewer", -1),
            (version, "reviewer", "01"),
        )
    ]
    told.append(await _open(jia, version, "annotator", 0, runType="official_run"))
    annotator = floor.annotators[0].browser
    for part in ("review-guideline-files/reviewer/0", "annotation-guideline-files/1"):
        for role in ("annotator", "reviewer"):
            told.append(
                await annotator.request(
                    "GET",
                    part_path(task_id, part, role),
                    params={"runType": "dry_run", "guidelineId": version},
                    headers={"Accept-Language": "en"},
                )
            )

    bodies = [assert_status(each, 404, "NOT_FOUND") for each in told]
    for body in bodies:
        del body["traceId"], body["timestamp"]
    assert all(body == bodies[0] for body in bodies)
    assert len({tuple(sorted(each.headers)) for each in told}) == 1
    assert (await _open(jia, version, "annotator", 0)).content == PDF


async def _next_version(jia: Reviewer, task_id: uuid.UUID) -> str:
    """Return the version the task has now, which the next round will get."""
    task = await jia.floor.db.get_one(Task, task_id, populate_existing=True)
    await jia.floor.db.commit()
    return str(task.current_guideline_version_id)


async def test_a_reviewer_who_is_not_on_the_roster_reads_them_too(
    client: httpx.AsyncClient, account_db: AsyncSession, uploads: Path
) -> None:
    jia, version = await _reviewer(client, account_db, uploads)
    outside = await add_person(account_db, jia.floor.ready.id, "reviewer")
    other = await as_reviewer(client, jia.floor, outside.membership_id)

    assert (await _open(other, version, "reviewer", 0)).content == SECRET


async def test_a_project_leader_reads_both_groups_of_the_pinned_version(
    client: httpx.AsyncClient, account_db: AsyncSession, uploads: Path
) -> None:
    """[04-02-S493] 例外處置看得到兩組說明, the files: only of the version of the run, and only as
    the leader he is; an annotator still finds nothing."""
    jia, version = await _reviewer(client, account_db, uploads)
    leader, task_id = jia.floor.ready.leader, jia.floor.ready.id

    async def opened(group: str, wanted: str = version, role: str = "project_leader") -> Any:
        how: dict[str, Any] = {"group": group, "index": 0, "guidelineId": wanted, "role": role}
        return await call(leader, task_id, FILE, **how)

    assert (await opened("annotator")).content == PDF
    assert (await opened("reviewer")).content == SECRET
    await save_guideline(account_db, task_id, annotator="later")
    for refused in (
        await opened("reviewer", await _next_version(jia, task_id)),
        await opened("reviewer", role="reviewer"),
        await opened("reviewer", role="annotator"),
    ):
        assert_status(refused, 404, "NOT_FOUND")


async def test_a_file_the_storage_lost_is_not_found_and_a_broken_storage_a_fault(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    uploads: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    jia, version = await _reviewer(client, account_db, uploads)
    [secret] = [each for each in stored_files(uploads) if each.read_bytes() == SECRET]
    secret.chmod(0)
    try:
        broken = await _open(jia, version, "reviewer", 0)
    finally:
        secret.chmod(0o600)
    secret.unlink()
    lost = await _open(jia, version, "reviewer", 0)

    assert_status(broken, 500, "INTERNAL_ERROR")
    assert_status(lost, 404, "NOT_FOUND")
    assert "guideline file missing from the storage" in caplog.text
    assert str(uploads) not in broken.text + lost.text


async def test_the_file_is_closed_and_the_database_let_go_of_before_it_is_opened(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    uploads: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """斷線後檔案有關: the response closes what the service opened, whoever goes away.

    The file is the stored one, and it is watched where the operating system opens it.
    """
    jia, version = await _reviewer(client, account_db, uploads)
    [stored] = [each for each in stored_files(uploads) if each.read_bytes() == PDF]
    pool, fdopen = app.state.engine.pool, os.fdopen
    held: list[int] = []
    streams: list[Any] = []

    def observed(descriptor: int, *how: Any, **more: Any) -> Any:
        stream = fdopen(descriptor, *how, **more)
        if os.path.sameopenfile(descriptor, reading.fileno()):
            held.append(pool.checkedout())
            streams.append(stream)
        return stream

    monkeypatch.setattr(os, "fdopen", observed)
    with stored.open("rb") as reading, sent_statements(app.state.engine.sync_engine) as sent:
        response = await _open(jia, version, "annotator", 0)

    assert response.content == PDF
    assert [each.closed for each in streams] == [True]
    assert held == [0]
    assert not [each for each in sent if each.startswith(("INSERT", "UPDATE"))]
