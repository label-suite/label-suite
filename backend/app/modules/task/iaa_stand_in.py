"""The stand-in for the IAA algorithms (iaa-calculation-interface clarification Q2).

Used for every output type while ``IAA_STAND_IN_ENABLED`` is on, which only the Lite tier
allows. It produces no number, so nobody can mistake its result for real agreement.
"""

import hashlib

from sqlalchemy.orm import Session

from app.modules.task.iaa_calculation import IaaOutcome, IaaRequest

__all__ = ["StandInIaaCalculator"]


class StandInIaaCalculator:
    """Answers "cannot be computed" with the reason ``stand_in`` for any output type."""

    algorithm_version = "stand-in/1"

    def calculate(self, db: Session, request: IaaRequest) -> IaaOutcome:
        """Return the stand-in result without touching ``db`` or reading the config.

        The digest covers the round, run and config version identifiers and the output key.
        """
        source = "|".join(
            (
                str(request.round.trial_round_id),
                str(request.round.task_run_id),
                str(request.round.config_version_id),
                request.output_key,
            )
        )
        return IaaOutcome(
            value=None,
            uncomputable_reason="stand_in",
            input_digest=hashlib.sha256(source.encode()).hexdigest(),
        )
