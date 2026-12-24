"""The implementations of the IAA measures by the name the catalog uses (iaa-computing D9).

They read answers through repositories, so they are listed here and not beside the selector. A
shipped name without an implementation fails when this module is imported, not on the first round.
"""

from collections.abc import Mapping

from app.core.config import WorkerSettings
from app.modules.task.iaa_calculation import IaaCalculator
from app.modules.task.iaa_calculators import IaaCalculatorSelector
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG
from app.modules.task.service.iaa_answer_calculators import answer_calculators

__all__ = ["IAA_CALCULATORS", "selector_for"]

IAA_CALCULATORS: Mapping[str, IaaCalculator] = answer_calculators(OUTPUT_TYPE_CATALOG)
"""The implementations by name."""


def selector_for(settings: WorkerSettings) -> IaaCalculatorSelector:
    """Return the selector over the shipped catalog; the only place the Celery task gets one."""
    return IaaCalculatorSelector(
        OUTPUT_TYPE_CATALOG, IAA_CALCULATORS, stand_in_enabled=settings.iaa_stand_in_enabled
    )


# Fails the import when the shipped catalog names an implementation that does not exist.
IaaCalculatorSelector(OUTPUT_TYPE_CATALOG, IAA_CALCULATORS, stand_in_enabled=False)
