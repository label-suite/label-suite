"""Changing the source files knows no kind of task (Hard Rule 5; system-design §權限檢查點).

The platform gets an output type, a category and an input type it does not ship, from
configuration alone, and a task of that kind goes through the impact check and two changes.
"""

import copy
import json
from collections.abc import Iterator
from typing import Annotated, Any

import httpx
import pytest
from fastapi import Depends, FastAPI, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import Authorizer, get_authorizer
from app.core.db import get_db
from app.core.upload_storage import UploadStorage
from app.modules.task.creation_options import CREATION_OPTIONS_FILE, TaskCreationOptions
from app.modules.task.output_settings import OUTPUT_SETTINGS_FILE, OutputSettingsCatalog
from app.modules.task.output_types import (
    CATALOG_FILE,
    OutputTypeCatalog,
    get_output_type_catalog,
)
from app.modules.task.service import (
    TaskDatasetUpdateService,
    TaskSettingsService,
    get_task_dataset_update_service,
)
from app.modules.task.service.dataset_removal import DatasetRemovalSender
from app.modules.task.service.task_create import TaskCreateService, get_task_create_service
from app.modules.task.task_create_rules import TaskCreateRules
from tests.factories.datasets import SourceFile, source_file
from tests.support.dataset_change import create_draft
from tests.support.task_create import fragment
from tests.support.task_list import sign_in

pytestmark = pytest.mark.integration

TEXTS = {"zh-TW": "虛構", "en": "Invented"}


def _read(path: Any) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


@pytest.fixture
def invented(app: FastAPI) -> Iterator[None]:
    """Serve configuration files with one more output type, category and input type."""
    entries = _read(CATALOG_FILE)
    [like] = [copy.deepcopy(entry) for entry in entries if entry["key"] == "free_text"]
    entries.append({**like, "key": "invented_output", "name": TEXTS})
    catalog = OutputTypeCatalog.from_entries(entries)
    settings = _read(OUTPUT_SETTINGS_FILE)
    shipped = next(each for each in settings["outputTypes"] if each["key"] == "free_text")
    settings["outputTypes"].append({**shipped, "key": "invented_output", "previewOrder": 999})
    choices = _read(CREATION_OPTIONS_FILE)
    category = {"key": "invented", "name": TEXTS, "selection": "single", "dryRunSampleRatio": 0.5}
    choices["categories"].append({**category, "outputTypes": ["invented_output"]})
    triple = {"key": "item_triple", "name": TEXTS, "inputFieldCount": 3, "itemNames": [TEXTS] * 3}
    choices["inputTypes"].append(triple)
    options = TaskCreationOptions.from_data(choices, catalog)
    rules = TaskCreateRules.from_configuration(
        options, OutputSettingsCatalog.from_data(settings, catalog), catalog
    )

    def create(request: Request, db: Annotated[AsyncSession, Depends(get_db)]) -> TaskCreateService:
        state = request.app.state
        storage = UploadStorage(state.settings.upload_storage_root)
        return TaskCreateService(
            db, storage=storage, rules=rules, datasets=state.dataset_import_service
        )

    def change(
        request: Request,
        db: Annotated[AsyncSession, Depends(get_db)],
        authorizer: Annotated[Authorizer, Depends(get_authorizer)],
    ) -> TaskDatasetUpdateService:
        return TaskDatasetUpdateService(
            db,
            datasets=request.app.state.dataset_replacement_service,
            scans=request.app.state.dataset_scan_limiter,
            authorizer=authorizer,
            reader=TaskSettingsService(db, catalog=catalog),
            rules=rules,
            options=options,
            catalog=catalog,
            removals=DatasetRemovalSender(request.app.state.celery_app),
        )

    changed = {
        get_output_type_catalog: lambda: catalog,
        get_task_create_service: create,
        get_task_dataset_update_service: change,
    }
    # nosemgrep: label-suite-test-dependency-overrides -- T4 other configuration files, same code
    app.dependency_overrides.update(changed)
    yield
    for dependency in changed:
        # nosemgrep: label-suite-test-dependency-overrides -- T4 other configuration files
        app.dependency_overrides.pop(dependency)


def _file(names: str, rows: int) -> SourceFile:
    return source_file([dict.fromkeys(names, "words")] * rows, public=list(names))


@pytest.mark.usefixtures("invented")
async def test_a_kind_from_configuration_alone_changes_its_files(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    leader = await sign_in(audit_client, audit_db, "leader@example.com")
    draft = await create_draft(
        leader,
        [_file("abc", 4)],
        categories=["invented"],
        inputType="item_triple",
        outputTypes=["invented_output"],
        config={
            "input_type": "item_triple",
            "item_names": ["one", "two", "three"],
            "outputs": [{"type": "invented_output", "config": fragment("free_text")}],
        },
        fieldRoles=dict.fromkeys("abc", "input"),
    )

    impact = await draft.impact([1], files=1, records=16)
    added = await draft.replace([1], [_file("cba", 16)])
    replaced = await draft.replace([], [_file("xyz", 6)], fieldRoles=dict.fromkeys("zyx", "input"))

    assert impact.json()["data"]["resets"] == [
        {"setting": "samplingValue", "current": 1, "after": 10}
    ]
    assert (added.status_code, replaced.status_code) == (200, 200), added.text + replaced.text
    first, second = added.json()["data"], replaced.json()["data"]
    assert first["config"]["item_names"] == ["one", "two", "three"]
    assert (first["fieldOrder"], first["sampling"]["samplingValue"]) == (list("abc"), 10)
    assert second["config"]["item_names"] == ["", "", ""]
    assert (second["fieldOrder"], second["sampling"]["samplingValue"]) == (list("xyz"), 3)
    assert second["config"]["outputs"] == first["config"]["outputs"]
