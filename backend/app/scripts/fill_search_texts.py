"""Prepare the search texts of what is published already (annotator-list-view D7).

Publishing prepares what the annotation list is searched by. A task published before the
platform did that has none, and searching its list fails until this command ran. It runs in the
``migrate`` container after every upgrade; a deployment without that container runs it from
``backend/`` after ``alembic upgrade head``::

    uv run python -m app.scripts.fill_search_texts

It only prepares what is missing, so it can be stopped and run again at any time, also while the
platform is in use; with nothing to do it is a few queries. It reads the database settings only
(``DATABASE_URL`` or ``SQLITE_PATH``).

Each version it works on is one line with the version's ID and a number of items, never a task, a
name or anything of a record. Exit codes: ``0`` done, also when the data of some version cannot
be read, which is a line of its own on standard error and does not keep the others waiting;
``1`` the database could not be reached or written; ``2`` invalid settings or arguments.
"""

import asyncio
import sys
from collections.abc import Sequence
from typing import TextIO

from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.core.config import ConfigError, DatabaseSettings, load_settings
from app.core.db import create_engine
from app.modules.task.service import PublishedSearchTexts

__all__ = ["main", "run"]

EXIT_OK = 0
EXIT_DATABASE = 1
EXIT_REFUSED = 2
_PROG = "fill_search_texts"


async def run(
    argv: Sequence[str],
    *,
    stdout: TextIO,
    stderr: TextIO,
    settings: DatabaseSettings | None = None,
) -> int:
    """Run the command and return its exit code.

    Args:
        argv: The arguments after the program name; there are none.
        stdout: Where the lines of the prepared versions go.
        stderr: Where a version that cannot be read and an error go.
        settings: The database settings; read from the environment when ``None``.

    Side effects:
        Opens its own engine and disposes it at the end; writes the missing texts.
    """
    if argv:
        print(f"{_PROG}: takes no arguments", file=stderr)
        return EXIT_REFUSED
    try:
        database = settings if settings is not None else load_settings(DatabaseSettings)
    except ConfigError as exc:
        print(f"{_PROG}: {exc}", file=stderr)
        return EXIT_REFUSED
    engine = create_engine(database)
    try:
        async with async_sessionmaker(engine, expire_on_commit=False)() as db:
            async for version in PublishedSearchTexts(db).fill():
                if version.failure is None:
                    print(f"searchTexts={version.id} items={version.items}", file=stdout)
                else:
                    print(f"searchTexts={version.id} excType={version.failure}", file=stderr)
    except (SQLAlchemyError, OSError) as exc:
        # Only what kind of error it was: its own text may name the host.
        print(f"{_PROG}: the database failed, excType={type(exc).__name__}", file=stderr)
        return EXIT_DATABASE
    finally:
        await engine.dispose()
    return EXIT_OK


def main(argv: Sequence[str] | None = None) -> int:
    """Entry point of ``python -m app.scripts.fill_search_texts``."""
    return asyncio.run(
        run(sys.argv[1:] if argv is None else argv, stdout=sys.stdout, stderr=sys.stderr)
    )


if __name__ == "__main__":
    sys.exit(main())
