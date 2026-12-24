"""The public values another module may read of the items it shows (#773, spec 05-03).

Only the public half is read and only the named columns leave the function. A number keeps the
spelling of the file, also inside an array or an object.
"""

import uuid
from pathlib import Path

import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.dataset.service import NumberText, iter_public_values, public_values
from app.modules.dataset.service.public_values import MAX_ITEMS
from tests.factories.datasets import CANARIES, canary_file, import_draft, source_file, stored_items
from tests.support.leak_scan import sent_statements
from tests.support.public_items import store_public_text

pytestmark = pytest.mark.integration


async def _items(
    db: AsyncSession, root: Path, user_id: uuid.UUID, content: bytes, public: list[str]
) -> list[uuid.UUID]:
    draft = await import_draft(db, root, user_id, [source_file(content, public=public)])
    return [item.item_id for item in await stored_items(db, draft.version_id)]


async def test_only_the_named_columns_come_back(
    db: AsyncSession, root: Path, user_id: uuid.UUID, audited_engine: AsyncEngine
) -> None:
    draft = await import_draft(db, root, user_id, [canary_file()])
    items = [item.item_id for item in await stored_items(db, draft.version_id)]

    with sent_statements(audited_engine.sync_engine) as sent:
        found = await public_values(db, items, ["text", CANARIES["answer_column"], "missing"])

    assert found == {
        item: {"text": f"public text {row}"} for row, item in enumerate(items, start=1)
    }
    assert "CANARY" not in repr(found)
    [statement] = sent
    assert "dataset_item_private" not in statement
    assert "->" not in statement


async def test_numbers_keep_the_spelling_of_the_file(
    db: AsyncSession, root: Path, user_id: uuid.UUID
) -> None:
    content = (
        b'[{"id": 1.10, "deep": [1.0, {"n": 2.50}], "flag": true, "none": null},'
        b' {"id": 1E5, "deep": [], "flag": false, "none": "x"}]'
    )

    items = await _items(db, root, user_id, content, ["id", "deep", "flag", "none"])
    found = await public_values(db, items, ["id", "deep", "flag", "none"])

    first, second = (found[item] for item in items)
    assert first == {"id": "1.10", "deep": ["1.0", {"n": "2.50"}], "flag": True, "none": None}
    assert isinstance(first["id"], NumberText)
    assert second["id"] == "1E5"


async def test_a_number_no_program_would_decode_is_read_too(
    db: AsyncSession, root: Path, user_id: uuid.UUID
) -> None:
    """The import refuses a number that does not fit a double; a stored one stays readable."""
    items = await _items(db, root, user_id, b'[{"id": 1}, {"id": 2}]', ["id"])
    await store_public_text(db, items[0], '{"id": ' + "9" * 5000 + "}")

    found = await public_values(db, items, ["id"])

    assert found[items[0]] == {"id": "9" * 5000}


@pytest.mark.parametrize("spelling", ["1e400", "-0"])
async def test_a_number_that_decoding_would_change_keeps_its_spelling(
    db: AsyncSession, root: Path, user_id: uuid.UUID, spelling: str
) -> None:
    """``1e400`` would become infinite and ``-0`` would lose its sign (#1279)."""
    [item, *_] = await _items(
        db, root, user_id, b'[{"id": 1, "deep": [1]}, {"id": 2, "deep": [2]}]', ["id", "deep"]
    )
    await store_public_text(db, item, f'{{"id": {spelling}, "deep": [{spelling}]}}')

    found = await public_values(db, [item], ["id", "deep"])

    assert found[item] == {"id": spelling, "deep": [spelling]}
    assert isinstance(found[item]["id"], NumberText)


async def test_the_spelling_is_only_read_for_items_that_need_it(
    db: AsyncSession, root: Path, user_id: uuid.UUID
) -> None:
    """Keeping it takes ten times as long; without it a number is a float and never fails."""
    items = await _items(db, root, user_id, b'[{"n": 1}, {"n": 2}]', ["n"])
    await store_public_text(db, items[0], '{"n": [1.10, ' + "9" * 5000 + "]}")
    await store_public_text(db, items[1], '{"n": 1.10}')

    found = {
        item: values
        async for item, values in iter_public_values(
            db, items, ["n"], spelled=lambda values: ["n"] if isinstance(values["n"], float) else []
        )
    }

    assert found == {items[0]: {"n": [1.1, float("inf")]}, items[1]: {"n": "1.10"}}
    assert isinstance(found[items[1]]["n"], NumberText)


async def test_only_the_columns_that_need_it_keep_the_spelling(
    db: AsyncSession, root: Path, user_id: uuid.UUID
) -> None:
    """A number as the name of an item must not make the numbers of a long list slow to read."""
    [item, *_] = await _items(
        db, root, user_id, b'[{"n": 1, "m": 1}, {"n": 2, "m": 2}]', ["n", "m"]
    )
    record = ' { "m" : [1.10, {"x": 2.50}] ,\n "\\u006e":0 , "n" : 1.10 , "other": [] } '
    await store_public_text(db, item, record)

    found = [
        values
        async for _, values in iter_public_values(db, [item], ["n", "m"], spelled=lambda _: ["n"])
    ]

    assert found == [{"n": "1.10", "m": [1.1, {"x": 2.5}]}]
    assert isinstance(found[0]["n"], NumberText)


async def test_awkward_text_in_another_column_does_not_matter(
    db: AsyncSession, root: Path, user_id: uuid.UUID
) -> None:
    content = rb'[{"id": "a", "note": "x\u0000y\ud800"}, {"id": "b", "note": "\\u0000"}]'
    items = await _items(db, root, user_id, content, ["id", "note"])

    found = await public_values(db, items, ["id"])

    assert [found[item] for item in items] == [{"id": "a"}, {"id": "b"}]


async def test_an_item_that_does_not_exist_is_left_out(db: AsyncSession) -> None:
    assert await public_values(db, [uuid.uuid4()], ["id"]) == {}
    assert await public_values(db, [], ["id"]) == {}


async def test_too_many_items_or_no_column_is_a_fault(db: AsyncSession) -> None:
    with pytest.raises(ValueError, match="at most"):
        await public_values(db, [uuid.uuid4() for _ in range(MAX_ITEMS + 1)], ["id"])
    with pytest.raises(ValueError, match="column"):
        await public_values(db, [uuid.uuid4()], [])
