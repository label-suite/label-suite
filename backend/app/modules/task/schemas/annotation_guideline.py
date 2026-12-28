"""Schemas of confirming the instructions in the workspace (spec 04-02 §指引閘門).

Neither the account nor the time is taken from the request: one is the signed-in account, the
other the platform's. The answer is the caller's own yes or no and nothing else.
"""

import uuid
from typing import Literal

from app.core.schemas import RequestModel, ResponseModel
from app.modules.task.work_states import RunType

__all__ = ["GuidelineConfirmationData", "GuidelineConfirmationUpdate"]


class GuidelineConfirmationUpdate(RequestModel):
    """What an annotator has read.

    Attributes:
        run_type: The annotation stage.
        guideline_id: The version the page showed; it must still be the one of the stage.
    """

    run_type: RunType
    guideline_id: uuid.UUID


class GuidelineConfirmationData(ResponseModel):
    """What holds after a confirmation.

    Attributes:
        guideline_confirmation_required: Always false; the same field as in the workspace.
    """

    guideline_confirmation_required: Literal[False]
