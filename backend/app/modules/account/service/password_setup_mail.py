"""The set-password mail of user management (spec 06-01; design D15, ui-design ML-01-07).

``PasswordSetupMailComposer`` only builds content; ``app.mail`` sends it. The mail is
bilingual in one message, Traditional Chinese first, whatever language the page used,
so no request language reaches this module; the texts are constants here rather than in
``messages.json``, which picks one language per request. The link is built by
``password_page_link``, the same function as the reset mail's, so both open the same
page. The HTML body is a fixed skeleton whose only inserted values are the name and the
link, through ``html.escape`` (Hard Rule 9). The mail never names an account status, a
system role or a password. ``PasswordSetupPolicy`` holds the link lifetime.
"""

from dataclasses import dataclass
from datetime import datetime, timedelta
from html import escape

from app.mail import MailMessage
from app.modules.account.service.password_reset_mail import password_page_link

__all__ = ["MAIL_KIND", "PasswordSetupMailComposer", "PasswordSetupPolicy"]

MAIL_KIND = "password_setup"
"""The log label of the mail and of an unsent link; not a task type."""

_SUBJECT = "設定你的 Label Suite 密碼 / Set up your Label Suite password"

_TEXT = """{name}，你好：

系統管理員已為你建立 Label Suite 帳號，之後用收到這封信的信箱登入。請開啟下方連結設定你的密碼。

{link}

這個連結在 24 小時內有效，只能使用一次。過期的話，可以在登入頁點「忘記密碼？」重新申請，\
或請系統管理員重發。

如果你沒有預期收到這封信，可以忽略它。

----

Hi {name},

A system administrator has created a Label Suite account for you. You will sign in with \
this email address. Open the link below to set your password.

{link}

This link works for 24 hours and can be used only once. If it has expired, choose \
“Forgot password?” on the sign-in page to request a new one, or ask a system \
administrator to resend it.

If you were not expecting this email, you can ignore it.
"""

_HTML = """<!DOCTYPE html>
<html lang="zh-Hant">
<head><meta charset="utf-8"><title>{subject}</title></head>
<body>
<div lang="zh-Hant">
<p>{name}，你好：</p>
<p>系統管理員已為你建立 Label Suite 帳號，之後用收到這封信的信箱登入。\
請開啟下方連結設定你的密碼。</p>
<p><a href="{link}">設定密碼</a></p>
<p>如果按鈕無法開啟，請複製這個網址到瀏覽器：<br>{link}</p>
<p>這個連結在 24 小時內有效，只能使用一次。過期的話，可以在登入頁點「忘記密碼？」重新申請，\
或請系統管理員重發。</p>
<p>如果你沒有預期收到這封信，可以忽略它。</p>
</div>
<hr>
<div lang="en">
<p>Hi {name},</p>
<p>A system administrator has created a Label Suite account for you. You will sign in with
this email address. Open the link below to set your password.</p>
<p><a href="{link}">Set your password</a></p>
<p>If the button does not open, copy this address into your browser:<br>{link}</p>
<p>This link works for 24 hours and can be used only once. If it has expired, choose
“Forgot password?” on the sign-in page to request a new one, or ask a system
administrator to resend it.</p>
<p>If you were not expecting this email, you can ignore it.</p>
</div>
</body>
</html>
"""


@dataclass(frozen=True)
class PasswordSetupPolicy:
    """How long a set-password link lasts (spec 06-01 §新增帳號).

    A business rule, not a deployment option, so it is not an environment variable.

    Attributes:
        link_ttl: How long a link stays usable after it is created.

    Raises:
        ValueError: From the constructor when ``link_ttl`` is not positive.
    """

    link_ttl: timedelta = timedelta(hours=24)

    def __post_init__(self) -> None:
        """Refuse a lifetime the rule cannot honour."""
        if self.link_ttl <= timedelta(0):
            raise ValueError("link_ttl: must be positive")

    def expires_at(self, now: datetime) -> datetime:
        """Return when a link created at ``now`` stops being usable."""
        return now + self.link_ttl


class PasswordSetupMailComposer:
    """Builds the set-password mail and its link.

    Args:
        public_base_url: ``PUBLIC_BASE_URL``, or ``None`` (or empty) when unset.
    """

    def __init__(self, public_base_url: str | None) -> None:
        self._public_base_url = public_base_url

    def link_for(self, raw_token: str) -> str:
        """Return the set-password link for ``raw_token``; see ``password_page_link``."""
        return password_page_link(self._public_base_url, raw_token)

    def setup(self, to: str, name: str, link: str) -> MailMessage:
        """Return the set-password mail to ``to``, addressed to ``name``, holding ``link``.

        Raises:
            ValueError: From ``MailMessage`` when ``to`` is not a valid recipient.
        """
        text = _TEXT.format(name=name, link=link)
        html = _HTML.format(subject=escape(_SUBJECT), name=escape(name), link=escape(link))
        return MailMessage(to=to, subject=_SUBJECT, text=text, html=html, kind=MAIL_KIND)
