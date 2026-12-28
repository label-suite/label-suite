"""Two output types nobody has written code for, made like two that are there (Hard Rule 5).

One marks entities and the other connects them, and the settings and the shapes are those of the
shipped ones, so whatever works with them does not know an output type by its name.
"""

import copy
import json
from collections.abc import Iterator, Mapping
from contextlib import contextmanager

from fastapi import FastAPI

from app.modules.task.output_settings import OUTPUT_SETTINGS_FILE, OutputSettingsCatalog
from app.modules.task.output_types import CATALOG_FILE, OutputTypeCatalog, get_output_type_catalog
from app.modules.task.service.workspace_parts import get_output_settings_catalog

__all__ = ["LIKE", "LINKS", "MARKS", "invented_outputs"]

LIKE: Mapping[str, str] = {
    "made_up_marks": "entity_recognition",
    "made_up_links": "relation_identification",
}
"""The shipped output type each made-up one is a copy of."""
MARKS, LINKS = LIKE


@contextmanager
def invented_outputs(app: FastAPI) -> Iterator[None]:
    """Serve the shipped catalogs with the two more inside the block."""
    types = json.loads(CATALOG_FILE.read_text(encoding="utf-8"))
    settings = json.loads(OUTPUT_SETTINGS_FILE.read_text(encoding="utf-8"))
    for number, (key, like) in enumerate(LIKE.items()):
        for listed in (types, settings["outputTypes"]):
            [entry] = [copy.deepcopy(each) for each in listed if each["key"] == like]
            entry["key"] = key
            if "previewOrder" in entry:
                entry["previewOrder"] = 900 + number
            if entry.get("entitySource"):
                entry["entitySource"]["outputType"] = MARKS
            listed.append(entry)
    catalog = OutputTypeCatalog.from_entries(types)
    declarations = OutputSettingsCatalog.from_data(settings, catalog)
    # nosemgrep: label-suite-test-dependency-overrides -- T4 catalog is config, swapped here
    app.dependency_overrides[get_output_type_catalog] = lambda: catalog
    # nosemgrep: label-suite-test-dependency-overrides -- T4 catalog is config, swapped here
    app.dependency_overrides[get_output_settings_catalog] = lambda: declarations
    yield
    # nosemgrep: label-suite-test-dependency-overrides -- T4 catalog is config, swapped here
    app.dependency_overrides.pop(get_output_type_catalog, None)
    # nosemgrep: label-suite-test-dependency-overrides -- T4 catalog is config, swapped here
    app.dependency_overrides.pop(get_output_settings_catalog, None)
