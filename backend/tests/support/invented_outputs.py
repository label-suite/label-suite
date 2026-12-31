"""Two output types nobody has written code for, made like two that are there (Hard Rule 5).

One marks entities and the other connects them, and the settings and the shapes are those of the
shipped ones, so whatever works with them does not know an output type by its name.
"""

import copy
import json
from collections.abc import Iterator, Mapping
from contextlib import AbstractContextManager, contextmanager

from fastapi import FastAPI

from app.modules.task.output_settings import OUTPUT_SETTINGS_FILE, OutputSettingsCatalog
from app.modules.task.output_types import CATALOG_FILE, OutputTypeCatalog, get_output_type_catalog
from app.modules.task.service.workspace_parts import get_output_settings_catalog
from app.modules.task.workspace_settings import WorkspaceCatalog

__all__ = ["LIKE", "LINKS", "MARKS", "invented_outputs", "probe_outputs", "served_catalog"]

LIKE: Mapping[str, str] = {
    "made_up_marks": "entity_recognition",
    "made_up_links": "relation_identification",
}
"""The shipped output type each made-up one is a copy of."""
MARKS, LINKS = LIKE


def invented_outputs(app: FastAPI) -> AbstractContextManager[None]:
    """Serve the shipped catalogs with the two more inside the block."""
    return probe_outputs(app, LIKE, entities=MARKS)


@contextmanager
def probe_outputs(
    app: FastAPI, copies: Mapping[str, str], *, entities: str | None = None
) -> Iterator[None]:
    """Serve the shipped catalogs with copies of some output types inside the block.

    Args:
        app: The app under test.
        copies: The shipped output type each new key is a copy of.
        entities: Where the entities of the copies come from, instead of the shipped type.
    """
    types = json.loads(CATALOG_FILE.read_text(encoding="utf-8"))
    settings = json.loads(OUTPUT_SETTINGS_FILE.read_text(encoding="utf-8"))
    for number, (key, like) in enumerate(copies.items()):
        for listed in (types, settings["outputTypes"]):
            [entry] = [copy.deepcopy(each) for each in listed if each["key"] == like]
            entry["key"] = key
            if "previewOrder" in entry:
                entry["previewOrder"] = 900 + number
            if entities is not None and entry.get("entitySource"):
                entry["entitySource"]["outputType"] = entities
            listed.append(entry)
    catalog = OutputTypeCatalog.from_entries(types)
    with served_catalog(
        app, WorkspaceCatalog(catalog, OutputSettingsCatalog.from_data(settings, catalog))
    ):
        yield


@contextmanager
def served_catalog(app: FastAPI, catalog: WorkspaceCatalog) -> Iterator[None]:
    """Serve these output types with their settings inside the block."""
    # nosemgrep: label-suite-test-dependency-overrides -- T4 catalog is config, swapped here
    app.dependency_overrides[get_output_type_catalog] = lambda: catalog.types
    # nosemgrep: label-suite-test-dependency-overrides -- T4 catalog is config, swapped here
    app.dependency_overrides[get_output_settings_catalog] = lambda: catalog.settings
    yield
    # nosemgrep: label-suite-test-dependency-overrides -- T4 catalog is config, swapped here
    app.dependency_overrides.pop(get_output_type_catalog, None)
    # nosemgrep: label-suite-test-dependency-overrides -- T4 catalog is config, swapped here
    app.dependency_overrides.pop(get_output_settings_catalog, None)
