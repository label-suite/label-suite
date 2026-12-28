"""Reading the facts of a version, and one stored value in its shape (annotation-answering 2.4)."""

import uuid
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.dataset.models import DatasetItem
from app.modules.dataset.service import (
    NumberText,
    public_values,
    read_prefill,
    version_column_facts,
)
from tests.factories.datasets import SourceFile, import_dataset, import_draft, source_file
from tests.integration.dataset.test_column_facts_stored import set_facts
from tests.support.dataset_drafts import seal_draft
from tests.support.datasets import statements

pytestmark = pytest.mark.integration


def _texts(*values: object) -> SourceFile:
    return source_file([{"text": value} for value in values], public=["text"])


async def _facts(
    db: AsyncSession, root: Path, user_id: uuid.UUID, *files: SourceFile, uncounted: int = 0
) -> dict[str, tuple[str, bool]]:
    """Import, take the facts of one file away when asked, seal and read them all."""
    imported = await import_draft(db, root, user_id, files)
    if uncounted:
        await set_facts(db, imported.version_id, None, uncounted)
    await seal_draft(db, imported.version_id, imported)
    await db.commit()
    facts = await version_column_facts(db, imported.version_id)
    return {name: (each.shape, each.complete) for name, each in facts.items()}


async def test_the_files_of_a_version_are_put_together(
    db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    whole = await _facts(db, root, user_id, _texts("a", "b"), _texts("c", []))
    one_missing = await _facts(db, root, user_id, _texts("a", "b"), _texts("c", None))
    mixed = await _facts(db, root, user_id, _texts("a"), _texts(1.5, 2))

    assert whole == {"text": ("label", True)}
    assert one_missing == {"text": ("label", False)}
    assert mixed == {"text": ("other", True)}


@pytest.mark.parametrize("uncounted", [1, 2])
async def test_one_file_that_was_never_counted_leaves_the_whole_version_without_facts(
    db: AsyncSession, user_id: uuid.UUID, root: Path, uncounted: int
) -> None:
    files = (_texts("a", "b"), _texts("c", "d"))

    assert await _facts(db, root, user_id, *files, uncounted=uncounted) == {}


async def test_a_file_without_records_does_not_count(
    db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    files = (_texts(), _texts("a", "b"))

    assert await _facts(db, root, user_id, *files) == {"text": ("label", True)}
    assert await _facts(db, root, user_id, *files, uncounted=1) == {"text": ("label", True)}


async def test_only_a_sealed_version_has_facts(
    db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    draft = await import_draft(db, root, user_id, [_texts("a", "b")])

    for version_id in (draft.version_id, uuid.uuid4()):
        with pytest.raises(LookupError, match="no such sealed dataset version"):
            await version_column_facts(db, version_id)


async def test_the_facts_are_one_statement_that_names_two_columns_of_a_file(
    audited_engine: AsyncEngine, db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    imported, _ = await import_dataset(db, root, user_id, [_texts("a", "b"), _texts("c")])

    with statements(audited_engine) as sent:
        await version_column_facts(db, imported.version_id)

    [query] = [each for each in sent if each.lstrip().startswith("SELECT")]
    named = query.split("FROM")[0]
    assert named.count("dataset_import_batch.") == 2
    assert "public_column_facts" in named
    assert "item_count" in named


async def _stored(
    db: AsyncSession, root: Path, user_id: uuid.UUID, text: bytes, columns: list[str]
) -> dict[str, object]:
    """Import one record written as ``text`` twice and return its values as they are read."""
    file = source_file(b"[" + text + b"," + text + b"]", public=columns)
    imported, _ = await import_dataset(db, root, user_id, [file])
    item_id = await db.scalar(select(DatasetItem.id).where(DatasetItem.source_row_no == 1))
    assert item_id is not None
    facts = await version_column_facts(db, imported.version_id)
    values: dict[str, Any] = dict((await public_values(db, [item_id], columns))[item_id])
    for name, value in values.items():
        prefill = read_prefill(value)
        assert prefill is not None
        assert prefill.shape == facts[name].shape
        values[name] = prefill.value
    return values


async def test_a_stored_number_is_read_as_a_number_and_not_as_its_spelling(
    db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    big = "9" * 300
    text = (
        '{"n":1.10,"big":' + big + ',"map":{"a":3,"b":4.5},'
        '"spans":[{"segment":0,"start":4,"end":6.5,"label":"1"}],"label":"1.10"}'
    )

    values = await _stored(db, root, user_id, text.encode(), ["n", "big", "map", "spans", "label"])

    assert values == {
        "n": 1.1,
        "big": float(big),
        "map": [{"name": "a", "value": 3.0}, {"name": "b", "value": 4.5}],
        "spans": [
            {
                "label": "1",
                "text": None,
                "segment": 0,
                "utterance": None,
                "start": 4.0,
                "end": 6.5,
            }
        ],
        "label": "1.10",
    }
    assert type(values["n"]) is float
    assert type(values["label"]) is str


def test_only_the_number_of_a_turn_keeps_its_spelling() -> None:
    """``1e400`` is no number to compute with; a dimension of that name is one like any other."""
    end = {"text": "a", "utterance": NumberText("007")}
    span = {"start": NumberText("1"), "end": NumberText("2.50"), "label": "x"}

    triples = read_prefill([{"e1": end, "rel": "r", "e2": {**end, "utterance": False}}])
    spans = read_prefill([{**span, "utterance": NumberText("1e400")}])
    scores = read_prefill({"utterance": NumberText("3")})

    assert triples is not None and spans is not None and scores is not None
    [triple] = triples.value
    assert [triple[name]["utterance"] for name in ("first", "relation", "second")] == [
        "007",
        None,
        "false",
    ]
    assert (spans.value[0]["utterance"], spans.value[0]["end"]) == ("1e400", 2.5)
    assert scores.value == [{"name": "utterance", "value": 3.0}]


async def test_half_a_character_goes_through_the_given_function(
    db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    text = b'{"label":"a\\ud83d"}'
    file = source_file(b"[" + text + b"," + text + b"]", public=["label"])
    await import_dataset(db, root, user_id, [file])
    item_id = await db.scalar(select(DatasetItem.id))
    assert item_id is not None
    value = (await public_values(db, [item_id], ["label"]))[item_id]["label"]

    prefill = read_prefill(value, lambda text: text.replace("\ud83d", "�"))

    assert prefill is not None
    assert prefill.value == "a�"
