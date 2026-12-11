import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

app = FastAPI()


# ruleid: label-suite-cors-wildcard-origin
app.add_middleware(CORSMiddleware, allow_origins=["*"])

# ruleid: label-suite-cors-wildcard-origin
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173", "*"], allow_credentials=True)

# ruleid: label-suite-cors-wildcard-origin
app.add_middleware(CORSMiddleware, allow_origins="*")

# ruleid: label-suite-cors-wildcard-origin
CORSMiddleware(app, allow_origins=["*"])

# ok: label-suite-cors-wildcard-origin
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173"])

origins = ["http://localhost:5173"]
# ok: label-suite-cors-wildcard-origin
app.add_middleware(CORSMiddleware, allow_origins=origins, allow_methods=["*"], allow_headers=["*"])

# ruleid: label-suite-hardcoded-secret
api_key = "sk-live-abc123"

# ruleid: label-suite-hardcoded-secret
DB_PASSWORD = "hunter2"

# ruleid: label-suite-hardcoded-secret
config = {"secret": "abc"}


def connect(**kwargs):
    return kwargs


# ruleid: label-suite-hardcoded-secret
connect(token="abc")

# ok: label-suite-hardcoded-secret
api_key = os.environ["API_KEY"]

# ok: label-suite-hardcoded-secret
token = os.getenv("TOKEN", "")

# ok: label-suite-hardcoded-secret
password = ""

# ok: label-suite-hardcoded-secret
app_name = "label-suite"

# ok: label-suite-hardcoded-secret
connect(token=os.environ["TOKEN"])


class Client:
    def __init__(self):
        # ruleid: label-suite-hardcoded-secret
        self.api_key = "sk-live-abc123"

    def reset(self):
        # ruleid: label-suite-hardcoded-secret
        self.client.password = "hunter2"

# ruleid: label-suite-hardcoded-secret
dotted = {"auth.token": "real-secret-123"}

# ruleid: label-suite-hardcoded-secret
slashed = {"a": 1, "auth/token": "real-secret-123"}

# ruleid: label-suite-hardcoded-secret
spaced = {
    "auth token": "real-secret-123",
}

# ruleid: label-suite-hardcoded-secret
api_token: dict[str, str] = "real-secret"

# ruleid: label-suite-hardcoded-secret
api_token: tuple[str, str] = "real-secret"

# ruleid: label-suite-hardcoded-secret
secret_key: Optional[dict[str, list[int]]] = "real-secret"

# ruleid: label-suite-hardcoded-secret
password: str | None = "real-secret"

# ruleid: label-suite-hardcoded-secret
api_token: list[list[list[list[list[list[list[str]]]]]]] = "real-secret"
