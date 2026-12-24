"""The fixed values of an export (data-table-dictionary §八; export-files design D14).

The CHECKs of ``task_export`` are built from these lists, and their texts must stay equal to the
migration's literals (``tests/unit/test_check_constraints_match_migrations.py``), so another value
needs a new migration. Nothing here says what a format holds: the files are never read (Hard
Rule 5).
"""

from typing import Literal

__all__ = [
    "EXPORT_FORMATS",
    "EXPORT_SCOPES",
    "EXPORT_STATUSES",
    "EXPORT_TYPES",
    "ExportFormat",
    "ExportScope",
    "ExportStatus",
    "ExportType",
]

ExportStatus = Literal["processing", "ready", "failed"]
"""The stored status. Expired, revoked and "the source is gone" are none: they are worked out."""

EXPORT_STATUSES: tuple[ExportStatus, ...] = ("processing", "ready", "failed")
"""Allowed values of ``task_export.status``; a new export is ``processing``."""

ExportFormat = Literal["json", "json-min"]
"""How the file is laid out."""

EXPORT_FORMATS: tuple[ExportFormat, ...] = ("json", "json-min")
"""Allowed values of ``task_export.export_format``."""

ExportType = Literal["all", "filtered"]
"""Whether the filters of the screen were applied."""

EXPORT_TYPES: tuple[ExportType, ...] = ("all", "filtered")
"""Allowed values of ``task_export.export_type``."""

ExportScope = Literal["task", "annotators"]
"""Whether the whole task was exported or some of its annotators."""

EXPORT_SCOPES: tuple[ExportScope, ...] = ("task", "annotators")
"""Allowed values of ``task_export.scope_type``."""
