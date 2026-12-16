/**
 * Step four's state (design D4; ui-design §狀態管理): each group's guideline
 * text and attachments (the `File` and its kind, in the order added) and
 * whether the guideline is forced before annotating. The files are checked
 * with `admitAttachments` before they get here.
 */
import { useSyncExternalStore } from "react";

import { createSliceStore } from "../slice-store";
import { extensionOf } from "./attachment-rules";

/** The two guideline groups. */
export type GuidelineGroupKey = "annotator" | "reviewer";

/** The kind shown on an attachment's tag. */
export type GuidelineFileKind = "pdf" | "image" | "markdown";

/** One attachment row. */
export interface GuidelineFile {
  /** The row's id. */
  id: string;
  /** The file itself. */
  file: File;
  /** Its kind, from the extension. */
  kind: GuidelineFileKind;
}

/** One group's text and attachments. */
export interface GuidelineGroup {
  /** The guideline text as typed. */
  text: string;
  /** The attachments, in the order added. */
  files: readonly GuidelineFile[];
}

/** Step four's content. */
export interface GuidelinesState {
  /** For annotators. */
  annotator: GuidelineGroup;
  /** For reviewers. */
  reviewer: GuidelineGroup;
  /** Show the guideline before annotating starts; off at first (S197). */
  forceDisplay: boolean;
}

const EMPTY_GROUP: GuidelineGroup = { text: "", files: [] };

const INITIAL: GuidelinesState = {
  annotator: EMPTY_GROUP,
  reviewer: EMPTY_GROUP,
  forceDisplay: false,
};

const store = createSliceStore(INITIAL);
let nextId = 0;

function kindOf(name: string): GuidelineFileKind {
  const extension = extensionOf(name);
  if (extension === "pdf") return "pdf";
  return extension === "md" || extension === "markdown" ? "markdown" : "image";
}

function changeGroup(key: GuidelineGroupKey, change: (group: GuidelineGroup) => GuidelineGroup) {
  store.set((current) => ({ ...current, [key]: change(current[key]) }));
}

/** The current content. */
export const getGuidelinesState = store.get;

/** Subscribes to changes; returns the unsubscribe function. */
export const subscribeGuidelines = store.subscribe;

/** The content, re-rendering on every change. */
export function useGuidelinesState(): GuidelinesState {
  return useSyncExternalStore(store.subscribe, store.get);
}

/** Sets a group's guideline text as typed; it is never cut. */
export function setGuidelineText(key: GuidelineGroupKey, text: string): void {
  changeGroup(key, (group) => ({ ...group, text }));
}

/** Adds files already admitted to a group, in order; same names each get a row. */
export function addGuidelineFiles(key: GuidelineGroupKey, files: readonly File[]): void {
  if (files.length === 0) return;
  const added = files.map((file): GuidelineFile => {
    nextId += 1;
    return { id: `guideline-${String(nextId)}`, file, kind: kindOf(file.name) };
  });
  changeGroup(key, (group) => ({ ...group, files: [...group.files, ...added] }));
}

/** Removes one attachment row. */
export function removeGuidelineFile(key: GuidelineGroupKey, id: string): void {
  changeGroup(key, (group) => ({
    ...group,
    files: group.files.filter((entry) => entry.id !== id),
  }));
}

/** Turns force display on or off. */
export function setForceDisplay(forceDisplay: boolean): void {
  store.set((current) => ({ ...current, forceDisplay }));
}

/** True with any text, any attachment, or force display on. */
export function isGuidelinesDirty(): boolean {
  const { annotator, reviewer, forceDisplay } = store.get();
  return (
    [annotator, reviewer].some((group) => group.text !== "" || group.files.length > 0) ||
    forceDisplay
  );
}

/** Puts a reload's step four back: its texts, switch and the files that read back, in order. */
export function restoreGuidelines(
  saved: { annotatorText: string; reviewerText: string; forceDisplay: boolean },
  files: { annotator: readonly File[]; reviewer: readonly File[] },
): void {
  store.set(() => ({
    annotator: { text: saved.annotatorText, files: [] },
    reviewer: { text: saved.reviewerText, files: [] },
    forceDisplay: saved.forceDisplay,
  }));
  addGuidelineFiles("annotator", files.annotator);
  addGuidelineFiles("reviewer", files.reviewer);
}

/** Back to the start. */
export const clearGuidelines = store.reset;
