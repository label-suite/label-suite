"""Business logic of the dataset module, and the only part of it another module may import.

The task module calls it service to service (ADR-003 D12). No type exported here has a field
that holds protected content or the name of a protected column. ``scoring_access`` is not
exported: an import contract lets registered scoring jobs only name it.
"""

from app.modules.dataset.classification import (
    ColumnNeeds,
    DatasetProblem,
    DatasetProblemCode,
    FileClassification,
    FileReview,
)
from app.modules.dataset.errors import (
    DatasetDraftError,
    DatasetImportRefusedError,
    DatasetNotSealableError,
)
from app.modules.dataset.import_plan import FilePlan, ImportPlan, UploadedFile
from app.modules.dataset.prepared_import import PreparedImport
from app.modules.dataset.service.drafts import DatasetDraftService, DiscardedFiles
from app.modules.dataset.service.importing import DatasetImportService, ImportContext
from app.modules.dataset.service.sealing import (
    DatasetSealingService,
    SealContext,
    SealedVersion,
)
from app.modules.dataset.stored_files import StoredFiles

__all__ = [
    "ColumnNeeds",
    "DatasetDraftError",
    "DatasetDraftService",
    "DatasetImportRefusedError",
    "DatasetImportService",
    "DatasetNotSealableError",
    "DatasetProblem",
    "DatasetProblemCode",
    "DatasetSealingService",
    "DiscardedFiles",
    "FileClassification",
    "FilePlan",
    "FileReview",
    "ImportContext",
    "ImportPlan",
    "PreparedImport",
    "SealContext",
    "SealedVersion",
    "StoredFiles",
    "UploadedFile",
]
