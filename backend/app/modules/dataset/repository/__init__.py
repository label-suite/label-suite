"""Data access of the dataset module (backend-agent-rules B1, B4, B5).

Nothing here commits: the service that owns the transaction does. ``private_items`` is not
exported on purpose: whoever writes or counts protected rows names that module.
"""

from app.modules.dataset.repository.answer_gaps import AnswerGapRepository
from app.modules.dataset.repository.drafts import (
    DatasetDraftRepository,
    FileReference,
    PublicUpdate,
)
from app.modules.dataset.repository.imports import DatasetImportRepository, ItemRow
from app.modules.dataset.repository.json_text import JsonText
from app.modules.dataset.repository.lineage import (
    DatasetLineageRepository,
    SourceLineage,
    VersionLineage,
)
from app.modules.dataset.repository.public_columns import PublicColumnRepository
from app.modules.dataset.repository.public_contents import (
    KeptBatch,
    PublicBatch,
    PublicContentRepository,
    PublicRow,
    SourceFacts,
)
from app.modules.dataset.repository.public_items import (
    PublicItemRepository,
    SyncPublicItemRepository,
)
from app.modules.dataset.repository.replaced_versions import (
    ReplacedVersionRepository,
    VersionUsage,
)
from app.modules.dataset.repository.stored_references import StoredReferenceRepository
from app.modules.dataset.repository.versions import (
    DatasetVersionRepository,
    SealingBatchRow,
    VersionFacts,
    VersionRow,
    is_sealed,
)

__all__ = [
    "ReplacedVersionRepository",
    "VersionUsage",
    "KeptBatch",
    "PublicBatch",
    "PublicContentRepository",
    "SourceFacts",
    "AnswerGapRepository",
    "DatasetLineageRepository",
    "SourceLineage",
    "StoredReferenceRepository",
    "VersionLineage",
    "DatasetDraftRepository",
    "DatasetImportRepository",
    "DatasetVersionRepository",
    "FileReference",
    "ItemRow",
    "JsonText",
    "PublicColumnRepository",
    "PublicItemRepository",
    "PublicRow",
    "PublicUpdate",
    "SealingBatchRow",
    "VersionFacts",
    "SyncPublicItemRepository",
    "VersionRow",
    "is_sealed",
]
