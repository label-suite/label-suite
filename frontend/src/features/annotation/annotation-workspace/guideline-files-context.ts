/**
 * How a row of the files says that it was pressed: the same rows are in the
 * right column and in the phone's drawer, and the layer that opens a file is
 * around both (annotation-workspace-instructions ui-design §元件樹).
 */
import { createContext } from "react";

import type {
  GuidelineFileData,
  ReviewGuidelineGroupDataGroup,
} from "@/api/generated/label-suite.schemas";

/** Whom instructions are for. */
export type GuidelineGroup = ReviewGuidelineGroupDataGroup;

/** A file of the instructions; a reviewer has two groups of them, which both count from 0. */
export interface GuidelineFile extends GuidelineFileData {
  /** Its group; absent where there is one only. */
  group?: GuidelineGroup;
}

/**
 * Opens a file of the instructions; nothing does outside of the layer. The row
 * that was pressed gets the focus back: Safari gives a pressed button none.
 */
export const OpenGuidelineFile = createContext<(file: GuidelineFile, row: HTMLElement) => void>(
  () => undefined,
);

/**
 * True while he has to read the instructions first: that time is no time he
 * looked at the item (spec 04-02 §耗時 第 2 條).
 */
export const IsReadingFirst = createContext(false);

/** How a file is shown; `other` cannot be. */
export type GuidelineFileKind = "image" | "pdf" | "markdown" | "other";

const KINDS: Readonly<Record<GuidelineFileData["mediaType"], GuidelineFileKind>> = {
  "application/pdf": "pdf",
  "image/png": "image",
  "image/jpeg": "image",
  "image/webp": "image",
  "text/markdown": "markdown",
  "application/octet-stream": "other",
};

/** How a file is shown, by the type the platform gives it. */
export function kindOf({ mediaType }: GuidelineFileData): GuidelineFileKind {
  return KINDS[mediaType];
}
