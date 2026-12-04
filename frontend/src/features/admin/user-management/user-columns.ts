/** The account table's columns, in order (ui-design §版面與控制項對照 帳號表格). */
export const USER_COLUMNS = ["name", "email", "role", "status", "createdAt", "actions"] as const;

export type UserColumn = (typeof USER_COLUMNS)[number];
