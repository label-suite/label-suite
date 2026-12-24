/**
 * The words of the disable and remove confirmation (approved screen 7;
 * ui-design §文案「成員管理」, W7; spec task-members 「確認視窗的內文依角色、動作
 * 與試算結果」; clarification Q5, Q13). Pure: it picks language-file keys and
 * their values from the role, the action, the impact check and the stored
 * minimum annotators; the dialog translates them. A count of 0 leaves out
 * the 「{n} 筆…」 sentence; removing a reviewer with nothing pending says the
 * roster consequence on its own. Removing an invitation has a sentence of its
 * own ({@link invitationRemovalCopy}).
 */
import type {
  TaskMemberDataTaskRole,
  TaskMembershipImpactData,
} from "@/api/generated/label-suite.schemas";

/** Disable or remove. */
export type MemberDialogAction = "disable" | "remove";

/** One sentence: a key under `members` and its values. */
export interface CopyLine {
  /** The key under the `members` namespace prefix. */
  key: string;
  /** Its values. */
  values?: Readonly<Record<string, string | number>>;
}

/** What the dialog says. */
export interface MemberActionCopy {
  /** The title. */
  title: CopyLine;
  /** The consequences, in order. */
  body: CopyLine[];
  /** The warnings that do not block the action. */
  warnings: CopyLine[];
  /** The confirm button. */
  confirm: CopyLine;
}

/** What the copy is built from. */
export interface MemberActionCopyInput {
  /** Disable or remove. */
  action: MemberDialogAction;
  /** The row's task role. */
  role: TaskMemberDataTaskRole;
  /** The row's name, as shown in the list. */
  name: string;
  /** The role's name in the interface language. */
  roleName: string;
  /** The impact check. */
  impact: TaskMembershipImpactData;
  /** The stored minimum annotators (`getTaskSettingsDetail` `sampling.minAnnotators`). */
  minAnnotators: number;
}

const DIALOG = "members.dialog";

function line(key: string, values?: Readonly<Record<string, string | number>>): CopyLine {
  return values === undefined ? { key: `${DIALOG}.${key}` } : { key: `${DIALOG}.${key}`, values };
}

function annotatorBody(action: MemberDialogAction, open: number): CopyLine[] {
  return [
    line("annotatorKept"),
    ...(open > 0 ? [line("annotatorOpen", { count: open })] : []),
    line(action === "disable" ? "noTakeBack" : "otherRoles"),
  ];
}

function reviewerBody(action: MemberDialogAction, pending: number): CopyLine[] {
  if (action === "disable") {
    return [
      line("reviewerKept"),
      ...(pending > 0 ? [line("reviewerPendingDisable", { count: pending })] : []),
      line("reviewerOffWhileDisabled"),
    ];
  }
  return [
    line("reviewerKept"),
    pending > 0 ? line("reviewerPendingRemove", { count: pending }) : line("reviewerOffRoster"),
    line("otherRoles"),
  ];
}

function bodyOf(input: MemberActionCopyInput): CopyLine[] {
  switch (input.role) {
    case "annotator":
      return annotatorBody(input.action, input.impact.openAnnotations);
    case "reviewer":
      return reviewerBody(input.action, input.impact.pendingReviews);
    default:
      // A project leader holds no annotation or review work; only the roles note applies.
      return input.action === "remove" ? [line("otherRoles")] : [];
  }
}

function warningsOf(input: MemberActionCopyInput): CopyLine[] {
  const suffix = input.action === "disable" ? "Disable" : "Remove";
  const warnings: CopyLine[] = [];
  if (input.impact.annotatorShortfall) {
    warnings.push(line(`annotatorShortfall${suffix}`, { min: input.minAnnotators }));
  }
  if (input.impact.reviewerShortfall) warnings.push(line(`reviewerShortfall${suffix}`));
  return warnings;
}

/** The dialog's title, consequences, warnings and confirm button for `input`. */
export function memberActionCopy(input: MemberActionCopyInput): MemberActionCopy {
  const names = { name: input.name, role: input.roleName };
  return {
    title: line(input.action === "disable" ? "disableTitle" : "removeTitle", names),
    body: bodyOf(input),
    warnings: warningsOf(input),
    confirm: line(input.action),
  };
}

/** What the copy of removing an invitation is built from. */
export interface InvitationRemovalCopyInput {
  /** The invited address, which is also the row's name. */
  email: string;
  /** The role's name in the interface language, for the title. */
  roleName: string;
  /** The role as the sentence writes it: lower case in English. */
  roleInSentence: string;
}

/**
 * The confirmation of removing an invitation nobody has accepted, expired or
 * not (spec 03-03 §移除與停用的後果 第 9 條): an invitation holds no work, so
 * nothing is said about work or about too few people.
 */
export function invitationRemovalCopy(input: InvitationRemovalCopyInput): MemberActionCopy {
  const { email, roleName, roleInSentence } = input;
  return {
    title: line("removeTitle", { name: email, role: roleName }),
    body: [line("invitation", { email, role: roleInSentence })],
    warnings: [],
    confirm: line("remove"),
  };
}
