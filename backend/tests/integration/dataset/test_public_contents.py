r"""Reading the public half of a version without reading the rest of its classification (#1200).

PostgreSQL decodes every escape of a ``json`` value it takes a member from, and refuses
``\u0000`` and a lone surrogate, quoting the value in its error. A column name may hold either,
in a protected column too, so the names here are the ones that would break the plain ``->``.
"""

import uuid
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import event, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.dataset.models import DatasetImportBatch
from app.modules.dataset.repository import PublicContentRepository
from app.modules.dataset.repository.json_text import json_member_as_text
from app.modules.dataset.service import first_public_record, version_preview
from tests.factories.datasets import SourceFile, import_dataset, source_file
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


async def _version(
    db: AsyncSession, root: Path, user_id: uuid.UUID, files: list[SourceFile]
) -> uuid.UUID:
    imported, _ = await import_dataset(db, root, user_id, files)
    return imported.version_id


async def test_any_name_can_be_cut_out(db: AsyncSession, root: Path, user_id: uuid.UUID) -> None:
    rows = [{**dict.fromkeys(AWKWARD, "x"), **{f"p{name}": "y" for name in AWKWARD}}] * 2
    protected = [f"p{name}" for name in AWKWARD]
    file = source_file(rows, public=AWKWARD, answer=protected[:4], other=protected[4:])
    version = await _version(db, root, user_id, [file])

    [batch] = await PublicContentRepository(db).batches(version)

    assert batch.public == AWKWARD
    preview = await version_preview(db, version)
    assert preview is not None
    # A name with NUL or a lone surrogate can be neither stored in a task nor sent.
    assert [column.name for column in preview.columns] == list(AWKWARD[2:])
    assert "\\u0000" not in preview.records[0].content
    record = await first_public_record(db, version, AWKWARD)
    assert record is not None and record.columns == AWKWARD[2:]


async def test_the_statement_takes_the_public_member_only(
    db: AsyncSession, root: Path, user_id: uuid.UUID
) -> None:
    version = await _version(
        db, root, user_id, [source_file([{"a": 1, "b": 2}] * 2, public=["a"], answer=["b"])]
    )
    engine = db.get_bind()

    with sent_statements(engine) as sent:  # type: ignore[arg-type]
        await PublicContentRepository(db).batches(version)

    [statement] = sent
    assert "-> 'public'" in statement
    dialect = engine.dialect.name
    member = json_member_as_text(DatasetImportBatch.classification_manifest, "public", dialect)
    [text] = await db.scalars(select(member))
    assert text == '["a"]'
    assert forbidden_statement(statement), "only the endpoints that need it may send it"


async def test_a_column_one_file_protects_is_nowhere(
    db: AsyncSession, root: Path, user_id: uuid.UUID
) -> None:
    first = source_file([{"z": 1, "note": "CANARY", "a": 2}], public=["z", "note", "a"])
    second = source_file([{"a": 1, "note": "x", "z": 2}] * 2, public=["a", "z"], other=["note"])
    empty = source_file(b"[]")
    version = await _version(db, root, user_id, [empty, first, second])

    preview = await version_preview(db, version)

    assert preview is not None
    assert [column.name for column in preview.columns] == ["z", "a"]
    assert [record.content for record in preview.records] == [
        '{"z": 1,"a": 2}',
        '{"a": 1,"z": 2}',
        '{"a": 1,"z": 2}',
    ]
    assert [(r.source_ordinal, r.row_no) for r in preview.records] == [(2, 1), (3, 1), (3, 2)]
    assert [(s.ordinal, s.item_count) for s in preview.sources] == [(1, 0), (2, 1), (3, 2)]
    assert "note" not in repr(preview.columns) + repr(preview.shapes)


@pytest.mark.parametrize(
    ("max_length", "pages"),
    [(10_000, [4, 4, 4, 1]), (30, [2, 1, 3, 3, 3, 1]), (1, [1] * 13)],
    ids=["by-rows", "by-length", "one-by-one"],
)
async def test_no_query_of_the_pages_answers_with_more_than_a_page(
    db: AsyncSession, root: Path, user_id: uuid.UUID, max_length: int, pages: list[int]
) -> None:
    """Every statement is sent a second time here, to count the rows the database gives to it."""
    texts = ["aaaa", "aaaa", "a" * 40, *["a"] * 10]
    version = await _version(
        db, root, user_id, [source_file([{"a": text} for text in texts], public=["a"])]
    )
    contents = PublicContentRepository(db)
    [batch] = await contents.batches(version)
    sent: list[tuple[str, Any]] = []

    def note(_conn: Any, _cursor: Any, statement: str, parameters: Any, *_: Any) -> None:
        sent.append((statement, parameters))

    engine = db.get_bind()
    event.listen(engine, "before_cursor_execute", note)
    try:
        read = [page async for page in contents.public_pages(batch.batch_id, 4, max_length)]
    finally:
        event.remove(engine, "before_cursor_execute", note)

    assert [len(page) for page in read] == pages
    assert [row.row_no for page in read for row in page] == list(range(1, 14))
    connection = await db.connection()
    given = [len((await connection.exec_driver_sql(text, values)).all()) for text, values in sent]
    assert max(given) <= 4, given
    assert sum(given) == 13 * 2, "each length and each record is read once"


async def test_there_is_nothing_to_read_of_a_version_that_does_not_exist(
    db: AsyncSession,
) -> None:
    assert await version_preview(db, uuid.uuid4()) is None
    assert await first_public_record(db, uuid.uuid4(), ["a"]) is None
