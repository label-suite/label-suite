"""Target thresholds in the task-settings tests (spec ``iaa-metric-registry``, task-settings).

``catalog_with`` is the shipped output-type catalog with other default thresholds, the way
an edited ``output_types.json`` would load; the ``serve_defaults`` fixture serves it.
``create_sequence_task`` creates a task with the three output types of one category: two
that have a default threshold and one that has none yet.
"""

import json
import uuid
from collections.abc import Mapping, Sequence
from typing import Any

import httpx
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import Task
from app.modules.task.output_types import CATALOG_FILE, OutputTypeCatalog
from tests.support.browser import Browser
from tests.support.task_create import config_for
from tests.support.task_settings import create_task, read_detail, sampling_path, send

__all__ = [
    "SEQUENCE_TYPES",
    "catalog_with",
    "create_sequence_task",
    "sampling_body",
    "save_thresholds",
    "store_thresholds",
    "threshold_entry",
    "thresholds_of",
]

SEQUENCE_TYPES = ("entity_recognition", "relation_identification", "sequence_tagging")
"""The output types of the test task, in the task's order; the last has no default."""


def catalog_with(defaults: Mapping[str, float | None]) -> OutputTypeCatalog:
    """Return the shipped catalog with ``defaults`` registered; ``None`` takes one away."""
    entries = json.loads(CATALOG_FILE.read_text(encoding="utf-8"))
    for entry in entries:
        if entry["key"] in defaults:
            default = defaults[entry["key"]]
            entry["iaa_metric"].pop("default_threshold", None)
            if default is not None:
                entry["iaa_metric"]["default_threshold"] = default
    return OutputTypeCatalog.from_entries(entries)


async def create_sequence_task(
    client: httpx.AsyncClient, db: AsyncSession, output_types: Sequence[str] = SEQUENCE_TYPES
) -> tuple[Browser, uuid.UUID]:
    """Create a draft task with ``output_types``; return its project leader and its ID."""
    return await create_task(
        client,
        db,
        categories=["sequence"],
        outputTypes=list(output_types),
        config=config_for("single_item", output_types),
    )


async def store_thresholds(
    db: AsyncSession,
    task_id: uuid.UUID,
    overrides: Mapping[str, float],
    reset_keys: Sequence[str] = (),
) -> None:
    """Store target thresholds and reset marks directly, as test set-up."""
    await db.execute(
        update(Task)
        .where(Task.id == task_id)
        .values(target_agreement_overrides=dict(overrides), reset_setting_keys=list(reset_keys))
    )
    await db.commit()


def threshold_entry(output_type: str, target: object) -> dict[str, Any]:
    """Return one item of the request's ``agreementThresholds``."""
    return {"outputType": output_type, "targetThreshold": target}


def thresholds_of(data: Mapping[str, Any]) -> dict[str, tuple[float | None, float | None]]:
    """Return ``(target, effective)`` by output type of a settings ``data``."""
    return {
        item["outputType"]: (item["targetThreshold"], item["effectiveThreshold"])
        for item in data["sampling"]["agreementThresholds"]
    }


def sampling_body(detail: Mapping[str, Any], **changes: Any) -> dict[str, Any]:
    """Return the sampling save that sends back what ``detail`` read, with ``changes``."""
    sampling = detail["sampling"]
    body = {
        "revision": detail["revision"],
        "samplingValue": sampling["samplingValue"],
        "minAnnotators": sampling["minAnnotators"],
        "isolationEnabled": sampling["isolationEnabled"],
        "agreementThresholds": [
            threshold_entry(item["outputType"], item["targetThreshold"])
            for item in sampling["agreementThresholds"]
            if item["targetThreshold"] is not None
        ],
    }
    body.update(changes)
    return body


async def save_thresholds(
    browser: Browser, task_id: uuid.UUID, *entries: tuple[str, object], **changes: Any
) -> httpx.Response:
    """Save the sampling section as read, with ``entries`` as the whole threshold list."""
    detail = await read_detail(browser, task_id)
    body = sampling_body(
        detail, agreementThresholds=[threshold_entry(*entry) for entry in entries], **changes
    )
    return await send(browser, "PUT", sampling_path(task_id), body)
