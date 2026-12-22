"""ORM models of the ``dataset`` module's tables (data-table-dictionary §四).

Five tables, one file each: ``dataset``, ``dataset_version``, ``dataset_import_batch``,
``dataset_item`` and ``dataset_item_private``. The last one holds the ground-truth answers
and is **not** exported here (Hard Rule 6): only the private item repository imports
``private_items``. ``alembic/env.py`` loads it by walking this package.

Once a version is sealed, triggers on both database tiers refuse every write to it, its
batches, its items and its private rows (revision ``a7c3e5190b42``). A migration that
rebuilds one of those four tables in SQLite batch mode must create the triggers again.
"""

from app.modules.dataset.models.datasets import Dataset
from app.modules.dataset.models.import_batches import DatasetImportBatch
from app.modules.dataset.models.items import DatasetItem
from app.modules.dataset.models.versions import DatasetVersion

__all__ = ["Dataset", "DatasetImportBatch", "DatasetItem", "DatasetVersion"]
