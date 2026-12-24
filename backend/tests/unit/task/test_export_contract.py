"""The published contract of the exports is one read (spec task-exports; api-contract.md)."""

from tests.support.leak_calls import operations
from tests.support.leak_scene import DOCUMENT


def test_an_export_can_only_be_downloaded() -> None:
    """Scenario: 撤銷沒有端點. Nothing begins, changes, revokes or cleans up an export."""
    found = [
        (each.method, each.id)
        for each in operations(DOCUMENT)
        if "export" in each.path.lower() or "export" in each.id.lower()
    ]

    assert found == [("GET", "getTaskExportFile")]


def test_the_download_is_declared_as_a_file_with_its_refusals() -> None:
    """The generated ``422`` is not among them: FastAPI adds it to every path with a parameter,
    and this route never answers it (api-contract.md §錯誤; ``test_task_export_download.py``)."""
    path = DOCUMENT["paths"]["/api/v1/tasks/{taskId}/task-export-files/{exportId}"]
    responses = path["get"]["responses"]

    assert responses["200"]["content"] == {
        "application/octet-stream": {"schema": {"type": "string", "format": "binary"}}
    }
    assert {"401", "403", "404", "409", "500"} <= set(responses)
