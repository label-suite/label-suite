"""Business logic of the task module (service layer).

A package rather than one file so each file stays within the 400-line limit (B11);
import-linter still treats ``app.modules.task.service`` as one layer. Callers import from
here, not from the submodules.
"""

from app.modules.task.service.annotation_guideline import (
    AnnotationGuidelineService,
    get_annotation_guideline_service,
)
from app.modules.task.service.annotation_items import (
    AnnotationItemService,
    ItemQuery,
    get_annotation_item_service,
)
from app.modules.task.service.annotation_tasks import (
    AnnotationTaskService,
    get_annotation_task_service,
)
from app.modules.task.service.annotation_workspace import (
    AnnotationWorkspaceService,
    get_annotation_workspace_service,
)
from app.modules.task.service.annotation_writes import (
    AnnotationWriteService,
    get_annotation_write_service,
)
from app.modules.task.service.annotator_work import (
    AnnotatorWork,
    AnnotatorWorkReader,
    ShareKey,
    WorkStats,
)
from app.modules.task.service.archiving import TaskArchiveService, get_task_archive_service
from app.modules.task.service.closing_actions import (
    ClosingActionRunner,
    get_closing_action_runner,
)
from app.modules.task.service.conditions import (
    TASK_DRAFT_ONLY,
    TASK_GUIDELINE_WRITABLE,
    TASK_LEADER_ONLY,
    TASK_PUBLISHED,
    TaskLeaderCondition,
    TaskPublishedCondition,
    TaskStatusCondition,
)
from app.modules.task.service.creation import TaskCreationService, get_task_creation_service
from app.modules.task.service.dataset_lineage import (
    TaskDatasetLineageService,
    get_task_dataset_lineage_service,
)
from app.modules.task.service.dataset_reading import (
    TaskDatasetReadingService,
    get_task_dataset_reading_service,
)
from app.modules.task.service.dataset_removal import (
    REMOVAL_ERRORS,
    REMOVAL_LOGGER_NAME,
    REMOVE_REPLACED_DATASET_TASK,
    DatasetRemovalSender,
    DatasetRemovalService,
    RemovalOutcome,
    RemovalResult,
    RemovalSweepOutcome,
    removal_reason,
)
from app.modules.task.service.dataset_update import (
    TaskDatasetUpdateService,
    get_task_dataset_update_service,
)
from app.modules.task.service.detail import TaskDetailService, get_task_detail_service
from app.modules.task.service.export_cleanup import (
    ExportCleanupOutcome,
    ExportCleanupPolicy,
    TaskExportCleanupService,
)
from app.modules.task.service.export_download import (
    MAX_CONCURRENT_VERIFICATIONS,
    ExportDownload,
    TaskExportDownloadService,
    get_export_file_store,
    get_task_export_download_service,
)
from app.modules.task.service.export_storing import TaskExportStoreError
from app.modules.task.service.export_worker import TaskExportWorkerService
from app.modules.task.service.exports import TaskExportService
from app.modules.task.service.guideline_files import GuidelineAttachmentFile, GuidelineFileOpener
from app.modules.task.service.guideline_update import (
    TaskGuidelineUpdateService,
    build_task_guideline_update_service,
    get_task_guideline_update_service,
)
from app.modules.task.service.history_reader import (
    MAX_ACTIVITY_UNITS,
    REVIEW_STANDINGS,
    HistoryReader,
    ReviewStandingSource,
)
from app.modules.task.service.history_writer import record_history
from app.modules.task.service.iaa_computation import IaaComputationService, IaaRunOutcome
from app.modules.task.service.iaa_overdue import IaaOverdueOutcome, IaaOverdueService
from app.modules.task.service.iaa_recompute import IaaRecomputeOutcome, IaaRecomputeService
from app.modules.task.service.iaa_registry import selector_for
from app.modules.task.service.iaa_schedule import IaaDispatchStatus, IaaScheduleService
from app.modules.task.service.invitation_acceptance import (
    AcceptOutcome,
    TaskInvitationAcceptanceService,
    get_task_invitation_acceptance_service,
)
from app.modules.task.service.lifecycle import (
    TaskLifecycleService,
    get_task_lifecycle_service,
)
from app.modules.task.service.listing import TaskListService, get_task_list_service
from app.modules.task.service.member_invitations import (
    TaskMemberInvitationService,
    build_task_member_invitation_service,
    get_task_member_invitation_service,
)
from app.modules.task.service.members import (
    TaskMemberService,
    build_task_member_service,
    get_task_member_service,
)
from app.modules.task.service.memberships import MAX_TASK_IDS, TaskRoleReader
from app.modules.task.service.overview import TaskOverviewService, get_task_overview_service
from app.modules.task.service.publication import (
    PublicationOutcome,
    TaskPublicationService,
    get_task_publication_service,
)
from app.modules.task.service.review_assignment import (
    ReviewAssignment,
    ReviewerWorkRelease,
    after_reviews_assigned,
)
from app.modules.task.service.review_drafts import ReviewDraftService, get_review_draft_service
from app.modules.task.service.review_facts import (
    ReviewLock,
    find_unit,
    lock_for_review,
    lock_unit,
    review_lock,
    reviewed_by,
)
from app.modules.task.service.review_guideline import (
    ReviewGuidelineService,
    get_review_guideline_service,
)
from app.modules.task.service.review_list import (
    MAX_CONCURRENT_ITEMS,
    ReviewListService,
    ReviewQuery,
    get_review_list_service,
)
from app.modules.task.service.review_summary import (
    ReviewSummaryService,
    get_review_summary_service,
)
from app.modules.task.service.review_workspace import (
    ReviewWorkspaceService,
    WantedUnit,
    get_review_workspace_service,
)
from app.modules.task.service.role_summary import (
    TaskRoleSummaryService,
    get_task_role_summary_service,
)
from app.modules.task.service.round_completion import RunStateError
from app.modules.task.service.run_progress_reader import (
    REVIEW_PROGRESS,
    ReviewProgressReader,
    RunProgressReader,
)
from app.modules.task.service.search import KeywordMatch, build_keyword_match
from app.modules.task.service.search_texts import PublishedSearchTexts, UnusedSearchTexts
from app.modules.task.service.section_update import (
    TaskSectionUpdateService,
    build_task_section_update_service,
    get_task_section_update_service,
)
from app.modules.task.service.settings import TaskSettingsService, get_task_settings_service
from app.modules.task.service.settings_update import (
    TaskSettingsUpdateService,
    build_task_settings_update_service,
    get_task_settings_update_service,
)
from app.modules.task.service.task_create import (
    TaskCreateOutcome,
    TaskCreateService,
    get_task_create_service,
)

__all__ = [
    "MAX_CONCURRENT_ITEMS",
    "MAX_CONCURRENT_VERIFICATIONS",
    "ExportCleanupOutcome",
    "ExportCleanupPolicy",
    "ExportDownload",
    "TaskExportCleanupService",
    "TaskExportDownloadService",
    "TaskExportService",
    "get_export_file_store",
    "get_task_export_download_service",
    "TaskExportStoreError",
    "TaskExportWorkerService",
    "AnnotationWriteService",
    "ReviewAssignment",
    "ReviewDraftService",
    "ReviewGuidelineService",
    "ReviewSummaryService",
    "ReviewWorkspaceService",
    "WantedUnit",
    "get_review_draft_service",
    "get_review_guideline_service",
    "get_review_list_service",
    "get_review_summary_service",
    "get_review_workspace_service",
    "ReviewLock",
    "ReviewerWorkRelease",
    "after_reviews_assigned",
    "find_unit",
    "lock_for_review",
    "lock_unit",
    "review_lock",
    "reviewed_by",
    "TaskDatasetLineageService",
    "get_task_dataset_lineage_service",
    "TaskDatasetReadingService",
    "get_task_dataset_reading_service",
    "TaskDatasetUpdateService",
    "get_task_dataset_update_service",
    "MAX_TASK_IDS",
    "REVIEW_PROGRESS",
    "TASK_DRAFT_ONLY",
    "TASK_GUIDELINE_WRITABLE",
    "TASK_LEADER_ONLY",
    "TASK_PUBLISHED",
    "AcceptOutcome",
    "AnnotationItemService",
    "AnnotationTaskService",
    "AnnotationGuidelineService",
    "AnnotationWorkspaceService",
    "AnnotatorWork",
    "AnnotatorWorkReader",
    "ShareKey",
    "WorkStats",
    "ClosingActionRunner",
    "GuidelineAttachmentFile",
    "GuidelineFileOpener",
    "IaaComputationService",
    "IaaDispatchStatus",
    "REMOVAL_ERRORS",
    "REMOVAL_LOGGER_NAME",
    "REMOVE_REPLACED_DATASET_TASK",
    "DatasetRemovalSender",
    "DatasetRemovalService",
    "RemovalOutcome",
    "RemovalResult",
    "RemovalSweepOutcome",
    "removal_reason",
    "IaaOverdueOutcome",
    "IaaOverdueService",
    "IaaRecomputeOutcome",
    "IaaRecomputeService",
    "IaaRunOutcome",
    "IaaScheduleService",
    "KeywordMatch",
    "ItemQuery",
    "PublicationOutcome",
    "PublishedSearchTexts",
    "ReviewListService",
    "ReviewQuery",
    "ReviewProgressReader",
    "RunProgressReader",
    "RunStateError",
    "TaskArchiveService",
    "TaskCreateOutcome",
    "TaskCreateService",
    "TaskCreationService",
    "TaskDetailService",
    "TaskGuidelineUpdateService",
    "TaskInvitationAcceptanceService",
    "TaskLeaderCondition",
    "TaskLifecycleService",
    "TaskListService",
    "TaskMemberInvitationService",
    "TaskMemberService",
    "TaskOverviewService",
    "TaskPublicationService",
    "TaskPublishedCondition",
    "TaskRoleReader",
    "TaskRoleSummaryService",
    "TaskSectionUpdateService",
    "TaskSettingsService",
    "TaskSettingsUpdateService",
    "TaskStatusCondition",
    "build_keyword_match",
    "build_task_guideline_update_service",
    "build_task_member_invitation_service",
    "build_task_member_service",
    "build_task_section_update_service",
    "build_task_settings_update_service",
    "get_annotation_guideline_service",
    "get_annotation_item_service",
    "get_annotation_task_service",
    "get_annotation_workspace_service",
    "get_annotation_write_service",
    "get_closing_action_runner",
    "get_task_archive_service",
    "get_task_create_service",
    "get_task_creation_service",
    "get_task_detail_service",
    "get_task_guideline_update_service",
    "get_task_invitation_acceptance_service",
    "get_task_overview_service",
    "get_task_publication_service",
    "get_task_role_summary_service",
    "get_task_section_update_service",
    "get_task_lifecycle_service",
    "get_task_list_service",
    "get_task_member_invitation_service",
    "get_task_member_service",
    "get_task_settings_service",
    "get_task_settings_update_service",
    "record_history",
    "selector_for",
    "MAX_ACTIVITY_UNITS",
    "REVIEW_STANDINGS",
    "HistoryReader",
    "ReviewStandingSource",
    "UnusedSearchTexts",
]
