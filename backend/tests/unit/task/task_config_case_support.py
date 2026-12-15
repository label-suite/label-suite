"""Turn a case of the shared whole-config list into the checker's input (design D5).

``task_config_cases.json`` is shared with the frontend checker. Each case carries the
first step's ``selection`` (``inputType`` and ``outputTypes``), the ``declarations`` it
needs in the reduced shape of ``output_settings_cases.json``, the selected input type's
``itemNameFallbacks`` (or ``null``), the ``document`` and the ``expected`` problems.
"""

from collections.abc import Mapping
from typing import Any

from app.modules.task.task_config_rules import TaskConfigCatalog, TaskSelection
from tests.unit.task.output_settings_case_support import entry_from_case

CASES_FILE_NAME = "task_config_cases.json"
"""The shared whole-config case list, next to this file."""


def selection_from_case(case: Mapping[str, Any]) -> TaskSelection:
    """Return the first step's selection of one case."""
    raw = case["selection"]
    return TaskSelection(input_type=raw["inputType"], output_types=tuple(raw["outputTypes"]))


def catalog_from_case(case: Mapping[str, Any]) -> TaskConfigCatalog:
    """Return the declarations and item-name counts one case checks against.

    The shared fields are the last field of the first declaration, as every reduced
    declaration ends with ``allow_bypass``.
    """
    built = {key: entry_from_case(key, raw) for key, raw in case["declarations"].items()}
    common = next(iter(built.values()))[1]
    fallbacks = case["itemNameFallbacks"]
    counts = {} if fallbacks is None else {case["selection"]["inputType"]: len(fallbacks)}
    return TaskConfigCatalog(
        declarations={key: entry for key, (entry, _) in built.items()},
        common=common,
        item_name_counts=counts,
    )
