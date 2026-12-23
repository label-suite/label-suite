/**
 * An answer as the platform has it (annotation-submission api-contract §一筆作答,
 * §getAnnotationWorkspaceItem). The two writes send its outputs and the item
 * gives them back. These are the workspace's own types until the generated
 * client has them (tasks 8.1).
 */
import type { StoredValue } from "../answering/answer-values";

/** One output type's answer; the whole answer has one per output type, in the settings' order. */
export interface StoredOutput {
  /** The output type's key. */
  outputType: string;
  /** What was answered; null when nothing was. */
  value: StoredValue | null;
  /** 「無法判定」 is ticked. */
  bypassed: boolean;
  /** Why it is; empty when it is not, or when no reason was given yet. */
  bypassReason: string;
}

/** Where an answer stands: nobody saved it, a draft, or submitted. */
export type StoredStatus = "pending" | "saved" | "submitted";

/** His own answer to an item, as it is read back. */
export interface StoredAnswer {
  /** Names this version; every write sends it back. There is one when nothing is stored, too. */
  revision: string;
  status: StoredStatus;
  /** When it was last written, an ISO 8601 instant; null while it is `pending`. */
  savedAt: string | null;
  /** The whole answer; null while it is `pending`. */
  outputs: readonly StoredOutput[] | null;
  /** Before it is submitted: whether he may change it afterwards. After it: whether he may now. */
  changeableAfterSubmission: boolean;
}
