"""The same dataset twice: item identifiers and a draw that a test can repeat (#773).

The import gives every item a random identifier and publishing a random seed, and the order of a
list depends on both. ``bind_fixed_dataset`` imports a file for real as a draft, writes its items
back unchanged under identifiers that follow from the file and the row alone, and seals it;
``publish_with_seed`` publishes with a given seed, which the publication service takes as a
parameter. Two datasets with the same public records then get the same list, unless something of
the protected half changes it.
"""

import uuid
from collections.abc import Mapping, Sequence
from typing import cast

from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import Principal
from app.core.authz import AccessGrant
from app.core.permissions import PermissionKey
from app.modules.dataset.models import DatasetImportBatch, DatasetItem, DatasetVersion
from app.modules.dataset.models.private_items import DatasetItemPrivate
from app.modules.dataset.repository import DatasetImportRepository, ItemRow
from app.modules.dataset.repository.json_text import json_as_text
from app.modules.dataset.repository.private_items import PrivateItemRepository, PrivateItemRow
from app.modules.dataset.value_sets import DeclaredSplit
from app.modules.task.models import Task
from app.modules.task.output_types import get_output_type_catalog
from app.modules.task.schemas import TaskPublicationCreate
from app.modules.task.service import TaskPublicationService
from app.modules.task.service.dataset_sources import get_dataset_item_source
from tests.factories.datasets import SourceFile
from tests.integration.dataset_rows import DIGEST, WHEN
from tests.support.bound_dataset import write_dataset
from tests.support.publications import FIRST_ROUND

__all__ = ["bind_fixed_dataset", "fixed_item_id", "publish_with_seed"]

_NAMESPACE = uuid.UUID("7730d5a7-0000-4000-8000-000000000773")


def fixed_item_id(ordinal: int, row_no: int) -> uuid.UUID:
    """Return the identifier of a record: the same for the same file and row."""
    return uuid.uuid5(_NAMESPACE, f"{ordinal}:{row_no}")


async def bind_fixed_dataset(
    db: AsyncSession,
    task_id: uuid.UUID,
    files: Sequence[SourceFile],
    *,
    facts: Mapping[str, object] | None = None,
) -> uuid.UUID:
    """Import ``files``, fix their items' identifiers, seal, bind to the task and commit.

    Args:
        db: The session; committed.
        task_id: The task.
        files: The source files.
        facts: Stored column facts to put in the place of the ones the import counted.

    Returns:
        The version.
    """
    task = await db.get_one(Task, task_id, populate_existing=True)
    draft = await write_dataset(db, task.created_by_user_id, files=files, sealed=False)
    public: dict[uuid.UUID, list[ItemRow]] = {}
    private: list[PrivateItemRow] = []
    for batch_id, ordinal, row_no, payload, split, answer, other in await db.execute(
        select(
            DatasetImportBatch.id,
            DatasetImportBatch.source_ordinal,
            DatasetItem.source_row_no,
            json_as_text(DatasetItem.public_payload),
            DatasetItemPrivate.declared_split,
            json_as_text(DatasetItemPrivate.hidden_answer),
            json_as_text(DatasetItemPrivate.protected_payload),
        )
        .join(DatasetItem, DatasetItem.dataset_import_batch_id == DatasetImportBatch.id)
        .join(DatasetItemPrivate, DatasetItemPrivate.dataset_item_id == DatasetItem.id)
        .where(DatasetImportBatch.dataset_version_id == draft.version_id)
    ):
        item_id = fixed_item_id(ordinal, row_no)
        public.setdefault(batch_id, []).append(
            ItemRow(item_id=item_id, row_no=row_no, payload=payload)
        )
        private.append(
            PrivateItemRow(
                item_id=item_id, split=cast(DeclaredSplit | None, split), answer=answer, other=other
            )
        )
    await db.execute(
        delete(DatasetItemPrivate).where(DatasetItemPrivate.dataset_item_id.in_(draft.items))
    )
    await db.execute(delete(DatasetItem).where(DatasetItem.id.in_(draft.items)))
    for batch_id, rows in public.items():
        await DatasetImportRepository(db).add_items(batch_id, rows, WHEN)
    await PrivateItemRepository(db).add(private, WHEN)
    if facts is not None:
        await db.execute(
            update(DatasetImportBatch)
            .where(DatasetImportBatch.dataset_version_id == draft.version_id)
            .values(public_column_facts=facts)
        )
    await db.execute(
        update(DatasetVersion)
        .where(DatasetVersion.id == draft.version_id)
        .values(state="sealed", content_digest=DIGEST, sealed_at=WHEN)
    )
    await db.execute(
        update(Task).where(Task.id == task_id).values(dataset_version_id=draft.version_id)
    )
    await db.commit()
    return draft.version_id


async def publish_with_seed(
    db: AsyncSession, task_id: uuid.UUID, leader_id: uuid.UUID, seed: str
) -> None:
    """Publish the first round of a draft as its project leader, drawing with ``seed``."""
    grant = AccessGrant(
        principal=Principal(user_id=leader_id, session_id=uuid.uuid4(), role="user"),
        key=PermissionKey.TASK_DETAIL_VIEW,
        task_id=task_id,
        task_roles=frozenset({"project_leader"}),
        effective_roles=frozenset({"project_leader"}),
        acting_role=None,
        matrix_version=1,
    )
    service = TaskPublicationService(
        db,
        source=get_dataset_item_source(),
        catalog=get_output_type_catalog(),
        seeds=lambda: seed,
    )
    await service.publish(
        grant, uuid.uuid4(), TaskPublicationCreate.model_validate(dict(FIRST_ROUND))
    )
