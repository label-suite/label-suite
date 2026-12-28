"""Unit tests for the output-type catalog (task-list design 決策 5; clarification D2).

The catalog is the one source of the output types' keys, order, names and tag groups; the
names must equal spec 03-01 Q31 word for word. A catalog that breaks a rule (key format,
duplicate key, a language without a name) refuses to build, so the service cannot start
with it. A stand-in catalog proves the list comes from data, not from code (Hard Rule 5).

It is also the registry of the IAA metrics and default thresholds (spec
``iaa-metric-registry``; iaa-metric-registry design D1): three states, told apart by data
alone, and every entry has to say which one it is in.
"""

import json
import re
from pathlib import Path
from typing import Any

import pytest

from app.modules.task.output_types import (
    CATALOG_FILE,
    OUTPUT_TYPE_CATALOG,
    IaaMetric,
    OutputTypeCatalog,
    OutputTypeCatalogError,
)
from tests.support.output_entries import LABELS_ANSWER

KEYS = (
    "single_label",
    "multi_label",
    "single_dimension",
    "multi_dimension",
    "sequence_tagging",
    "entity_recognition",
    "relation_identification",
    "free_text",
)
ZH_TW_NAMES = (
    "單一標籤",
    "多標籤",
    "單維度",
    "多維度",
    "序列標註",
    "實體辨識",
    "關係識別",
    "自由文字",
)
EN_NAMES = (
    "Single Label",
    "Multi-Label",
    "Single Dimension",
    "Multi-Dimension",
    "Sequence Tagging",
    "Entity Recognition",
    "Relation Identification",
    "Free Text",
)
GROUPS = ("single", "single", "scoring", "scoring", "sequence", "sequence", "relation", "pairs")
ALPHA = {"zh-TW": "Krippendorff's Alpha（nominal）", "en": "Krippendorff's Alpha (nominal)"}
METRICS = {
    "single_label": IaaMetric(names=ALPHA, default_threshold=0.8),
    "multi_label": IaaMetric(names=ALPHA, default_threshold=0.8),
    "single_dimension": IaaMetric(
        names={
            "zh-TW": "ICC（2,1）（Intraclass Correlation Coefficient）",
            "en": "ICC(2,1) (Intraclass Correlation Coefficient)",
        },
        default_threshold=0.75,
    ),
    "multi_dimension": IaaMetric(
        names={
            "zh-TW": "ICC（Intraclass Correlation Coefficient）",
            "en": "ICC (Intraclass Correlation Coefficient)",
        },
        default_threshold=0.8,
    ),
    "sequence_tagging": IaaMetric(
        names={"zh-TW": "Krippendorff 單位化 u-α", "en": "Krippendorff's Unitizing u-α"},
        default_threshold=None,
    ),
    "entity_recognition": IaaMetric(
        names={
            "zh-TW": "Pairwise Entity-level F1（strict）",
            "en": "Pairwise Entity-level F1 (strict)",
        },
        default_threshold=0.8,
    ),
    "relation_identification": IaaMetric(
        names={"zh-TW": "Pairwise Triple-level F1", "en": "Pairwise Triple-level F1"},
        default_threshold=0.75,
    ),
    "free_text": None,
}
METRIC_NAMES = {"zh-TW": "測試指標", "en": "Test metric"}
APP_DIR = Path(__file__).resolve().parents[3] / "app"


def _entry(key: str, zh: str = "名稱", en: str = "Name", group: str = "single") -> dict[str, Any]:
    return {
        "key": key,
        "group": group,
        "name": {"zh-TW": zh, "en": en},
        "iaa_metric": None,
        **LABELS_ANSWER,
    }


def _with_metric(metric: object) -> list[dict[str, Any]]:
    """Return a valid entry followed by ``probe_output``, whose ``iaa_metric`` is ``metric``."""
    return [_entry("alpha"), {**_entry("probe_output"), "iaa_metric": metric}]


def test_the_catalog_lists_the_eight_output_types_in_order() -> None:
    assert OUTPUT_TYPE_CATALOG.keys() == KEYS


@pytest.mark.parametrize(("locale", "names"), [("zh-TW", ZH_TW_NAMES), ("en", EN_NAMES)])
def test_the_names_equal_spec_q31_word_for_word(locale: str, names: tuple[str, ...]) -> None:
    assert tuple(OUTPUT_TYPE_CATALOG.name(key, locale) for key in KEYS) == names
    options = OUTPUT_TYPE_CATALOG.options(locale)
    assert tuple((o.key, o.name, o.group) for o in options) == tuple(
        zip(KEYS, names, GROUPS, strict=True)
    )


def test_is_known_tells_listed_keys_from_others() -> None:
    assert OUTPUT_TYPE_CATALOG.is_known("entity_recognition")
    for unknown in ("sentiment", "entity_recog", "Single_Label", ""):
        assert not OUTPUT_TYPE_CATALOG.is_known(unknown)


def test_a_stand_in_catalog_lists_exactly_its_own_entries() -> None:
    catalog = OutputTypeCatalog.from_entries(
        [_entry("free_text", en="Free"), _entry("alpha", en="Alpha"), _entry("beta", en="Beta")]
    )

    assert catalog.keys() == ("free_text", "alpha", "beta")
    assert [option.key for option in catalog.options("en")] == ["free_text", "alpha", "beta"]
    assert [option.name for option in catalog.options("en")] == ["Free", "Alpha", "Beta"]
    assert not catalog.is_known("single_label")


def test_an_entry_may_name_its_iaa_calculator() -> None:
    catalog = OutputTypeCatalog.from_entries(
        [{**_entry("alpha"), "iaa_calculator": "fixed"}, _entry("beta")]
    )

    assert catalog.iaa_calculator("alpha") == "fixed"
    assert catalog.iaa_calculator("beta") is None
    assert catalog.iaa_calculator("probe_output") is None


def test_every_shipped_output_type_with_a_metric_names_its_iaa_calculator() -> None:
    named = {
        key: name for key in KEYS if (name := OUTPUT_TYPE_CATALOG.iaa_calculator(key)) is not None
    }

    assert named == {
        "single_label": "nominal_alpha",
        "multi_label": "label_set_alpha",
        "single_dimension": "dimension_icc",
        "multi_dimension": "dimension_icc",
        "sequence_tagging": "unitizing_alpha",
        "entity_recognition": "entry_f1",
        "relation_identification": "entry_f1",
    }
    assert named.keys() == {key for key, metric in METRICS.items() if metric is not None}


@pytest.mark.parametrize(
    "entries",
    [
        pytest.param([_entry("Single")], id="upper-case key"),
        pytest.param([_entry("single-label")], id="hyphen in key"),
        pytest.param([_entry("label2")], id="digit in key"),
        pytest.param([_entry("")], id="empty key"),
        pytest.param([_entry("same"), _entry("same")], id="duplicate key"),
        pytest.param([{**_entry("a"), "name": {"zh-TW": "甲"}}], id="no en"),
        pytest.param([{**_entry("a"), "name": {"en": "A"}}], id="no zh-TW"),
        pytest.param([_entry("a", zh="")], id="empty name"),
        pytest.param([_entry("a", group="")], id="empty group"),
        pytest.param([{k: v for k, v in _entry("a").items() if k != "group"}], id="no group"),
        pytest.param([{**_entry("a"), "iaa_calculator": 1}], id="IAA calculator is a number"),
        pytest.param([{**_entry("a"), "iaa_calculator": None}], id="IAA calculator is null"),
        pytest.param([{**_entry("a"), "iaa_calculator": ""}], id="empty IAA calculator"),
        pytest.param([], id="empty catalog"),
    ],
)
def test_a_catalog_that_breaks_a_rule_refuses_to_build(entries: list[dict[str, Any]]) -> None:
    with pytest.raises(OutputTypeCatalogError):
        OutputTypeCatalog.from_entries(entries)


def test_the_metric_and_default_threshold_of_the_eight_output_types() -> None:
    """Scenarios: 八種輸出類型的指標與預設門檻; 指標名稱隨語言."""
    assert {key: OUTPUT_TYPE_CATALOG.iaa_metric(key) for key in KEYS} == METRICS


def test_the_three_states_are_told_apart_by_data_alone() -> None:
    """Scenario: 還沒有門檻與沒有自動指標是兩種狀態."""
    catalog = OutputTypeCatalog.from_entries(
        [
            {**_entry("never"), "iaa_metric": None},
            {**_entry("later"), "iaa_metric": {"name": METRIC_NAMES}},
            {**_entry("ready"), "iaa_metric": {"name": METRIC_NAMES, "default_threshold": 0.6}},
        ]
    )

    assert catalog.iaa_metric("never") is None
    assert catalog.iaa_metric("later") == IaaMetric(names=METRIC_NAMES, default_threshold=None)
    assert catalog.iaa_metric("ready") == IaaMetric(names=METRIC_NAMES, default_threshold=0.6)


def test_an_unlisted_output_type_has_no_metric() -> None:
    assert OUTPUT_TYPE_CATALOG.iaa_metric("probe_output") is None


@pytest.mark.parametrize("threshold", [0, 1, 0.0, 1.0, 0.755])
def test_the_bounds_and_any_number_of_decimals_are_legal_defaults(threshold: float) -> None:
    """Scenario: 0 與 1 是合法的預設門檻."""
    catalog = OutputTypeCatalog.from_entries(
        _with_metric({"name": METRIC_NAMES, "default_threshold": threshold})
    )

    metric = catalog.iaa_metric("probe_output")
    assert metric is not None
    assert metric.default_threshold == threshold
    assert isinstance(metric.default_threshold, float)


@pytest.mark.parametrize(
    ("metric", "words"),
    [
        pytest.param("Alpha", "iaa_metric", id="text"),
        pytest.param([], "iaa_metric", id="list"),
        pytest.param(False, "iaa_metric", id="false"),
        pytest.param({}, "zh-TW", id="empty object"),
        pytest.param({"name": "Alpha"}, "zh-TW", id="name is text"),
        pytest.param({"name": {"zh-TW": "甲"}}, "en", id="no en name"),
        pytest.param({"name": {"en": "A"}}, "zh-TW", id="no zh-TW name"),
        pytest.param({"name": {**METRIC_NAMES, "en": ""}}, "en", id="empty en name"),
        pytest.param({"name": {**METRIC_NAMES, "en": 1}}, "en", id="en name is a number"),
        pytest.param(
            {"name": METRIC_NAMES, "default_treshold": 0.8},
            "default_treshold",
            id="misspelt threshold",
        ),
    ],
)
def test_a_wrong_metric_stops_the_start_up_and_names_the_output_type(
    metric: object, words: str
) -> None:
    """Scenario: 缺少或寫錯登錄內容."""
    with pytest.raises(OutputTypeCatalogError, match=f"'probe_output'.*{words}"):
        OutputTypeCatalog.from_entries(_with_metric(metric))


def test_a_missing_metric_stops_the_start_up_and_names_the_output_type() -> None:
    """Scenario: 缺少或寫錯登錄內容 (某個輸出類型沒有寫一致性指標)."""
    entries = _with_metric(None)
    del entries[1]["iaa_metric"]

    with pytest.raises(OutputTypeCatalogError, match="'probe_output'.*no iaa_metric"):
        OutputTypeCatalog.from_entries(entries)


@pytest.mark.parametrize(
    "threshold", [-0.1, 1.1, float("nan"), float("inf"), float("-inf"), True, False, "0.8", None]
)
def test_a_default_threshold_that_is_no_number_from_0_to_1_stops_the_start_up(
    threshold: object,
) -> None:
    """Scenario: 預設門檻不合法; "no threshold yet" is only ever written by leaving it out."""
    with pytest.raises(OutputTypeCatalogError, match="'probe_output'.*default_threshold"):
        OutputTypeCatalog.from_entries(
            _with_metric({"name": METRIC_NAMES, "default_threshold": threshold})
        )


def test_every_problem_is_reported_at_once() -> None:
    entries = _with_metric({"name": {"zh-TW": "甲"}, "default_threshold": 2, "extra": 1})
    entries[0]["iaa_metric"] = "Alpha"

    with pytest.raises(OutputTypeCatalogError) as excinfo:
        OutputTypeCatalog.from_entries(entries)

    message = str(excinfo.value)
    assert message.count("'alpha'") == 1
    assert message.count("'probe_output'") == 3


def test_a_broken_file_does_not_load(tmp_path: Path) -> None:
    """The shipped file goes through the same checks when the module is imported."""
    data = json.loads(CATALOG_FILE.read_text(encoding="utf-8"))
    del data[-1]["iaa_metric"]
    path = tmp_path / "output_types.json"
    path.write_text(json.dumps(data), encoding="utf-8")

    with pytest.raises(OutputTypeCatalogError, match="'free_text'"):
        OutputTypeCatalog.load(path)


def test_no_program_code_names_an_output_type() -> None:
    """Requirement: 補登門檻或新增輸出類型只改登錄資料 (Hard Rule 5).

    Comments and docstrings count as well: they get copied. The one hit is not an output
    type: ``PreviewKind``, the closed set of preview components, has a member spelt the same.
    """
    words = [*KEYS, *ZH_TW_NAMES, *EN_NAMES]
    pattern = re.compile(
        "|".join(rf"(?<![A-Za-z_]){re.escape(word)}(?![A-Za-z_])" for word in words)
    )
    sources = sorted(APP_DIR.rglob("*.py"))
    assert APP_DIR / "modules" / "task" / "output_types.py" in sources

    hits = [
        (path.relative_to(APP_DIR).as_posix(), found)
        for path in sources
        for found in pattern.findall(path.read_text(encoding="utf-8"))
    ]

    assert hits == [("modules/task/schemas/creation_options.py", "free_text")]
