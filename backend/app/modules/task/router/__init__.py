"""Routes of the task module (router layer; specs 03-01, 03-02 and 03-03, api-contract.md).

A package rather than one file so each file stays within the 400-line limit (B11). The
task-list routes live in ``listing``, the New Task routes in ``creation``, the task
detail in ``detail``, a draft's dataset in ``dataset``, the annotation list in
``annotation_list``, the annotation workspace in ``annotation_workspace``, its instructions in
``annotation_guideline``, the writes of an answer in ``annotation_writes``, the exceptions a
project leader resolves in ``exceptions``, a reviewer's side of
the workspace in ``review_workspace``, his list in ``review_list`` and what he reads of the whole
task in ``review_summary``, the task settings in ``settings`` and its guideline, sampling and
review sections in ``settings_sections``, the overview in ``overview``, publishing in
``publications``, closing a cycle and retrying its agreement in
``lifecycle``, the download of an export in ``exports``, member management in ``members`` and the
two routes that take no task in ``self_service``; ``common`` holds what they share. ``app.main``
imports only the single ``router`` assembled here, the request models ``createTask``, publishing,
the lifecycle actions and the settings writes read from their bodies themselves
(``OPENAPI_COMPONENT_MODELS``) and the names of the request headers CORS has to allow.

The router only turns HTTP into service calls and wraps the result in the envelope.
Handler docstrings become the published operation descriptions, so they stay free of
internal names.
"""

from fastapi import APIRouter

from app.core.schemas import RequestModel
from app.modules.task.router.annotation_guideline import (
    REQUEST_MODELS as GUIDELINE_REQUEST_MODELS,
)
from app.modules.task.router.annotation_guideline import router as annotation_guideline_router
from app.modules.task.router.annotation_list import router as annotation_list_router
from app.modules.task.router.annotation_workspace import router as annotation_workspace_router
from app.modules.task.router.annotation_writes import (
    REQUEST_MODELS as ANNOTATION_REQUEST_MODELS,
)
from app.modules.task.router.annotation_writes import router as annotation_writes_router
from app.modules.task.router.arbitration import REQUEST_MODELS as ARBITRATION_REQUEST_MODELS
from app.modules.task.router.arbitration import router as arbitration_router
from app.modules.task.router.common import IDEMPOTENCY_KEY_HEADER
from app.modules.task.router.creation import EXPECTED_ACCOUNT_HEADER
from app.modules.task.router.creation import router as creation_router
from app.modules.task.router.dataset import EXPECTED_REVISION_HEADER
from app.modules.task.router.dataset import REQUEST_MODELS as DATASET_REQUEST_MODELS
from app.modules.task.router.dataset import router as dataset_router
from app.modules.task.router.dataset_lineage import router as dataset_lineage_router
from app.modules.task.router.detail import router as detail_router
from app.modules.task.router.exceptions import REQUEST_MODELS as EXCEPTION_REQUEST_MODELS
from app.modules.task.router.exceptions import router as exceptions_router
from app.modules.task.router.exports import router as exports_router
from app.modules.task.router.leader_rulings import router as leader_rulings_router
from app.modules.task.router.lifecycle import REQUEST_MODELS as LIFECYCLE_REQUEST_MODELS
from app.modules.task.router.lifecycle import router as lifecycle_router
from app.modules.task.router.listing import router as listing_router
from app.modules.task.router.members import REQUEST_MODELS as MEMBER_REQUEST_MODELS
from app.modules.task.router.members import router as members_router
from app.modules.task.router.overview import router as overview_router
from app.modules.task.router.publications import REQUEST_MODELS as PUBLICATION_REQUEST_MODELS
from app.modules.task.router.publications import router as publications_router
from app.modules.task.router.review_list import router as review_list_router
from app.modules.task.router.review_summary import router as review_summary_router
from app.modules.task.router.review_workspace import REQUEST_MODELS as REVIEW_REQUEST_MODELS
from app.modules.task.router.review_workspace import router as review_workspace_router
from app.modules.task.router.self_service import REQUEST_MODELS as SELF_REQUEST_MODELS
from app.modules.task.router.self_service import router as self_service_router
from app.modules.task.router.settings import REQUEST_MODELS as SETTINGS_REQUEST_MODELS
from app.modules.task.router.settings import router as settings_router
from app.modules.task.router.settings_sections import REQUEST_MODELS as SECTION_REQUEST_MODELS
from app.modules.task.router.settings_sections import router as sections_router
from app.modules.task.schemas import (
    TaskCreateDataset,
    TaskCreateDatasetFileFields,
    TaskCreateFields,
    TaskDatasetClassification,
    TaskDatasetReview,
    TaskThreadFields,
)

__all__ = [
    "EXPECTED_ACCOUNT_HEADER",
    "EXPECTED_REVISION_HEADER",
    "IDEMPOTENCY_KEY_HEADER",
    "OPENAPI_COMPONENT_MODELS",
    "router",
]

router = APIRouter()
router.include_router(listing_router)
router.include_router(creation_router)
router.include_router(detail_router)
router.include_router(overview_router)
router.include_router(dataset_lineage_router)
router.include_router(dataset_router)
router.include_router(publications_router)
router.include_router(lifecycle_router)
router.include_router(settings_router)
router.include_router(sections_router)
router.include_router(members_router)
router.include_router(self_service_router)
router.include_router(annotation_list_router)
router.include_router(annotation_workspace_router)
router.include_router(annotation_writes_router)
router.include_router(annotation_guideline_router)
router.include_router(review_workspace_router)
router.include_router(arbitration_router)
router.include_router(exceptions_router)
router.include_router(leader_rulings_router)
router.include_router(review_list_router)
router.include_router(review_summary_router)
router.include_router(exports_router)

OPENAPI_COMPONENT_MODELS: tuple[type[RequestModel], ...] = (
    TaskCreateFields,
    TaskThreadFields,
    TaskCreateDataset,
    TaskCreateDatasetFileFields,
    TaskDatasetClassification,
    TaskDatasetReview,
    *DATASET_REQUEST_MODELS,
    *SETTINGS_REQUEST_MODELS,
    *SECTION_REQUEST_MODELS,
    *PUBLICATION_REQUEST_MODELS,
    *LIFECYCLE_REQUEST_MODELS,
    *MEMBER_REQUEST_MODELS,
    *SELF_REQUEST_MODELS,
    *ANNOTATION_REQUEST_MODELS,
    *GUIDELINE_REQUEST_MODELS,
    *REVIEW_REQUEST_MODELS,
    *ARBITRATION_REQUEST_MODELS,
    *EXCEPTION_REQUEST_MODELS,
)
"""Request models the task routes read from their bodies themselves; the assembly point
registers them as OpenAPI components so the frontend gets their types."""
