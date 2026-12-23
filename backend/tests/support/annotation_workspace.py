"""Shared helpers for the annotation workspace's tests (spec 04-02, #1279)."""

import uuid

from tests.support.annotation_list import acting_path

__all__ = ["FRAME", "ITEM", "PARTS", "QUEUE", "part_path"]

FRAME = "annotation-workspace"
"""The last part of ``getAnnotationWorkspace``'s path."""

QUEUE = "annotation-workspace-items"
"""The last part of ``listAnnotationWorkspaceItems``' path."""

ITEM = f"{QUEUE}/00000000-0000-4000-8000-000000001279"
"""The last parts of ``getAnnotationWorkspaceItem``'s path, for an item that does not exist."""

PARTS = (FRAME, QUEUE, ITEM)


def part_path(task_id: uuid.UUID | str, part: str, role: str = "annotator") -> str:
    """Return the path of ``part`` of a task for somebody acting as ``role``."""
    return acting_path(task_id, role, part)
