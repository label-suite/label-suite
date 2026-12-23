"""Writing and reading a JSON column as the text it already is.

The parts of a record are cut from the source file as JSON text. Letting SQLAlchemy encode
them again would rewrite numbers and escapes, and would build every value a second time.
"""

from typing import Any

from sqlalchemy import JSON, ColumnElement, Dialect, Text, cast
from sqlalchemy.orm import InstrumentedAttribute
from sqlalchemy.types import TypeDecorator

__all__ = ["JsonText", "json_as_text"]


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
