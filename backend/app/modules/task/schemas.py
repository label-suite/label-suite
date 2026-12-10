"""Request and response schemas of the task module (schemas layer).

Every response lists its fields explicitly (security-agent-rules S4); nothing returns an
ORM object.
"""

from app.core.schemas import ResponseModel

__all__ = ["OutputTypeOption"]


class OutputTypeOption(ResponseModel):
    """One output type of the platform's output-type catalog, named in one language.

    Attributes:
        key: The stable key, lower-case letters and underscores only.
        name: The display name in the request's language.
        group: The tag colour group; colour is only a hint, the tag also has text.
    """

    key: str
    name: str
    group: str
