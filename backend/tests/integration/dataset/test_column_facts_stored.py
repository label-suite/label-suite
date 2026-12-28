"""The facts of whole columns, from the import to the sealed version (annotation-answering 2.3).

Every dataset comes from a real import. How a shape is judged is in
``tests/unit/dataset/test_column_facts.py``; what the facts are used for is in
``tests/integration/task/test_workspace_prefill.py``.
"""

import json
import uuid
from collections.abc import Mapping
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.dataset.errors import DatasetNotSealableError
from app.modules.dataset.models import DatasetImportBatch
from tests.factories.datasets import (
    Imported,
    SourceFile,
    import_dataset,
    import_draft,
    source_file,
)
from tests.support.dataset_drafts import draft_file, draft_service, open_successor, seal_draft

pytestmark = pytest.mark.integration

SPAN = {"start": 0, "end": 1, "label": "ORG"}
LABEL = {"shape": "label", "complete": True, "sound": True, "objects": False}
SPANS = {**LABEL, "shape": "spans", "objects": True}
EMPTY = {**LABEL, "shape": "empty"}


async def stored(db: AsyncSession, version_id: uuid.UUID) -> list[Any]:
    """Return the facts of every file of a version, in source order."""
    return list(
        await db.scalars(
            select(DatasetImportBatch.public_column_facts)
            .where(DatasetImportBatch.dataset_version_id == version_id)
            .order_by(DatasetImportBatch.source_ordinal)
        )
    )


async def set_facts(
    db: AsyncSession, version_id: uuid.UUID, facts: Mapping[str, object] | None, ordinal: int = 1
) -> None:
    await db.execute(
        update(DatasetImportBatch)
        .where(
            DatasetImportBatch.dataset_version_id == version_id,
            DatasetImportBatch.source_ordinal == ordinal,
        )
        .values(public_column_facts=facts)
    )
    await db.commit()


def _file(text: str) -> SourceFile:
    """Return two records: a text, spans or an empty list, nothing, and only empty lists."""
    return source_file(
        [
            {"text": "a", "spans": [SPAN], "none": None, "lists": []},
            {"text": text, "spans": [], "none": None, "lists": []},
        ],
        public=["text", "spans", "none", "lists"],
    )


async def test_every_public_column_of_every_file_has_facts(
    db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    """Scenario: 每個可公開欄位都有紀錄."""
    imported, _ = await import_dataset(db, root, user_id, [_file("b"), _file(" ")])

    rest = {"spans": SPANS, "none": {**EMPTY, "complete": False}, "lists": EMPTY}
    assert await stored(db, imported.version_id) == [
        {"text": LABEL, **rest},
        {"text": {**LABEL, "complete": False}, **rest},
    ]


def _protected(mark: str) -> SourceFile:
    """Return a file whose protected columns hold ``mark``, a shape per mark."""
    values: dict[str, object] = {"one": f"CANARY-{mark}", "two": [f"CANARY-{mark}"]}
    return source_file(
        [
            {
                "text": f"text {row}",
                "CANARY-gold": values[mark] if row == 1 else None,
                "CANARY-split": "test" if mark == "one" else "train",
                "CANARY-person": values[mark],
            }
            for row in (1, 2)
        ],
        public=["text"],
        answer=["CANARY-gold"],
        split=["CANARY-split"],
        other=["CANARY-person"],
        outcome="sensitive_fields_protected",
    )


async def test_nothing_of_a_protected_column_is_in_the_facts(
    db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    """Scenario: 紀錄裡沒有受保護的欄位."""
    found = []
    for mark in ("one", "two"):
        imported, _ = await import_dataset(db, root, user_id, [_protected(mark)])
        found.append(await stored(db, imported.version_id))

    assert found[0] == found[1] == [{"text": LABEL}]
    assert "CANARY" not in json.dumps(found)


async def test_a_file_without_records_has_no_column_in_its_facts(
    db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    empty = source_file([], public=["text", "note"])
    imported, _ = await import_dataset(db, root, user_id, [draft_file("a"), empty])

    assert await stored(db, imported.version_id) == [{"text": LABEL, "note": LABEL}, {}]


async def test_names_that_jsonb_refuses_are_stored(
    db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    name = "a\x00b"
    imported, _ = await import_dataset(
        db, root, user_id, [source_file([{name: "x"}, {name: "y"}], public=[name])]
    )

    assert await stored(db, imported.version_id) == [{name: LABEL}]


@pytest.mark.parametrize(
    "facts",
    [{"text": LABEL}, {"text": LABEL, "note": LABEL, "CANARY-gold": LABEL}, {}],
    ids=["one too few", "a protected one", "none"],
)
async def test_facts_that_do_not_fit_the_classification_are_not_sealed(
    db: AsyncSession, user_id: uuid.UUID, root: Path, facts: Mapping[str, object]
) -> None:
    """Scenario: 整欄紀錄和分類不同不得定版, the two that are refused."""
    imported = await import_draft(db, root, user_id, [draft_file("a")])
    await set_facts(db, imported.version_id, facts)

    with pytest.raises(DatasetNotSealableError) as refused:
        await seal_draft(db, imported.version_id, imported)

    assert refused.value.reason == "classification"
    assert "CANARY" not in repr(refused.value)
    assert "note" not in str(refused.value)


async def test_a_file_that_was_never_counted_can_be_sealed(
    db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    """Scenario: 整欄紀錄和分類不同不得定版, the one that is not refused."""
    imported = await import_draft(db, root, user_id, [draft_file("a")])
    await set_facts(db, imported.version_id, None)

    sealed = await seal_draft(db, imported.version_id, imported)

    assert not sealed.already_sealed


@pytest.mark.parametrize("counted", [True, False])
async def test_a_kept_file_keeps_its_facts(
    db: AsyncSession, user_id: uuid.UUID, root: Path, counted: bool
) -> None:
    """Scenario: 保留的批次帶著整欄的紀錄."""
    base = await import_draft(db, root, user_id, [draft_file("a"), draft_file("b")])
    if not counted:
        await set_facts(db, base.version_id, None)
    await seal_draft(db, base.version_id, base)
    await db.commit()
    before = await stored(db, base.version_id)

    version_id = await open_successor(db, root, base, [1], [draft_file("c")])
    await seal_draft(db, version_id, base)

    assert await stored(db, version_id) == [
        {"text": LABEL, "note": LABEL} if counted else None,
        {"text": LABEL, "note": LABEL},
    ]
    assert await stored(db, base.version_id) == before


@pytest.mark.parametrize("counted", [True, False])
async def test_a_column_that_becomes_protected_leaves_the_facts(
    db: AsyncSession, user_id: uuid.UUID, root: Path, counted: bool
) -> None:
    """Scenario: 草稿改分類只允許一個方向, the facts and the sealing after it."""
    imported = await import_draft(db, root, user_id, [draft_file("a"), draft_file("b")])
    if not counted:
        await set_facts(db, imported.version_id, None)

    await draft_service(root).protect_column(db, imported.version_id, 1, "note")
    await db.commit()

    assert await stored(db, imported.version_id) == [
        {"text": LABEL} if counted else None,
        {"text": LABEL, "note": LABEL},
    ]
    assert not (await seal_draft(db, imported.version_id, imported)).already_sealed


async def test_sealed_facts_never_change(db: AsyncSession, base: Imported) -> None:
    with pytest.raises(IntegrityError, match="sealed dataset version never changes"):
        await set_facts(db, base.version_id, None)
