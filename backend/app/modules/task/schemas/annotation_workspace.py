"""Schemas of the annotation workspace (spec 04-02; change annotation-workspace-open)."""

from typing import Literal

__all__ = ["ItemFieldFormat", "ItemFieldRole"]

ItemFieldRole = Literal["input", "evidence"]
"""What a column shown in a question is used for."""

ItemFieldFormat = Literal["text", "json"]
"""How the text of a field is written: as it is, or as JSON to read."""
