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


# Pre-fix code of #934 and #944, plus the current correct shape of each.
class AuditPurgeBeforeFix:
    def run(self):
        started = self._clock()
        cutoff = self._policy.cutoff(started)
        while True:
            # ruleid: label-suite-wall-clock-time-budget
            if self._clock() - started >= self._policy.time_budget:
                return cutoff

    def sweep_before_fix(self, deadline):
        # ruleid: label-suite-wall-clock-time-budget
        if self._clock() >= deadline:
            return None
        # ruleid: label-suite-wall-clock-time-budget
        while self._clock() < deadline:
            pass
        # ruleid: label-suite-wall-clock-time-budget
        return deadline > self._clock()

    def reclaim_before_fix(self, deadline=None):
        started = self._clock()
        # ruleid: label-suite-wall-clock-time-budget
        stop = started + self._policy.time_budget if deadline is None else deadline
        # ruleid: label-suite-wall-clock-time-budget
        return self._clock() >= stop

    def end_minus_start(self):
        begin = self._clock()
        end = self._clock()
        # ruleid: label-suite-wall-clock-time-budget
        return end - begin

    def plain_callable(self, clock, budget):
        # ruleid: label-suite-wall-clock-time-budget
        return clock() + budget


class RetentionBeforeFix:
    # d56c091f^: the start time is read in a public method and passed in.
    def purge_registration_requests(self):
        started = self._clock()
        before = self._policy.registration_before(started)
        return self._in_batches(started, lambda: (before, 0))

    def _in_batches(self, started, batch):
        while True:
            batch_removed, batch_scrubbed = batch()
            # ruleid: label-suite-wall-clock-time-budget
            if self._clock() - started >= self._policy.time_budget:
                return batch_removed

    def passed_in_other_operators(self, started, budget):
        # ruleid: label-suite-wall-clock-time-budget
        a = self._clock() - started > budget
        # ruleid: label-suite-wall-clock-time-budget
        b = self._clock() - started < budget
        return a, b


class MirroredDirections:
    def compare(self, deadline):
        now = self._clock()
        # ruleid: label-suite-wall-clock-time-budget
        while now < deadline:
            pass
        # ruleid: label-suite-wall-clock-time-budget
        left = deadline - now
        # ruleid: label-suite-wall-clock-time-budget
        return deadline - self._clock(), left

    def mirrored_with_start(self, budget):
        started = self._clock()
        # ruleid: label-suite-wall-clock-time-budget
        a = started <= budget
        # ruleid: label-suite-wall-clock-time-budget
        b = budget >= started
        return a, b


class TotalSecondsBudget:
    def seconds_attribute(self, started):
        # ruleid: label-suite-wall-clock-time-budget
        return (self._clock() - started).total_seconds() > self._budget_seconds

    def seconds_local_budget(self, started):
        budget = self._policy.time_budget.total_seconds()
        # ruleid: label-suite-wall-clock-time-budget
        return (self._clock() - started).total_seconds() >= budget

    def seconds_reversed(self, started, budget):
        # ruleid: label-suite-wall-clock-time-budget
        return budget <= (self._clock() - started).total_seconds()

    def remaining(self, deadline):
        now = self._clock()
        # ruleid: label-suite-wall-clock-time-budget
        return now - deadline


class DirectShapes:
    def direct_subtract(self, deadline):
        # ruleid: label-suite-wall-clock-time-budget
        return self._clock() - deadline

    def two_reads(self):
        # ruleid: label-suite-wall-clock-time-budget
        return self._clock() - self._clock()

    def equality(self, deadline):
        # ruleid: label-suite-wall-clock-time-budget
        a = self._clock() == deadline
        # ruleid: label-suite-wall-clock-time-budget
        b = deadline != self._clock()
        return a, b

    def chained(self, lower, deadline):
        # ruleid: label-suite-wall-clock-time-budget
        return lower < self._clock() < deadline

    def wrapped_read(self, deadline):
        # ruleid: label-suite-wall-clock-time-budget
        return self._clock().astimezone() >= deadline

    def functional(self, deadline):
        # ruleid: label-suite-wall-clock-time-budget
        return operator.ge(self._clock(), deadline)

    def wrapped_equality_and_arithmetic(self, deadline):
        # ruleid: label-suite-wall-clock-time-budget
        a = self._clock().astimezone() == deadline
        # ruleid: label-suite-wall-clock-time-budget
        b = deadline != self._clock().astimezone()
        # ruleid: label-suite-wall-clock-time-budget
        c = self._clock().astimezone() - deadline
        # ruleid: label-suite-wall-clock-time-budget
        d = deadline - self._clock().astimezone()
        # ruleid: label-suite-wall-clock-time-budget
        e = self._clock().astimezone() + deadline
        # ruleid: label-suite-wall-clock-time-budget
        f = deadline + self._clock().astimezone()
        return a, b, c, d, e, f


class PassedInStart:
    def other_operators(self, started, deadline):
        # ruleid: label-suite-wall-clock-time-budget
        a = deadline >= self._clock() - started
        # ruleid: label-suite-wall-clock-time-budget
        b = self._clock() - started == deadline
        # ruleid: label-suite-wall-clock-time-budget
        c = deadline != self._clock() - started
        # ruleid: label-suite-wall-clock-time-budget
        d = (self._clock() - started) + deadline
        # ruleid: label-suite-wall-clock-time-budget
        e = deadline - (self._clock() - started)
        return a, b, c, d, e


class AssignedEquality:
    def assigned(self, deadline):
        now = self._clock()
        # ruleid: label-suite-wall-clock-time-budget
        a = now == deadline
        # ruleid: label-suite-wall-clock-time-budget
        b = now != deadline
        # ruleid: label-suite-wall-clock-time-budget
        c = deadline == now
        # ruleid: label-suite-wall-clock-time-budget
        d = deadline != now
        return a, b, c, d

    def shadowed_operator(self, operator, deadline):
        # ok: label-suite-wall-clock-time-budget
        return operator.audit(self._clock(), deadline)

    def shadowed_operator_known_hit(self, operator, deadline):
        # Known false positive: Semgrep cannot tell a parameter named
        # `operator` from the stdlib module; exempt it with nosemgrep.
        # todook: label-suite-wall-clock-time-budget
        return operator.ge(self._clock(), deadline)


class PurgeAfterFix:
    def run(self):
        # ok: label-suite-wall-clock-time-budget
        cutoff = self._policy.cutoff(self._clock())
        budget = self._policy.time_budget.total_seconds()
        started = self._timer()
        while True:
            # ok: label-suite-wall-clock-time-budget
            if self._timer() - started >= budget:
                return cutoff

    def reclaim(self, deadline=None):
        budget = self._policy.time_budget.total_seconds()
        # ok: label-suite-wall-clock-time-budget
        stop = self._timer() + budget if deadline is None else deadline
        # ok: label-suite-wall-clock-time-budget
        return self._timer() >= stop

    def timestamp_only(self):
        # ok: label-suite-wall-clock-time-budget
        now = self._clock()
        # ok: label-suite-wall-clock-time-budget
        return now >= self._expires_at

    def sweep(self, deadline):
        # ok: label-suite-wall-clock-time-budget
        if self._timer() >= deadline:
            return None
        # ok: label-suite-wall-clock-time-budget
        return self._repository.complete_cycle(None, self._clock())

    def direct_ok(self, other):
        # ok: label-suite-wall-clock-time-budget
        a = self._clock() - other
        # ok: label-suite-wall-clock-time-budget
        b = self._timer() - self._timer()
        # ok: label-suite-wall-clock-time-budget
        return a, b, self._clock().astimezone() >= self._expires_at
