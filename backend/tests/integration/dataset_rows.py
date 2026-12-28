"""Raw rows of the five dataset tables, for the schema, trigger and migration tests.

The rows are written with ``write_rows``, so nothing in the application stands between the write
and the constraint or trigger under test, and they fit every revision that has the tables. Every
other test prepares its datasets with a real import (dataset-import design D6). Each ``*_row``
function returns a complete, valid row that a test overrides key by key to make it invalid. The
content is made up. The file has no ``test_`` prefix, so pytest does not collect it.
"""

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import Update, select, update
from sqlalchemy.ext.asyncio import (
    AsyncConnection,
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
)

from app.core.db import Base
from app.modules.dataset.models import Dataset, DatasetImportBatch, DatasetItem, DatasetVersion
from app.modules.dataset.models.private_items import DatasetItemPrivate
from app.modules.task.models import Task
from tests.factories.tasks import add_task
from tests.integration.revision_rows import write_rows

WHEN = datetime(2026, 12, 22, 9, 0, tzinfo=UTC)
DIGEST = "0" * 64
SALT = "a" * 64

DATASET_MODELS: tuple[type[Base], ...] = (
    Dataset,
    DatasetVersion,
    DatasetImportBatch,
    DatasetItem,
    DatasetItemPrivate,
)
"""The five dataset models, parents first."""

DATASET_TABLES = frozenset(model.__tablename__ for model in DATASET_MODELS)


def dataset_row(user_id: uuid.UUID, **overrides: Any) -> dict[str, Any]:
    """Return a dataset created by ``user_id``."""
    return {"id": uuid.uuid4(), "created_by_user_id": user_id, "created_at": WHEN} | overrides


def version_row(dataset_id: uuid.UUID, user_id: uuid.UUID, **overrides: Any) -> dict[str, Any]:
    """Return the first version of the dataset, a draft that ``user_id`` imported."""
    return {
        "id": uuid.uuid4(),
        "dataset_id": dataset_id,
        "version_no": 1,
        "parent_version_id": None,
        "state": "draft",
        "content_digest": None,
        "digest_salt": SALT,
        "created_at": WHEN,
        "imported_by_user_id": user_id,
        "sealed_at": None,
        "content_deleted_at": None,
    } | overrides


def batch_row(version_id: uuid.UUID, user_id: uuid.UUID, **overrides: Any) -> dict[str, Any]:
    """Return the first import batch of the version, with two records."""
    return {
        "id": uuid.uuid4(),
        "dataset_version_id": version_id,
        "source_ordinal": 1,
        "source_name": "made-up.json",
        "source_byte_size": 64,
        "source_digest": DIGEST,
        "source_digest_salt": SALT,
        "source_ref": "dataset-source/made-up",
        "record_path": "$",
        "preprocessing_version": "1",
        "item_count": 2,
        "classification_manifest": {"manifest_version": 1, "public": ["text"]},
        "content_digests": {"public": DIGEST, "protected": DIGEST, "other": DIGEST},
        "review_outcome": "no_sensitive_content",
        "review_basis": "The content is made up.",
        "review_evidence": None,
        "reviewed_by_user_id": user_id,
        "reviewed_at": WHEN,
        "missing_answer_count": 0,
        "missing_answer_rows": [],
        "created_at": WHEN,
    } | overrides


def item_row(batch_id: uuid.UUID, **overrides: Any) -> dict[str, Any]:
    """Return the first public item of the batch."""
    return {
        "id": uuid.uuid4(),
        "dataset_import_batch_id": batch_id,
        "source_row_no": 1,
        "public_payload": {"text": "made-up text"},
        "created_at": WHEN,
    } | overrides


def private_row(item_id: uuid.UUID, **overrides: Any) -> dict[str, Any]:
    """Return the protected part of the item."""
    return {
        "dataset_item_id": item_id,
        "declared_split": "test",
        "hidden_answer": {"label": "made-up answer"},
        "protected_payload": {"note": "made-up note"},
        "created_at": WHEN,
    } | overrides


@dataclass(frozen=True)
class DatasetRows:
    """The ids of one version with one batch and two items; ``bare_item_id`` has no private row."""

    user_id: uuid.UUID
    dataset_id: uuid.UUID
    version_id: uuid.UUID
    batch_id: uuid.UUID
    item_id: uuid.UUID
    bare_item_id: uuid.UUID


async def write_user(engine: AsyncEngine, email: str) -> uuid.UUID:
    """Write and commit one account."""
    user_id = uuid.uuid4()
    user = {
        "id": user_id,
        "email": email,
        "name": "王小明",
        "contact_info": "",
        "role": "user",
        "is_active": True,
        "credential_version": 0,
        "is_seeder": False,
        "created_at": WHEN,
        "updated_at": WHEN,
    }
    async with engine.begin() as conn:
        await write_rows(conn, "users", [user])
    return user_id


async def write_version(
    engine: AsyncEngine,
    user_id: uuid.UUID,
    *,
    dataset_id: uuid.UUID | None = None,
    sealed: bool = False,
    **overrides: Any,
) -> DatasetRows:
    """Write and commit a draft version with its rows, sealed afterwards when asked."""
    async with engine.begin() as conn:
        if dataset_id is None:
            dataset = dataset_row(user_id)
            dataset_id = dataset["id"]
            await write_rows(conn, "dataset", [dataset])
        assert dataset_id is not None
        version = version_row(dataset_id, user_id, **overrides)
        batch = batch_row(version["id"], user_id)
        item = item_row(batch["id"])
        bare = item_row(batch["id"], source_row_no=2)
        await write_rows(conn, "dataset_version", [version])
        await write_rows(conn, "dataset_import_batch", [batch])
        await write_rows(conn, "dataset_item", [item, bare])
        await write_rows(conn, "dataset_item_private", [private_row(item["id"])])
        if sealed:
            await seal(conn, version["id"])
    return DatasetRows(user_id, dataset_id, version["id"], batch["id"], item["id"], bare["id"])


@dataclass(frozen=True)
class Replaced:
    """A version that was replaced and that nobody ever used.

    Attributes:
        old: Its rows.
        new: The rows of its successor, which ``task_id`` is bound to.
        task_id: The task.
    """

    old: DatasetRows
    new: DatasetRows
    task_id: uuid.UUID


async def write_replaced(engine: AsyncEngine, email: str) -> Replaced:
    """Write and commit a task whose dataset had its files replaced once."""
    user_id = await write_user(engine, email)
    old = await write_version(engine, user_id, sealed=True)
    new = await write_version(
        engine,
        user_id,
        dataset_id=old.dataset_id,
        sealed=True,
        version_no=2,
        parent_version_id=old.version_id,
    )
    async with async_sessionmaker(engine, expire_on_commit=False)() as db:
        task = await add_task(db, created_by=user_id)
        await bind(db, task.id, new.version_id)
        return Replaced(old, new, task.id)


async def bind(db: AsyncSession, task_id: uuid.UUID, version_id: uuid.UUID | None) -> None:
    """Point a task at a version, whatever its state, and commit."""
    await db.execute(update(Task).where(Task.id == task_id).values(dataset_version_id=version_id))
    await db.commit()


def content_deleted(version_id: uuid.UUID, **others: Any) -> Update:
    """Return the one change of a sealed version the database lets through."""
    values = {
        "state": "content_deleted",
        "content_digest": None,
        "digest_salt": None,
        "content_deleted_at": WHEN,
    }
    return update(DatasetVersion).where(DatasetVersion.id == version_id).values(values | others)


async def seal(conn: AsyncConnection, version_id: uuid.UUID) -> None:
    """Seal a draft the way the application does, in one ``UPDATE``."""
    await conn.execute(
        update(DatasetVersion)
        .where(DatasetVersion.id == version_id, DatasetVersion.state == "draft")
        .values(state="sealed", content_digest=DIGEST, sealed_at=WHEN)
    )


async def read_rows(engine: AsyncEngine) -> dict[str, set[str]]:
    """Return every row of the five tables as text, so two readings compare equal."""
    async with engine.connect() as conn:
        return {
            model.__tablename__: {
                str(tuple(row)) for row in await conn.execute(select(model.__table__))
            }
            for model in DATASET_MODELS
        }


async def write_cycle(
    engine: AsyncEngine, task_id: uuid.UUID, version_id: uuid.UUID, *, closed: bool = False
) -> None:
    """Let a round of the task use a version; ``closed`` when it went back to draft since."""
    async with engine.begin() as conn:
        config = await conn.scalar(select(Task.current_config_version_id).where(Task.id == task_id))
        cycle = {
            "id": uuid.uuid4(),
            "task_id": task_id,
            "cycle_no": 1,
            "dataset_version_id": version_id,
            "config_version_id": config,
            "selection_seed": "seed",
            "selection_algorithm_version": "v1",
            "opened_at": WHEN,
        }
        closing = {"closed_at": WHEN, "close_reason": "rejected"} if closed else {}
        await write_rows(conn, "task_run_cycle", [cycle | closing])
