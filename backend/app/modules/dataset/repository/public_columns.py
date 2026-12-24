r"""Asking whether a public column has a value in every record (repository layer; B1, B5).

Which columns are public, ``PublicContentRepository.batches`` tells; of the records only a yes or
no leaves the database here.

PostgreSQL decodes every string of a ``json`` value it takes a member from, and refuses
``\u0000`` and a lone surrogate wherever they are. They become an ordinary character first; that
is good enough to tell a blank value from another, and the changed text never leaves the
database. SQLite has no such limit.
"""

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
from app.modules.dataset.repository.json_text import json_as_text

__all__ = ["PublicColumnRepository"]

_NUMBERS_AND_FLAGS = ("integer", "real", "true", "false", "number", "boolean")
"""The names either database gives to the JSON types that always count as a value."""

_HIGH, _LOW = r"\\u[dD][89abAB][0-9a-fA-F]{2}", r"\\u[dD][c-fC-F][0-9a-fA-F]{2}"
_UNDECODABLE = rf"\\u0000|{_HIGH}(?!{_LOW})|(?<!{_HIGH}){_LOW}"
r"""``\u0000`` and half a surrogate pair, in text whose escaped backslashes are ``\u005c``."""

_MAYBE_UNDECODABLE = r"\\u(0000|[dD][89abAB]|[dD][c-fC-F])"
"""What an undecodable escape starts with. Looking for it is many times as fast as replacing, and
a text in Chinese, which is stored as nothing but escapes, seldom has one."""


def _decodable(text: ColumnElement[str]) -> ColumnElement[str]:
    r"""Return the text with every escape PostgreSQL cannot decode replaced by ``\ufffd``."""
    plain = func.replace(text, r"\\", r"\u005c", type_=Text)
    cleaned = func.regexp_replace(plain, _UNDECODABLE, r"\\ufffd", "g", type_=Text)
    return case((text.regexp_match(_MAYBE_UNDECODABLE), cleaned), else_=text)


def _is_filled(kind: ColumnElement[str], text: ColumnElement[str]) -> ColumnElement[bool]:
    """Return whether a value of this JSON type identifies a record: not blank, not nested."""
    return case(
        (kind.in_(_NUMBERS_AND_FLAGS), True),
        (kind.in_(("string", "text")), func.trim(text, JS_WHITESPACE) != ""),
        else_=False,
    )


class PublicColumnRepository:
    """Reads whether a version is sealed and whether a column is filled; never a value.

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

    async def is_filled_everywhere(self, version_id: uuid.UUID, column: str) -> bool:
        """Return whether every record has a usable value; it stops at the first without one.

        Args:
            version_id: The version.
            column: A column that is public in every file of it.
        """
        records = (
            select(DatasetItem.public_payload)
            .join(DatasetImportBatch, DatasetImportBatch.id == DatasetItem.dataset_import_batch_id)
            .where(DatasetImportBatch.dataset_version_id == version_id)
        )
        if self._db.get_bind().dialect.name == "postgresql":
            # ``OFFSET 0`` keeps PostgreSQL from writing the expression out wherever its value is
            # used, which would decode every record several times.
            record = (
                records.with_only_columns(
                    cast(_decodable(json_as_text(DatasetItem.public_payload)), JSON).label("whole")
                )
                .offset(0)
                .subquery()
            )
            value = (
                select(
                    func.json_typeof(func.json_extract_path(record.c.whole, column)).label("kind"),
                    func.json_extract_path_text(record.c.whole, column, type_=Text).label("text"),
                )
                .offset(0)
                .subquery()
            )
            filled = func.coalesce(_is_filled(value.c.kind, value.c.text), false())
            unfilled = select(literal(1)).select_from(value).where(not_(filled))
        else:
            field = func.json_each(DatasetItem.public_payload).table_valued("key", "type", "atom")
            has_value = exists().where(
                field.c.key == column, _is_filled(field.c.type, cast(field.c.atom, Text))
            )
            unfilled = records.with_only_columns(literal(1)).where(not_(has_value))
        empty = await self._db.scalar(unfilled.limit(1))
        return empty is None
