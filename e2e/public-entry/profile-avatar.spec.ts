import { crc32, deflateSync } from "node:zlib";

import { expect, test } from "../shared/fixtures/index.ts";

const AVATAR_PATH = "/api/v1/current-profile-avatar";
const MIB = 1024 * 1024;

/** Encode the length and CRC surrounding a PNG chunk's type and data. */
function chunk(type: string, data: Buffer): Buffer {
  const result = Buffer.alloc(12 + data.length);
  result.writeUInt32BE(data.length);
  result.write(type, 4, 4, "ascii");
  data.copy(result, 8);
  result.writeUInt32BE(crc32(result.subarray(4, 8 + data.length)), 8 + data.length);
  return result;
}

/** A 1 × 1 grayscale PNG, padded inside the file with a private ancillary chunk. */
function png(size: number): Buffer {
  const dimensions = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0]);
  const start = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", dimensions)]);
  const end = Buffer.concat([
    chunk("IDAT", deflateSync(Buffer.from([0, 127]))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  return Buffer.concat([
    start,
    chunk("paDd", Buffer.alloc(size - start.length - end.length - 12)),
    end,
  ]);
}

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

  const original = png(5 * MIB);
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
  expect(download.status()).toBe(200);
  expect(download.headers()["content-type"]).toBe("image/png");
  const bytes = await download.body();
  expect(bytes.length).toBe(5_242_880);
  expect(bytes.equals(original), "downloaded bytes match the uploaded PNG").toBe(true);

  const invalidFile = await upload(png(5 * MIB + 1));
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
