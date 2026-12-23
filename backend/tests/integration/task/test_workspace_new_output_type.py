"""An output type nobody has written code for (spec annotation-workspace-access, annotation-prefill;
Hard Rule 5).

The two catalogs get one more entry, with an interaction and a shape that exist already. The
frame has to describe it and its answers have to start with the column that fits it. The page
draws the same answer in ``annotation-workspace-page.answering.test.tsx``.
"""

import copy
import json
from collections.abc import Iterator

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.output_settings import OUTPUT_SETTINGS_FILE, OutputSettingsCatalog
from app.modules.task.output_types import CATALOG_FILE, OutputTypeCatalog, get_output_type_catalog
from app.modules.task.service.annotation_workspace import get_output_settings_catalog
from tests.support.annotation_list import set_config
from tests.support.annotation_prefills import MARK, SPAN, TAGGING, prefilled
from tests.support.frozen_settings import default_fragments
from tests.support.output_entries import output_entry
from tests.support.trial_rounds import add_trial_round, close_current_cycle

pytestmark = pytest.mark.integration

INVENTED = "made_up_marks"


@pytest.fixture
def invented(app: FastAPI) -> Iterator[None]:
    """Serve the shipped catalogs with one more output type, made like the one for tagging."""
    types = json.loads(CATALOG_FILE.read_text(encoding="utf-8"))
    settings = json.loads(OUTPUT_SETTINGS_FILE.read_text(encoding="utf-8"))
    [like] = [each for each in settings["outputTypes"] if each["key"] == TAGGING]
    declared = copy.deepcopy(like) | {"key": INVENTED, "previewOrder": 999}
    catalog = OutputTypeCatalog.from_entries([*types, output_entry(INVENTED, "spans")])
    settings["outputTypes"].append(declared)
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


@pytest.mark.usefixtures("invented")
async def test_a_new_output_type_is_shown_and_prefilled(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    records = [{"text": "t", "y": [SPAN]}] * 2
    roles = {"text": "input", "y": "output"}
    mine = await prefilled(client, account_db, records, [TAGGING], roles)
    fragment = default_fragments(TAGGING)[TAGGING]
    await close_current_cycle(account_db, mine.task.id)
    await set_config(
        account_db, mine.task.id, outputs=[INVENTED], output_configs={INVENTED: fragment}
    )
    await add_trial_round(account_db, mine.task.id, holders=[mine.member])

    frame, question = await mine.frame(), await mine.question(mine.task.items[0])

    [output] = frame["outputTypes"]
    assert (output["key"], output["name"], output["preview"]) == (
        INVENTED,
        "Probe output",
        "span_tagging",
    )
    assert [each["key"] for each in output["fields"]] == ["entities", "snap_unit"]
    assert output["settings"]["entities"] == fragment["entities"]
    assert output["allowsBypass"] is True
    assert question["prefills"] == [
        {"outputType": INVENTED, "value": {"shape": "spans", "value": [MARK]}}
    ]
