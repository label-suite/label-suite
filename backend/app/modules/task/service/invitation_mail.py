"""The task invitation mail (spec 03-03 §成員管理; design D9; ui-design §文案「邀請信」).

``TaskInvitationMailComposer`` only builds content; ``app.mail`` sends it. The mail is
bilingual in one message, Traditional Chinese first: the invitee may have no account and
so no language. It carries only the task's name, the offered role and the link to the
sign-in page with the invitation code; nothing of the task's settings, guideline, data or
answers is an argument, so none of it can reach the mail (Hard Rule 6). The HTML body is a
fixed skeleton whose inserted values go through ``html.escape`` (Hard Rule 9). The
sentence about the 7 days takes its number from ``invitation_validity``; sending an invitation
again sends this same mail.
"""

from html import escape
from typing import Literal
from urllib.parse import quote

from app.mail import MailMessage
from app.modules.task.invitation_validity import INVITATION_VALID_DAYS

__all__ = ["MAIL_KIND", "TaskInvitationMailComposer"]

MAIL_KIND = "task_invitation"
"""The log label of the mail; not a task type."""

_ROLE_NAMES: dict[str, tuple[str, str]] = {
    "reviewer": ("審核員", "reviewer"),
    "annotator": ("標記員", "annotator"),
}

_SUBJECT = '邀請你加入任務「{name}」 / You\'re invited to join the task "{name}"'

_TEXT = """你被邀請以「{role_zh}」加入任務「{name}」。

請點下方的連結，並用收到這封信的電子郵件登入；登入後就會加入這個任務。

{link}

這個連結 {days} 天內有效。

還沒有帳號的話，請先用這個電子郵件註冊並完成驗證，再點一次上面的連結登入。

如果你不認識這個任務，或不是預期收到這封信，請忽略它，不會有任何事發生。

----

You have been invited to join the task "{name}" as {role_en}.

Open the link below and sign in with the email address that received this message. \
You will join the task once you are signed in.

{link}

This link is valid for {days} days.

If you do not have an account yet, register with this email address and verify it \
first, then open the link above again to sign in.

If you do not recognize this task or did not expect this message, you can ignore it. \
Nothing will happen.
"""

_HTML = """<!DOCTYPE html>
<html lang="zh-Hant">
<head><meta charset="utf-8"><title>{subject}</title></head>
<body>
<div lang="zh-Hant">
<p>你被邀請以「{role_zh}」加入任務「{name}」。</p>
<p>請點下方的連結，並用收到這封信的電子郵件登入；登入後就會加入這個任務。</p>
<p><a href="{link}">接受邀請</a></p>
<p>這個連結 {days} 天內有效。</p>
<p>還沒有帳號的話，請先用這個電子郵件註冊並完成驗證，再點一次上面的連結登入。</p>
<p>如果你不認識這個任務，或不是預期收到這封信，請忽略它，不會有任何事發生。</p>
</div>
<hr>
<div lang="en">
<p>You have been invited to join the task "{name}" as {role_en}.</p>
<p>Open the link below and sign in with the email address that received this message.
You will join the task once you are signed in.</p>
<p><a href="{link}">Accept the invitation</a></p>
<p>This link is valid for {days} days.</p>
<p>If you do not have an account yet, register with this email address and verify it
first, then open the link above again to sign in.</p>
<p>If you do not recognize this task or did not expect this message, you can ignore it.
Nothing will happen.</p>
</div>
</body>
</html>
"""


class TaskInvitationMailComposer:
    """Builds the invitation mail and its link.

    Args:
        public_base_url: ``PUBLIC_BASE_URL``, without a trailing ``/``.
    """

    def __init__(self, public_base_url: str) -> None:
        self._base = public_base_url

    def link_for(self, token: str) -> str:
        """Return the sign-in page's address carrying the invitation code."""
        return f"{self._base}/account/login?taskInvitation={quote(token, safe='')}"

    def invitation(
        self,
        to: str,
        task_name: str,
        task_role: Literal["reviewer", "annotator"],
        link: str,
    ) -> MailMessage:
        """Return the invitation to ``to`` for ``task_role`` in the task named ``task_name``.

        Raises:
            ValueError: A field breaks ``MailMessage``'s rules (an over-long subject).
        """
        role_zh, role_en = _ROLE_NAMES[task_role]
        subject = _SUBJECT.format(name=task_name)
        return MailMessage(
            to=to,
            subject=subject,
            text=_TEXT.format(
                role_zh=role_zh,
                role_en=role_en,
                name=task_name,
                link=link,
                days=INVITATION_VALID_DAYS,
            ),
            html=_HTML.format(
                subject=escape(subject),
                role_zh=escape(role_zh),
                role_en=escape(role_en),
                name=escape(task_name),
                link=escape(link),
                days=INVITATION_VALID_DAYS,
            ),
            kind=MAIL_KIND,
        )
