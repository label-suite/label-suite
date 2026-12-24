"""Choosing the IAA implementation of an output type (iaa-calculation-interface design D5).

Spec ``iaa-calculation`` "新的輸出類型不改計算流程就能算", "替身打開時不使用真正的算法" and
"沒有可用的算法時記為算失敗" (the selection half). The catalog names the implementation, so no
code branches on an output type (Hard Rule 5); a name without an implementation stops the
process at import.
"""

import subprocess
import sys
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy.orm import Session

from app.modules.task import iaa_calculation, iaa_calculators, iaa_stand_in
from app.modules.task.iaa_calculation import IaaOutcome, IaaRequest, PermanentIaaError
from app.modules.task.iaa_calculators import IaaCalculatorSelector
from app.modules.task.iaa_stand_in import StandInIaaCalculator
from app.modules.task.output_types import (
    OUTPUT_TYPE_CATALOG,
    OutputTypeCatalog,
    OutputTypeCatalogError,
)
from app.modules.task.service import iaa_registry
from app.modules.task.service.iaa_registry import IAA_CALCULATORS, selector_for
from tests.support.mail import worker_settings
from tests.support.output_entries import LABELS_ANSWER

BACKEND_DIR = Path(__file__).resolve().parents[3]


class _Fixed:
    """An implementation that always answers 0.9."""

    algorithm_version = "fixed/1"

    def calculate(self, db: Session, request: IaaRequest) -> IaaOutcome:
        return IaaOutcome(value=0.9, uncomputable_reason=None, input_digest="0" * 64)


FIXED = _Fixed()


def _entry(key: str, **extra: Any) -> dict[str, Any]:
    return {
        "key": key,
        "group": "single",
        "name": {"zh-TW": "名稱", "en": "Name"},
        "iaa_metric": None,
        **LABELS_ANSWER,
        **extra,
    }


METRIC = {"name": {"zh-TW": "指標", "en": "Metric"}}
CATALOG = OutputTypeCatalog.from_entries(
    [
        _entry("alpha", iaa_calculator="fixed", iaa_metric=METRIC),
        _entry("beta", iaa_metric=METRIC),
        _entry("gamma"),
        _entry("delta", iaa_calculator="fixed"),
    ]
)
"""One with a measure, one whose measure nobody named, and two that have no automatic one."""


def test_the_catalog_names_the_implementation() -> None:
    selector = IaaCalculatorSelector(CATALOG, {"fixed": FIXED}, stand_in_enabled=False)

    assert selector.for_output("alpha") is FIXED


@pytest.mark.parametrize("output_key", ["alpha", "beta", "gamma", "delta", "probe_output"])
def test_the_stand_in_replaces_every_implementation_when_it_is_on(output_key: str) -> None:
    selector = IaaCalculatorSelector(CATALOG, {"fixed": FIXED}, stand_in_enabled=True)

    assert isinstance(selector.for_output(output_key), StandInIaaCalculator)


@pytest.mark.parametrize("output_key", ["beta", "probe_output"])
def test_without_an_implementation_the_failure_is_permanent(output_key: str) -> None:
    selector = IaaCalculatorSelector(CATALOG, {"fixed": FIXED}, stand_in_enabled=False)

    with pytest.raises(PermanentIaaError) as excinfo:
        selector.for_output(output_key)

    assert excinfo.value.reason == "calculator_unavailable"


@pytest.mark.parametrize("output_key", ["gamma", "delta"])
def test_an_output_type_without_an_automatic_measure_is_not_computed(output_key: str) -> None:
    selector = IaaCalculatorSelector(CATALOG, {"fixed": FIXED}, stand_in_enabled=False)

    assert selector.for_output(output_key) is None


@pytest.mark.parametrize("stand_in_enabled", [False, True])
def test_a_name_without_an_implementation_refuses_to_build(stand_in_enabled: bool) -> None:
    with pytest.raises(OutputTypeCatalogError, match="'fixed'"):
        IaaCalculatorSelector(CATALOG, {}, stand_in_enabled=stand_in_enabled)


def test_a_shipped_name_without_an_implementation_fails_at_import() -> None:
    probe = (
        "import json\n"
        "from app.modules.task import output_types\n"
        "entries = json.loads(output_types.CATALOG_FILE.read_text('utf-8'))\n"
        "entries[0]['iaa_calculator'] = 'missing'\n"
        "output_types.OUTPUT_TYPE_CATALOG = output_types.OutputTypeCatalog.from_entries(entries)\n"
        "print('patched')\n"
        "import app.modules.task.service.iaa_registry\n"
    )
    result = subprocess.run(  # noqa: S603 - fixed argv, no shell
        [sys.executable, "-c", probe],
        cwd=BACKEND_DIR,
        capture_output=True,
        text=True,
        check=False,
        timeout=60,
    )

    assert result.stdout.strip() == "patched", result.stderr
    assert result.returncode != 0
    assert "OutputTypeCatalogError" in result.stderr
    assert "'missing'" in result.stderr


def test_selector_for_turns_the_stand_in_on_from_the_settings(tmp_path: Path) -> None:
    selector = selector_for(worker_settings(tmp_path, iaa_stand_in_enabled=True))

    for output_key in (*OUTPUT_TYPE_CATALOG.keys(), "probe_output"):
        assert isinstance(selector.for_output(output_key), StandInIaaCalculator)


def test_selector_for_has_no_implementation_with_the_default_settings(tmp_path: Path) -> None:
    selector = selector_for(worker_settings(tmp_path))

    assert set(IAA_CALCULATORS) == {
        "nominal_alpha",
        "label_set_alpha",
        "dimension_icc",
        "entry_f1",
        "unitizing_alpha",
    }
    for output_key in OUTPUT_TYPE_CATALOG.keys():
        if OUTPUT_TYPE_CATALOG.iaa_metric(output_key) is None:
            assert selector.for_output(output_key) is None
            continue
        with pytest.raises(PermanentIaaError) as excinfo:
            selector.for_output(output_key)
        assert excinfo.value.reason == "calculator_unavailable"


@pytest.mark.parametrize("module", [iaa_calculation, iaa_calculators, iaa_registry, iaa_stand_in])
def test_no_module_of_the_calculation_names_an_output_type(module: Any) -> None:
    source = Path(module.__file__).read_text(encoding="utf-8")

    assert [key for key in OUTPUT_TYPE_CATALOG.keys() if key in source] == []
