// people.mjs — the seven fixed accounts of the QA environment and their passwords (#1489).
//
// The passwords are made on this machine and kept in one file under the gitignored home
// directory, readable by its owner only. No command prints them, and everything that is written
// for people to read goes through `redact` first.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

import { RefusedError } from "./settings.mjs";

/** The people, in the order their accounts are made. `key` is what --role takes. */
export const PEOPLE = [
  { key: "admin", name: "QA 管理員", role: "管理員", email: "qa-admin@example.com" },
  { key: "leader", name: "QA 專案負責人", role: "專案負責人", email: "qa-leader@example.com" },
  {
    key: "annotator-a",
    name: "QA 標記員甲",
    role: "標記員",
    email: "qa-annotator-a@example.com",
    answers: "a",
  },
  {
    key: "annotator-b",
    name: "QA 標記員乙",
    role: "標記員",
    email: "qa-annotator-b@example.com",
    answers: "b",
  },
  {
    key: "annotator-c",
    name: "QA 標記員丙",
    role: "標記員",
    email: "qa-annotator-c@example.com",
    answers: "c",
  },
  { key: "reviewer", name: "QA 審核員", role: "審核員", email: "qa-reviewer@example.com" },
  {
    key: "arbiter",
    name: "QA 仲裁者",
    role: "審核員（兼仲裁者）",
    email: "qa-arbiter@example.com",
  },
];

/** The person called `key`. */
export function personOf(key) {
  const person = PEOPLE.find((each) => each.key === key);
  if (person === undefined) {
    throw new RefusedError(
      `沒有「${key}」這個角色。可用的是：${PEOPLE.map((p) => p.key).join("、")}。`,
    );
  }
  return person;
}

/** A password that meets the platform's policy. */
export function newPassphrase() {
  return `Aa1${randomBytes(18).toString("base64url")}`;
}

/** The stored passwords by person, or none. */
export function readPassphrases(settings) {
  if (!existsSync(settings.accountsPath)) return {};
  return JSON.parse(readFileSync(settings.accountsPath, "utf8"));
}

/** The stored password of `key`, made and stored now when there is none. */
export function passphraseOf(settings, key) {
  const stored = readPassphrases(settings);
  if (stored[key] === undefined) {
    stored[key] = newPassphrase();
    writeFileSync(settings.accountsPath, `${JSON.stringify(stored, null, 2)}\n`, { mode: 0o600 });
  }
  return stored[key];
}

/** `text` without any stored password, and without what a one-time link carries. */
export function redact(text, passphrases) {
  let clean = String(text);
  for (const secret of Object.values(passphrases)) clean = clean.replaceAll(secret, "（密碼）");
  return clean.replace(/([#?&](?:token|taskInvitation)=)[A-Za-z0-9_.~%-]+/g, "$1（連結代碼）");
}
