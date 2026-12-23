"""Which statements the leak scan lets through, and that it lets nothing else through.

``tests/support/leak_scan.py`` holds the rules and ``tests/integration/test_dataset_leak_scan.py``
applies them to every request. Each exception here has its counter-example (#1200 system-design
§接上洩漏掃描).
"""

import pytest

from tests.support.leak_scan import forbidden_statement

BATCH = "dataset_import_batch"
MANIFEST = f"{BATCH}.classification_manifest"
READS_PUBLIC = ("getTaskDataset", "getTaskLabelPreview")
"""The operations that have to know which columns are public."""


def _select(expression: str, table: str = BATCH) -> str:
    return " ".join(("SELECT", expression, "FROM", table))


def _member(key: str, cast_to_json: bool) -> str:
    """Return the query that cuts one list out of the classification, as it is sent."""
    guarded = rf"replace(replace(CAST({MANIFEST} AS TEXT), '\\', '\u005c'), '\u', '\\u')"
    value = f"CAST({guarded} AS JSON)" if cast_to_json else guarded
    return _select(f"CAST({value} -> '{key}' AS TEXT)")


def test_a_query_of_the_protected_half_is_found() -> None:
    allowed = (f"{BATCH}.missing_answer_count > ?", f"{BATCH}.source_digest")
    refused = (
        f"sum({BATCH}.missing_answer_count)",
        f"{BATCH}.missing_answer_rows",
        f"{BATCH}.source_ref",
        f"{BATCH}.source_name",
        f"{BATCH}.source_byte_size",
        f"{BATCH}.review_basis",
        f"{BATCH}.content_digests",
        MANIFEST,
        "dataset_version.digest_salt",
        "dataset_item_private.hidden_answer",
    )

    assert not any(forbidden_statement(_select(each)) for each in allowed)
    assert all(forbidden_statement(_select(each)) for each in refused)
    assert forbidden_statement(_select("1", "dataset_item_private"))


@pytest.mark.parametrize("cast_to_json", [True, False], ids=["postgresql", "sqlite"])
def test_only_the_public_list_may_be_cut_out_and_only_where_it_is_needed(
    cast_to_json: bool,
) -> None:
    public = _member("public", cast_to_json)

    assert forbidden_statement(public, "getTaskOverview")
    for operation in READS_PUBLIC:
        assert not forbidden_statement(public, operation)
        assert forbidden_statement(_select(MANIFEST), operation)
        assert forbidden_statement(public.replace(" FROM", f", {MANIFEST} FROM"), operation)
        for key in ("answer", "split", "other", "moved_to_other", "public_"):
            assert forbidden_statement(_member(key, cast_to_json), operation)


@pytest.mark.parametrize("column", ["source_name", "source_byte_size"])
def test_only_the_dataset_read_may_select_the_name_and_size_of_a_file(column: str) -> None:
    statement = _select(f"{BATCH}.{column}")

    assert not forbidden_statement(statement, "getTaskDataset")
    for other in ("getTaskDatasetLineage", "getTaskLabelPreview", "getTaskSettingsDetail"):
        assert forbidden_statement(statement, other)


def test_the_dataset_read_may_select_nothing_else_of_a_file() -> None:
    for column in ("source_ref", "source_digest_salt", "review_basis", "missing_answer_rows"):
        assert forbidden_statement(_select(f"{BATCH}.{column}"), "getTaskDataset")
    joined = f"{BATCH}.source_name, dataset_item_private.hidden_answer"
    assert forbidden_statement(_select(joined), "getTaskDataset")
