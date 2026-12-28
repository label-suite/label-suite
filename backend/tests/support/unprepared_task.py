"""A published task without search texts, as a platform before #1338 left it.

Only for the compose job of CI, which runs it inside a container of the started stack before it
starts the migrate service again: ``python -m tests.support.unprepared_task`` writes the rows and
prints the configuration version as its last line. Everything is made up.
"""

import asyncio
import uuid

from sqlalchemy.ext.asyncio import async_sessionmaker

from app.core.config import DatabaseSettings
from app.core.db import create_engine
from tests.factories.accounts import add_user
from tests.support.annotation_volume import add_large_run, add_large_task
from tests.support.task_list import stored_task

__all__ = ["add_unprepared_task"]


async def add_unprepared_task() -> uuid.UUID:
    """Write and commit a task of three items in its first round; return its frozen version."""
    engine = create_engine(DatabaseSettings())
    try:
        async with async_sessionmaker(engine, expire_on_commit=False)() as db:
            user = await add_user(db, email="search-texts@example.test", plain=None)
            task = await add_large_task(db, user.id, items=3, searchable=False)
            await add_large_run(db, task, per_item=1, records=False)
            return (await stored_task(db, task.task_id)).current_config_version_id
    finally:
        await engine.dispose()


if __name__ == "__main__":
    print(asyncio.run(add_unprepared_task()))
