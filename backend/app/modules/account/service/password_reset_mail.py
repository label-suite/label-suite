"""The password-reset mail (reset-password design D9, system-design §重設密碼信).

``PasswordResetMailComposer`` only builds content; ``app.mail`` sends it. The mail is
bilingual in one message, Traditional Chinese first, whatever language the page used
(spec 01-03 Q18), so no request language reaches this module. The texts are constants
here rather than in ``messages.json``, which picks one language per request. The HTML
body is a fixed skeleton whose only inserted value is the link, through ``html.escape``
(Hard Rule 9). The mail never states the link lifetime, an account state, a name or an
internal identifier, so the same text goes to every account that may sign in. The
wording follows the approved draft E1 of the #724 artifact, without its lifetime sentence
(spec ``password-reset`` "信裡不寫有效期與帳號狀態") and with the all-devices sentence of
design D9 added.
"""

from html import escape

from app.mail import MailMessage

__all__ = ["MAIL_KIND", "RESET_PAGE_PATH", "PasswordResetMailComposer", "password_page_link"]

MAIL_KIND = "password_reset"
"""The log label of the mail and of an unsent link; not a task type."""

RESET_PAGE_PATH = "/account/reset-password"
"""The frontend set-password page the link opens (ui-design.md)."""

_SUBJECT = "重設你的 Label Suite 密碼 / Reset your Label Suite password"


def password_page_link(public_base_url: str | None, raw_token: str) -> str:
    """Return ``{PUBLIC_BASE_URL}/account/reset-password#token=<raw_token>``.

    The one place a set-password link is built; the reset mail and the set-password mail
    of user management both use it. A trailing ``/`` of the base is dropped, so the link
    never holds ``//`` before the path; without ``PUBLIC_BASE_URL`` (``None`` or empty)
    only the path and fragment are returned and the operator adds the host. The value
    sits in the fragment, so browsers never send it to the static host or a proxy, nor in
    ``Referer``. The link carries no purpose.
    """
    return f"{(public_base_url or '').rstrip('/')}{RESET_PAGE_PATH}#token={raw_token}"


_TEXT = """Label Suite

我們收到重設這個帳號密碼的申請。開啟下方連結設定新密碼。

{link}

設定成功後，所有裝置上的登入狀態都會失效，請用新密碼重新登入。

如果不是你申請的，可以忽略這封信，你的密碼不會改變。

----

We received a request to reset the password for this account. Open the link below to \
set a new password.

{link}

Once the new password is set, you will be signed out on all devices; sign in again \
with your new password.

If you did not request this, you can ignore this email; your password will not change.
"""

_HTML = """<!DOCTYPE html>
<html lang="zh-Hant">
<head><meta charset="utf-8"><title>{subject}</title></head>
<body>
<p><strong>Label Suite</strong></p>
<div lang="zh-Hant">
<p>我們收到重設這個帳號密碼的申請。點下方按鈕設定新密碼。</p>
<p><a href="{link}">設定新密碼</a></p>
<p>如果按鈕無法開啟，請複製這個網址到瀏覽器：<br>{link}</p>
<p>設定成功後，所有裝置上的登入狀態都會失效，請用新密碼重新登入。</p>
<p>如果不是你申請的，可以忽略這封信，你的密碼不會改變。</p>
</div>
<hr>
<div lang="en">
<p>We received a request to reset the password for this account. Click the button below
to set a new password.</p>
<p><a href="{link}">Set a new password</a></p>
<p>If the button does not open, copy this address into your browser:<br>{link}</p>
<p>Once the new password is set, you will be signed out on all devices; sign in again
with your new password.</p>
<p>If you did not request this, you can ignore this email; your password will not change.</p>
</div>
</body>
</html>
"""


class PasswordResetMailComposer:
    """Builds the password-reset mail and its link.

    Args:
        public_base_url: ``PUBLIC_BASE_URL``, or ``None`` (or empty) when unset, which a
            deployment without a mail service may leave; a trailing ``/`` is dropped
            again here so the link never holds ``//`` before the path.
    """

    def __init__(self, public_base_url: str | None) -> None:
        self._public_base_url = public_base_url

    def link_for(self, raw_token: str) -> str:
        """Return the reset link for ``raw_token``; see ``password_page_link``."""
        return password_page_link(self._public_base_url, raw_token)

    def reset(self, to: str, link: str) -> MailMessage:
        """Return the password-reset mail to ``to`` holding ``link``.

        Raises:
            ValueError: From ``MailMessage`` when ``to`` is not a valid recipient.
        """
        text = _TEXT.format(link=link)
        html = _HTML.format(subject=escape(_SUBJECT), link=escape(link))
        return MailMessage(to=to, subject=_SUBJECT, text=text, html=html, kind=MAIL_KIND)
