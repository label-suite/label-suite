/**
 * The helper command that gives a task its team (shared/task_db.py `add-team`, #1353). It opens no
 * page: it is a spec because only the e2e parts have both the backend's packages and a migrated
 * database, which the static checks do not. The rows are read straight from this run's file, by the
 * random Emails and the task of the test, so other journeys do not disturb it.
 */
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { inspect } from "node:util";

import { createAccount, newPerson, type TestAccount } from "../shared/accounts.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { SQLITE_PATH } from "../shared/run-paths.ts";
import { createTask, runHelper } from "../shared/tasks.ts";

/** A person as `add-team` reads it. */
interface Person {
  email: string;
  name: string;
  role: string;
  password: string;
}

function person(name: string, role: string): Person {
  const { passphrase, ...rest } = newPerson({ name });
  return { ...rest, role, password: passphrase };
}

/** Runs `add-team` for `people`. */
function addTeam(taskId: string, people: readonly Person[], env: NodeJS.ProcessEnv = {}): unknown {
  return runHelper(["add-team", "--task", taskId], JSON.stringify(people), env);
}

/** The whole error of a run that has to fail: its message, output and every property. */
function failureOf(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    return inspect(error, { depth: 5, maxStringLength: null, maxArrayLength: null });
  }
  throw new Error("add-team succeeded, and it should have failed.");
}

/** What the database holds of the task, its members and the accounts with these Emails. */
function stored(taskId: string, emails: readonly string[]) {
  const db = new DatabaseSync(SQLITE_PATH, { readOnly: true });
  try {
    const id = taskId.replaceAll("-", "");
    const marks = emails.map(() => "?").join(", ");
    return {
      task: db.prepare("SELECT * FROM task WHERE id = ?").all(id),
      members: db.prepare("SELECT * FROM task_membership WHERE task_id = ? ORDER BY id").all(id),
      accounts: db
        .prepare(`SELECT * FROM users WHERE email IN (${marks}) ORDER BY created_at`)
        .all(...emails)
        // Not the password hash: a failing comparison would print it.
        .map(({ hashed_password: _, ...row }) => row),
    };
  } finally {
    db.close();
  }
}

function newTask(): { leader: TestAccount; taskId: string } {
  const leader = createAccount({ name: "團隊指令負責人" });
  const task = createTask({
    creator: leader,
    name: `團隊指令 ${randomUUID()}`,
    members: [{ account: leader, role: "project_leader" }],
  });
  return { leader, taskId: task.id };
}

test("a team whose second person fails leaves nothing behind and names the step", () => {
  const { leader, taskId } = newTask();
  const first = person("第一位", "annotator");
  // The last write of the second person: the first one's rows and her own account are flushed.
  const second = person("第二位", "no_such_role");
  const emails = [leader.email, first.email, second.email];
  const before = stored(taskId, emails);
  expect(before.task).toHaveLength(1);
  expect(before.members).toHaveLength(1);
  expect(before.accounts).toHaveLength(1);

  const failure = failureOf(() => addTeam(taskId, [first, second]));

  expect(failure).toContain(
    `add-team failed at: making ${second.email} a member of the task as no_such_role`,
  );
  for (const { password } of [first, second]) expect(failure).not.toContain(password);
  expect(failure).not.toContain("$argon2");
  expect(stored(taskId, emails)).toEqual(before);
});

test("a task that does not exist is named with the step that looked for it", () => {
  const missing = randomUUID();
  const someone = person("沒有任務的人", "annotator");

  const failure = failureOf(() => addTeam(missing, [someone]));

  expect(failure).toContain(
    `add-team failed at: finding the task ${missing}: no task with that id`,
  );
  expect(failure).not.toContain(someone.password);
  expect(stored(missing, [someone.email]).accounts).toEqual([]);
});

test("a Chinese name is stored as sent where Python's default encoding is not UTF-8", () => {
  const { taskId } = newTask();
  const people = [person("王小明", "annotator"), person("測試仲裁者", "reviewer")];

  // As on Windows: no UTF-8 mode, and standard input decoded with a one-byte code page.
  addTeam(taskId, people, {
    PYTHONUTF8: "0",
    PYTHONCOERCECLOCALE: "0",
    LC_ALL: "C",
    PYTHONIOENCODING: "cp1252:replace",
  });

  const { accounts, members } = stored(
    taskId,
    people.map(({ email }) => email),
  );
  expect(accounts.map(({ name }) => name)).toEqual(["王小明", "測試仲裁者"]);
  expect(members).toHaveLength(3);
});
