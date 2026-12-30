"""Integration tests for the exported ``openapi.json`` with the health check (task 7.2).

Each test runs the export command into ``tmp_path`` and reads the file back,
except the drift test, which compares a fresh export with the committed file.
"""

import json
import re
from pathlib import Path
from typing import Any

import pytest

from app.scripts.export_openapi import DEFAULT_OUTPUT, main

pytestmark = pytest.mark.integration

COMPONENT_REF = "#/components/schemas/"


@pytest.fixture
def exported(tmp_path: Path) -> dict[str, Any]:
    """Run the export command and return the written document."""
    output = tmp_path / "openapi.json"
    assert main(["--output", str(output)]) == 0
    document: dict[str, Any] = json.loads(output.read_text(encoding="utf-8"))
    return document


def test_health_operation_id_is_get_health(exported: dict[str, Any]) -> None:
    assert exported["paths"]["/api/v1/health"]["get"]["operationId"] == "getHealth"


def test_every_schema_property_is_camel_case(exported: dict[str, Any]) -> None:
    schemas: dict[str, Any] = exported["components"]["schemas"]

    for name, schema in schemas.items():
        for prop in schema.get("properties", {}):
            assert "_" not in prop, f"{name}.{prop}"
    assert "traceId" in schemas["HealthDataResponse"]["properties"]
    assert "trace_id" not in schemas["HealthDataResponse"]["properties"]


def test_health_components_are_named_after_their_titles(exported: dict[str, Any]) -> None:
    keys = set(exported["components"]["schemas"])

    assert {"HealthDataResponse", "HealthData", "ErrorResponse", "ErrorDetail"} <= keys
    assert not [key for key in keys if "[" in key or "]" in key or key.endswith("_")]


def _ref(response: dict[str, Any]) -> str:
    ref: str = response["content"]["application/json"]["schema"]["$ref"]
    assert ref.startswith(COMPONENT_REF)
    return ref.removeprefix(COMPONENT_REF)


def test_health_declares_its_success_and_error_responses(exported: dict[str, Any]) -> None:
    responses: dict[str, Any] = exported["paths"]["/api/v1/health"]["get"]["responses"]

    assert set(responses) == {"200", "404", "405", "406", "500", "503"}
    assert _ref(responses["200"]) == "HealthDataResponse"
    for status in ("404", "405", "406", "500", "503"):
        assert _ref(responses[status]) == "ErrorResponse", status
    assert "422" not in responses


def test_committed_document_matches_the_code(tmp_path: Path) -> None:
    fresh = tmp_path / "openapi.json"

    assert main(["--output", str(fresh)]) == 0

    assert DEFAULT_OUTPUT.read_bytes() == fresh.read_bytes()


def test_mail_adds_no_operation_an_annotator_could_reach(exported: dict[str, Any]) -> None:
    # mail-delivery: 寄信能力不新增標記員能到達的端點.
    operations = [
        (path, operation)
        for path, item in exported["paths"].items()
        for operation in item.values()
        if isinstance(operation, dict) and "operationId" in operation
    ]

    assert operations
    assert not [path for path, _ in operations if "/mail" in path]
    assert not [path for path, op in operations if "mail" in op.get("tags", [])]


def test_the_registration_verification_reuses_the_session_response(
    exported: dict[str, Any],
) -> None:
    operation = exported["paths"]["/api/v1/registration-verifications"]["post"]
    body = operation["requestBody"]["content"]["application/json"]["schema"]
    created = operation["responses"]["201"]["content"]["application/json"]["schema"]

    assert operation["operationId"] == "createRegistrationVerification"
    assert body == {"$ref": COMPONENT_REF + "RegistrationVerificationRequest"}
    assert created == {"$ref": COMPONENT_REF + "SessionDataResponse"}
    assert set(operation["responses"]) >= {"201", "400", "422"}


@pytest.mark.parametrize(
    ("path", "operation_id", "request_name", "response_name"),
    [
        (
            "/api/v1/password-link-checks",
            "createPasswordLinkCheck",
            "PasswordLinkCheckRequest",
            "PasswordLinkCheckDataResponse",
        ),
        (
            "/api/v1/password-link-redemptions",
            "createPasswordLinkRedemption",
            "PasswordLinkRedemptionRequest",
            "PasswordLinkRedemptionDataResponse",
        ),
    ],
)
def test_the_password_link_operations_follow_the_contract(
    exported: dict[str, Any], path: str, operation_id: str, request_name: str, response_name: str
) -> None:
    operation = exported["paths"][path]["post"]
    body = operation["requestBody"]["content"]["application/json"]["schema"]
    answered = operation["responses"]["200"]["content"]["application/json"]["schema"]
    data = exported["components"]["schemas"][response_name.removesuffix("Response")]

    assert operation["operationId"] == operation_id
    assert operation["tags"] == ["account"]
    assert body == {"$ref": COMPONENT_REF + request_name}
    assert answered == {"$ref": COMPONENT_REF + response_name}
    assert set(operation["responses"]) >= {"200", "400", "422"}
    assert set(data["properties"]) == {"purpose"}
    assert "201" not in operation["responses"]


OPERATION_COUNT = 103
"""Health, the thirteen sign-in and account-flow operations, the thirteen profile settings,
the eight user-management operations, the three role-settings operations, the
dashboard entry access, the four task-list operations, the task creation options,
creating a task, reading a task's detail, its overview and its dataset lineage, a draft's
dataset (the two reads, the impact check and the replacement), publishing, the two
task-settings reads, the basic-info impact check and saving the basic info and the label
settings, the guideline, sampling and review roster sections (five), member management
(nine), accepting an invitation, the task role summary, the annotation list and the
annotation workspace (three each), saving and submitting an answer, the seven operations of a
reviewer's workspace, the reviewer's list (two), the three reads of the whole task's reviews and
downloading an export."""


def test_the_api_has_the_expected_number_of_operations(exported: dict[str, Any]) -> None:
    operations = [
        operation
        for item in exported["paths"].values()
        for operation in item.values()
        if isinstance(operation, dict) and "operationId" in operation
    ]

    assert len(operations) == OPERATION_COUNT
    assert len({operation["operationId"] for operation in operations}) == OPERATION_COUNT


AUDIT_PURGE_WORDS = ("purge", "retention", "pii", "personal_data")
"""Spec ``audit-log`` "沒有觸發或查看清除的端點": nothing a caller sends or reads names the
audit personal-data purge. ``removed`` is not scanned: ``beforeRemoved`` is a legitimate
field of the change history."""


def _flat(text: str) -> str:
    """Lower-case ``text`` and drop ``_`` and ``-``, so ``personalData`` meets ``personal_data``."""
    return text.lower().replace("_", "").replace("-", "")


def test_no_operation_or_schema_triggers_or_reports_the_audit_purge(
    exported: dict[str, Any],
) -> None:
    words = [_flat(word) for word in AUDIT_PURGE_WORDS]
    for path, item in exported["paths"].items():
        for method, operation in item.items():
            surface = _flat(
                " ".join(
                    [
                        path,
                        operation.get("operationId", ""),
                        json.dumps(operation.get("parameters", [])),
                        json.dumps(operation.get("requestBody", {})),
                    ]
                )
            )
            assert not [word for word in words if word in surface], (path, method)
    for name, schema in exported["components"]["schemas"].items():
        fields = _flat(" ".join([name, *schema.get("properties", {})]))
        assert not [word for word in words if word in fields], name


TASK_CREATE_FIELDS = [
    "name",
    "categories",
    "inputType",
    "outputTypes",
    "config",
    "fieldRoles",
    "listTitle",
    "threadFields",
    "rowSource",
    "datasetRecordCount",
    "samplingValue",
    "isolationEnabled",
    "annotatorGuidelineText",
    "reviewerGuidelineText",
    "forceGuideline",
]
"""The required ``TaskCreateFields`` of api-contract §createTask; ``dataset`` is optional."""


def test_the_create_task_payload_models_are_components(exported: dict[str, Any]) -> None:
    components = exported["components"]["schemas"]
    body = exported["paths"]["/api/v1/tasks"]["post"]["requestBody"]["content"][
        "multipart/form-data"
    ]["schema"]

    assert body["properties"]["payload"]["contentSchema"] == {
        "$ref": "#/components/schemas/TaskCreateFields"
    }
    fields = components["TaskCreateFields"]
    assert set(fields["properties"]) == {*TASK_CREATE_FIELDS, "dataset"}
    assert fields["required"] == TASK_CREATE_FIELDS
    assert fields["additionalProperties"] is False
    thread = components["TaskThreadFields"]
    assert set(thread["properties"]) == {"column", "text", "speaker", "turnId", "replyTo"}
    assert thread["required"] == ["column", "text", "speaker", "turnId", "replyTo"]
    assert thread["additionalProperties"] is False
    assert {"$ref": "#/components/schemas/TaskThreadFields"} in fields["properties"][
        "threadFields"
    ]["anyOf"]


def test_a_creation_describes_the_dataset_it_takes(exported: dict[str, Any]) -> None:
    components = exported["components"]["schemas"]
    body = exported["paths"]["/api/v1/tasks"]["post"]["requestBody"]["content"][
        "multipart/form-data"
    ]["schema"]

    assert body["required"] == ["payload"]
    for part in ("datasetFiles", "reviewEvidence"):
        assert body["properties"][part]["maxItems"] == 10
    kinds = components["TaskDatasetClassification"]
    assert kinds["required"] == ["public", "answer", "split", "other"]
    assert components["TaskDatasetReview"]["required"] == ["outcome", "basis", "evidenceIndex"]
    for name in ("TaskCreateDataset", "TaskCreateDatasetFileFields", "TaskDatasetReview"):
        assert components[name]["additionalProperties"] is False
    assert set(components["TaskCreatedData"]["required"]) == {"taskId", "datasetRecordCount"}


def _reached(schemas: dict[str, Any], start: object) -> set[str]:
    """Return the names of every component ``start`` refers to, directly or not."""
    found: set[str] = set()
    todo = [start]
    while todo:
        text = json.dumps(todo.pop())
        for name in set(re.findall(rf'"{COMPONENT_REF}([^"]+)"', text)) - found:
            found.add(name)
            todo.append(schemas[name])
    return found


def test_the_metric_registry_is_only_read_through_the_two_options_operations(
    exported: dict[str, Any],
) -> None:
    """Scenario: 介面描述沒有修改登錄表的操作 (spec ``iaa-metric-registry``)."""
    schemas = exported["components"]["schemas"]
    holders = {n for n, s in schemas.items() if "agreementMetric" in s.get("properties", {})}
    reads: set[str] = set()
    for item in exported["paths"].values():
        for operation in item.values():
            sent = [operation.get("requestBody", {}), operation.get("parameters", [])]
            assert "agreementMetric" not in json.dumps(sent)
            assert not holders & _reached(schemas, sent), operation["operationId"]
            if holders & _reached(schemas, operation["responses"]):
                reads.add(operation["operationId"])

    assert holders == {"TaskCreationOutputType"}
    assert reads == {"getTaskCreationOptions", "getTaskSettingsOptions"}


def test_the_resets_of_an_impact_check_are_told_apart_by_setting(exported: dict[str, Any]) -> None:
    """api-contract §createTaskBasicInfoImpact: ``oneOf`` with a discriminator."""
    schemas = exported["components"]["schemas"]
    items = schemas["TaskBasicInfoImpactData"]["properties"]["resets"]["items"]
    sample, threshold = "TaskSettingResetData", "TaskAgreementThresholdResetData"

    assert [option["$ref"] for option in items["oneOf"]] == [
        COMPONENT_REF + sample,
        COMPONENT_REF + threshold,
    ]
    assert items["discriminator"] == {
        "propertyName": "setting",
        "mapping": {
            "samplingValue": COMPONENT_REF + sample,
            "agreementThreshold": COMPONENT_REF + threshold,
        },
    }
    assert set(schemas[sample]["required"]) == {"setting", "current", "after"}
    assert set(schemas[threshold]["required"]) == {"setting", "outputType", "current", "after"}
