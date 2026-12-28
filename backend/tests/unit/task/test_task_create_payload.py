"""Unit tests for how a create request is stored and digested (system-design §`config_payload`
怎麼組, §請求摘要; spec task-creation "第二步的設定存成第 1 版", "同一次建立的重送").

``config_payload_of`` turns the request into the dictionary shape of ``config_payload``:
``outputs`` stays a list of keys, so the task list's output-type filter never matches a
label inside a fragment. ``request_digest`` changes with any character, attachment or
attachment order, and not with the order of JSON keys or the ``Idempotency-Key``.
"""

import inspect
from collections.abc import Sequence
from typing import Any

import pytest

from app.core.upload_storage import StoredUpload
from app.modules.task.schemas import TaskCreateAttachment, TaskCreateFields
from app.modules.task.service.task_create_payload import (
    build_config_payload,
    config_payload_of,
    content_digest,
    guideline_assets_of,
    request_digest,
)
from tests.support.task_create import PDF, attachment, config_for, fragment, payload


def _fields(**overrides: Any) -> TaskCreateFields:
    return TaskCreateFields.model_validate(payload(**overrides))


def test_the_configuration_is_stored_in_the_dictionary_shape() -> None:
    """Scenario: 第二步的設定存成第 1 版 (the stored shape)."""
    thread = {"column": "turns", "text": "text", "speaker": None, "turnId": "id", "replyTo": None}
    fields = _fields(
        fieldRoles={"text": "input", "label": "output", "source": "unused", "ctx": "evidence"},
        listTitle="text",
        threadFields=thread,
        rowSource=["data", 0],
    )

    stored = config_payload_of(fields, 50, ("text", "label", "ctx"))

    assert stored == {
        "categories": ["classification"],
        "input_type": "single_item",
        "outputs": ["single_label"],
        "output_configs": {"single_label": fragment("single_label")},
        "field_role_map": {"text": "input", "label": "output", "ctx": "evidence"},
        "list_title": "text",
        "thread_field_map": {
            "column": "turns",
            "text": "text",
            "speaker": None,
            "turn_id": "id",
            "reply_to": None,
        },
        "field_order": ["text", "label", "ctx"],
        "row_source": ["data", 0],
        "dataset_record_count": 50,
    }


def test_item_names_are_kept_only_when_the_configuration_has_them() -> None:
    pair = config_payload_of(
        _fields(
            inputType="item_pair",
            config=config_for("item_pair", ["single_label"]),
            fieldRoles={"a": "input", "b": "input"},
        ),
        100,
        ("a", "b"),
    )
    single = config_payload_of(_fields(), 100, ("text",))

    assert pair["item_names"] == ["Sentence A", "Sentence B"]
    assert "item_names" not in single
    assert single["thread_field_map"] is None


def test_outputs_keep_their_order_and_fragments_their_keys() -> None:
    chosen = ["relation_identification", "entity_recognition"]
    stored = config_payload_of(
        _fields(
            categories=["sequence"], outputTypes=chosen, config=config_for("single_item", chosen)
        ),
        100,
        ("text",),
    )

    assert stored["outputs"] == chosen
    assert list(stored["output_configs"]) == chosen
    assert stored["output_configs"]["relation_identification"]["source_output"] == (
        "entity_recognition"
    )


def test_a_switch_that_is_always_on_is_stored_as_on() -> None:
    """Scenario: 直接送關閉也存成開啟 (the stored shape)."""
    chosen = ["single_label", "entity_recognition"]
    config = config_for("single_item", chosen)
    for output in config["outputs"]:
        output["config"]["allow_bypass"] = False
    fields = _fields(categories=["classification", "sequence"], outputTypes=chosen, config=config)

    stored = config_payload_of(fields, 100, ("text",))["output_configs"]

    assert stored["single_label"]["allow_bypass"] is False
    assert stored["entity_recognition"] == fragment("entity_recognition")
    assert [o["config"]["allow_bypass"] for o in fields.config["outputs"]] == [False, False]


def test_guideline_assets_record_the_stored_reference_only() -> None:
    uploads = [
        StoredUpload("batch-1", "guide.pdf", "application/pdf", 10),
        StoredUpload("batch-2", "notes.md", "text/markdown", 3),
    ]

    assert guideline_assets_of(uploads) == [
        {
            "object_key": "batch-1",
            "filename": "guide.pdf",
            "media_type": "application/pdf",
            "byte_size": 10,
        },
        {
            "object_key": "batch-2",
            "filename": "notes.md",
            "media_type": "text/markdown",
            "byte_size": 3,
        },
    ]
    assert guideline_assets_of([]) == []


def test_the_content_digest_ignores_key_order_only() -> None:
    assert content_digest({"a": 1, "b": [1, 2]}) == content_digest({"b": [1, 2], "a": 1})
    assert content_digest({"a": 1, "b": [1, 2]}) != content_digest({"a": 1, "b": [2, 1]})
    assert len(content_digest({})) == 64


def _files(*names: str, content: bytes = PDF) -> tuple[TaskCreateAttachment, ...]:
    return tuple(attachment("annotatorAttachments", i, n, content) for i, n in enumerate(names))


def test_the_same_request_has_the_same_digest_whatever_the_key_order() -> None:
    body = payload()
    reordered = dict(reversed(list(body.items())))
    reordered["config"] = dict(reversed(list(body["config"].items())))

    first = request_digest(TaskCreateFields.model_validate(body), _files("a.pdf", "b.pdf"))
    second = request_digest(TaskCreateFields.model_validate(reordered), _files("a.pdf", "b.pdf"))

    assert first == second
    assert len(first) == 64


def test_one_character_an_attachment_or_their_order_changes_the_digest() -> None:
    base = request_digest(_fields(), _files("a.pdf", "b.pdf"))

    assert request_digest(_fields(name="Sentiment reviev"), _files("a.pdf", "b.pdf")) != base
    assert request_digest(_fields(samplingValue=13), _files("a.pdf", "b.pdf")) != base
    assert request_digest(_fields(), _files("b.pdf", "a.pdf")) != base
    assert request_digest(_fields(), _files("a.pdf")) != base
    assert request_digest(_fields(), _files("a.pdf", "b.pdf", content=PDF + b" ")) != base
    reviewer = (
        attachment("annotatorAttachments", 0, "a.pdf"),
        attachment("reviewerAttachments", 0, "b.pdf"),
    )
    assert request_digest(_fields(), reviewer) != base


def test_the_idempotency_key_is_not_part_of_the_digest() -> None:
    assert list(inspect.signature(request_digest).parameters) == ["fields", "attachments"]


def _built(
    config_file_name: str | None, field_order: Sequence[str] | None = ("text", "label")
) -> dict[str, Any]:
    return build_config_payload(
        categories=["classification"],
        input_type="single_item",
        config=config_for("single_item", ["single_label"]),
        field_roles={"text": "input", "label": "output", "source": "unused"},
        list_title=None,
        thread_field_map=None,
        row_source=[],
        dataset_record_count=100,
        config_file_name=config_file_name,
        field_order=field_order,
    )


def test_the_shared_builder_writes_what_a_create_request_writes() -> None:
    """task-settings-edit design D6: one writer of ``config_payload``."""
    assert _built(None) == config_payload_of(_fields(), 100, ("text", "label"))
    assert "config_file_name" not in _built(None)


def test_the_shared_builder_writes_a_config_file_name_only_when_given() -> None:
    stored = _built("labels.yaml")

    assert stored["config_file_name"] == "labels.yaml"
    assert {k: v for k, v in stored.items() if k != "config_file_name"} == _built(None)


@pytest.mark.parametrize(
    ("order", "stored"),
    [
        (["source", "label", "other", "text"], ["label", "text"]),
        (["label"], ["label", "text"]),
        ([], ["text", "label"]),
    ],
    ids=["columns-without-a-role", "a-column-the-order-lacks", "no-order"],
)
def test_the_order_names_exactly_the_columns_with_a_role(
    order: list[str], stored: list[str]
) -> None:
    built = _built(None, order)

    assert built["field_order"] == stored
    assert set(built["field_order"]) == set(built["field_role_map"])


def test_an_order_that_was_never_stored_is_not_made_up() -> None:
    assert "field_order" not in _built(None, None)


def test_a_request_with_a_dataset_takes_the_order_of_its_public_columns() -> None:
    fields = _fields(fieldRoles={"text": "input", "label": "output"})

    assert config_payload_of(fields, 3, ("label", "id", "text"))["field_order"] == ["label", "text"]
