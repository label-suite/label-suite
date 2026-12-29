"""Raw output-type catalog entries for tests that build a catalog of their own."""

from collections.abc import Mapping
from typing import Any

__all__ = ["ANSWER_FORMATS", "LABELS_ANSWER", "output_entry"]

ANSWER_FORMATS: Mapping[str, Mapping[str, Any]] = {
    "labels": {"max_paths": None, "label_setting": None},
    "scores": {},
    "spans": {"positions_required": False, "overlap_setting": None, "label_setting": None},
    "relations": {"label_setting": None},
    "text": {"length_setting": None},
}
"""A complete set of answer rules for every shape."""

LABELS_ANSWER: Mapping[str, Any] = {
    "presentation": "labels",
    "answer_rules": ANSWER_FORMATS["labels"],
}
"""What a catalog entry must register, for tests that are not about the answer."""


def output_entry(key: str, presentation: str) -> dict[str, Any]:
    """Return a valid catalog entry whose answer has the given shape."""
    return {
        "key": key,
        "group": "single",
        "name": {"zh-TW": "測試輸出", "en": "Probe output"},
        "iaa_metric": None,
        "presentation": presentation,
        "answer_rules": dict(ANSWER_FORMATS[presentation]),
    }
