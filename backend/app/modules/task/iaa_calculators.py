"""Which implementation computes the IAA of an output type (design D5).

The output-type catalog says whether an output type has an automatic measure and names the
implementation (``iaa_calculator``), so a new output type needs data and, at most, one new
implementation, never a branch here (Hard Rule 5). The implementations are in
``service/iaa_registry.py``.
"""

from collections.abc import Mapping

from app.modules.task.iaa_calculation import (
    CALCULATOR_UNAVAILABLE,
    IaaCalculator,
    PermanentIaaError,
)
from app.modules.task.iaa_stand_in import StandInIaaCalculator
from app.modules.task.output_types import OutputTypeCatalog, OutputTypeCatalogError

__all__ = ["IaaCalculatorSelector"]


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

    def for_output(self, output_key: str) -> IaaCalculator | None:
        """Return the implementation that computes ``output_key``.

        The stand-in, when it is on, is used for every output type and never mixed with a
        real implementation, so one result is never half real.

        Returns:
            ``None`` when the output type is registered as one without an automatic measure:
            it is left out of the result.

        Raises:
            PermanentIaaError: ``calculator_unavailable`` - the stand-in is off and the
                output type has a measure nobody implements, or is not in the catalog.
        """
        if self._stand_in is not None:
            return self._stand_in
        if self._catalog.is_known(output_key) and self._catalog.iaa_metric(output_key) is None:
            return None
        name = self._catalog.iaa_calculator(output_key)
        if name is None:
            raise PermanentIaaError(CALCULATOR_UNAVAILABLE)
        return self._calculators[name]
