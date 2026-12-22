"""The agreement metric of every output type in ``GET /api/v1/task-creation-options`` (spec
``iaa-metric-registry`` "每種輸出類型登錄一個指標與預設門檻"; api-contract §getTaskCreationOptions).
"""

from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.task_list import sign_in

pytestmark = pytest.mark.integration

OPTIONS = "/api/v1/task-creation-options"

METRICS_ZH: dict[str, dict[str, Any] | None] = {
    "single_label": {"name": "Krippendorff's Alpha（nominal）", "defaultThreshold": 0.8},
    "multi_label": {"name": "Krippendorff's Alpha（nominal）", "defaultThreshold": 0.8},
    "single_dimension": {
        "name": "ICC（2,1）（Intraclass Correlation Coefficient）",
        "defaultThreshold": 0.75,
    },
    "multi_dimension": {
        "name": "ICC（Intraclass Correlation Coefficient）",
        "defaultThreshold": 0.8,
    },
    "sequence_tagging": {"name": "Krippendorff 單位化 u-α", "defaultThreshold": None},
    "entity_recognition": {"name": "Pairwise Entity-level F1（strict）", "defaultThreshold": 0.8},
    "relation_identification": {"name": "Pairwise Triple-level F1", "defaultThreshold": 0.75},
    "free_text": None,
}
METRIC_NAMES_EN = {
    "single_label": "Krippendorff's Alpha (nominal)",
    "multi_label": "Krippendorff's Alpha (nominal)",
    "single_dimension": "ICC(2,1) (Intraclass Correlation Coefficient)",
    "multi_dimension": "ICC (Intraclass Correlation Coefficient)",
    "sequence_tagging": "Krippendorff's Unitizing u-α",
    "entity_recognition": "Pairwise Entity-level F1 (strict)",
    "relation_identification": "Pairwise Triple-level F1",
}


async def _metrics(
    client: httpx.AsyncClient, db: AsyncSession, locale: str
) -> dict[str, dict[str, Any] | None]:
    member = await sign_in(client, db, "a@example.com")
    response = await member.request("GET", OPTIONS, headers={"Accept-Language": locale})
    assert response.status_code == 200, response.text
    data = response.json()["data"]
    return {o["key"]: o["agreementMetric"] for c in data["categories"] for o in c["outputTypes"]}


async def test_the_metric_and_default_threshold_of_every_output_type(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenarios: 八種輸出類型的指標與預設門檻; 還沒有門檻與沒有自動指標是兩種狀態."""
    assert await _metrics(client, account_db, "zh-TW") == METRICS_ZH


async def test_the_metric_names_follow_the_language(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 指標名稱隨語言; the thresholds do not follow it."""
    expected = {
        key: None if metric is None else {**metric, "name": METRIC_NAMES_EN[key]}
        for key, metric in METRICS_ZH.items()
    }

    assert await _metrics(client, account_db, "en") == expected
