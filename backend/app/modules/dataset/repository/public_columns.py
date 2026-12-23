r"""Asking whether a public column has a value in every record (repository layer; B1, B5).

The classification names the protected columns as well, so it is never selected whole: the
database cuts the ``public`` list out of it (``json_member_as_text``) and nothing else leaves it.
Of the records only a yes or no does.

PostgreSQL decodes every string of a ``json`` value it takes a member from, and refuses
``\u0000`` and a lone surrogate wherever they are. They become an ordinary character first; that
is good enough to tell a blank value from another, and the changed text never leaves the
database. SQLite has no such limit.
"""

import json
import uuid

from sqlalchemy import (
    JSON,
    ColumnElement,
    Text,
    case,
    cast,
    exists,
    false,
    func,
    literal,
    not_,
    select,
)
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.dataset.models import DatasetImportBatch, DatasetItem, DatasetVersion
from app.modules.dataset.reading_rules import JS_WHITESPACE
from app.modules.dataset.repository.json_text import (
    json_as_text,
    json_member_as_text,
    read_member_text,
)

__all__ = ["PublicColumnRepository"]

_NUMBERS_AND_FLAGS = ("integer", "real", "true", "false", "number", "boolean")
"""The names either database gives to the JSON types that always count as a value."""

_HIGH, _LOW = r"\\u[dD][89abAB][0-9a-fA-F]{2}", r"\\u[dD][c-fC-F][0-9a-fA-F]{2}"
_UNDECODABLE = rf"\\u0000|{_HIGH}(?!{_LOW})|(?<!{_HIGH}){_LOW}"
r"""``\u0000`` and half a surrogate pair, in text whose escaped backslashes are ``\u005c``."""


def _decodable(text: ColumnElement[str]) -> ColumnElement[str]:
    r"""Return the text with every escape PostgreSQL cannot decode replaced by ``\ufffd``."""
    plain = func.replace(text, r"\\", r"\u005c", type_=Text)
    cleaned = func.regexp_replace(plain, _UNDECODABLE, r"\\ufffd", "g", type_=Text)
    return case((func.strpos(text, r"\u") > 0, cleaned), else_=text)


def _is_filled(kind: ColumnElement[str], text: ColumnElement[str]) -> ColumnElement[bool]:
    """Return whether a value of this JSON type identifies a record: not blank, not nested."""
    return case(
        (kind.in_(_NUMBERS_AND_FLAGS), True),
        (kind.in_(("string", "text")), func.trim(text, JS_WHITESPACE) != ""),
        else_=False,
    )


class PublicColumnRepository:
    """Reads which columns are public and whether one is filled; never a value.

    Args:
        db: The caller's session.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def is_sealed(self, version_id: uuid.UUID) -> bool | None:
        """Return whether the version is sealed, or ``None`` when there is no such version."""
        state = await self._db.scalar(
            select(DatasetVersion.state).where(DatasetVersion.id == version_id)
        )
        return None if state is None else state == "sealed"

    async def public_lists(self, version_id: uuid.UUID) -> list[tuple[str, ...]]:
        """Return the public columns of each source file that has records, in source order.

        Raises:
            RuntimeError: A stored classification has no such list; the message says no more.
        """
        dialect = self._db.get_bind().dialect.name
        rows = await self._db.scalars(
            select(
                json_member_as_text(DatasetImportBatch.classification_manifest, "public", dialect)
            )
            .where(
                DatasetImportBatch.dataset_version_id == version_id,
                DatasetImportBatch.item_count > 0,
            )
            .order_by(DatasetImportBatch.source_ordinal)
        )
        lists = [None if text is None else json.loads(read_member_text(text)) for text in rows]
        if not all(
            isinstance(names, list) and all(isinstance(name, str) for name in names)
            for names in lists
        ):
            raise RuntimeError("a stored classification cannot be read")
        return [tuple(names) for names in lists]

    async def is_filled_everywhere(self, version_id: uuid.UUID, column: str) -> bool:
        """Return whether every record has a usable value; it stops at the first without one.

        Args:
            version_id: The version.
            column: A column that is public in every file of it.
        """
        if self._db.get_bind().dialect.name == "postgresql":
            record = cast(_decodable(json_as_text(DatasetItem.public_payload)), JSON)
            kind = func.json_typeof(func.json_extract_path(record, column))
            text = func.json_extract_path_text(record, column)
            filled: ColumnElement[bool] = func.coalesce(_is_filled(kind, text), false())
        else:
            field = func.json_each(DatasetItem.public_payload).table_valued("key", "type", "atom")
            filled = exists().where(
                field.c.key == column, _is_filled(field.c.type, cast(field.c.atom, Text))
            )
        empty = await self._db.scalar(
            select(literal(1))
            .select_from(DatasetItem)
            .join(DatasetImportBatch, DatasetImportBatch.id == DatasetItem.dataset_import_batch_id)
            .where(DatasetImportBatch.dataset_version_id == version_id, not_(filled))
            .limit(1)
        )
        return empty is None
