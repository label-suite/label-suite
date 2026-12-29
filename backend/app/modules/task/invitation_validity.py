"""How long a task invitation is valid (spec 03-03 §邀請的期限與重寄; design D2).

The one place of the rule: the member list, accepting an invitation and the mail's sentence all
use it. An invitation expires by time alone, judged when it is read or accepted; no job runs
and nothing is written. Pure functions only.
"""

from datetime import datetime, timedelta

__all__ = ["INVITATION_VALID_DAYS", "sent_after"]

INVITATION_VALID_DAYS = 7
"""The days an invitation is valid from the last time it was sent."""


def sent_after(now: datetime) -> datetime:
    """Return the moment after which an invitation still valid at ``now`` was last sent.

    One sent at exactly that moment has been out for the whole period and is expired.
    """
    return now - timedelta(days=INVITATION_VALID_DAYS)
