import { avatarPng } from "../shared/avatar-image.ts";
import { expect, test } from "../shared/fixtures/index.ts";

const AVATAR_PATH = "/api/v1/current-profile-avatar";
const MIB = 1024 * 1024;

// Traces of this authenticated HTTP journey would contain credentials and cookies.
test.use({ trace: "off" });

test("the public avatar endpoint accepts 5 MiB, preserves the PNG, and enforces both size limits", async ({
  request,
}) => {
  const email = process.env.E2E_AVATAR_EMAIL;
  const password = process.env.E2E_AVATAR_PASSWORD;
  if (!email || !password)
    throw new Error("The avatar journey requires its disposable member credentials.");
  const login = await request.post("/api/v1/sessions", { data: { email, password } });
  expect(login.status()).toBe(201);
  const csrf = (await request.storageState()).cookies.find(
    (cookie) => cookie.name === "__Host-ls_csrf",
  )?.value;
  if (!csrf) throw new Error("The session did not issue a CSRF cookie.");
  const headers = { "X-CSRF-Token": csrf };

  function upload(buffer: Buffer, contactInfo = "") {
    return request.put(AVATAR_PATH, {
      headers,
      multipart: {
        name: "Avatar Member",
        contactInfo,
        avatarAction: "replace",
        avatar: { name: "boundary.png", mimeType: "image/png", buffer },
      },
    });
  }

  const original = avatarPng(1, 5 * MIB);
  const saved = await upload(original);
  expect(saved.status()).toBe(200);
  const body: unknown = await saved.json();
  if (
    !body ||
    typeof body !== "object" ||
    !("data" in body) ||
    !body.data ||
    typeof body.data !== "object" ||
    !("avatarUrl" in body.data)
  ) {
    throw new Error("The profile response is missing its avatar URL.");
  }
  const version = body.data.avatarUrl;
  if (
    typeof version !== "string" ||
    !/^\/api\/v1\/current-profile-avatar\?v=[a-f0-9]{64}$/.test(version)
  ) {
    throw new Error("Expected a version URL for the current account's avatar.");
  }
  const download = await request.get(version);
  // The backend sets nosniff on the file as well; the entry's own line is the only one sent.
  const nosniff = download
    .headersArray()
    .filter(({ name }) => name.toLowerCase() === "x-content-type-options");
  expect(nosniff.map(({ value }) => value)).toEqual(["nosniff"]);
  expect(download.status()).toBe(200);
  expect(download.headers()["content-type"]).toBe("image/png");
  const bytes = await download.body();
  expect(bytes.length).toBe(5_242_880);
  expect(bytes.equals(original), "downloaded bytes match the uploaded PNG").toBe(true);

  const invalidFile = await upload(avatarPng(1, 5 * MIB + 1));
  expect(invalidFile.status()).toBe(422);
  expect(await invalidFile.json()).toMatchObject({ code: "VALIDATION_FAILED" });

  const oversizedForm = await upload(original, "a".repeat(MIB));
  expect(oversizedForm.status()).toBe(413);
  expect(oversizedForm.headers()["content-type"]).toContain("text/html");
  const preserved = await request.get(version);
  expect(preserved.status()).toBe(200);
  expect((await preserved.body()).equals(original), "both rejected writes preserve the PNG").toBe(
    true,
  );
});
