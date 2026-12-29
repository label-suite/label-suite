"""Frozen settings with only what the texts of an item depend on (spec 04-01, 04-02; #1279)."""

import json
from collections.abc import Mapping, Sequence
from typing import Any

from app.modules.dataset.service import NumberText
from app.modules.task.output_settings import OUTPUT_SETTINGS_CATALOG
from app.modules.task.output_settings_parts import default_settings
from app.modules.task.schemas import FieldRole
from app.modules.task.task_settings_rules import StoredSettings

__all__ = ["THREAD", "as_stored", "default_fragments", "settings_of"]

THREAD: Mapping[str, str | None] = {
    "column": "talk",
    "text": "text",
    "speaker": "speaker",
    "turn_id": "no",
    "reply_to": None,
}
"""A thread in the column ``talk``, whose turns have a text, a speaker and a number."""


def settings_of(
    roles: Mapping[str, FieldRole],
    *,
    title: str | None = None,
    thread: Mapping[str, str | None] | None = None,
    order: Sequence[str] | None = None,
    outputs: Sequence[str] = ("made_up_type",),
    item_names: Sequence[str] = (),
) -> StoredSettings:
    """Return settings with these columns; ``order`` is left out when it is ``None``."""
    payload: dict[str, Any] = {
        "outputs": list(outputs),
        "field_role_map": dict(roles),
        "list_title": title,
        "thread_field_map": None if thread is None else dict(thread),
        "item_names": list(item_names),
    }
    if order is not None:
        payload["field_order"] = list(order)
    return StoredSettings.from_payload(
        name="", sampling_value=0, payload=payload, agreement_overrides={}, reset_setting_keys=()
    )


def default_fragments(*output_types: str) -> dict[str, Any]:
    """Return ``output_configs`` with the declared defaults of these output types, in English."""
    common = OUTPUT_SETTINGS_CATALOG.common_fields()
    return {
        key: default_settings(OUTPUT_SETTINGS_CATALOG.declaration(key), common, "en")
        for key in output_types
    }


def as_stored(text: str) -> Any:
    """Read a JSON value the way ``public_values`` does."""
    return json.loads(text, parse_int=NumberText, parse_float=NumberText)
