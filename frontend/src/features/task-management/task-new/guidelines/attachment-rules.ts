/**
 * Step four's pure checks (design D7; clarification Q12, P4, P5): which of
 * the chosen files join a guideline group, and whether a guideline text is
 * over its limit. Only the extension and the size are looked at; a header
 * that does not match its extension is the platform's to refuse. The limits
 * come from the creation options (Hard Rule 5).
 */

/** Why a file was kept out of a group. */
export type AttachmentRejectReason = "format" | "size" | "count";

/** One file kept out, by name, with its reason. */
export interface RejectedAttachment {
  /** The file's name as chosen. */
  name: string;
  /** Why it was kept out. */
  reason: AttachmentRejectReason;
}

/** What one selection amounts to. */
export interface AdmittedAttachments {
  /** The files that join the group, in the order chosen. */
  accepted: File[];
  /** The files kept out, in the order chosen. */
  rejected: RejectedAttachment[];
}

/** The limits a group's attachments are checked against. */
export interface AttachmentLimits {
  /** The largest file, in bytes (`limits.guidelineAttachmentMaxBytes`). */
  maxBytes: number;
  /** The most files one group may hold (`limits.guidelineAttachmentsMaxCount`). */
  maxCount: number;
}

/** The extensions a guideline attachment may have, lower case (P4). */
export const ATTACHMENT_EXTENSIONS: readonly string[] = [
  "pdf",
  "png",
  "jpg",
  "jpeg",
  "webp",
  "md",
  "markdown",
];

/** The lower-case extension after the last dot; empty without one. */
export function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot < 0 ? "" : name.slice(dot + 1).toLowerCase();
}

/** The kind shown on an attachment's tag. */
export type GuidelineFileKind = "pdf" | "image" | "markdown";

/** The kind of an attachment named `name`, from its extension. */
export function attachmentKind(name: string): GuidelineFileKind {
  const extension = extensionOf(name);
  if (extension === "pdf") return "pdf";
  return extension === "md" || extension === "markdown" ? "markdown" : "image";
}

function reasonFor(file: File, limits: AttachmentLimits): AttachmentRejectReason | null {
  // An empty file counts as an unsupported format (P5), as it does on the platform.
  if (!ATTACHMENT_EXTENSIONS.includes(extensionOf(file.name)) || file.size === 0) return "format";
  return file.size > limits.maxBytes ? "size" : null;
}

/**
 * Checks the chosen files one by one against a group already holding
 * `existing`: a good file joins until the group is full, and every good file
 * after that is `count`. Files with the same name each join.
 */
export function admitAttachments(
  existing: readonly File[],
  incoming: readonly File[],
  limits: AttachmentLimits,
): AdmittedAttachments {
  const accepted: File[] = [];
  const rejected: RejectedAttachment[] = [];
  for (const file of incoming) {
    const reason = reasonFor(file, limits);
    if (reason !== null) rejected.push({ name: file.name, reason });
    else if (existing.length + accepted.length >= limits.maxCount) {
      rejected.push({ name: file.name, reason: "count" });
    } else accepted.push(file);
  }
  return { accepted, rejected };
}

/** How many characters a guideline text has, counted in code points as the platform does. */
export function guidelineLength(text: string): number {
  return Array.from(text).length;
}

/** True when a guideline text has more than `max` characters. */
export function guidelineTextTooLong(text: string, max: number): boolean {
  return guidelineLength(text) > max;
}
