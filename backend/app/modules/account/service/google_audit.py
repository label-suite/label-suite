"""The audit entries of linking a Google account and changing the linked one.

The first link (from the profile, or automatically on Google sign-in) writes
``user.google_linked`` and a change of the linked Google account writes
``user.google_changed`` (spec 01-04 §連結 Google 帳號 第 17 條). Both are ``event``s
registered in ``app.core.audit_registry`` with the Google Email before and after in
``details``, both personal data. Three services write them, so the entry is built here
once; each service records it in its own transaction.
"""

import uuid

from app.core.audit import AuditActor, AuditEntry

__all__ = ["GOOGLE_CHANGED_ACTION", "GOOGLE_LINKED_ACTION", "google_link_entry"]

GOOGLE_LINKED_ACTION = "user.google_linked"
"""The first link of a Google account to an account."""

GOOGLE_CHANGED_ACTION = "user.google_changed"
"""A change of the Google account an account is linked to."""


def google_link_entry(
    action: str, user_id: uuid.UUID, role: str, previous: str | None, new: str
) -> AuditEntry:
    """Return the audit entry of a link or a change made by the account itself.

    Args:
        action: ``GOOGLE_LINKED_ACTION`` or ``GOOGLE_CHANGED_ACTION``.
        user_id: The account; both the actor and the target.
        role: The account's system role at the time of the write.
        previous: The Google Email linked before, or ``None`` for a first link or when
            none was recorded.
        new: The Google Email reported this time (``GoogleFlowResult.recorded_email``).

    Returns:
        The entry; ``AuditRecorder.record`` validates it against the registry.
    """
    return AuditEntry(
        action=action,
        target_type="user",
        target_id=str(user_id),
        actor=AuditActor.user(user_id, role),
        details={"previous_google_email": previous, "new_google_email": new},
    )
