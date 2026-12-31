"""ORM models of the ``task`` module's tables (data-table-dictionary §五, §六, §七).

Twenty-seven tables land here, one file each. The ``task`` group: ``task`` (its first three
batches of columns), ``task_config_version``, ``task_guideline_version``,
``task_membership``, ``task_reviewer_roster_member``, ``task_member_invitation``,
``task_member_invitation_trace``, ``task_creation_request`` and
``task_guideline_confirmation``. The annotation work:
``task_run_cycle``, ``task_trial_round``, ``task_sample_snapshot``, ``task_run``,
``task_run_item``, ``task_annotation_assignment``, ``submission``, ``annotation_record`` and
``annotation_history_event``. The IAA of a dry-run round: ``task_trial_iaa_result``. The
irrevocable exclusion of a slot: ``task_annotation_exclusion``. The reviews:
``annotation_review_unit``, ``annotation_review_draft`` (imported by its own repository only, so
not exported here) and ``annotation_review_submission_revision``. The rulings, not exported
either: ``annotation_arbitration_vote``, ``annotation_final_answer`` and what the project leader
resolved, ``annotation_exception_resolution``. What an item of a list is found by:
``task_item_search_text``.

Columns, nullability and constraints follow the dictionary. The ``task`` group and the
IAA result take their constraint names from ``NAMING_CONVENTION``; the annotation work names
every unique key, index and foreign key explicitly, because the convention uses only the
first column and several of them would collide (submission-tables system-design §約束命名).
Either way SQLite and PostgreSQL carry the same names.
"""

from app.modules.task.models.annotation_records import AnnotationRecord
from app.modules.task.models.assignments import TaskAnnotationAssignment
from app.modules.task.models.config_versions import TaskConfigVersion
from app.modules.task.models.creation_requests import TaskCreationRequest
from app.modules.task.models.exclusions import TaskAnnotationExclusion
from app.modules.task.models.exports import TaskExport, TaskExportRun
from app.modules.task.models.guideline_confirmations import TaskGuidelineConfirmation
from app.modules.task.models.guideline_versions import TaskGuidelineVersion
from app.modules.task.models.history_events import AnnotationHistoryEvent
from app.modules.task.models.invitations import (
    ASSIGNABLE_TASK_ROLES,
    InvitationOutcome,
    TaskMemberInvitation,
    TaskMemberInvitationTrace,
)
from app.modules.task.models.item_search_texts import TaskItemSearchText
from app.modules.task.models.memberships import (
    MEMBERSHIP_STATUSES,
    MembershipStatus,
    TaskMembership,
)
from app.modules.task.models.review_revisions import AnnotationReviewRevision
from app.modules.task.models.review_units import AnnotationReviewUnit
from app.modules.task.models.rosters import TaskReviewerRosterMember
from app.modules.task.models.run_cycles import TaskRunCycle
from app.modules.task.models.run_items import TaskRunItem
from app.modules.task.models.runs import TaskRun
from app.modules.task.models.sample_snapshots import TaskSampleSnapshot
from app.modules.task.models.submissions import Submission
from app.modules.task.models.tasks import Task
from app.modules.task.models.trial_iaa_results import TaskTrialIaaResult
from app.modules.task.models.trial_rounds import TaskTrialRound

__all__ = [
    "ASSIGNABLE_TASK_ROLES",
    "MEMBERSHIP_STATUSES",
    "AnnotationHistoryEvent",
    "AnnotationRecord",
    "AnnotationReviewRevision",
    "AnnotationReviewUnit",
    "InvitationOutcome",
    "MembershipStatus",
    "Submission",
    "Task",
    "TaskAnnotationAssignment",
    "TaskAnnotationExclusion",
    "TaskConfigVersion",
    "TaskCreationRequest",
    "TaskExport",
    "TaskExportRun",
    "TaskGuidelineConfirmation",
    "TaskGuidelineVersion",
    "TaskItemSearchText",
    "TaskMemberInvitation",
    "TaskMemberInvitationTrace",
    "TaskMembership",
    "TaskReviewerRosterMember",
    "TaskRun",
    "TaskRunCycle",
    "TaskRunItem",
    "TaskSampleSnapshot",
    "TaskTrialIaaResult",
    "TaskTrialRound",
]
