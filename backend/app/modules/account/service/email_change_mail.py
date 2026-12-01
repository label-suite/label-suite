"""The Email-change verification mail (email-change system-design D13, §驗證信).

``EmailChangeMailComposer`` only builds content; ``app.mail`` sends it. The mail goes to
the new Email only and is bilingual in one message, Traditional Chinese first, whatever
language the page used (spec 01-04 Q36, the same rule as spec 01-02 Q16), so no request
language reaches this module. The texts are constants here rather than in
``messages.json``, which picks one language per request. The HTML body is a fixed
skeleton; the only values inserted are the name and the link, both through
``html.escape`` (Hard Rule 9). The mail states neither the link lifetime nor an account
state and carries one link, in the fragment of which the token sits.
"""

from html import escape

from app.mail import MailMessage

__all__ = ["MAIL_KIND", "VERIFY_EMAIL_CHANGE_PATH", "EmailChangeMailComposer"]

MAIL_KIND = "email_change"
"""The log label of the mail; not a task type."""

VERIFY_EMAIL_CHANGE_PATH = "/account/verify-email-change"
"""The frontend landing page the link opens (ui-design.md)."""

_SUBJECT = "確認你的 Label Suite 新 Email / Confirm your new Label Suite email"

_TEXT = """{name}，你好：

你要求把 Label Suite 帳號的登入 Email 改成這個地址。請開啟下面的連結完成變更；\
完成之前，登入用的仍是原本的 Email，完成之後所有裝置都要用新 Email 重新登入。

{link}

如果你沒有提出這個要求，請忽略這封信，帳號的 Email 不會變更。

----

Hi {name},

You asked to change the sign-in email of your Label Suite account to this address. \
Open the link below to finish; until then you still sign in with your current email, \
and afterwards every device must sign in again with the new one.

{link}

If you did not ask for this, ignore this email and your account's email will not change.
"""

_HTML = """<!DOCTYPE html>
<html lang="zh-Hant">
<head><meta charset="utf-8"><title>{subject}</title></head>
<body>
<div lang="zh-Hant">
<p>{name}，你好：</p>
<p>你要求把 Label Suite 帳號的登入 Email 改成這個地址。請開啟下面的連結完成變更；
完成之前，登入用的仍是原本的 Email，完成之後所有裝置都要用新 Email 重新登入。</p>
<p><a href="{link}">確認新 Email</a></p>
<p>如果按鈕無法開啟，請複製這個網址到瀏覽器：<br>{link}</p>
<p>如果你沒有提出這個要求，請忽略這封信，帳號的 Email 不會變更。</p>
</div>
<hr>
<div lang="en">
<p>Hi {name},</p>
<p>You asked to change the sign-in email of your Label Suite account to this address.
Open the link below to finish; until then you still sign in with your current email,
and afterwards every device must sign in again with the new one.</p>
<p><a href="{link}">Confirm new email</a></p>
<p>If the button does not open, copy this address into your browser:<br>{link}</p>
<p>If you did not ask for this, ignore this email and your account's email will not
change.</p>
</div>
</body>
</html>
"""


class EmailChangeMailComposer:
    """Builds the Email-change verification mail and its link.

    Args:
        public_base_url: ``PUBLIC_BASE_URL``; a trailing ``/`` is dropped again here so
            the link never holds ``//`` before the path.
    """

    def __init__(self, public_base_url: str) -> None:
        self._public_base_url = public_base_url.rstrip("/")

    def link_for(self, raw_token: str) -> str:
        """Return ``{PUBLIC_BASE_URL}/account/verify-email-change#token=<raw_token>``.

        The token sits in the fragment, so browsers never send it to the static host or
        a proxy, nor in ``Referer``.
        """
        return f"{self._public_base_url}{VERIFY_EMAIL_CHANGE_PATH}#token={raw_token}"

    def verification(self, to: str, name: str, link: str) -> MailMessage:
        """Return the verification mail to the new Email ``to``, greeting ``name``.

        Args:
            to: The new Email, normalised; the only recipient.
            name: The account's display name; escaped in the HTML body.
            link: The verification link from ``link_for``.

        Raises:
            ValueError: From ``MailMessage`` when ``to`` is not a valid recipient.
        """
        text = _TEXT.format(name=name, link=link)
        html = _HTML.format(subject=escape(_SUBJECT), name=escape(name), link=escape(link))
        return MailMessage(to=to, subject=_SUBJECT, text=text, html=html, kind=MAIL_KIND)
