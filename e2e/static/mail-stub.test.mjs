// The mail stub of the e2e run (self-register design D14): it stands in for
// the mail provider's `POST /emails` and lets journeys read what was sent.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { createMailStub } from "../shared/mail-stub/server.ts";

describe("the mail stub", () => {
  const stub = createMailStub();
  let origin = "";

  before(async () => {
    await new Promise((resolve) => stub.listen(0, "::", () => resolve(undefined)));
    const address = stub.address();
    assert.ok(address !== null && typeof address === "object");
    origin = `http://[::1]${[":", String(address.port)].join("")}`;
  });

  after(async () => {
    await new Promise((resolve) => stub.close(() => resolve(undefined)));
  });

  it("answers the readiness check", async () => {
    const response = await fetch(`${origin}/health`);
    assert.equal(response.status, 200);
  });

  it("accepts a mail with 200 and an id, and returns it to its recipient only", async () => {
    const mail = { from: "a@example.com", to: ["b@example.com"], subject: "s", text: "t" };
    const sent = await fetch(`${origin}/emails`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(mail),
    });
    assert.equal(sent.status, 200);
    const accepted = await sent.json();
    assert.equal(typeof accepted.id, "string");
    assert.ok(accepted.id.length > 0);

    const mine = await (await fetch(`${origin}/messages?to=b%40example.com`)).json();
    assert.deepEqual(mine, [mail]);
    const others = await (await fetch(`${origin}/messages?to=c%40example.com`)).json();
    assert.deepEqual(others, []);
  });

  it("refuses with 500 and keeps nothing when a recipient starts with the failure prefix", async () => {
    const mail = {
      from: "a@example.com",
      to: ["mail-fail-x@example.com"],
      subject: "s",
      text: "t",
    };
    const sent = await fetch(`${origin}/emails`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(mail),
    });
    assert.equal(sent.status, 500);
    const kept = await (await fetch(`${origin}/messages?to=mail-fail-x%40example.com`)).json();
    assert.deepEqual(kept, []);
  });

  it("rejects a body that is not JSON", async () => {
    const sent = await fetch(`${origin}/emails`, { method: "POST", body: "not json" });
    assert.equal(sent.status, 400);
  });

  it("answers 404 for anything else", async () => {
    assert.equal((await fetch(`${origin}/elsewhere`)).status, 404);
  });
});
