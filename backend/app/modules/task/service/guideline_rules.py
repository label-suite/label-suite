"""The rules of a guideline save, as pure functions (spec 03-03 §標記說明; design D4).

``check_guideline`` returns every problem of a save group by group, reading no bytes and
no database; ``guideline_contents`` and ``new_guideline_contents`` give the two texts and
two attachment lists of a stored version and of a save, in the columns' shape, so a save
that changes nothing is told apart from one that adds a version. A problem's path names
only declared fields, groups and indexes, never a file name.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import PurePath
from typing import Any

from app.core.upload_storage import StoredUpload
from app.modules.task.creation_options import (
    GUIDELINE_ATTACHMENT_MAX_BYTES,
    GUIDELINE_ATTACHMENTS_MAX_COUNT,
    GUIDELINE_TEXT_MAX_LENGTH,
)
from app.modules.task.guideline_attachments import GUIDELINE_ATTACHMENT_EXTENSIONS
from app.modules.task.repository import GuidelineRow
from app.modules.task.schemas import (
    AttachmentGroup,
    GuidelineGroup,
    TaskCreateAttachment,
    TaskGuidelineFields,
)
from app.modules.task.service.task_create_payload import guideline_assets_of
from app.modules.task.task_create_rules import CreateProblem

__all__ = [
    "GUIDELINE_PARTS",
    "check_guideline",
    "group_assets",
    "guideline_contents",
    "new_guideline_contents",
]


@dataclass(frozen=True)
class _Group:
    """One guideline group as the request and the stored version name it."""

    key: GuidelineGroup
    part: AttachmentGroup
    text: str
    kept: str


_GROUPS = (
    _Group(
        "annotator", "annotatorAttachments", "annotatorGuidelineText", "keptAnnotatorAttachments"
    ),
    _Group("reviewer", "reviewerAttachments", "reviewerGuidelineText", "keptReviewerAttachments"),
)


GUIDELINE_PARTS: tuple[AttachmentGroup, ...] = tuple(group.part for group in _GROUPS)
"""The two attachment parts, annotator group first."""


def _texts(fields: TaskGuidelineFields) -> dict[GuidelineGroup, str]:
    return {
        "annotator": fields.annotator_guideline_text,
        "reviewer": fields.reviewer_guideline_text,
    }


def _kept(fields: TaskGuidelineFields) -> dict[GuidelineGroup, list[int]]:
    return {
        "annotator": fields.kept_annotator_attachments,
        "reviewer": fields.kept_reviewer_attachments,
    }


def group_assets(version: GuidelineRow, group: GuidelineGroup) -> Sequence[dict[str, Any]]:
    """Return the stored attachments of ``group`` in ``version``, in upload order."""
    return version.annotator_assets if group == "annotator" else version.reviewer_assets


def _kept_problems(group: _Group, kept: list[int], stored: int) -> list[CreateProblem]:
    problems: list[CreateProblem] = []
    seen: set[int] = set()
    for position, index in enumerate(kept):
        if not 0 <= index < stored:
            problems.append(CreateProblem((group.kept, position), "unknown_attachment"))
        elif index in seen:
            problems.append(CreateProblem((group.kept, position), "duplicate"))
        seen.add(index)
    return problems


def _file_problems(group: _Group, files: Sequence[TaskCreateAttachment]) -> list[CreateProblem]:
    problems: list[CreateProblem] = []
    for file in files:
        extension = PurePath(file.filename).suffix.lower()
        if extension not in GUIDELINE_ATTACHMENT_EXTENSIONS or file.byte_size == 0:
            problems.append(CreateProblem((group.part, file.index), "unsupported_format"))
        elif file.byte_size > GUIDELINE_ATTACHMENT_MAX_BYTES:
            problems.append(CreateProblem((group.part, file.index), "too_large"))
    return problems


def check_guideline(
    fields: TaskGuidelineFields,
    version: GuidelineRow,
    attachments: Sequence[TaskCreateAttachment],
) -> list[CreateProblem]:
    """Return every rule problem of a guideline save, group by group; no bytes are read.

    Each group's text is at most ``GUIDELINE_TEXT_MAX_LENGTH`` characters; its kept
    indexes name distinct attachments of the current version; the kept and new
    attachments together are at most ``GUIDELINE_ATTACHMENTS_MAX_COUNT`` (beyond that
    the indexes are not checked one by one); each new file has an allowed extension, is
    not empty and is within ``GUIDELINE_ATTACHMENT_MAX_BYTES``.
    """
    problems: list[CreateProblem] = []
    texts, kept = _texts(fields), _kept(fields)
    for group in _GROUPS:
        if len(texts[group.key]) > GUIDELINE_TEXT_MAX_LENGTH:
            problems.append(CreateProblem((group.text,), "too_long"))
        files = [file for file in attachments if file.group == group.part]
        if len(kept[group.key]) + len(files) > GUIDELINE_ATTACHMENTS_MAX_COUNT:
            problems.append(CreateProblem((group.part,), "too_many_attachments"))
        if len(kept[group.key]) <= GUIDELINE_ATTACHMENTS_MAX_COUNT:
            stored = len(group_assets(version, group.key))
            problems.extend(_kept_problems(group, kept[group.key], stored))
        problems.extend(_file_problems(group, files))
    return problems


def guideline_contents(version: GuidelineRow) -> dict[str, Any]:
    """Return the two texts and two attachment lists of a stored version, by column."""
    return {
        "annotator_guideline_text": version.annotator_text,
        "annotator_guideline_assets": list(version.annotator_assets),
        "reviewer_guideline_text": version.reviewer_text,
        "reviewer_guideline_assets": list(version.reviewer_assets),
    }


def new_guideline_contents(
    fields: TaskGuidelineFields, version: GuidelineRow, staged: dict[str, list[StoredUpload]]
) -> dict[str, Any]:
    """Return what a save stores: the sent texts, the kept attachments then the new ones.

    Args:
        fields: The validated ``payload``; its kept indexes already passed the checks.
        version: The current version the kept indexes refer to.
        staged: The staged new attachments by part, in the order sent.
    """
    texts, kept = _texts(fields), _kept(fields)
    contents: dict[str, Any] = {}
    for group in _GROUPS:
        stored = group_assets(version, group.key)
        assets = [dict(stored[index]) for index in kept[group.key]]
        assets.extend(guideline_assets_of(staged[group.part]))
        contents[f"{group.key}_guideline_text"] = texts[group.key]
        contents[f"{group.key}_guideline_assets"] = assets
    return contents
