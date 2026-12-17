"""Routes of the task module (router layer; specs 03-01, 03-02 and 03-03, api-contract.md).

A package rather than one file so each file stays within the 400-line limit (B11). The
task-list routes live in ``listing``, the New Task routes in ``creation``, the task
detail in ``detail`` and the task settings in ``settings``; ``common`` holds what they
share. ``app.main`` imports only the
single ``router`` assembled here, the request models ``createTask`` reads from its body
itself (``OPENAPI_COMPONENT_MODELS``) and ``IDEMPOTENCY_KEY_HEADER``.

The router only turns HTTP into service calls and wraps the result in the envelope.
Handler docstrings become the published operation descriptions, so they stay free of
internal names.
"""

from fastapi import APIRouter

from app.core.schemas import RequestModel
from app.modules.task.router.creation import EXPECTED_ACCOUNT_HEADER, IDEMPOTENCY_KEY_HEADER
from app.modules.task.router.creation import router as creation_router
from app.modules.task.router.detail import router as detail_router
from app.modules.task.router.listing import router as listing_router
from app.modules.task.router.settings import REQUEST_MODELS as SETTINGS_REQUEST_MODELS
from app.modules.task.router.settings import router as settings_router
from app.modules.task.schemas import TaskCreateFields, TaskThreadFields

__all__ = [
    "EXPECTED_ACCOUNT_HEADER",
    "IDEMPOTENCY_KEY_HEADER",
    "OPENAPI_COMPONENT_MODELS",
    "router",
]

router = APIRouter()
router.include_router(listing_router)
router.include_router(creation_router)
router.include_router(detail_router)
router.include_router(settings_router)

OPENAPI_COMPONENT_MODELS: tuple[type[RequestModel], ...] = (
    TaskCreateFields,
    TaskThreadFields,
    *SETTINGS_REQUEST_MODELS,
)
"""Request models the task routes read from their bodies themselves; the assembly point
registers them as OpenAPI components so the frontend gets their types."""
