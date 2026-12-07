"""The notice that the linked Google account was changed (spec 01-04 第 14 條, design D8).

``GoogleChangeMailComposer`` only builds content; ``app.mail`` sends it. The mail is
bilingual in one message, Traditional Chinese first, so no request language reaches this
module; the texts are constants here rather than in ``messages.json``, which picks one
language per request. It holds the moment of the change in UTC+8 to the minute and the
new Google Email masked like the profile's Email, and no link at all. The HTML body is a
fixed skeleton whose only inserted values go through ``html.escape`` (Hard Rule 9).
"""

from datetime import datetime, timedelta, timezone
from html import escape

from app.mail import MailMessage
from app.modules.account.service.profile import mask_email

__all__ = ["MAIL_KIND", "GoogleChangeMailComposer", "format_change_time"]

MAIL_KIND = "google_account_change"
"""The log label of the mail; not a task type."""

_UTC_PLUS_EIGHT = timezone(timedelta(hours=8))
"""Taipei time; Taiwan keeps no daylight saving time, so the fixed offset is exact."""

_SUBJECT = (
    "你的 Label Suite 帳號已更換連結的 Google 帳號 / "
    "The Google account linked to your Label Suite account was changed"
)

_ZH_CHANGED = (
    "你的 Label Suite 帳號在 {at}（UTC+8）更換了連結的 Google 帳號，現在連結的是 {email}。"
)
_ZH_REMINDER = "如果不是你本人操作，請立即重設密碼並聯絡系統管理員。"
_EN_CHANGED = (
    "The Google account linked to your Label Suite account was changed at {at} (UTC+8). "
    "It is now {email}."
)
_EN_REMINDER = (
    "If this wasn't you, reset your password right away and contact your system administrator."
)

_TEXT = """Label Suite

{zh_changed}

{zh_reminder}

----

{en_changed}

{en_reminder}
"""

_HTML = """<!DOCTYPE html>
<html lang="zh-Hant">
<head><meta charset="utf-8"><title>{subject}</title></head>
<body>
<p><strong>Label Suite</strong></p>
<div lang="zh-Hant">
<p>{zh_changed}</p>
<p>{zh_reminder}</p>
</div>
<hr>
<div lang="en">
<p>{en_changed}</p>
<p>{en_reminder}</p>
</div>
</body>
</html>
"""


def format_change_time(changed_at: datetime) -> str:
    """Return ``changed_at`` in UTC+8 as ``YYYY-MM-DD HH:MM``, the seconds dropped.

    Args:
        changed_at: A timezone-aware moment.
    """
    return changed_at.astimezone(_UTC_PLUS_EIGHT).strftime("%Y-%m-%d %H:%M")


class GoogleChangeMailComposer:
    """Builds the notice that the linked Google account was changed."""

    def notice(self, to: str, new_google_email: str, changed_at: datetime) -> MailMessage:
        """Return the notice to ``to``, the account's sign-in Email.

        Args:
            to: The recipient; never a Google Email.
            new_google_email: The new Google account's Email, shown masked.
            changed_at: When the change was committed; timezone-aware.

        Raises:
            ValueError: From ``MailMessage`` when ``to`` is not a valid recipient.
        """
        at, email = format_change_time(changed_at), mask_email(new_google_email)
        text = _TEXT.format(
            zh_changed=_ZH_CHANGED.format(at=at, email=email),
            zh_reminder=_ZH_REMINDER,
            en_changed=_EN_CHANGED.format(at=at, email=email),
            en_reminder=_EN_REMINDER,
        )
        html = _HTML.format(
            subject=escape(_SUBJECT),
            zh_changed=_ZH_CHANGED.format(at=escape(at), email=escape(email)),
            zh_reminder=escape(_ZH_REMINDER),
            en_changed=_EN_CHANGED.format(at=escape(at), email=escape(email)),
            en_reminder=escape(_EN_REMINDER),
        )
        return MailMessage(to=to, subject=_SUBJECT, text=text, html=html, kind=MAIL_KIND)
