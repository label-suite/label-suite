"""Nothing that shows, prefills, takes or compares answers names an output type (Hard Rule 5).

Changes annotation-answering D6 and annotation-submission D7. No text in these files may be the
key of an output type. One interaction is called like one, ``free_text``, so the table from
interactions to controls may spell out the interactions, and only as keys of an object: comparing
with one is a branch there too.
"""

import ast
import re
from pathlib import Path

import pytest

from app.modules.task.output_types import OUTPUT_TYPE_CATALOG

pytestmark = pytest.mark.lint

ROOT = Path(__file__).parents[3]
BACKEND = (
    "backend/app/modules/dataset/column_facts.py",
    "backend/app/modules/dataset/prefill_values.py",
    "backend/app/modules/dataset/repository/column_facts.py",
    "backend/app/modules/dataset/service/column_facts.py",
    "backend/app/modules/dataset/service/public_lengths.py",
    "backend/app/modules/task/answer_check.py",
    "backend/app/modules/task/answer_excerpt.py",
    "backend/app/modules/task/answer_formats.py",
    "backend/app/modules/task/answer_lock_rules.py",
    "backend/app/modules/task/answer_names.py",
    "backend/app/modules/task/answer_revision.py",
    "backend/app/modules/task/answer_lock_rules.py",
    "backend/app/modules/task/answer_settings.py",
    "backend/app/modules/task/answer_statistics.py",
    "backend/app/modules/task/answer_tones.py",
    "backend/app/modules/task/answer_values.py",
    "backend/app/modules/task/iaa_measures/__init__.py",
    "backend/app/modules/task/iaa_measures/entry_f1.py",
    "backend/app/modules/task/iaa_measures/icc.py",
    "backend/app/modules/task/iaa_measures/label_set.py",
    "backend/app/modules/task/iaa_measures/nominal.py",
    "backend/app/modules/task/iaa_measures/summary.py",
    "backend/app/modules/task/iaa_measures/unitizing.py",
    "backend/app/modules/task/item_fields.py",
    "backend/app/modules/task/item_turns.py",
    "backend/app/modules/task/prefill_sources.py",
    "backend/app/modules/task/repository/annotation_writes.py",
    "backend/app/modules/task/repository/iaa_answers.py",
    "backend/app/modules/task/router/annotation_writes.py",
    "backend/app/modules/task/schemas/annotation_answers.py",
    "backend/app/modules/task/schemas/annotation_prefills.py",
    "backend/app/modules/task/schemas/annotation_workspace.py",
    "backend/app/modules/task/service/annotation_workspace.py",
    "backend/app/modules/task/service/workspace_parts.py",
    "backend/app/modules/task/service/annotation_writes.py",
    "backend/app/modules/task/service/answer_lock.py",
    "backend/app/modules/task/service/iaa_answer_calculators.py",
    "backend/app/modules/task/service/iaa_answer_source.py",
    "backend/app/modules/task/service/iaa_registry.py",
    "backend/app/modules/task/service/iaa_text_lengths.py",
    "backend/app/modules/task/service/item_texts.py",
    "backend/app/modules/task/service/own_answer.py",
    "backend/app/modules/task/answer_diff.py",
    "backend/app/modules/task/decision_payload.py",
    "backend/app/modules/task/dispute_items.py",
    "backend/app/modules/task/final_answer.py",
    "backend/app/modules/task/review_branch.py",
    "backend/app/modules/task/review_entities.py",
    "backend/app/modules/task/review_outcome.py",
    "backend/app/modules/task/repository/review_revisions.py",
    "backend/app/modules/task/repository/rulings.py",
    "backend/app/modules/task/service/review_problems.py",
    "backend/app/modules/task/service/review_submission.py",
    "backend/app/modules/task/service/sent_review.py",
    "backend/app/modules/task/conflict_chain.py",
    "backend/app/modules/task/name_search.py",
    "backend/app/modules/task/repository/arbitration_rules.py",
    "backend/app/modules/task/repository/review_drafts.py",
    "backend/app/modules/task/repository/review_guidelines.py",
    "backend/app/modules/task/repository/review_viewers.py",
    "backend/app/modules/task/repository/reviewer_share.py",
    "backend/app/modules/task/router/arbitration.py",
    "backend/app/modules/task/router/review_workspace.py",
    "backend/app/modules/task/schemas/arbitration.py",
    "backend/app/modules/task/schemas/review_workspace.py",
    "backend/app/modules/task/service/arbitration.py",
    "backend/app/modules/task/service/review_drafts.py",
    "backend/app/modules/task/service/review_guideline.py",
    "backend/app/modules/task/service/review_unit_reader.py",
    "backend/app/modules/task/service/review_viewer.py",
    "backend/app/modules/task/service/review_workspace.py",
    "backend/app/modules/task/service/reviewed_answer.py",
    "backend/app/modules/task/service/ready_arbiters.py",
    "backend/app/modules/task/service/ruling_data.py",
    "backend/app/modules/task/service/ruling_request.py",
    "backend/app/modules/task/service/ruling_writer.py",
    "backend/app/modules/task/service/unit_rulings.py",
    "backend/app/modules/task/custom_answer.py",
    "backend/app/modules/task/ruled_state.py",
    "backend/app/modules/task/taken_answers.py",
    "backend/app/modules/task/repository/exceptions.py",
    "backend/app/modules/task/repository/leader_rulings.py",
    "backend/app/modules/task/repository/resolutions.py",
    "backend/app/modules/task/router/exceptions.py",
    "backend/app/modules/task/router/leader_rulings.py",
    "backend/app/modules/task/schemas/exceptions.py",
    "backend/app/modules/task/schemas/leader_rulings.py",
    "backend/app/modules/task/service/exception_items.py",
    "backend/app/modules/task/service/exception_plan.py",
    "backend/app/modules/task/service/exception_problems.py",
    "backend/app/modules/task/service/exception_resolution.py",
    "backend/app/modules/task/service/exception_unit.py",
    "backend/app/modules/task/service/exception_viewer.py",
    "backend/app/modules/task/service/final_exceptions.py",
    "backend/app/modules/task/service/leader_rulings.py",
    "backend/app/modules/task/value_text.py",
    "backend/app/modules/task/workspace_settings.py",
)
WORKSPACE = "frontend/src/features/annotation/annotation-workspace"
FRONTEND = (
    WORKSPACE,
    "frontend/src/components/answer-controls",
    "frontend/src/components/sample-content",
)
TABLE = f"{WORKSPACE}/answering/output-controls.tsx"
"""The one file that picks a control by its interaction."""

KEYS = frozenset(OUTPUT_TYPE_CATALOG.keys())

_COMMENT = re.compile(r"/\*.*?\*/|//[^\n]*", re.DOTALL)
_TEXT = re.compile(r"""(["'`])((?:\\.|(?!\1).)*)\1""", re.DOTALL)
_BARE_KEY = re.compile(r"(?<![\w$.?\"'`])([a-z_]+)\s*:(?!:)")


def in_python(source: str) -> set[str]:
    """Return the keys a Python source spells out; a docstring does not count."""
    tree = ast.parse(source)
    prose = {
        id(node.value)
        for node in ast.walk(tree)
        if isinstance(node, ast.Expr) and isinstance(node.value, ast.Constant)
    }
    return {
        node.value
        for node in ast.walk(tree)
        if isinstance(node, ast.Constant) and id(node) not in prose and node.value in KEYS
    }


def in_typescript(source: str, *, table: bool) -> set[str]:
    """Return the keys a TypeScript source spells out; a comment does not count.

    Args:
        source: The source.
        table: Whether it is ``TABLE``, where a key of an object is allowed.
    """
    code = _COMMENT.sub("", source)
    found = set()
    for text in _TEXT.finditer(code):
        is_key = re.match(r"\s*:(?!:)", code[text.end() :]) is not None
        # ``a ? "x" : b`` and ``case "x":`` have a colon behind it as well.
        is_choice = re.search(r"(?:\?|\bcase)\s*$", code[: text.start()]) is not None
        if text[2] in KEYS and not (table and is_key and not is_choice):
            found.add(text[2])
    if not table:
        found |= set(_BARE_KEY.findall(_TEXT.sub("''", code))) & KEYS
    return found


def _is_program(path: Path) -> bool:
    return path.suffix in (".ts", ".tsx") and not any(
        mark in path.name for mark in (".test.", ".test-helper.")
    )


def _sources() -> list[Path]:
    """Return every program file; a folder that is not there yet has none."""
    return [
        path
        for folder in FRONTEND
        for path in sorted((ROOT / folder).rglob("*"))
        if _is_program(path)
    ]


@pytest.mark.parametrize("path", BACKEND)
def test_the_back_end_spells_out_no_output_type(path: str) -> None:
    assert in_python((ROOT / path).read_text(encoding="utf-8")) == set()


def test_the_front_end_spells_out_no_output_type() -> None:
    told = {}
    for path in _sources():
        name = path.relative_to(ROOT).as_posix()
        if found := in_typescript(path.read_text(encoding="utf-8"), table=name == TABLE):
            told[name] = sorted(found)

    assert told == {}


@pytest.mark.parametrize(
    "source",
    [
        'if key == "free_text": pass',
        'TABLE = {"single_label": 1}',
        "def f(kind='multi_label'): pass",
    ],
)
def test_a_name_in_the_back_end_is_found(source: str) -> None:
    assert in_python(source) != set()


def test_a_docstring_and_another_word_are_not_names() -> None:
    assert in_python('"""free_text"""\nx = "free_texts"\n') == set()


@pytest.mark.parametrize(
    "source",
    [
        'const kind = "free_text";',
        'if (output.key === "free_text") return null;',
        "const table = { free_text: FreeText };",
        "switch (key) { case 'single_label': break; }",
        "const all = [`multi_label`];",
    ],
)
def test_a_name_in_another_file_of_the_front_end_is_found(source: str) -> None:
    assert in_typescript(source, table=False) != set()


@pytest.mark.parametrize(
    "source",
    [
        'if (output.key === "free_text") return null;',
        'const isText = "free_text" === output.key;',
        'const kind = output.key === "free_text" ? 1 : 2;',
        'const kind = isText ? "free_text" : other;',
        "switch (key) { case 'free_text': break; }",
    ],
)
def test_comparing_with_a_name_is_found_in_the_table_too(source: str) -> None:
    assert in_typescript(source, table=True) != set()


def test_the_table_may_name_the_interactions_as_keys() -> None:
    source = """\
// "free_text" is an interaction here.
const CONTROLS = {
  single_choice: SingleChoice,
  free_text: FreeText,
  "slider_list": SliderList,
};
const quoted = { "free_text": FreeText };
"""

    assert in_typescript(source, table=True) == set()
