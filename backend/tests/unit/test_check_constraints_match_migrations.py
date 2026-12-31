"""Unit tests that the model CHECK texts match the deployed migrations word for word.

Alembic's ``compare_metadata`` does not compare CHECK conditions, and tests that
build their database with ``Base.metadata.create_all`` take the condition straight
from the model. The model constants behind these CHECKs are derived from ``app.core``
and from the task module's status tuples, so a change to them would silently change the
SQL; these
tests read the condition each migration actually wrote and compare it with the
model. The migrations are parsed with ``ast`` and never imported, so no literal is
repeated here and no Alembic context is needed.
"""

import ast
from pathlib import Path
from typing import get_args

import pytest
from sqlalchemy import CheckConstraint, Table

from app.core.audit import AuditEvent
from app.core.auth import SystemRole
from app.core.permissions import SYSTEM_ROLES
from app.modules.account.models import User
from app.modules.admin.models import AdminRolePermission
from app.modules.dataset.models import DatasetImportBatch, DatasetItem, DatasetVersion
from app.modules.dataset.models.private_items import DatasetItemPrivate
from app.modules.dataset.value_sets import (
    DATASET_VERSION_STATES,
    DECLARED_SPLITS,
    REVIEW_OUTCOMES,
    DatasetVersionState,
    DeclaredSplit,
    ReviewOutcome,
)
from app.modules.task.models import (
    MEMBERSHIP_STATUSES,
    AnnotationHistoryEvent,
    AnnotationRecord,
    AnnotationReviewRevision,
    AnnotationReviewUnit,
    MembershipStatus,
    Submission,
    Task,
    TaskAnnotationAssignment,
    TaskAnnotationExclusion,
    TaskCreationRequest,
    TaskExport,
    TaskExportRun,
    TaskGuidelineVersion,
    TaskItemSearchText,
    TaskMemberInvitation,
    TaskMemberInvitationTrace,
    TaskMembership,
    TaskRun,
    TaskRunCycle,
    TaskRunItem,
    TaskSampleSnapshot,
    TaskTrialIaaResult,
    TaskTrialRound,
)
from app.modules.task.models.exceptions import AnnotationExceptionResolution
from app.modules.task.models.review_drafts import AnnotationReviewDraft
from app.modules.task.models.rulings import AnnotationArbitrationVote, AnnotationFinalAnswer
from app.modules.task.statuses import TASK_STATUSES, TaskStatus

VERSIONS_DIR = Path(__file__).resolve().parents[2] / "alembic" / "versions"
ACCOUNT_MIGRATION = VERSIONS_DIR / "20261126_1844_7bf0f909ce8f_create_account_tables.py"
ADMIN_MIGRATION = VERSIONS_DIR / "20261127_1427_4180e5b4471c_create_admin_permission_tables.py"
AUDIT_MIGRATION = VERSIONS_DIR / "20261204_0821_bf7c320e6b58_create_audit_events.py"
TASK_MIGRATION = VERSIONS_DIR / "20261210_1543_c5917723a094_create_task_tables.py"
TASK_CREATION_MIGRATION = VERSIONS_DIR / "20261216_0243_be8c6af4c475_add_task_creation_tables.py"
TASK_MEMBER_MIGRATION = VERSIONS_DIR / "20261217_0900_5fc62f3609c4_add_task_member_tables.py"
ANNOTATION_WORK_MIGRATION = (
    VERSIONS_DIR / "20261218_0613_4ae0a68be1b3_add_annotation_work_tables.py"
)
TRIAL_IAA_MIGRATION = VERSIONS_DIR / "20261222_0927_45b142204bb3_add_trial_iaa_result_table.py"
EXCLUSION_MIGRATION = VERSIONS_DIR / "20261223_1010_a7d3e5f1b208_add_task_annotation_exclusion.py"
SEARCH_TEXT_MIGRATION = VERSIONS_DIR / "20261224_1210_d1a7c4e90b35_add_item_search_text.py"
HISTORY_MIGRATION = VERSIONS_DIR / "20261223_2230_b4e8d1c60a27_protect_annotation_history.py"
INVITATION_EXPIRY_MIGRATION = (
    VERSIONS_DIR / "20261224_1200_c3f1a9d07e52_add_task_invitation_expiry.py"
)
EXPORT_MIGRATION = VERSIONS_DIR / "20261224_1752_671e782c4693_add_task_export_tables.py"
DATASET_MIGRATION = VERSIONS_DIR / "20261222_2030_a7c3e5190b42_add_dataset_tables.py"
REMOVAL_MIGRATION = VERSIONS_DIR / ("20261224_1800_f4b7d2c81e63_allow_deleted_dataset_versions.py")
MINIMUM_MIGRATION = VERSIONS_DIR / "20261228_0900_b7e2c94d1a60_allow_one_annotator.py"
RULING_MIGRATION = VERSIONS_DIR / "20261230_0900_c4a7e19d5b83_add_rulings.py"
RULED_AS_MIGRATION = VERSIONS_DIR / "20261231_1800_e4c8b1f7a92d_record_as_what_somebody_ruled.py"
REWRITTEN = {
    "ck_annotation_arbitration_vote_ruled_as_allowed": (
        AnnotationArbitrationVote,
        RULED_AS_MIGRATION,
        "RULED_AS_ALLOWED",
    ),
    "ck_annotation_history_event_snapshot_for_answer_changes": (
        AnnotationHistoryEvent,
        RULING_MIGRATION,
        "NEW_SNAPSHOT",
    ),
    "ck_annotation_review_unit_ruled_together": (
        AnnotationReviewUnit,
        RULING_MIGRATION,
        "RULED_TOGETHER",
    ),
    "ck_annotation_review_unit_ruled_was_reviewed": (
        AnnotationReviewUnit,
        RULING_MIGRATION,
        "RULED_WAS_REVIEWED",
    ),
    "ck_dataset_version_state_allowed": (DatasetVersion, REMOVAL_MIGRATION, "NEW_STATES"),
    "ck_dataset_version_sealed_fields_together": (DatasetVersion, REMOVAL_MIGRATION, "NEW_FIELDS"),
    "ck_task_min_annotators_minimum": (Task, MINIMUM_MIGRATION, "NEW_MINIMUM"),
    "ck_task_sample_snapshot_min_annotators_minimum": (
        TaskSampleSnapshot,
        MINIMUM_MIGRATION,
        "NEW_MINIMUM",
    ),
}
"""The CHECKs a later revision writes again or adds: the model, that revision and its constant."""
REVIEW_MIGRATION = VERSIONS_DIR / "20261224_1500_e5a8c1d74f20_add_review_units.py"
REVIEW_TABLES = tuple(
    model.__table__
    for model in (AnnotationReviewUnit, AnnotationReviewDraft, AnnotationReviewRevision)
)
"""The three review tables; every CHECK they have is compared below."""
DATASET_TABLES = tuple(
    model.__table__
    for model in (DatasetVersion, DatasetImportBatch, DatasetItem, DatasetItemPrivate)
)
"""The dataset tables that have a CHECK; every one of them is compared below."""
EXCEPTION_MIGRATION = VERSIONS_DIR / "20261230_2000_a3f6d08b27c1_add_exception_resolutions.py"
EXCEPTION_TABLES = (AnnotationExceptionResolution.__table__,)
RULING_TABLES = (AnnotationArbitrationVote.__table__, AnnotationFinalAnswer.__table__)
EXPORT_TABLES = (TaskExport.__table__, TaskExportRun.__table__)
ANNOTATION_WORK_TABLES = tuple(
    model.__table__
    for model in (
        TaskRunCycle,
        TaskTrialRound,
        TaskSampleSnapshot,
        TaskRun,
        TaskRunItem,
        TaskAnnotationAssignment,
        Submission,
        AnnotationRecord,
        AnnotationHistoryEvent,
    )
)
"""The nine annotation work tables; every CHECK the models still have is compared below."""


def _is_check_constraint_call(node: ast.Call) -> bool:
    func = node.func
    return (
        isinstance(func, ast.Attribute)
        and func.attr == "CheckConstraint"
        and isinstance(func.value, ast.Name)
        and func.value.id == "sa"
    )


def _is_op_f_named(node: ast.expr, name: str) -> bool:
    return (
        isinstance(node, ast.Call)
        and isinstance(node.func, ast.Attribute)
        and node.func.attr == "f"
        and isinstance(node.func.value, ast.Name)
        and node.func.value.id == "op"
        and len(node.args) == 1
        and isinstance(node.args[0], ast.Constant)
        and node.args[0].value == name
    )


def _module_level_string(tree: ast.Module, name: str) -> str:
    for statement in tree.body:
        if isinstance(statement, ast.Assign) and any(
            isinstance(target, ast.Name) and target.id == name for target in statement.targets
        ):
            value = ast.literal_eval(statement.value)
            assert isinstance(value, str), f"{name} is not a string literal"
            return value
    pytest.fail(f"no module-level assignment of {name}")


def migration_check_text(path: Path, constraint_name: str) -> str:
    """Return the condition the migration passes to ``sa.CheckConstraint``.

    Args:
        path: The migration file to parse.
        constraint_name: The name given as ``op.f("<constraint_name>")``.

    Returns:
        The condition text: the string constant itself, or the value of the
        module-level assignment when the argument is a name.

    Raises:
        pytest.fail.Exception: When the call or the named assignment is missing,
            or the first argument is neither a string constant nor a name.
    """
    tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
    for node in ast.walk(tree):
        if not (isinstance(node, ast.Call) and _is_check_constraint_call(node)):
            continue
        if not any(
            keyword.arg == "name" and _is_op_f_named(keyword.value, constraint_name)
            for keyword in node.keywords
        ):
            continue
        assert node.args, f"{constraint_name} has no condition argument"
        condition = node.args[0]
        if isinstance(condition, ast.Constant) and isinstance(condition.value, str):
            return condition.value
        if isinstance(condition, ast.Name):
            return _module_level_string(tree, condition.id)
        pytest.fail(f"{constraint_name} condition is neither a string nor a name")
    pytest.fail(f"no sa.CheckConstraint named {constraint_name} in {path.name}")


def model_check_text(table: Table, constraint_name: str) -> str:
    """Return the condition text of the named CHECK on an ORM table or on one of its columns."""
    checks = [
        constraint
        for each in (table, *table.columns)
        for constraint in each.constraints
        if isinstance(constraint, CheckConstraint) and constraint.name == constraint_name
    ]
    assert len(checks) == 1, f"expected one CHECK named {constraint_name}"
    return str(checks[0].sqltext)


@pytest.mark.parametrize(
    ("table", "migration", "constraint_name"),
    [
        (User.__table__, ACCOUNT_MIGRATION, "ck_users_role_allowed"),
        (
            AdminRolePermission.__table__,
            ADMIN_MIGRATION,
            "ck_admin_role_permission_role_type_allowed",
        ),
        (AdminRolePermission.__table__, ADMIN_MIGRATION, "ck_admin_role_permission_fixed_cells"),
        (AuditEvent.__table__, AUDIT_MIGRATION, "ck_audit_events_actor_matches_role"),
        (Task.__table__, TASK_MIGRATION, "ck_task_status_allowed"),
        (TaskMembership.__table__, TASK_MIGRATION, "ck_task_membership_task_role_allowed"),
        (
            TaskMembership.__table__,
            TASK_MIGRATION,
            "ck_task_membership_membership_status_allowed",
        ),
        (Task.__table__, TASK_CREATION_MIGRATION, "ck_task_sampling_value_positive"),
        (
            TaskGuidelineVersion.__table__,
            TASK_CREATION_MIGRATION,
            "ck_task_guideline_version_version_no_positive",
        ),
        (
            TaskCreationRequest.__table__,
            TASK_CREATION_MIGRATION,
            "ck_task_creation_request_expires_after_created",
        ),
        (
            TaskMemberInvitation.__table__,
            TASK_MEMBER_MIGRATION,
            "ck_task_member_invitation_task_role_allowed",
        ),
        (
            TaskMemberInvitationTrace.__table__,
            INVITATION_EXPIRY_MIGRATION,
            "ck_task_member_invitation_trace_task_role_allowed",
        ),
        (
            TaskMemberInvitationTrace.__table__,
            INVITATION_EXPIRY_MIGRATION,
            "ck_task_member_invitation_trace_outcome_allowed",
        ),
        (
            TaskTrialIaaResult.__table__,
            TRIAL_IAA_MIGRATION,
            "ck_task_trial_iaa_result_result_schema_version_positive",
        ),
        (
            TaskAnnotationExclusion.__table__,
            EXCLUSION_MIGRATION,
            "ck_task_annotation_exclusion_reason_not_empty",
        ),
        (
            TaskItemSearchText.__table__,
            SEARCH_TEXT_MIGRATION,
            "ck_task_item_search_text_summary_count_pair",
        ),
        # Sorted by name: ``Table.constraints`` is a set, and pytest-xdist workers must
        # collect the same parameters in the same order.
        *sorted(
            (
                (table, migration, str(constraint.name))
                for tables, migration in (
                    (ANNOTATION_WORK_TABLES, ANNOTATION_WORK_MIGRATION),
                    (DATASET_TABLES, DATASET_MIGRATION),
                    (EXPORT_TABLES, EXPORT_MIGRATION),
                    (REVIEW_TABLES, REVIEW_MIGRATION),
                    (RULING_TABLES, RULING_MIGRATION),
                    (EXCEPTION_TABLES, EXCEPTION_MIGRATION),
                )
                for table in tables
                for constraint in table.constraints
                if isinstance(constraint, CheckConstraint) and constraint.name not in REWRITTEN
            ),
            key=lambda case: case[2],
        ),
    ],
)
def test_the_model_check_text_equals_the_migration_text(
    table: Table, migration: Path, constraint_name: str
) -> None:
    assert model_check_text(table, constraint_name) == migration_check_text(
        migration, constraint_name
    )


@pytest.mark.parametrize("name", REWRITTEN)
def test_a_check_that_was_written_again_equals_the_later_text(name: str) -> None:
    model, migration, constant = REWRITTEN[name]
    tree = ast.parse(migration.read_text(encoding="utf-8"))

    assert model_check_text(model.__table__, name) == _module_level_string(tree, constant)


def test_the_lead_time_pair_is_gone_from_the_model_and_dropped_by_a_later_revision() -> None:
    names = {constraint.name for constraint in AnnotationHistoryEvent.__table__.constraints}
    dropped = "ck_annotation_history_event_lead_time_pair"

    assert dropped not in names
    assert f'"{dropped}"' in HISTORY_MIGRATION.read_text(encoding="utf-8")


def test_the_system_role_tuple_and_type_hold_the_same_values() -> None:
    assert set(SYSTEM_ROLES) == set(get_args(SystemRole))


def test_the_task_status_tuple_and_type_hold_the_same_values() -> None:
    assert set(TASK_STATUSES) == set(get_args(TaskStatus))


def test_the_membership_status_tuple_and_type_hold_the_same_values() -> None:
    assert set(MEMBERSHIP_STATUSES) == set(get_args(MembershipStatus))


def test_the_dataset_tuples_and_types_hold_the_same_values() -> None:
    assert DATASET_VERSION_STATES == get_args(DatasetVersionState.__value__)
    assert DECLARED_SPLITS == get_args(DeclaredSplit.__value__)
    assert REVIEW_OUTCOMES == get_args(ReviewOutcome.__value__)


@pytest.mark.parametrize(
    ("tables", "expected"),
    [
        (ANNOTATION_WORK_TABLES, 27),
        (DATASET_TABLES, 12),
        (EXPORT_TABLES, 13),
        (REVIEW_TABLES, 9),
        (RULING_TABLES, 2),
        (EXCEPTION_TABLES, 3),
    ],
)
def test_every_check_of_the_table_groups_is_compared(
    tables: tuple[Table, ...], expected: int
) -> None:
    checks = [
        constraint
        for table in tables
        for constraint in table.constraints
        if isinstance(constraint, CheckConstraint)
    ]

    assert len(checks) == expected
