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
    NamedColumn,
    NestedFields,
)
from app.modules.dataset.errors import (
    DatasetContentLeftError,
    DatasetDraftError,
    DatasetImportRefusedError,
    DatasetNotSealableError,
    DatasetVersionGoneError,
)
from app.modules.dataset.import_plan import (
    FilePlan,
    ImportPlan,
    KeptFiles,
    UploadedFile,
    check_totals,
)
from app.modules.dataset.prepared_import import PreparedImport
from app.modules.dataset.service.answer_gaps import AnswerGaps, version_answer_gaps
from app.modules.dataset.service.bound_files import (
    KeptCheck,
    KeptScan,
    check_kept,
    check_version,
    kept_files,
    usable_columns,
)
from app.modules.dataset.service.column_facts import read_prefill, version_column_facts
from app.modules.dataset.service.drafts import DatasetDraftService, DiscardedFiles
from app.modules.dataset.service.importing import DatasetImportService, ImportContext
from app.modules.dataset.service.lineage import VersionLineage, version_lineage
from app.modules.dataset.service.public_columns import is_public_in_every_record
from app.modules.dataset.service.public_lengths import iter_public_lengths
from app.modules.dataset.service.public_values import (
    NumberText,
    from_public_values,
    iter_public_values,
    public_values,
)
from app.modules.dataset.service.replaced_versions import ReplacedVersionService, VersionUsage
from app.modules.dataset.service.replacing import DatasetReplacementService
from app.modules.dataset.service.sealing import (
    DatasetSealingService,
    SealContext,
    SealedVersion,
)
from app.modules.dataset.service.source import (
    VersionFacts,
    sealed_version,
    version_facts,
    version_item_count,
    version_item_ids,
)
from app.modules.dataset.service.version_preview import (
    MAX_CONCURRENT_SCANS,
    PublicRecord,
    VersionPreview,
    first_public_record,
    version_preview,
)
from app.modules.dataset.service.whole_version import whole_version
from app.modules.dataset.stored_files import StoredFiles

__all__ = [
    "KeptCheck",
    "KeptFiles",
    "KeptScan",
    "check_kept",
    "check_version",
    "check_totals",
    "kept_files",
    "usable_columns",
    "MAX_CONCURRENT_SCANS",
    "PublicRecord",
    "VersionPreview",
    "first_public_record",
    "version_preview",
    "AnswerGaps",
    "version_answer_gaps",
    "VersionFacts",
    "VersionLineage",
    "version_facts",
    "version_item_ids",
    "version_lineage",
    "ColumnNeeds",
    "DatasetDraftError",
    "DatasetDraftService",
    "DatasetImportRefusedError",
    "DatasetImportService",
    "DatasetNotSealableError",
    "DatasetProblem",
    "DatasetProblemCode",
    "DatasetContentLeftError",
    "DatasetVersionGoneError",
    "whole_version",
    "DatasetReplacementService",
    "ReplacedVersionService",
    "VersionUsage",
    "DatasetSealingService",
    "DiscardedFiles",
    "FileClassification",
    "FilePlan",
    "FileReview",
    "ImportContext",
    "ImportPlan",
    "NamedColumn",
    "NestedFields",
    "NumberText",
    "PreparedImport",
    "SealContext",
    "SealedVersion",
    "StoredFiles",
    "UploadedFile",
    "is_public_in_every_record",
    "read_prefill",
    "version_column_facts",
    "iter_public_lengths",
    "from_public_values",
    "iter_public_values",
    "public_values",
    "sealed_version",
    "version_item_count",
]
