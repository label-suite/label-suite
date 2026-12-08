/**
 * Every whitelisted key has its words in both languages (role-settings
 * ui-design §資料來源: a missing description or name fails here instead of
 * falling back to the raw key on screen).
 */
import { describe, expect, it } from "vitest";

import en from "@/lib/i18n/locales/en/admin.json";
import zhTW from "@/lib/i18n/locales/zh-TW/admin.json";
import { isRecord } from "@/lib/type-guards";

import {
  PERMISSION_LABEL_IDS,
  isKnownPermissionKey,
  permissionDescriptionKey,
  permissionNameKey,
  roleNameKey,
  sectionTitleKey,
} from "./matrix-labels";

/** The string at dotted `path` in `tree`, or undefined. */
function lookup(tree: unknown, path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>((node, part) => (isRecord(node) ? node[part] : undefined), tree);
}

const LOCALES = [
  ["zh-TW", zhTW],
  ["en", en],
] as const;

describe("matrix labels", () => {
  it("lists the 24 whitelisted keys", () => {
    expect(Object.keys(PERMISSION_LABEL_IDS)).toHaveLength(24);
  });

  it.each(LOCALES)("has a description and a name for every key in %s", (_language, tree) => {
    const missing = Object.keys(PERMISSION_LABEL_IDS).flatMap((key) =>
      [permissionDescriptionKey(key), permissionNameKey(key)].filter((path) => {
        const value = path === null ? undefined : lookup(tree, path);
        return typeof value !== "string" || value === "";
      }),
    );
    expect(missing).toEqual([]);
  });

  it.each(LOCALES)("names the five roles and six sections in %s", (_language, tree) => {
    for (const role of [
      "user",
      "super_admin",
      "project_leader",
      "reviewer",
      "annotator",
    ] as const) {
      expect(typeof lookup(tree, roleNameKey(role))).toBe("string");
    }
    for (const section of [
      "account",
      "dashboard",
      "task_management",
      "annotation",
      "dataset",
      "admin",
    ] as const) {
      expect(typeof lookup(tree, sectionTitleKey(section))).toBe("string");
    }
  });

  it("has no words for a key outside the whitelist", () => {
    expect(isKnownPermissionKey("dataset.delete")).toBe(false);
    expect(permissionDescriptionKey("dataset.delete")).toBeNull();
    expect(permissionNameKey("toString")).toBeNull();
  });
});
