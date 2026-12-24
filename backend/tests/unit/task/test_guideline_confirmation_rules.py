"""When an annotator has to read the instructions first (spec annotation-guideline-gate "需要先讀時
才出現一次").

That the caller is an annotator with items of the run is settled before: without them there is no
guideline to ask about.
"""

import uuid
from dataclasses import replace

import pytest

from app.modules.task.guideline_confirmation_rules import (
    AnnotatorGuideline,
    confirmation_required,
)

FILE = {"object_key": "x", "filename": "guide.pdf", "media_type": "application/pdf"}
UNREAD = AnnotatorGuideline(
    version_id=uuid.uuid4(), forced=True, text="Read it.", assets=(FILE,), confirmed=False
)


def test_it_is_required_when_everything_holds() -> None:
    assert confirmation_required(UNREAD)


@pytest.mark.parametrize(
    "given",
    [
        pytest.param(replace(UNREAD, forced=False), id="the task does not ask for it"),
        pytest.param(replace(UNREAD, confirmed=True), id="confirmed already"),
        pytest.param(replace(UNREAD, text="", assets=()), id="nothing to read"),
        pytest.param(None, id="no items of the run"),
    ],
)
def test_it_is_not_required_when_one_of_them_does_not(given: AnnotatorGuideline | None) -> None:
    assert not confirmation_required(given)


@pytest.mark.parametrize("text", ["", " ", "\n\t \u3000"])
def test_blank_instructions_are_none(text: str) -> None:
    assert not confirmation_required(replace(UNREAD, text=text, assets=()))
    assert confirmation_required(replace(UNREAD, text=text))


def test_a_guideline_does_not_print_its_content() -> None:
    """A traceback prints objects, and a log keeps it."""
    marked = replace(UNREAD, text="CANARY-text", assets=({"filename": "CANARY-file"},))

    assert "CANARY" not in repr(marked)
