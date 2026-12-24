"""Data access of the task module (backend-agent-rules B1, B4, B5).

A package rather than one file so each file stays within the 400-line limit (B11);
import-linter still treats ``app.modules.task.repository`` as one layer. Callers import
from here, not from the submodules. Nothing here commits: the service that owns the
transaction does.
"""

from app.modules.task.repository.annotation_tasks import (
    AnnotationTaskPage,
    AnnotationTaskRepository,
    AnnotationTaskRow,
)
from app.modules.task.repository.annotation_work import (
    AnnotationRecordRow,
    AnnotationWorkRepository,
)
from app.modules.task.repository.annotation_workspace import AnnotationWorkspaceRepository
from app.modules.task.repository.annotation_writes import (
    AnnotationWriteRepository,
    LockedSlot,
    RecordValues,
)
from app.modules.task.repository.annotator_share import (
    AnnotatorShareRepository,
    RunPosition,
    ShareItemRow,
)
from app.modules.task.repository.creation import TaskCreationRepository
from app.modules.task.repository.export_cleanup import StoppedFile, TaskExportCleanupRepository
from app.modules.task.repository.export_conditions import (
    export_is_listed,
    export_is_revoked,
    export_is_visible,
)
from app.modules.task.repository.exports import (
    AsyncTaskExportRepository,
    ExportFileValues,
    ExportRow,
    ExportValues,
    TaskExportRepository,
)
from app.modules.task.repository.guideline_confirmations import GuidelineConfirmationRepository
from app.modules.task.repository.iaa_jobs import (
    AsyncIaaJobRepository,
    IaaJobContext,
    IaaJobRepository,
    IaaJobValues,
    IaaResultValues,
    IaaRunRow,
)
from app.modules.task.repository.invitations import TaskInvitationRepository
from app.modules.task.repository.listing import (
    LIKE_ESCAPE,
    ArchiveTarget,
    TaskDetailRow,
    TaskFilters,
    TaskKeyword,
    TaskPage,
    TaskRepository,
    TaskRow,
    TaskScope,
)
from app.modules.task.repository.member_writes import TaskMemberWriteRepository
from app.modules.task.repository.memberships import (
    MemberPage,
    MemberRow,
    TaskMembershipRepository,
    active_membership,
)
from app.modules.task.repository.publications import (
    CycleValues,
    PublicationRepository,
    PublishedRun,
    RoundValues,
    RunValues,
)
from app.modules.task.repository.rosters import (
    ReviewRosterRepository,
    RosterCounts,
    RosterEntry,
    RosterRow,
)
from app.modules.task.repository.rounds import (
    CurrentCycle,
    CycleRow,
    LatestRound,
    TrialRoundRepository,
    TrialRoundRow,
)
from app.modules.task.repository.run_progress import RunProgressRepository, SlotCounts
from app.modules.task.repository.sections import (
    ISOLATION_CHANGED,
    GuidelineRow,
    SamplingValues,
    TaskSectionRepository,
    leads_task,
)
from app.modules.task.repository.settings import (
    TaskCurrentValues,
    TaskSettingsRepository,
    TaskSettingsRow,
)

__all__ = [
    "AnnotationRecordRow",
    "AnnotationTaskPage",
    "AnnotationTaskRepository",
    "AnnotationTaskRow",
    "AnnotationWorkRepository",
    "AnnotationWriteRepository",
    "LockedSlot",
    "RecordValues",
    "AnnotationWorkspaceRepository",
    "AnnotatorShareRepository",
    "GuidelineConfirmationRepository",
    "RunPosition",
    "ShareItemRow",
    "AsyncIaaJobRepository",
    "AsyncTaskExportRepository",
    "ExportFileValues",
    "ExportRow",
    "ExportValues",
    "StoppedFile",
    "TaskExportCleanupRepository",
    "TaskExportRepository",
    "export_is_listed",
    "export_is_revoked",
    "export_is_visible",
    "CurrentCycle",
    "CycleRow",
    "CycleValues",
    "PublicationRepository",
    "PublishedRun",
    "RoundValues",
    "RunProgressRepository",
    "RunValues",
    "SlotCounts",
    "ISOLATION_CHANGED",
    "IaaJobContext",
    "IaaJobRepository",
    "IaaJobValues",
    "IaaResultValues",
    "IaaRunRow",
    "LIKE_ESCAPE",
    "LatestRound",
    "MemberPage",
    "MemberRow",
    "GuidelineRow",
    "ReviewRosterRepository",
    "RosterCounts",
    "RosterEntry",
    "RosterRow",
    "SamplingValues",
    "TaskSectionRepository",
    "ArchiveTarget",
    "TaskFilters",
    "TaskCreationRepository",
    "TaskCurrentValues",
    "TaskKeyword",
    "TaskDetailRow",
    "TaskInvitationRepository",
    "TaskMemberWriteRepository",
    "TaskMembershipRepository",
    "TaskPage",
    "TaskRepository",
    "TaskRow",
    "TaskScope",
    "TaskSettingsRepository",
    "TaskSettingsRow",
    "TrialRoundRepository",
    "TrialRoundRow",
    "active_membership",
    "leads_task",
]
