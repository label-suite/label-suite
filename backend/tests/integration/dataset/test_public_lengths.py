"""Measuring public values without letting them out (iaa-computing design §元件).

The worker needs how long the texts of an item are and never the texts. Only the public half is
read; the caller says how to measure and gets numbers.
"""

import uuid
from collections.abc import Mapping
from pathlib import Path

import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession
from sqlalchemy.orm import Session

from app.core.celery_app import worker_session
from app.modules.dataset.service import NumberText, iter_public_lengths
from tests.conftest import make_test_database_settings
from tests.factories.datasets import CANARIES, canary_file, import_draft, source_file, stored_items
from tests.support.iaa import worker_app
from tests.support.leak_scan import sent_statements

pytestmark = pytest.mark.integration


async def _items(
    db: AsyncSession, root: Path, user_id: uuid.UUID, content: bytes, public: list[str]
) -> list[uuid.UUID]:
    draft = await import_draft(db, root, user_id, [source_file(content, public=public)])
    found = [item.item_id for item in await stored_items(db, draft.version_id)]
    await db.commit()
    return found


async def test_a_protected_column_has_no_value_even_when_it_is_named(
    db: AsyncSession, root: Path, user_id: uuid.UUID, tmp_path: Path, audited_engine: AsyncEngine
) -> None:
    draft = await import_draft(db, root, user_id, [canary_file()])
    items = [item.item_id for item in await stored_items(db, draft.version_id)]
    await db.commit()
    given: list[Mapping[str, object]] = []

    def measure(values: Mapping[str, object]) -> tuple[int, ...]:
        given.append(values)
        return (len(str(values["text"])),)

    names = ["text", CANARIES["answer_column"], CANARIES["split_column"]]
    with worker_app(make_test_database_settings(tmp_path)) as app, worker_session(app) as session:
        with sent_statements(session.get_bind()) as sent:  # type: ignore[arg-type]
            found = dict(iter_public_lengths(session, items, names, measure))

    assert found == dict.fromkeys(items, (len("public text 1"),))
    assert "CANARY" not in repr(given)
    assert "dataset_item_private" not in " ".join(sent)


async def test_records_are_decoded_one_at_a_time_in_the_spelling_of_the_file(
    db: AsyncSession, root: Path, user_id: uuid.UUID, tmp_path: Path
) -> None:
    items = await _items(db, root, user_id, b'[{"n": 1.10}, {"n": 2.50}, {"n": 3}]', ["n"])
    given: list[object] = []

    def measure(values: Mapping[str, object]) -> tuple[int, ...]:
        given.append(values["n"])
        return (len(str(values["n"])),)

    with worker_app(make_test_database_settings(tmp_path)) as app, worker_session(app) as session:
        lengths = iter_public_lengths(session, items, ["n"], measure)
        assert given == []
        next(lengths)
        assert len(given) == 1
        rest = dict(lengths)

    assert len(rest) == 2
    assert sorted(map(str, given)) == ["1.10", "2.50", "3"]
    assert all(isinstance(value, NumberText) for value in given)


@pytest.mark.parametrize(("count", "columns"), [(101, ["text"]), (1, [])])
def test_too_many_items_or_no_column_are_a_mistake(count: int, columns: list[str]) -> None:
    session = Session()
    items = [uuid.uuid4() for _ in range(count)]

    with pytest.raises(ValueError, match="at most 100|at least one"):
        next(iter_public_lengths(session, items, columns, lambda _: ()))


def test_no_items_have_no_lengths() -> None:
    assert list(iter_public_lengths(Session(), [], ["text"], lambda _: ())) == []
