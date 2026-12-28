"""What nobody can find out by searching the annotation list (Hard Rule 6; spec
annotation-list-search 「搜不到的內容和不存在的詞沒有差別」).

Every kind of content that may not be searched has a mark of its own. Looking for a mark, or for
the name of its column, has to give the bytes that looking for nothing gives. That the whole list
of two tasks which differ in nothing but the test set is the same, searches included, is in
``test_annotation_list_isolation.py``.
"""

import logging
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import Engine, event, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.annotator_work_rules import ShareKey
from app.modules.task.item_summary import count_words
from app.modules.task.models import TaskRun
from app.modules.task.repository import AnnotatorShareRepository
from app.modules.task.repository.search_texts import Asked, SearchTextRepository
from tests.factories.datasets import source_file
from tests.support.annotation_list import DRAFT, SENT, UNTOUCHED, member_of, set_config, work_on
from tests.support.leak_scan import found_in, marked_file, said, secrets_of
from tests.support.listed_task import CALLER, Listed
from tests.support.publications import add_ready_task
from tests.support.registration import masked
from tests.support.search_texts import stored_texts
from tests.support.task_list import Role, sign_in, stored_task
from tests.support.trial_rounds import add_trial_round

pytestmark = pytest.mark.integration

STATUSES = (None, "submitted", "saved", "pending")
MARKS = {
    "answer": "CANARY-gold",
    "protected": "CANARY-person",
    "output": "CANARY-label",
    "unused": "CANARY-memo",
    "reference": "CANARY-source",
}
"""The column of each kind; its values are the name and ``-value``."""
OF_ANOTHER = "CANARY-somebody-elses"


async def _marked(client: httpx.AsyncClient, db: AsyncSession) -> Listed:
    """Return a round of four items: three of the caller's, and one of somebody else."""
    records = [
        {"text": OF_ANOTHER if n == 3 else f"text {n}"}
        | {name: f"{name}-value" for name in MARKS.values()}
        for n in range(5)
    ]
    file = source_file(
        records,
        public=["text", MARKS["output"], MARKS["unused"], MARKS["reference"]],
        answer=[MARKS["answer"]],
        other=[MARKS["protected"]],
        outcome="sensitive_fields_protected",
    )
    task = await add_ready_task(client, db, status="dry_run_in_progress", files=[file])
    roles = {"text": "input", MARKS["output"]: "output", MARKS["reference"]: "evidence"}
    await set_config(db, task.id, field_role_map=roles, field_order=list(roles))
    browser = await sign_in(client, db, CALLER, Role(task.id, "annotator"))
    me = await member_of(db, task.id, CALLER)
    run = await add_trial_round(db, task.id, holders=[me, me, me, task.annotators[0]])
    await work_on(db, task.id, run, [SENT, DRAFT, UNTOUCHED, SENT])
    return Listed(task, browser, me)


async def test_looking_for_what_is_hidden_is_looking_for_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 五種不能搜尋的內容和不存在的詞逐字相同."""
    mine = await _marked(client, account_db)
    task = str(mine.task.id)
    hidden = [*MARKS.values(), *(f"{name}-value" for name in MARKS.values()), OF_ANOTHER]

    for locale in ("zh-TW", "en"):
        for status in STATUSES:
            asked = {"locale": locale, "timeZone": "UTC"} | (
                {} if status is None else {"status": status}
            )
            nothing = await mine.ask(search="nobody wrote this", **asked)
            assert nothing.json()["data"]["total"] == 0
            for typed in hidden:
                response = await mine.ask(search=typed, **asked)
                assert masked(response, task) == masked(nothing, task), (typed, asked)
                assert sorted(response.headers) == sorted(nothing.headers)
    # The comparison is worth something: what may be found is found.
    assert (await mine.page(search="TEXT", timeZone="UTC"))["total"] == 3


async def test_the_database_already_leaves_out_what_is_not_the_callers(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The items of others are not even among the matches that are compared with the share."""
    mine = await _marked(client, account_db)
    task = await stored_task(account_db, mine.task.id)
    run = await account_db.scalar(select(TaskRun.id).where(TaskRun.task_id == mine.task.id))
    assert run is not None
    asked = Asked("e", count_words("en"), states=(), with_time=False, only=None)
    texts = SearchTextRepository(account_db)
    found = {
        member: [
            row.item_id
            for row in await AnnotatorShareRepository(account_db).rows_of(
                [
                    uuid.UUID(each.slot)
                    for each in await texts.candidates(
                        task.current_config_version_id, ShareKey(member, run), asked
                    )
                ]
            )
        ]
        for member in (mine.member, mine.task.annotators[0], mine.task.annotators[1])
    }

    items = mine.task.items
    assert {member: set(rows) for member, rows in found.items()} == {
        mine.member: set(items[:3]),
        mine.task.annotators[0]: {items[3]},
        mine.task.annotators[1]: set(),
    }


async def test_an_annotator_sees_no_ground_truth_anywhere(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S35] Scenario: 標記員看不到標準答案."""
    mine = await _marked(client, account_db)
    asked: list[dict[str, Any]] = [
        {"limit": 1, "offset": offset, **more}
        for more in (
            *({} if status is None else {"status": status} for status in STATUSES),
            *({"search": typed, "timeZone": "UTC"} for typed in ("text", "2", "Submitted")),
        )
        for offset in range(4)
    ]

    responses = [
        await mine.ask(locale=locale, **each) for each in asked for locale in ("en", "zh-TW")
    ]

    assert {response.status_code for response in responses} == {200}
    told = "\n".join(said(response) for response in responses)
    assert "CANARY" not in told
    assert "text 1" in told


async def test_an_annotator_and_a_reviewer_get_nothing_protected(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-02-S254] Scenario: 標記員與審核員拿不到受保護的資料: the titles and summaries, with
    three kinds of protected columns and a document as the evidence of the review."""
    task = await add_ready_task(
        client, account_db, status="dry_run_in_progress", files=[marked_file(5)]
    )
    await set_config(account_db, task.id, field_role_map={"text": "input"}, list_title="id")
    browser = await sign_in(client, account_db, CALLER, Role(task.id, "annotator"))
    me = await member_of(account_db, task.id, CALLER)
    await add_trial_round(account_db, task.id, holders=[me] * 4)
    other = await sign_in(client, account_db, "r@example.com", Role(task.id, "reviewer"))
    secrets = await secrets_of(account_db)

    page = await Listed(task, browser, me).ask()
    reviewed = await Listed(task, other, me).ask(role="reviewer", search="text", timeZone="UTC")

    rows = page.json()["data"]["items"]
    assert [(row["sampleId"], row["summary"]) for row in rows] == [
        (str(n), f"public text {n}") for n in range(1, 5)
    ]
    assert found_in(said(page), secrets) == []
    assert (reviewed.json()["data"]["items"], reviewed.json()["data"]["total"]) == ([], 0)
    assert found_in(said(reviewed), secrets) == []


@contextmanager
def _sent(engine: Engine) -> Iterator[list[str]]:
    """Collect every value a statement is sent with, but the content an import writes."""
    seen: list[str] = []

    def before(_conn: Any, _cursor: Any, statement: str, parameters: Any, *_: Any) -> None:
        seen.append(f"{' '.join(statement.split())} {parameters!r}")

    event.listen(engine, "before_cursor_execute", before)
    try:
        yield seen
    finally:
        event.remove(engine, "before_cursor_execute", before)


async def test_nothing_hidden_is_prepared_or_passed_on(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Scenario: 備妥的字裡沒有不能搜尋的內容."""
    caplog.set_level(logging.DEBUG)
    mine = await _marked(client, account_db)
    version = (await stored_task(account_db, mine.task.id)).current_config_version_id
    texts = await stored_texts(account_db, version)

    # Somebody else's item is prepared too, as the version is prepared for everybody.
    assert sorted(text for text, _, _ in texts.values()) == [
        OF_ANOTHER.lower(),
        *(f"text {n}" for n in (0, 1, 2, 4)),
    ]
    typed = f"typed-{uuid.uuid4().hex}"
    asked: list[dict[str, str]] = [
        *({"search": word, "timeZone": "UTC"} for word in (typed, "text", "3")),
        *({"status": status} for status in STATUSES if status is not None),
        *({"search": typed}, {"search": typed, "timeZone": typed}, {"search": typed * 9}),
    ]
    with _sent(app.state.engine.sync_engine) as sent:
        responses = [await mine.ask(**each) for each in asked]
    assert {response.status_code for response in responses} == {200, 422}
    told = "\n".join(said(response) for response in responses)
    assert "CANARY" not in told
    assert typed not in told
    assert "CANARY" not in "\n".join(sent)
    logged = "\n".join(
        f"{record.getMessage()} {record.args}"
        for record in caplog.records
        if not record.name.startswith("httpx")
    )
    assert "CANARY" not in logged
    assert typed not in logged
