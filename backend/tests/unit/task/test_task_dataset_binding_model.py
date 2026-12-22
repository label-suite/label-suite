"""Unit test of ``task.dataset_version_id``, the foreign key into another module (#1199)."""

import subprocess
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[3]

_WRITE_A_TASK = """
import asyncio, uuid
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
import app.modules.account.models
from app.core.db import Base
from app.modules.task.models import Task

async def main():
    engine = create_async_engine("sqlite+aiosqlite://")
    async with async_sessionmaker(engine)() as db:
        db.add(Task(created_by_user_id=uuid.uuid4(), current_config_version_id=uuid.uuid4(),
            current_guideline_version_id=uuid.uuid4(), sampling_value=1, name="t", status="draft"))
        assert "dataset_version" not in Base.metadata.tables
        await db.flush()

asyncio.run(main())
"""


def test_a_task_can_be_written_without_the_dataset_models_loaded() -> None:
    """Modules do not import each other, so the worker may know tasks but not datasets.

    The write only fails because this database has no tables, not because SQLAlchemy cannot
    resolve the foreign key to ``dataset_version``.
    """
    result = subprocess.run(  # noqa: S603 - fixed argv, no shell
        [sys.executable, "-c", _WRITE_A_TASK], cwd=BACKEND_DIR, capture_output=True, text=True
    )

    assert "no such table: task" in result.stderr
