"""Errors of the task module that map to an error envelope (error-codes.mdx §task).

No message names the task, its identifier, the caller's role, a submitted value or a file
name. The task list and the New Task page show their own text for each code and never the
``message`` (clarification D29; api-contract §createTask 錯誤).
"""

from app.core.errors import AppError

__all__ = [
    "AnnotationAlreadySubmittedError",
    "AnnotationFinalizedError",
    "AnnotationInReviewError",
    "AnnotationInvalidError",
    "AnnotationRequestTooLargeError",
    "AnnotationRoundClosedError",
    "AnnotationSubmissionFinalError",
    "AnnotationVersionConflictError",
    "ArbitrationAlreadyRuledError",
    "ArbitrationConflictError",
    "ArbitrationInvalidError",
    "ArbitrationNotAllowedError",
    "ArbitrationReviewChangedError",
    "LeaderRulingNotOpenError",
    "ReviewAnswerChangedError",
    "ReviewDraftConflictError",
    "ReviewInvalidError",
    "ReviewOwnItemPendingError",
    "ReviewSubmissionConflictError",
    "ReviewUnitNotReviewableError",
    "TaskClosureInvalidError",
    "TaskCreateAccountMismatchError",
    "TaskCreateConflictError",
    "TaskCreateInvalidError",
    "TaskCreateRequestTooLargeError",
    "TaskDeleteForbiddenError",
    "TaskExportConflictError",
    "TaskExportDamagedError",
    "TaskExportExpiredError",
    "TaskExportFailedError",
    "TaskExportNotReadyError",
    "TaskExportRevokedError",
    "TaskExportSourceDeletedError",
    "TaskExportTooLargeError",
    "TaskGuidelineLockedError",
    "TaskIsolationOffUnconfirmedError",
    "TaskLastLeaderError",
    "TaskLifecycleStateChangedError",
    "TaskMemberAccountUnavailableError",
    "TaskMemberDuplicateError",
    "TaskMemberInvalidError",
    "TaskMemberInvitationNotSentError",
    "TaskMemberInvitationUnavailableError",
    "TaskNotDraftError",
    "TaskPublicationConflictError",
    "TaskPublicationInvalidError",
    "TaskPublicationStateChangedError",
    "TaskSettingsConflictError",
    "TaskSettingsInvalidError",
    "TaskSettingsRequestTooLargeError",
    "TaskSettingsResetUnconfirmedError",
    "ExceptionAlreadyResolvedError",
    "ExceptionConflictError",
    "ExceptionEntitiesChangedError",
    "ExceptionInvalidError",
]


class TaskDeleteForbiddenError(AppError):
    """``403``: the caller holds a role in the task but is not its project leader."""

    status_code = 403
    code = "TASK_DELETE_FORBIDDEN"
    message_key = "task.delete_forbidden"


class TaskNotDraftError(AppError):
    """``409``: the caller may change the task, but it is no longer a draft.

    Deleting a task and every write of the task settings answer with it.
    """

    status_code = 409
    code = "TASK_NOT_DRAFT"
    message_key = "task.not_draft"


class TaskCreateInvalidError(AppError):
    """``400``: a new create request breaks a rule; ``errors`` names each path and code."""

    status_code = 400
    code = "TASK_CREATE_INVALID"
    message_key = "task.create_invalid"


class TaskCreateConflictError(AppError):
    """``409``: the same account sent the same ``Idempotency-Key`` with other content.

    It never carries the task the first send created.
    """

    status_code = 409
    code = "TASK_CREATE_CONFLICT"
    message_key = "task.create_conflict"


class TaskCreateRequestTooLargeError(AppError):
    """``413``: the create request is over its total size; reading stopped there."""

    status_code = 413
    code = "TASK_CREATE_REQUEST_TOO_LARGE"
    message_key = "task.create_request_too_large"


class TaskCreateAccountMismatchError(AppError):
    """``403``: ``X-Expected-Account-Id`` is not the signed-in account (clarification Q6)."""

    status_code = 403
    code = "TASK_CREATE_ACCOUNT_MISMATCH"
    message_key = "task.create_account_mismatch"


class TaskSettingsInvalidError(AppError):
    """``400``: the task settings sent break a rule; ``errors`` names each path and code."""

    status_code = 400
    code = "TASK_SETTINGS_INVALID"
    message_key = "task.settings_invalid"


class TaskSettingsConflictError(AppError):
    """``409``: the ``revision`` sent is not the task's current one (or is malformed)."""

    status_code = 409
    code = "TASK_SETTINGS_CONFLICT"
    message_key = "task.settings_conflict"


class TaskSettingsResetUnconfirmedError(AppError):
    """``409``: saving would reset other settings and ``acknowledgeResets`` was not true."""

    status_code = 409
    code = "TASK_SETTINGS_RESET_UNCONFIRMED"
    message_key = "task.settings_reset_unconfirmed"


class TaskSettingsRequestTooLargeError(AppError):
    """``413``: the task-settings body is over its limit; reading stopped there."""

    status_code = 413
    code = "TASK_SETTINGS_REQUEST_TOO_LARGE"
    message_key = "task.settings_request_too_large"


class TaskGuidelineLockedError(AppError):
    """``409``: the caller may edit the guideline, but the task's status no longer allows it.

    The guideline stays editable while the task is a draft or waits for IAA confirmation.
    """

    status_code = 409
    code = "TASK_GUIDELINE_LOCKED"
    message_key = "task.guideline_locked"


class TaskIsolationOffUnconfirmedError(AppError):
    """``409``: the sampling save turns data isolation off without ``confirmIsolationOff``."""

    status_code = 409
    code = "TASK_ISOLATION_OFF_UNCONFIRMED"
    message_key = "task.isolation_off_unconfirmed"


class TaskMemberInvalidError(AppError):
    """``400``: a member request breaks a rule; ``errors`` names each path and code.

    No item carries the email address, account or membership the caller sent.
    """

    status_code = 400
    code = "TASK_MEMBER_INVALID"
    message_key = "task.member_invalid"


class TaskMemberDuplicateError(AppError):
    """``409``: the person already holds the role in the task or is already invited to it."""

    status_code = 409
    code = "TASK_MEMBER_DUPLICATE"
    message_key = "task.member_duplicate"


class TaskMemberAccountUnavailableError(AppError):
    """``409``: the account is disabled, deleted or otherwise cannot join a task now."""

    status_code = 409
    code = "TASK_MEMBER_ACCOUNT_UNAVAILABLE"
    message_key = "task.member_account_unavailable"


class TaskLastLeaderError(AppError):
    """``409``: the change would leave the task without an active project leader."""

    status_code = 409
    code = "TASK_LAST_LEADER"
    message_key = "task.last_leader"


class TaskMemberInvitationUnavailableError(AppError):
    """``409``: the platform has no mail service configured, so no invitation can be sent."""

    status_code = 409
    code = "TASK_MEMBER_INVITATION_UNAVAILABLE"
    message_key = "task.member_invitation_unavailable"


class TaskMemberInvitationNotSentError(AppError):
    """``503``: the mail service did not accept the invitation; nothing was recorded."""

    status_code = 503
    code = "TASK_MEMBER_INVITATION_NOT_SENT"
    message_key = "task.member_invitation_not_sent"


class TaskPublicationInvalidError(AppError):
    """``400``: the revision notes or a condition of the publication is not met.

    ``errors`` names every one at once; none carries a count, a name, an item or the text sent.
    """

    status_code = 400
    code = "TASK_PUBLICATION_INVALID"
    message_key = "task.publication_invalid"


class TaskPublicationStateChangedError(AppError):
    """``409``: the task's status, cycle or latest round is no longer what the caller saw."""

    status_code = 409
    code = "TASK_PUBLICATION_STATE_CHANGED"
    message_key = "task.publication_state_changed"


class TaskPublicationConflictError(AppError):
    """``409``: the ``Idempotency-Key`` already published this task with other content.

    It never carries the result of that publication.
    """

    status_code = 409
    code = "TASK_PUBLICATION_CONFLICT"
    message_key = "task.publication_conflict"


class TaskClosureInvalidError(AppError):
    """``400``: the reason breaks a rule, or a condition of completing the task is not met.

    ``errors`` names every one at once; none carries a count, an item, a name or the reason sent.
    """

    status_code = 400
    code = "TASK_CLOSURE_INVALID"
    message_key = "task.closure_invalid"


class TaskLifecycleStateChangedError(AppError):
    """``409``: the task is no longer in the cycle, the round or the status the caller saw."""

    status_code = 409
    code = "TASK_LIFECYCLE_STATE_CHANGED"
    message_key = "task.lifecycle_state_changed"


class TaskExportConflictError(AppError):
    """``409``: the retry key was used before with other content; nothing was exported again."""

    status_code = 409
    code = "TASK_EXPORT_CONFLICT"
    message_key = "task.export_conflict"


class TaskExportRevokedError(AppError):
    """``409``: whoever exported leads the task no longer, or the task is archived."""

    status_code = 409
    code = "TASK_EXPORT_REVOKED"
    message_key = "task.export_revoked"


class TaskExportSourceDeletedError(AppError):
    """``409``: the source of the export was deleted."""

    status_code = 409
    code = "TASK_EXPORT_SOURCE_DELETED"
    message_key = "task.export_source_deleted"


class TaskExportExpiredError(AppError):
    """``409``: its 30 days are over."""

    status_code = 409
    code = "TASK_EXPORT_EXPIRED"
    message_key = "task.export_expired"


class TaskExportNotReadyError(AppError):
    """``409``: the file is still being made."""

    status_code = 409
    code = "TASK_EXPORT_NOT_READY"
    message_key = "task.export_not_ready"


class TaskExportTooLargeError(AppError):
    """``409``: there is no file, because it would have been over 1 GB."""

    status_code = 409
    code = "TASK_EXPORT_TOO_LARGE"
    message_key = "task.export_too_large"


class TaskExportFailedError(AppError):
    """``409``: the export failed or took longer than an hour."""

    status_code = 409
    code = "TASK_EXPORT_FAILED"
    message_key = "task.export_failed"


class TaskExportDamagedError(AppError):
    """``409``: the file is gone or is not the one that was stored; which is not told."""

    status_code = 409
    code = "TASK_EXPORT_DAMAGED"
    message_key = "task.export_damaged"


class AnnotationInvalidError(AppError):
    """``400``: the answer does not fit the settings or the item, or is not complete.

    ``errors`` names the place and the code of everything that is wrong and nothing that anyone
    wrote.
    """

    status_code = 400
    code = "ANNOTATION_INVALID"
    message_key = "annotation.invalid"


class AnnotationVersionConflictError(AppError):
    """``409``: the item was answered since the caller read it; what was stored is not told."""

    status_code = 409
    code = "ANNOTATION_VERSION_CONFLICT"
    message_key = "annotation.version_conflict"


class AnnotationRoundClosedError(AppError):
    """``409``: the run the item belongs to is over and there is no newer one yet."""

    status_code = 409
    code = "ANNOTATION_ROUND_CLOSED"
    message_key = "annotation.round_closed"


class AnnotationFinalizedError(AppError):
    """``409``: the answer of the official run is settled; not by whom, when or how."""

    status_code = 409
    code = "ANNOTATION_FINALIZED"
    message_key = "annotation.finalized"


class AnnotationInReviewError(AppError):
    """``409``: a review of the answer was sent; not by whom, when or with what result.

    A settled answer of a dry run is refused with it as well, so nobody learns that it is.
    """

    status_code = 409
    code = "ANNOTATION_IN_REVIEW"
    message_key = "annotation.in_review"


class AnnotationSubmissionFinalError(AppError):
    """``409``: the answer was submitted and its author also reviews or leads the task.

    It says neither which role it is nor whether anybody else has answered or reviewed.
    """

    status_code = 409
    code = "ANNOTATION_SUBMISSION_FINAL"
    message_key = "annotation.submission_final"


class AnnotationAlreadySubmittedError(AppError):
    """``409``: a draft of an answer that was submitted already."""

    status_code = 409
    code = "ANNOTATION_ALREADY_SUBMITTED"
    message_key = "annotation.already_submitted"


class AnnotationRequestTooLargeError(AppError):
    """``413``: the answer is over its limit; reading stopped there."""

    status_code = 413
    code = "ANNOTATION_REQUEST_TOO_LARGE"
    message_key = "annotation.request_too_large"


class ReviewOwnItemPendingError(AppError):
    """``409``: the reviewer has to submit his own annotation of the item first.

    It is told before the unit is looked at, and says nothing of it, not even whether there is one.
    """

    status_code = 409
    code = "REVIEW_OWN_ITEM_PENDING"
    message_key = "task.review_own_item_pending"


class ReviewUnitNotReviewableError(AppError):
    """``409``: the unit is not the reviewer's to review now; it does not say why."""

    status_code = 409
    code = "REVIEW_UNIT_NOT_REVIEWABLE"
    message_key = "task.review_unit_not_reviewable"


class ReviewInvalidError(AppError):
    """``400``: a decision is missing, or an answer cannot be sent with the one that was made.

    ``errors`` names the place and the code of everything that is wrong and nothing that anyone
    wrote.
    """

    status_code = 400
    code = "REVIEW_INVALID"
    message_key = "task.review_invalid"


class ReviewAnswerChangedError(AppError):
    """``409``: the annotator submitted again since the reviewer read the answer."""

    status_code = 409
    code = "REVIEW_ANSWER_CHANGED"
    message_key = "task.review_answer_changed"


class ReviewSubmissionConflictError(AppError):
    """``409``: another review of the unit was sent since the caller read it, by himself.

    It is also told when the run is over by now or the database gave up on a concurrent write.
    What was sent is not told.
    """

    status_code = 409
    code = "REVIEW_SUBMISSION_CONFLICT"
    message_key = "task.review_submission_conflict"


class ReviewDraftConflictError(AppError):
    """``409``: other decisions were saved since the caller read them; they are not told."""

    status_code = 409
    code = "REVIEW_DRAFT_CONFLICT"
    message_key = "task.review_draft_conflict"


class ArbitrationNotAllowedError(AppError):
    """``409``: the caller may not rule on this unit; it does not say why."""

    status_code = 409
    code = "ARBITRATION_NOT_ALLOWED"
    message_key = "task.arbitration_not_allowed"


class ArbitrationAlreadyRuledError(AppError):
    """``409``: somebody has ruled on the unit, the caller himself with other content included.

    It says neither who it was nor what was ruled, also when that ended the round.
    """

    status_code = 409
    code = "ARBITRATION_ALREADY_RULED"
    message_key = "task.arbitration_already_ruled"


class ArbitrationReviewChangedError(AppError):
    """``409``: the caller has not seen the last review of the unit, which may have settled it."""

    status_code = 409
    code = "ARBITRATION_REVIEW_CHANGED"
    message_key = "task.arbitration_review_changed"


class ArbitrationInvalidError(AppError):
    """``400``: an item was not decided, or the choices do not fit together.

    ``errors`` names the number and the code of every item concerned and never its key, which holds
    text of the answer.
    """

    status_code = 400
    code = "ARBITRATION_INVALID"
    message_key = "task.arbitration_invalid"


class ArbitrationConflictError(AppError):
    """``409``: the run is over, or the database gave up on a concurrent write."""

    status_code = 409
    code = "ARBITRATION_CONFLICT"
    message_key = "task.arbitration_conflict"


class LeaderRulingNotOpenError(AppError):
    """``409``: an arbiter can rule on the unit, so the project leader may not.

    It says neither who that is nor how many there are.
    """

    status_code = 409
    code = "LEADER_RULING_NOT_OPEN"
    message_key = "task.leader_ruling_not_open"


class ExceptionAlreadyResolvedError(AppError):
    """``409``: the item was resolved, or its output type changed since the caller read it.

    The second only counts for an answer of his own, which would take the place of the whole output
    type. It says neither who it was nor what was decided, also when that ended the round.
    """

    status_code = 409
    code = "EXCEPTION_ALREADY_RESOLVED"
    message_key = "task.exception_already_resolved"


class ExceptionEntitiesChangedError(AppError):
    """``409``: the item is still open, but not what would leave with it.

    The relations that leave with an entity, or the entities he could choose from, are not the ones
    he has seen. He may confirm the same again once he has.
    """

    status_code = 409
    code = "EXCEPTION_ENTITIES_CHANGED"
    message_key = "task.exception_entities_changed"


class ExceptionInvalidError(AppError):
    """``400``: an answer of his own does not fit or is not offered, or a side does not fit.

    ``errors`` names the place and the code and nothing that anyone wrote.
    """

    status_code = 400
    code = "EXCEPTION_INVALID"
    message_key = "task.exception_invalid"


class ExceptionConflictError(AppError):
    """``409``: the run is over, or the database gave up on a concurrent write."""

    status_code = 409
    code = "EXCEPTION_CONFLICT"
    message_key = "task.exception_conflict"
