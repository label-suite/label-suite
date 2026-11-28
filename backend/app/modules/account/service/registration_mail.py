"""The two self-registration mails (self-register design D10, system-design §兩種信).

``RegistrationMailComposer`` only builds content; ``app.mail`` sends it. Both mails are
bilingual in one message, Traditional Chinese first, whatever language the page used
(spec 01-02 Q16), so no request language reaches this module. The texts are constants
here rather than in ``messages.json``, which picks one language per request (system-design
T11). The HTML bodies are fixed skeletons; the only values inserted are the name and the
link, both through ``html.escape`` (Hard Rule 9). Neither mail states the link lifetime,
an account state or an internal identifier; the existing-account mail carries one link,
the token-free forgot-password page, and nothing the submitter typed. Both use
``kind="registration"``, so the mail log does not tell them apart.
"""

from html import escape

from app.mail import MailMessage

__all__ = ["FORGOT_PAGE_PATH", "MAIL_KIND", "VERIFY_EMAIL_PATH", "RegistrationMailComposer"]

MAIL_KIND = "registration"
"""The log label of both mails; not a task type."""

VERIFY_EMAIL_PATH = "/account/verify-email"
"""The frontend landing page the link opens (ui-design.md)."""

FORGOT_PAGE_PATH = "/account/forgot-password"
"""The frontend page that asks for a reset link; the existing-account mail links it."""

_VERIFICATION_SUBJECT = "完成你的 Label Suite 註冊 / Complete your Label Suite registration"
_EXISTING_SUBJECT = "你的 Label Suite 帳號 / Your Label Suite account"

_VERIFICATION_TEXT = """{name}，你好：

感謝你註冊 Label Suite。請開啟下面的連結完成註冊，帳號會在你點下連結時才建立。

{link}

如果你沒有申請註冊 Label Suite，請忽略這封信，不會建立任何帳號。

----

Hi {name},

Thank you for signing up for Label Suite. Open the link below to complete your \
registration; your account is created only when you open the link.

{link}

If you did not sign up for Label Suite, ignore this email and no account will be created.
"""

_VERIFICATION_HTML = """<!DOCTYPE html>
<html lang="zh-Hant">
<head><meta charset="utf-8"><title>{subject}</title></head>
<body>
<div lang="zh-Hant">
<p>{name}，你好：</p>
<p>感謝你註冊 Label Suite。請開啟下面的連結完成註冊，帳號會在你點下連結時才建立。</p>
<p><a href="{link}">完成註冊</a></p>
<p>如果按鈕無法開啟，請複製這個網址到瀏覽器：<br>{link}</p>
<p>如果你沒有申請註冊 Label Suite，請忽略這封信，不會建立任何帳號。</p>
</div>
<hr>
<div lang="en">
<p>Hi {name},</p>
<p>Thank you for signing up for Label Suite. Open the link below to complete your
registration; your account is created only when you open the link.</p>
<p><a href="{link}">Complete registration</a></p>
<p>If the button does not open, copy this address into your browser:<br>{link}</p>
<p>If you did not sign up for Label Suite, ignore this email and no account will be
created.</p>
</div>
</body>
</html>
"""

_EXISTING_TEXT = """你好：

有人用這個 Email 申請註冊 Label Suite，但這個 Email 已經有帳號了，不會再建立新的帳號。\
你可以直接登入；忘記密碼的話，可以重設密碼。

重設密碼 / Reset your password：{link}

如果你沒有申請註冊，請忽略這封信，你的帳號不會有任何變更。

----

Hello,

Someone asked to sign up for Label Suite with this email address, but it already has \
an account, so no new account will be created. You can sign in directly; if you forgot \
your password, you can reset your password.

If you did not sign up, ignore this email; nothing about your account has changed.
"""

_EXISTING_HTML = """<!DOCTYPE html>
<html lang="zh-Hant">
<head><meta charset="utf-8"><title>{subject}</title></head>
<body>
<div lang="zh-Hant">
<p>你好：</p>
<p>有人用這個 Email 申請註冊 Label Suite，但這個 Email 已經有帳號了，不會再建立新的帳號。
你可以直接登入；忘記密碼的話，可以重設密碼。</p>
<p><a href="{link}">重設密碼 / Reset your password</a></p>
<p>如果你沒有申請註冊，請忽略這封信，你的帳號不會有任何變更。</p>
</div>
<hr>
<div lang="en">
<p>Hello,</p>
<p>Someone asked to sign up for Label Suite with this email address, but it already has
an account, so no new account will be created. You can sign in directly; if you forgot
your password, you can reset your password.</p>
<p>If you did not sign up, ignore this email; nothing about your account has changed.</p>
</div>
</body>
</html>
"""


class RegistrationMailComposer:
    """Builds the verification mail, the existing-account mail and the link.

    Args:
        public_base_url: ``PUBLIC_BASE_URL``; a trailing ``/`` is dropped again here so
            the link never holds ``//`` before the path.
    """

    def __init__(self, public_base_url: str) -> None:
        self._public_base_url = public_base_url.rstrip("/")

    def link_for(self, raw_token: str) -> str:
        """Return ``{PUBLIC_BASE_URL}/account/verify-email#token=<raw_token>``.

        The token sits in the fragment, so browsers never send it to the static host or
        a proxy, nor in ``Referer``.
        """
        return f"{self._public_base_url}{VERIFY_EMAIL_PATH}#token={raw_token}"

    def verification(self, to: str, name: str, link: str) -> MailMessage:
        """Return the verification mail to ``to``, greeting ``name`` and holding ``link``.

        Raises:
            ValueError: From ``MailMessage`` when ``to`` is not a valid recipient.
        """
        text = _VERIFICATION_TEXT.format(name=name, link=link)
        html = _VERIFICATION_HTML.format(
            subject=escape(_VERIFICATION_SUBJECT), name=escape(name), link=escape(link)
        )
        return MailMessage(
            to=to, subject=_VERIFICATION_SUBJECT, text=text, html=html, kind=MAIL_KIND
        )

    def existing_account(self, to: str) -> MailMessage:
        """Return the mail telling ``to`` that the Email already has an account.

        It holds one link, ``{PUBLIC_BASE_URL}/account/forgot-password`` (no token, query
        or fragment), once in each body, and no submitted value. It says the same for an
        inactive or a Google-only account (spec 01-02 Q12).

        Raises:
            ValueError: From ``MailMessage`` when ``to`` is not a valid recipient.
        """
        link = f"{self._public_base_url}{FORGOT_PAGE_PATH}"
        text = _EXISTING_TEXT.format(link=link)
        html = _EXISTING_HTML.format(subject=escape(_EXISTING_SUBJECT), link=escape(link))
        return MailMessage(to=to, subject=_EXISTING_SUBJECT, text=text, html=html, kind=MAIL_KIND)
