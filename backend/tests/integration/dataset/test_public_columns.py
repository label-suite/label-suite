r"""Whether a public column identifies every record of a version (#773 system-design §共用部分).

The answer is one yes or no. PostgreSQL decodes every escape of a ``json`` value it takes a
member from, and refuses ``\u0000`` and a lone surrogate, quoting the value in its error. A
column name may hold either, in a protected column too, so ``AWKWARD`` has the names that would
break the plain ``->``.
"""

import logging
import re
import traceback
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import event, select, update
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.dataset.models import DatasetImportBatch
from app.modules.dataset.repository.json_text import json_member_as_text
from app.modules.dataset.repository.public_columns import PublicColumnRepository
from app.modules.dataset.service import is_public_in_every_record
from app.modules.dataset.service.public_columns import ANSWERS, MAX_ANSWERS, RememberedAnswers
from tests.factories.datasets import SourceFile, import_dataset, import_draft, source_file
from tests.support.leak_scan import forbidden_statement, sent_statements

pytestmark = pytest.mark.integration

AWKWARD = (
    "a\x00b",
    "\ud800",
    "\\u0041",
    "\\\\u",
    'say "public"',
    "tab\tnew\nline\\",
    "中文 \U0001f600",
    "",
)


@pytest.fixture(autouse=True)
def _forget() -> Iterator[None]:
    """Start and leave each test like a new process."""
    ANSWERS.clear()
    yield
    ANSWERS.clear()


async def _version(
    db: AsyncSession, root: Path, user_id: uuid.UUID, files: list[SourceFile]
) -> uuid.UUID:
    imported, _ = await import_dataset(db, root, user_id, files)
    return imported.version_id


async def _asked(
    db: AsyncSession, root: Path, user_id: uuid.UUID, *files: SourceFile, column: str = "id"
) -> bool:
    return await is_public_in_every_record(
        db, await _version(db, root, user_id, list(files)), column
    )


GOOD = source_file([{"id": "a", "text": "x"}, {"id": "b", "text": "y"}], public=["id", "text"])


async def test_public_in_every_file_and_filled_in_every_record(
    db: AsyncSession, root: Path, user_id: uuid.UUID
) -> None:
    content = b'[{"id": 0, "text": ""}, {"id": false, "text": ""}, {"id": 1.10, "text": ""}]'
    other = source_file(content, public=["id", "text"])
    empty = source_file(b"[]")

    assert await _asked(db, root, user_id, GOOD, empty, other)


@pytest.mark.parametrize("kind", ["answer", "split", "other"])
async def test_one_file_that_protects_it_decides_without_looking_at_a_record(
    db: AsyncSession, root: Path, user_id: uuid.UUID, audited_engine: AsyncEngine, kind: str
) -> None:
    declared: dict[str, Any] = {kind: ["id"]}
    protected = source_file([{"id": "train", "text": "z"}] * 2, public=["text"], **declared)
    version = await _version(db, root, user_id, [GOOD, protected])

    with sent_statements(audited_engine.sync_engine) as sent:
        assert not await is_public_in_every_record(db, version, "id")

    assert not any("public_payload" in statement for statement in sent)


@pytest.mark.parametrize(
    "value",
    ['""', '" \\t\\n "', '"\\u3000\\ufeff"', "null", "[]", '["a"]', "{}", '{"a": 1}', None],
    ids=[
        "empty", "blank", "wide-blank", "null", "no-entries", "array", "no-fields", "object",
        "missing",
    ],
)  # fmt: skip
async def test_one_record_without_a_usable_value_decides(
    db: AsyncSession, root: Path, user_id: uuid.UUID, value: str | None
) -> None:
    record = '{"text": "z"}' if value is None else f'{{"text": "z", "id": {value}}}'
    content = f'[{{"id": "c", "text": "x"}}, {record}]'.encode()

    assert not await _asked(db, root, user_id, GOOD, source_file(content, public=["id", "text"]))


async def test_a_version_without_any_record_has_no_such_column(
    db: AsyncSession, root: Path, user_id: uuid.UUID
) -> None:
    draft = await import_draft(db, root, user_id, [GOOD])
    await db.execute(update(DatasetImportBatch).values(item_count=0))
    await db.commit()

    assert not await is_public_in_every_record(db, draft.version_id, "id")


async def test_awkward_text_beside_it_does_not_matter(
    db: AsyncSession, root: Path, user_id: uuid.UUID
) -> None:
    r"""``\\u0000`` is a backslash and four digits; a value of ``\u0000`` is not blank."""
    content = (
        rb'[{"id": "a", "n": "x\u0000y"}, {"id": "b", "n": "\ud800"}, {"id": "c", "n": "\udc00"},'
        rb' {"id": "d", "n": "\ud83d\ude00\\u0000\\\u0000"}, {"id": "\u0000", "n": ""},'
        rb' {"\u0069d": "e", "n": "\ud800\ud800\udc00\udc00"}, {"id": "\u4e2d", "n": ""}]'
    )

    assert await _asked(db, root, user_id, source_file(content, public=["id", "n"]))
    spaces = rb'[{"id": "\u3000", "n": "\u0000"}, {"id": "a", "n": "\u0000"}]'
    assert not await _asked(db, root, user_id, source_file(spaces, public=["id", "n"]))


async def test_any_protected_name_can_stand_beside_it(
    db: AsyncSession, root: Path, user_id: uuid.UUID
) -> None:
    rows = [{**dict.fromkeys(AWKWARD, "x"), **{f"p{name}": "y" for name in AWKWARD}, "id": "a"}] * 2
    protected = [f"p{name}" for name in AWKWARD]
    file = source_file(rows, public=[*AWKWARD, "id"], answer=protected[:4], other=protected[4:])
    version = await _version(db, root, user_id, [file])

    [public] = await PublicColumnRepository(db).public_lists(version)

    assert public == (*AWKWARD, "id")
    assert await is_public_in_every_record(db, version, "id")
    for name in AWKWARD[2:]:
        assert await is_public_in_every_record(db, version, name)
        assert not await is_public_in_every_record(db, version, f"p{name}")


async def test_the_statement_takes_the_public_member_only(
    db: AsyncSession, root: Path, user_id: uuid.UUID
) -> None:
    version = await _version(
        db, root, user_id, [source_file([{"a": 1, "b": 2}] * 2, public=["a"], answer=["b"])]
    )
    engine = db.get_bind()

    with sent_statements(engine) as sent:  # type: ignore[arg-type]
        await PublicColumnRepository(db).public_lists(version)

    [statement] = sent
    assert "-> 'public'" in statement
    dialect = engine.dialect.name
    member = json_member_as_text(DatasetImportBatch.classification_manifest, "public", dialect)
    [text] = await db.scalars(select(member))
    assert text == '["a"]'
    assert forbidden_statement(statement), "only the endpoints that need it may send it"


# --- 欄位名稱不外流 -------------------------------------------------------------------

PROTECTED = ("CANARY-NAME-\x00-a", "CANARY-NAME-\ud800-b", "CANARY-NAME-c")


@contextmanager
def _broken(engine: AsyncEngine, pattern: str) -> Iterator[None]:
    """Make the database refuse every statement that matches ``pattern``."""

    def spoil(
        _conn: Any, _cursor: Any, statement: str, parameters: Any, *_: Any
    ) -> tuple[str, Any]:
        return (f"{statement} WRONG(" if re.search(pattern, statement) else statement), parameters

    event.listen(engine.sync_engine, "before_cursor_execute", spoil, retval=True)
    try:
        yield
    finally:
        event.remove(engine.sync_engine, "before_cursor_execute", spoil)


@pytest.mark.parametrize("part", ["classification_manifest", "public_payload"])
async def test_a_failed_read_names_no_column_and_is_not_remembered(
    db: AsyncSession,
    root: Path,
    user_id: uuid.UUID,
    audited_engine: AsyncEngine,
    caplog: pytest.LogCaptureFixture,
    part: str,
) -> None:
    rows = [{"id": "a", **dict.fromkeys(PROTECTED, "CANARY-VALUE")}] * 2
    file = source_file(rows, public=["id"], answer=PROTECTED[:1], other=PROTECTED[1:])
    version = await _version(db, root, user_id, [file])
    caplog.set_level(logging.DEBUG)

    with _broken(audited_engine, part), pytest.raises(DBAPIError) as caught:
        await is_public_in_every_record(db, version, "id")
    await db.rollback()

    told = repr(caught.value) + "".join(traceback.format_exception(caught.value)) + caplog.text
    assert "CANARY" not in told
    assert len(ANSWERS) == 0
    assert await is_public_in_every_record(db, version, "id")


async def test_a_classification_that_cannot_be_read_names_no_column(
    db: AsyncSession, root: Path, user_id: uuid.UUID, caplog: pytest.LogCaptureFixture
) -> None:
    draft = await import_draft(db, root, user_id, [GOOD])
    for manifest in ({"answer": ["CANARY-NAME"]}, {"public": "CANARY-NAME"}, {"public": [1]}):
        await db.execute(update(DatasetImportBatch).values(classification_manifest=manifest))
        await db.commit()

        with pytest.raises(RuntimeError) as caught:
            await is_public_in_every_record(db, draft.version_id, "id")

        told = repr(caught.value) + "".join(traceback.format_exception(caught.value))
        assert "CANARY" not in told + caplog.text


# --- 每個行程、每個版本只看一次 ---------------------------------------------------------


async def test_a_sealed_version_is_looked_through_once(
    db: AsyncSession, root: Path, user_id: uuid.UUID, audited_engine: AsyncEngine
) -> None:
    version = await _version(db, root, user_id, [GOOD])

    with sent_statements(audited_engine.sync_engine) as first:
        assert await is_public_in_every_record(db, version, "id")
    with sent_statements(audited_engine.sync_engine) as second:
        assert await is_public_in_every_record(db, version, "id")
    with sent_statements(audited_engine.sync_engine) as other:
        assert not await is_public_in_every_record(db, version, "missing")

    assert (len(first), len(second), len(other)) == (3, 0, 2)


async def test_a_draft_is_looked_through_every_time(
    db: AsyncSession, root: Path, user_id: uuid.UUID
) -> None:
    draft = await import_draft(db, root, user_id, [GOOD])

    assert await is_public_in_every_record(db, draft.version_id, "id")
    assert len(ANSWERS) == 0


def test_the_answer_used_longest_ago_is_forgotten_first() -> None:
    assert MAX_ANSWERS == 1024
    answers = RememberedAnswers(MAX_ANSWERS)
    versions = [uuid.UUID(int=number) for number in range(MAX_ANSWERS + 1)]
    for version in versions[:-1]:
        answers.keep((version, "id"), True)

    assert answers.get((versions[0], "id")) is True
    answers.keep((versions[-1], "id"), False)

    assert len(answers) == MAX_ANSWERS
    assert answers.get((versions[0], "id")) is True
    assert answers.get((versions[1], "id")) is None
    assert answers.get((versions[-1], "id")) is False


# --- 程式錯誤 -------------------------------------------------------------------------


async def test_a_version_that_does_not_exist_is_a_fault(db: AsyncSession) -> None:
    with pytest.raises(LookupError):
        await is_public_in_every_record(db, uuid.uuid4(), "id")


@pytest.mark.parametrize("column", ["a\x00b", "\ud800"])
async def test_a_name_no_database_can_be_asked_for_is_a_fault(
    db: AsyncSession, column: str
) -> None:
    with pytest.raises(ValueError, match="column"):
        await is_public_in_every_record(db, uuid.uuid4(), column)
