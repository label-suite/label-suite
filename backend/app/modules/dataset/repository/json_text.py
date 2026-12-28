"""Writing and reading a JSON column as the text it already is.

The parts of a record are cut from the source file as JSON text. Letting SQLAlchemy encode
them again would rewrite numbers and escapes, and would build every value a second time.
"""

from typing import Any, Literal

from sqlalchemy import JSON, ColumnElement, Dialect, Text, cast, func, literal_column
from sqlalchemy.orm import InstrumentedAttribute
from sqlalchemy.types import TypeDecorator

__all__ = ["JsonText", "json_as_text", "json_member_as_text", "read_member_text"]

type MemberKey = Literal["public", "columns"]
"""The members that may be cut out of a restricted column; the leak scan knows them by name."""


class JsonText(TypeDecorator[str]):
    """The type to bind a ``JSON`` value with when it is text already.

    Bind only text that is known to be JSON: SQLite stores whatever it gets. To read a value
    as text, select ``json_as_text``: the PostgreSQL drivers decode a ``json`` column on
    their own.
    """

    impl = JSON(none_as_null=True)
    cache_ok = True

    def bind_processor(self, dialect: Dialect) -> None:
        """Return no processor: the text goes to the driver as it is."""
        return None


def json_as_text(column: InstrumentedAttribute[Any]) -> ColumnElement[str]:
    """Return an expression for a ``JSON`` column's own text, unparsed; ``NULL`` stays one."""
    return cast(column, Text)


def json_member_as_text(
    column: InstrumentedAttribute[Any], key: MemberKey, dialect: str
) -> ColumnElement[str]:
    r"""Return an expression for one member of a ``JSON`` object, so that no other is read.

    ``->`` alone fails on PostgreSQL as soon as any member holds ``\u0000`` or a lone surrogate,
    which a column name may, and the error quotes the object. So every ``\u`` becomes ``\\u``
    first, plain text that the parser has nothing to decode in; an escaped backslash becomes
    ``\u005c`` before that, so that the two cannot be mistaken for each other. Decode the result
    with ``read_member_text``. The key is a literal in the SQL and not a parameter, for the leak
    scan to see what is taken.

    Args:
        column: A column that holds an object.
        key: The member.
        dialect: The name of the database's dialect.
    """
    text: ColumnElement[Any] = func.replace(
        func.replace(
            cast(column, Text), literal_column(r"'\\'"), literal_column(r"'\u005c'"), type_=Text
        ),
        literal_column(r"'\u'"),
        literal_column(r"'\\u'"),
        type_=Text,
    )
    if dialect == "postgresql":  # SQLite reads JSON from text and would cast it to a number.
        text = cast(text, JSON)
    return cast(text.op("->")(literal_column(f"'{key}'")), Text)


def read_member_text(text: str) -> str:
    """Return the JSON text of a member selected with ``json_member_as_text``."""
    return text.replace("\\\\u", "\\u")
