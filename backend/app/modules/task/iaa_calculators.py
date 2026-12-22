"""Which implementation computes the IAA of an output type (design D5).

The output-type catalog names the implementation (``iaa_calculator``) and
``IAA_CALCULATORS`` holds the implementations by that name, so a new output type needs data
and, at most, one new implementation, never a branch here (Hard Rule 5). A shipped name
without an implementation fails when this module is imported, not on the first round.
"""

from collections.abc import Mapping

from app.core.config import WorkerSettings
from app.modules.task.iaa_calculation import (
    CALCULATOR_UNAVAILABLE,
    IaaCalculator,
    PermanentIaaError,
)
from app.modules.task.iaa_stand_in import StandInIaaCalculator
from app.modules.task.output_types import (
    OUTPUT_TYPE_CATALOG,
    OutputTypeCatalog,
    OutputTypeCatalogError,
)

__all__ = ["IAA_CALCULATORS", "IaaCalculatorSelector", "selector_for"]

IAA_CALCULATORS: Mapping[str, IaaCalculator] = {}
"""The implementations by the name the catalog uses; none exists yet."""


class IaaCalculatorSelector:
    """Chooses the implementation of each output type.

    Args:
        catalog: The output types and the implementation each one names.
        calculators: The implementations by name.
        stand_in_enabled: Whether the stand-in replaces every implementation.

    Raises:
        OutputTypeCatalogError: The catalog names an implementation ``calculators`` lacks.
    """

    def __init__(
        self,
        catalog: OutputTypeCatalog,
        calculators: Mapping[str, IaaCalculator],
        *,
        stand_in_enabled: bool,
    ) -> None:
        named = {name for key in catalog.keys() if (name := catalog.iaa_calculator(key))}
        missing = sorted(named - calculators.keys())
        if missing:
            raise OutputTypeCatalogError(f"no IAA calculator is registered as {missing}")
        self._catalog = catalog
        self._calculators = calculators
        self._stand_in = StandInIaaCalculator() if stand_in_enabled else None

    def for_output(self, output_key: str) -> IaaCalculator:
        """Return the implementation that computes ``output_key``.

        The stand-in, when it is on, is used for every output type and never mixed with a
        real implementation, so one result is never half real.

        Raises:
            PermanentIaaError: ``calculator_unavailable`` - the stand-in is off and the
                catalog names no implementation or does not list the output type.
        """
        if self._stand_in is not None:
            return self._stand_in
        name = self._catalog.iaa_calculator(output_key)
        if name is None:
            raise PermanentIaaError(CALCULATOR_UNAVAILABLE)
        return self._calculators[name]


def selector_for(settings: WorkerSettings) -> IaaCalculatorSelector:
    """Return the selector over the shipped catalog; the only place the Celery task gets one."""
    return IaaCalculatorSelector(
        OUTPUT_TYPE_CATALOG, IAA_CALCULATORS, stand_in_enabled=settings.iaa_stand_in_enabled
    )


# Fails the import when the shipped catalog names an implementation that does not exist.
IaaCalculatorSelector(OUTPUT_TYPE_CATALOG, IAA_CALCULATORS, stand_in_enabled=False)
