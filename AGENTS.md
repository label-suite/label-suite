# AGENTS.md

The single rule source for every coding agent working in this repository (Claude Code, Codex, and others). `CLAUDE.md` imports this file and adds only Claude-specific rules; nothing here is repeated there.

## Hard Rules

1. **Issue first** — no implementation starts without an open issue that lists the work.
2. **No commits to `main`** — branch first (`<type>/<short-description>`, lowercase, `-` separated, e.g. `docs/agent-rules`), then open a pull request.
3. **No `pip install` / `npm install`** — use `uv add` for Python and `pnpm add` for JavaScript so lockfiles stay in sync.
4. **No version bumps** — do not change the version in `CITATION.cff`, `backend/pyproject.toml`, or `frontend/package.json`. The only exception is the `chore(release)` commit described in [docs/development/workflow/commit-and-release.md](docs/development/workflow/commit-and-release.md).
5. **No hardcoded task logic** — task types are config-driven; adding one must not require changing core code.
6. **No test-set answer exposure** — anything an annotator can reach must never include ground-truth answers.
7. **No `any` in TypeScript**, and **no `allow_origins=["*"]`** in CORS — list origins explicitly.
8. **No hardcoded secrets** — API keys and tokens come from environment variables.
9. **No unvalidated input** — validate and sanitize every user input before it reaches a query, a template, or a response, so SQL injection and XSS have nowhere to land.
10. **No unconfirmed destructive commands** — `rm -rf`, `git reset --hard`, `git push --force`, `git branch -D` need the maintainer's explicit confirmation first.

## Development Workflow

Every change follows the same four steps:

1. **Open an issue before implementing.** The issue lists every work item as a checkbox.
2. **Split large work into parent and child issues.** The parent's Issue Type is `Epic`; children are `Task`, `Bug`, or `Feature`. The parent lists its children and links them as GitHub sub-issues. Do not add words like "parent" to the title — the `Epic` type and the progress badge identify it.
3. **Tick every item when it is done.** Go back to the issue and check each item off, and do the same for the PR's Test Plan. An unchecked item means the work is not finished. When a child issue is done, also tick its item in the parent Epic's body.
4. **Close the issue only after the PR is merged.** The PR body says `Closes #N`.

### Issue types and titles

| Situation | Issue Type | Label | Title |
|-----------|-----------|-------|-------|
| Bug, failing test, or error still unresolved after 2 retries | Bug | `bug` | `[Bug] <component>: <中文描述>` |
| New feature, workflow, page, or module | Feature | `feature` | `[Feature] <scope>: <中文描述>` |
| Change to an existing feature's behavior or screen | Feature | `enhancement` | `[Enhancement] <scope>: <中文描述>` |
| Work blocked by an unclear or missing requirement | Task | `task` | `[Task] <scope>: <中文描述>` |
| UI or styling change or defect | Feature | `ui` | `[UI] <scope>: <中文描述>` |
| Technical uncertainty blocking implementation | Task | `spike` | `[Spike] <scope>: <中文描述>` |
| Missing or incorrect documentation | Task | `docs` | `[Docs] <scope>: <中文描述>` |
| Usage question | Task | `question` | `[Question] <scope>: <中文描述>` |
| Production or staging incident | Bug | `incident` | `[Incident] <scope>: <中文描述>` |

Ready-to-copy `gh issue create` commands for each type are in [.github/issue-templates.md](.github/issue-templates.md).

**Security findings:** Critical or High vulnerabilities never go into a public issue. Report `SECURITY ESCALATION REQUIRED` to the maintainer with only the affected area and urgency, and wait for a private advisory. Medium and Low findings may be filed as normal Bug issues.

## Project Board and Dispatch

The organization project **Label Suite** (https://github.com/orgs/label-suite/projects/1) is the only record of an issue's state. Its `Status` field moves Todo → Ready → In Progress → In Review → Done. No labels track state.

- **Ready gate.** Only the maintainer moves an Epic to Ready. A child issue that maps to an item on its Epic's checklist counts as approved, **except when it changes a screen**: for an issue that would change `design/prototype/`, a token in `design/system/tokens/`, or any interface, the main session first compares the spec with the matching `design/prototype/` pages. A token change in `design/system/tokens/` counts as a screen change: the prototype and the frontend both render from those files. If they fully agree, with no new control and no screen-needed copy the spec leaves unfixed, the card moves to Ready with a comparison note on the issue (which pages and sections were compared, and the conclusion). If there is any gap (the spec and the prototype disagree, the prototype lacks a new control, or the screen needs copy the spec does not define word for word), only the gap is drawn as an artifact, and the card moves to Ready only after the maintainer has seen it and said it is fine. Drawing the artifact is not permission to edit `design/prototype/` or `design/system/tokens/`. New work outside any Epic checklist stays in Todo until the maintainer decides. A product-code issue over the size threshold in the Size gate below is split before it moves to Ready.
- **Prototype sync.** When a ruling says "follow the spec, differs from the prototype", the prototype follows the ruling (maintainer, 2026-12-14). In the same step as the ruling, open `[UI] <page>: 原型照 #N 裁定更新` under the same Epic, listing each gap with a link to the ruling and marking each as do or not do (a deliberate deviation from the prototype or design system, such as a front-end variant colour or font size, is listed as not done, with its reason). The ruling also states whether that [UI] issue blocks Ready; one that does not block must already exist before the card moves to Ready. When an item in the approved-exceptions table (`已核可例外`) of an archived `ui-design.md` (including one added mid-development) needs a prototype change but is missing from the page's sync issue, `ops` adds it there at archive, opening the issue if none exists. Frozen pages are out of scope: their gaps are recorded only in that approved-exceptions table, with no sync issue. The frozen list is this one: `design/prototype/pages/task-management/task-new.html` (maintainer, 2026-11-11, reconfirmed 2026-12-14). Only the maintainer adds or removes a page.
- **Size gate.** This bullet is the only place the size rule lives; other files link here.
  - *Count.* A product-code issue's size is the number of acceptance entries it covers. One entry is one data row of the `## 驗收標準` table on the `docs/specs/` page the issue implements; the header and separator rows do not count, and a row counts the same whether or not it carries a change mark. A row belongs to the `## 規格` subsection its Scenario tests. An issue that covers part of a page lists those subsections (or the rows themselves) in its body, and that list is what is counted.
  - *Threshold.* The baseline is 01-01 Login, 50 entries, which #719 delivered in one pull request. The threshold is 1.5 times the baseline: more than 75 entries means the issue is split before it moves to Ready, and the dispatcher does not claim it.
  - *How to split.* The number only triggers a split; where to cut follows the page's `## 規格` subsections. Each child takes whole subsections, together with the 驗收標準 rows, 卡控機制 and 邊界情況 entries that test them, and should land at or under the threshold. Children hang directly under the original issue's Epic (two levels, no Epic inside an Epic), are titled `[Feature] NN-NN（一）: <section>` so one page's children sort together, run their own SDD change and pull request, and are wired into the original's place in the blocked-by chain (see [Dependencies](#project-board-and-dispatch) for syncing the roadmap). The original issue is closed as not planned, naming the children that replace it, and the Epic's checklist is updated to match.
  - *Shared infrastructure first.* Infrastructure that several features share and that does not exist yet (for example mail delivery with Celery, audit records, or steps 3 and 4 of the four-step authorization order in [security-agent-rules.mdx S3](docs/development/rules/security-agent-rules.mdx#s3-授權的四段順序)) gets its own issue the first time a feature needs it, ordered before that feature by blocked-by, instead of being built inside the feature's issue. A feature issue that would introduce such infrastructure is split the same way regardless of its count.
- **Dependencies.** Record them as GitHub issue dependencies (blocked-by), not only in the issue text. A blocked-by change that alters the order of Epics or spec pages (including a split, or an inserted shared-infrastructure card) is synced to the roadmap's `## 排序依據` and its decision log in the same pull request or the one right after; a reorder inside one page that changes no ordering rule needs no sync. A child moves to Ready only when every issue blocking it is closed. The `blocked` label is reserved for external conditions, such as a directory that does not exist yet.
- **Claiming.** Before starting, move the card to In Progress and comment on the issue with the agent name and branch. Never pick up an issue that is already In Progress, unless its latest checkpoint hands it over to you.
- **Card moves.** The agent doing the work moves its card: In Progress when claiming, In Review when the PR is open, Done after the PR is merged and the issue is closed. An Epic moves to In Progress when its first child starts and to Done when its last child is done. When an issue passes from one agent to another, the card stays In Progress: the agent handing over leaves a checkpoint naming who takes over and what remains, and the agent taking over leaves a claiming checkpoint before it starts.
- **Opening issues.** Pass everything in one command: `gh issue create --type <Type> --project "Label Suite"`, plus `--parent <N>` for a child issue.
- **Sprint and milestone.** The maintainer and the maintainer's automation keep both fields; an agent never sets or changes them, even when they are still empty. An Epic gets no Sprint. Only work delivered to users carries a milestone: titles starting with `[Feature]`, `[Enhancement]`, `[UI]` or `[Bug]`, except prototype-sync issues (`原型照`) and tooling scopes (such as `hooks` or `ci`). `[Task]`, `[Docs]`, `[Spike]` and `[Question]` carry none. How to read the board and where its settings live is in [docs/development/workflow/project-board.mdx](docs/development/workflow/project-board.mdx).
- **Merging.** Pull requests are merged with merge commits only. Squash and rebase merges are disabled, and merged branches are deleted automatically.
- **Dispatch.** The `issue-dispatch` skill (`.claude/skills/issue-dispatch/SKILL.md`) works the Ready column without asking: it claims cards the same way as above, gives each issue its own worktree and branch, and merges. A documentation, tooling or `openspec/` issue gets one lead; a product-code issue has no lead, because the main session dispatches the SDD roles in turn. A card in Ready is the maintainer's standing authorization for that issue to be merged, provided that every CI check has passed and that a reviewer who did not write the change has passed it. The reviewer runs on a different model family from the author: Codex reviews a Claude-authored change, and the Claude `code-reviewer` reviews a Codex-authored change. A Codex review counts only when it comes from `codex exec` (the `codex:codex-rescue` agent); GitHub's automatic Codex review is supplementary and cannot replace it, and where the two disagree the `codex exec` review decides, but every Critical or High finding from the automatic review is either fixed or rejected with a reason written in the PR. The review result is left on the PR as a comment or review; the main session then merges it and moves the card to Done. The skill dispatches documentation, tooling, `openspec/` and product-code issues. A product-code issue runs the whole `label-suite-sdd` workflow, and two things about it differ from the rest. First, a `clarification.md` with no Q item runs through to the merge, while one that has Q items stops: the questions and a suggested answer for each are posted as a checkpoint comment, the card stays In Progress, dispatch moves to another issue, and the next cycle resumes from that checkpoint once the maintainer has replied on the issue. Second, a product-code wave carries at most two issues, and only when the backend modules (`backend/app/modules/<module>/`) and the frontend features (`frontend/src/features/<feature>/` and the page each issue touches under `frontend/src/pages/`) of the two do not overlap; if either issue needs to change the shared layer (`backend/app/core/`, `frontend/src/app/` (app shell layout, router and providers), `frontend/src/features/app-shell/`, `frontend/src/components/` (including `app-shell/`), or `frontend/src/lib/`), the two do not run in parallel. Documentation, tooling and `openspec/` waves still follow the conflict graph up to three. `docs/specs/` requirements, `docs/specs/00-prd.mdx`, `design/prototype/` and `design/system/tokens/` remain outside its scope; a product-code issue that changes a screen reaches Ready only through the Ready gate above, which is passed before the card moves (by the comparison note or by the maintainer's approval of the gap artifact), not inside a run.

### Checkpoint comments

Any agent on either platform must use this exact format for issue-dispatch checkpoint comments, and this block is its single source. The block is a verbatim literal, so its Chinese text is exempt from the English-only rule. The clarification-Q checkpoint variant is defined in `.claude/skills/issue-dispatch/SKILL.md`.

```markdown
<!-- issue-dispatch checkpoint -->
### 🤖 issue-dispatch 檢查點：<階段>

- **已完成**：…
- **已驗證**：<指令 + 結果>
- **剩下**：…
- **分支 · worktree**：`docs/…` · `.claude/worktrees/issue-N-…`
- **PR**：#…（或「未開」）
```

## SDD Workflow

Every change follows the `label-suite-sdd` schema: nine planning and implementation artifacts whose order the OpenSpec CLI enforces. A documentation or tooling change may instead pass `--schema spec-driven` and use the four-artifact flow. The schema lives in `openspec/schemas/label-suite-sdd/`; the dispatch order, the rules per artifact and the one checkpoint live in `openspec/config.yaml`.

### Roles

| Stage | Artifact or action | Agent |
|-------|--------------------|-------|
| Plan | `system-analysis.md` | `sa` |
| Plan | `system-design.md`, `ui-design.md` (parallel) | `sd`, `ui-ux` |
| Plan | `api-contract.md` | `sd` |
| Plan | `proposal.md` | `planner` |
| Plan | `clarification.md` | the main agent, in the `clarify` skill's gate mode |
| Plan | `specs/**/spec.md`, `design.md`, `tasks.md` | `planner` |
| Plan | planning review | `design-reviewer` reviews, `planner` revises |
| Apply | implementation, group by group | `backend-developer`, `frontend-developer`, `dba`, `technical-writer` |
| Apply | code review | `code-reviewer` reviews, the implementing agent fixes |
| Apply | acceptance, then the [step replay](#step-replay) | `acceptance-verifier` records, the main agent uploads |
| Archive | sync the main specs, move the change, and update spec delivery progress | `ops` |

Each role is defined in `.claude/agents/<role>.md`. On a platform with subagents, the main agent dispatches; it does not write planning artifacts itself, with `clarification.md` the one exception, and it does not change project code. On a platform without a subagent mechanism, such as Codex, the single agent plays the roles in turn instead of dispatching: before each stage it reads `.claude/agents/<role>.md` and writes only what that role allows. It never plays `code-reviewer` for its own change; that review goes to a reviewer on a different model family, as the Dispatch bullet requires.

**The SDD roles share one issue and one branch.** They all serve a single change and are dispatched in the order the schema enforces; only `system-design` and `ui-design` run at the same time, and they write different files. Do not give an SDD role its own worktree or its own issue. The separate-worktree, one-issue-each rule that `CLAUDE.md` states for parallel subagents is about splitting unrelated issues across agents, and does not apply here.

### The one checkpoint

Only one step waits for the maintainer: **after `clarification.md`**. Items that need the maintainer's decision (Q) are asked one at a time. Clear defects (P) go straight back to the agent that wrote the artifact; those are not asked.

Everything else - revising clear defects, the planning review, the code review, acceptance, archiving, the commits between stages, and the merge - runs without asking.

**Acceptance no longer stops.** `acceptance-verifier` still writes `acceptance.md` and still writes the manual acceptance steps in it - the commands to start the app, the URLs, which role to sign in as, which screens to open and what to expect. They are kept as the record to come back to when something has to be spot-checked or has gone wrong, not as a handover that waits for someone. When acceptance passes, `ops` runs `/opsx:archive` **before the merge**, so the archive move travels in the same pull request as the code and main never holds a change that is merged but not archived.

**A fault is not a checkpoint, and a fault still stops.** An ambiguous task description, a spec problem found during implementation, work outside the scope of `tasks.md`, or a failing command all stop the run. They mean the plan was wrong, and pushing through writes the wrong code.

### Step replay

Every issue that changes a screen of the product gets a step replay (maintainer, 2026-12-31): one page, recorded from the running system, on which the maintainer sees what was built and what to check. This section is the only place its rules live; other files link here.

- **Which issues.** Product-code issues whose change can be seen on a screen, from #1549 on; earlier issues are not caught up. For a backend-only, documentation or tooling issue, both places below say `不適用` with the reason.
- **What it shows.** Scenes made of steps. Every step names the role, what is done and what to see (`要看到`), and marks the place on the picture. The scenes cover the main operations of the issue, at least one that is refused or goes wrong, and a phone section when the screen has a phone layout. The page also lists what was not recorded and how to try it by hand. The words are plain Traditional Chinese for a reader who does not read code; code names stay out of them. All data is made up: no test set answer, no real person, no password.
- **Making it.** After acceptance has passed, `acceptance-verifier` writes the scenes and runs `pnpm replay <issue>`, as [its role file](.claude/agents/acceptance-verifier.md#步驟回放) describes. The page itself comes from `e2e/replay/`; an issue never makes its own.
- **Uploading.** The main session uploads it, because the verifier has no upload tool ([how](.claude/skills/issue-dispatch/SKILL.md#上傳步驟回放)). One issue has one link: a later recording updates it.
- **The link stands in two places**, the first line of the issue body and the `步驟回放` section of the PR, and is the same in both. The main session checks this before it merges; the only exception is `未上傳`, below.
- **Recording again.** When a screen shown in the replay changes after the recording, the affected scenes are recorded again and the same link is updated before the merge.
- **No upload tool.** An environment that cannot upload (Codex, for example) writes `未上傳` and the reason in both places and names the folder in a checkpoint. This does not hold the merge, but the card stays In Review after it, not Done, until a session that can upload has put the link in both places.
- **It never holds a merge for the maintainer.** The page is there to be looked at whenever the maintainer likes; the merge conditions stay as they are.

### Spec delivery progress

For product changes, `acceptance-verifier` records the affected spec pages, evidence, and remaining handoffs in `acceptance.md`. This includes source spec pages when the change takes over acceptance from another issue. The main session checks the final PR diff and acceptance evidence before merging, following the [Ops checklist](.claude/agents/ops.md#規格實作進度).

`ops` may update the implementation-progress cells of the affected module indexes in the same product PR. This permission covers only the `規格一覽` table in `docs/specs/NN-<module>/index.mdx`. When first enabling the column, `ops` may rename the existing status header to `規格狀態`, add `實作進度`, and fill unaffected rows with `尚未盤點`. Preserve existing status values, descriptions, and links, as well as content outside the table, page specs, the PRD, and the prototype. List known index changes in `tasks.md`. For additional source indexes identified from acceptance handoffs, record the evidence and paths in the acceptance report and PR body. All other edits remain subject to the task scope.

### What `/sdd` authorizes

`.claude/commands/sdd.md` is this project's own command. Running `/sdd <request>` is a maintainer request that authorizes **both planning and implementation** for that one change: the agent runs the plan stage, stops at the one checkpoint, and continues into apply after the maintainer answers, through acceptance, archiving and the merge.

The authorization lives in the command, not in `openspec/config.yaml`. `.claude/skills/openspec-propose/SKILL.md` states that project context cannot grant authorization or move the planning boundary, and `openspec update` overwrites that skill, so neither file is a place to put it. `openspec update` does not touch `.claude/commands/sdd.md`; it only rewrites or removes the `opsx/` command files it generates itself.

The authorization is per change and does not carry over. It covers the artifacts and code listed in `tasks.md` and the index updates described under [Spec delivery progress](#spec-delivery-progress):

- It does not authorize changing `docs/specs/` requirements. A decision that changes a requirement goes through `spec-writing` first, and the maintainer owns those pages.
- It does not authorize `docs/specs/00-prd.mdx`, `design/prototype/` or `design/system/tokens/`. An interface change has its own gate, and it sits before Ready, not inside a run: see the Ready gate above.
- **It does authorize merging**, once acceptance has passed and every required check is green. A card in Ready carries the same authorization for a product-code issue without `/sdd` being run, which is the Dispatch bullet above. It still does not authorize releasing or closing an issue by hand; the issue closes through the `Closes #N` in the merged pull request.
- It does not lift any Hard Rule. Issue first still applies: no `/sdd` run starts without an open issue listing the work.

Running `/opsx:propose` on its own still authorizes planning only, as that skill requires.

## Commits

Full rules: [docs/development/workflow/commit-and-release.md](docs/development/workflow/commit-and-release.md). The essentials:

- English [Conventional Commits](https://www.conventionalcommits.org/): `<type>: <imperative subject, ≤ 72 chars> (#<issue>)`.
- Types: `feat` · `fix` · `docs` · `refactor` · `test` · `chore` · `ci` · `perf` · `build`.
- A body is always present. Each bullet starts with a bold verb (`**Add**`, `**Fix**`, `**Remove**`, `**Update**`, `**Refactor**`) and explains why.
- One purpose per commit.
- AI-assisted commits end with one `Co-Authored-By` trailer naming the model, and no other AI trailers. Claude Code uses its default trailer (configured in `.claude/settings.json`). Codex uses:

  ```text
  Co-Authored-By: Codex <noreply@openai.com>
  ```

## Pull Requests

- **One purpose per PR.** If the purpose cannot be stated in one sentence without "and" or "also", split it.
- **Title:** `<type>: <中文描述>`, using a commit type from the list above.
- **Body:** fill in [.github/PULL_REQUEST_TEMPLATE.md](.github/PULL_REQUEST_TEMPLATE.md), and include `Closes #N`.

## Language Rules

| Artifact | Language |
|----------|----------|
| Code, comments, commit messages, API contracts (the machine contracts: `openapi.json`, schemas, and identifiers in code), `AGENTS.md`, `CLAUDE.md` | English only (except as the `design/prototype/` row below allows) |
| `docs/` | Traditional Chinese allowed |
| Comments in `design/prototype/` | **Exception to the first row.** Traditional Chinese allowed. Those comments mostly say which spec clause or which ruling a line implements, and the clauses themselves are in Chinese, so translating them only adds a second translation to check back against. Code and identifiers in those files stay English, by the first row. The on-screen copy is the screen's own content, in whichever language the screen shows it, and this table does not govern it. |
| `openspec/` artifacts (proposals, designs, tasks, spec deltas) | Traditional Chinese; OpenSpec structural headings (`## ADDED Requirements`, `### Requirement:`, `#### Scenario:`) and the `SHALL` / `MUST` keywords stay in English. The narrative in `api-contract.md` is Traditional Chinese; its identifiers (field names, `operationId`, error codes, example JSON) stay in English |
| Issues and PRs opened by an agent | Traditional Chinese for the body and the descriptive part of the title. The structural head (`[Bug]`, `feat:`), label names, code identifiers, file paths, commands, and verbatim error output stay in English |
| Diagnostics a hook checker prints (`scripts/check-*.sh`) | **Exception to the first row.** Traditional Chinese. These lines are read by a person, and they quote the clause they enforce — a hard rule here, a requirement in `docs/specs/` — which is itself in Chinese, so translating adds a second wording to keep in step. Code, identifiers, flags, file paths and the `PASS:`/`FAIL:`/`BLOCK:`/`NA:`/`UNKNOWN:` prefixes stay English, by the first row. `scripts/check-commit-msg.sh` predates this row and stays English; it quotes no Chinese clause. |
| Replies to the maintainer | Traditional Chinese |

## Required Behaviors

- After cloning, run `scripts/setup.sh` once and `pnpm install`. `scripts/setup.sh` enables two Git hooks: commit-msg checks every commit message against the rules in [Commits](#commits), and pre-commit does two things in order: it formats the staged files with Prettier through lint-staged (failing the commit, rather than skipping, when `pnpm install` has not been run), then hands the resulting staged snapshot to `scripts/check-changed.sh`, which routes each changed file to the checks its layer requires. `scripts/setup.sh` refuses to replace a `core.hooksPath` you set yourself, and prints how to turn each hook layer off again. The `commit-messages`, `format` and `hooks` CI jobs run the same checks on every pull request.
- Read the relevant files before changing them.
- Fix a wrong existing implementation directly when this change calls, modifies, or replaces it: fix it in the same pull request and say in the PR what was wrong, instead of working around it or adding a rule to compensate. Anything outside that code path is only reported and gets its own issue. The reasoning is in [ADR-001 D2](docs/development/adr/001-agent-engineering.mdx).
- Ask the maintainer about any decision that is theirs to make; do not proceed on an assumed default.
- If a tool call fails twice, report the exact error before trying again.
- Remove debug `print` / `console.log` before finishing.

## Agent Rules Index

The rules themselves live in this file. The documents below explain one area each — why a rule exists, worked examples, and how each is checked — and record, source clause by source clause, which parts of the reference projects were adopted, rewritten, rejected, or are still to be adopted. They share one shape, so read any of them the same way. Where a document and this file disagree, this file wins; report the discrepancy to the maintainer.

This repository has no `.claude/rules/` canon and will not get one (decided in #53). Another project's rule files are reference material only: they carry no authority here unless this file adopts them.

| Area | Document | Issue |
|------|----------|-------|
| Cross-cutting — search first, dependency direction, smallest change, no excessive abstraction, conflicts, locked scope, loud failure | [docs/development/rules/agent-rules.mdx](docs/development/rules/agent-rules.mdx) | #105 |
| Backend layering, database, background work | [docs/development/rules/backend-agent-rules.mdx](docs/development/rules/backend-agent-rules.mdx) | #106 |
| Authorization, answer isolation, config-driven boundaries | [docs/development/rules/security-agent-rules.mdx](docs/development/rules/security-agent-rules.mdx) | #107 |
| API contract sync, single frontend client | [docs/development/rules/api-agent-rules.mdx](docs/development/rules/api-agent-rules.mdx) | #108 |
| Frontend dependency direction, type safety, shared UI | [docs/development/rules/frontend-agent-rules.mdx](docs/development/rules/frontend-agent-rules.mdx) | #109 |
| Test layers, dual-database verification, delivery evidence | [docs/development/rules/testing-agent-rules.mdx](docs/development/rules/testing-agent-rules.mdx) | #110 |

All six documents now exist, but most of their rules are not being checked. `backend/`, `frontend/` and `e2e/` now exist, yet `.github/workflows/ci.yml` runs only a few of the checks those documents describe (each document's opening paragraph names which). Of the other checks, most are marked as not built and the remainder as manual review, which means a person or an independent reviewer does them, not a tool. Read "not built" as literal, and do not report a check as passing when the check has not been built.

Two rules are worth stating here because they are reversals of what the reference projects say:

- **Conflicts are not yours to settle.** Follow this repository's settled decisions (`docs/specs/` decision sections, the ADR effect table in [docs/development/architecture.mdx](docs/development/architecture.mdx), this file). Where none covers the conflict, report it to the maintainer and stop. Never pick a side because one option is newer or easier to test.
- **Scope, once locked, is not yours to shrink.** After an issue or spec has committed to an acceptance item, do not drop it for being unnecessary. Take it back to that issue or spec; never park a deferred requirement in a code comment.

Size is judged by purpose, not by counting. This repository sets no file-count or diff-line ceiling for a pull request — see [Pull Requests](#pull-requests).

Technical baselines (stack choices, layering, ADR status) are in [docs/development/architecture.mdx](docs/development/architecture.mdx), and the pull-request categories are in [docs/development/workflow/spec-migration.mdx](docs/development/workflow/spec-migration.mdx).

Why a rule or baseline was chosen — the constraints, the options compared, the cost, and when to revisit it — is recorded in this repository's ADRs, one per domain, indexed in [docs/development/adr/index.mdx](docs/development/adr/index.mdx). When they disagree, this file wins, then this repository's ADRs, then `architecture.mdx` and the area documents above; the personal repository's ADRs are reference only. `docs/specs/` still wins on business requirements.

How a rule gets triggered — which agent or Git event fires it, which shared checker it calls, and whether it blocks or only warns — is in [docs/development/rules/agent-hook-contract.mdx](docs/development/rules/agent-hook-contract.mdx), together with an event-by-event comparison of what Claude Code and Codex each support. That document is a contract, not a second rule canon, and it adds no rules. Both halves are wired. The Git hooks run from `core.hooksPath=scripts/git-hooks`: `commit-msg` calls `scripts/check-commit-msg.sh`, and `pre-commit` formats through lint-staged and then calls `scripts/check-changed.sh --staged`. The agent events are registered twice over, in `.claude/settings.json`'s `hooks` key and in `.codex/hooks.json`, both pointing at the same checkers under `scripts/`; the session-start checker compares the two registrations, because nothing else would notice one of them drifting. Registered is not the same as running: a Codex hook is skipped silently until the repository is trusted with `/hooks`, and either platform can turn the lot off, so the CI jobs remain the gate that counts. Claude's hook configuration, events and exit codes do not carry over to Codex; that document lists the gaps instead of claiming they do.

## Review Guidelines

When reviewing, keep the review narrow, actionable, and tied to the requested scope:

- Prioritize correctness, security, test-set leakage, type safety, regression risk, and missing tests.
- Report only issues supported by the changed code, the surrounding code, failing checks, or the rules in this file.
- Do not expand into unrelated refactors, style preferences, speculative edge cases, or broad redesigns unless they cause a concrete bug or rule violation.
- Treat unchanged code as context. Mention it only when the PR makes its risk worse.
- Report at most 5 findings, but always report every Critical and High finding in full; summarize any further non-blocking issues as residual risk.
- Each finding names the file and line, the observable risk, and the smallest practical fix.
- If context is incomplete, say so once and review what is available.

Severity:

- **Critical** — must fix before merge: security vulnerabilities, auth or RBAC bypass, test-set answer leakage, data loss, destructive behavior, crashes, major correctness regressions, unreviewed breaking API or schema changes, hardcoded task logic, `allow_origins=["*"]`.
- **High** — fix before merge unless the maintainer accepts the risk: missing tests for changed behavior, clear regression scenarios, `any` in changed TypeScript, performance problems likely in normal use.
- **Medium** — non-blocking: incomplete docs for changed public behavior, weak non-critical error handling, maintainability issues likely to cause near-term bugs, edge-case test gaps.
- **Low** — non-blocking suggestion: naming, formatting, readability, small duplication, wording.

Only Critical and High findings block a merge. Every finding title starts with `[Critical]`, `[High]`, `[Medium][Non-blocking]`, or `[Low][Non-blocking]`. Non-blocking findings must not use words like "must fix" or "blocks merge". If there are no Critical or High findings, start the summary with `No blocking findings.`

## Codex-Specific Notes

- Give short progress updates, especially before edits and during long verification steps.
- Prefer `rg` for search and `apply_patch` for manual edits.
- `CLAUDE.md` holds Claude-only rules (context compaction, model selection, subagents); they do not apply to Codex.
- If a workflow step names a Claude slash command with no Codex equivalent, say so and follow the closest manual workflow.
