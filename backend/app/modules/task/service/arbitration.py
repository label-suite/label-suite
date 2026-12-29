"""Ruling on a unit in dispute (spec 04-02 §仲裁版面; annotation-arbitration D2, D3)."""

from app.core.authz import AccessGrant
from app.core.errors import NotFoundError
from app.modules.task.schemas.arbitration import ReviewArbitrationRequest
from app.modules.task.schemas.review_submission import ReviewSubmissionData
from app.modules.task.work_states import RunType

__all__ = ["ArbitrationService", "get_arbitration_service"]


class ArbitrationService:
    """Sends the rulings of one granted reviewer."""

    async def submit(
        self,
        grant: AccessGrant,
        run_type: RunType,
        unit_id: str,
        request: ReviewArbitrationRequest,
    ) -> ReviewSubmissionData:
        """Rule on a unit; there is none to rule on yet.

        Raises:
            NotFoundError: Always.
        """
        raise NotFoundError


def get_arbitration_service() -> ArbitrationService:
    """FastAPI dependency: an ``ArbitrationService``."""
    return ArbitrationService()
