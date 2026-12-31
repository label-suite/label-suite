# Changelog

All notable changes to Label Suite are documented in this file.

The format follows [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/),
and versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).
The release process is described in [docs/development/workflow/commit-and-release.md](docs/development/workflow/commit-and-release.md).

## [Unreleased]

### Added

- Apache-2.0 `LICENSE`, `NOTICE`, and `CITATION.cff` citation metadata
- Commit and release conventions in `docs/development/workflow/commit-and-release.md`
- New Task has a step that classifies the columns of every source file and records its privacy review, and it sends the dataset with the creation
- A project leader can add, remove or replace the source files of a draft under Basic info, which also gives a dataset to a draft that has none
- A reviewer sees their review units in the annotation list, with every annotator's answer, the statistics of the item, the time spent, a filter by state and a search
- A reviewer sees how far the reviews of a task are above their list: how many units are pending or in dispute, how far the annotators agree and which items nobody has submitted yet; quick review opens the next unit they can review, or says why there is none
- A reviewer can send a review: accepting everything settles the unit, anything else leaves it in dispute until the reviewer sends another review of it; the last review of a dry run ends the round
- An arbiter can rule on a unit in dispute, item by item: the annotator, the reviewer or neither. The unit is settled at once when no item is left to neither, its card shows the final result and what it rests on, and the review of a unit that was ruled on can no longer be changed
- A project leader can resolve what an arbiter took neither side of, item by item: the annotator's answer, the reviewer's, an answer of their own in the official run, or leaving the item out of the dataset. The last one settles the unit, and in a dry run it can end the round. It cannot be undone. The way in is the final exception pool in the task's Annotation progress tab
- A project leader can rule on a dispute nobody can arbitrate, because the task has no active arbiter or because every one of them annotated or reviewed the unit. It works like an arbiter's ruling, and the result says that the project leader ruled and why. The disputes stand in the task's Annotation progress tab, which opens for project leaders; below them is the final exception pool, with who annotated, reviewed and ruled on each item, why, and the way to resolve it

### Changed

- **BREAKING:** `createTask` refuses a creation without a dataset (`400`, `incomplete_dataset`); a creation made before the upgrade is still recognised when it is sent again within 24 hours
- **BREAKING:** `updateTaskBasicInfo` and `createTaskBasicInfoImpact` require `listTitle` (`null` for automatic) and refuse a task that has no dataset (`400`, `dataset_required`)

- **Upgrade (production tier): do this first.** Back up the database, `.env` and the `label-suite-uploads` volume; generate a `DATASET_DIGEST_KEY` of at least 32 characters, put it in `.env` and keep it in the backup; make sure the disk has room (about 900 MB kept per near-limit dataset, about 1.2 GB temporary during import); raise the proxy limit for `/api/v1/tasks` to 1,010 MB and the one for `/api/v1/tasks/<task id>/task-dataset` to 610 MB, both with a 300 s timeout, if one sits in front; update the frontend image together with the backend, the backend first. Without the key `docker-compose.prod.yml` refuses to start. Unless both backend images print the same revision for `alembic heads`, the only way back is restoring the pre-upgrade backup. Steps in `docs/development/workflow/local-development.mdx`
- **Upgrade (both tiers): stop the backend before the migration runs** (`docker compose stop backend`, then `up`; with `-f docker-compose.prod.yml` on the production tier). This version gives every submitted annotation to a reviewer, and the migration only covers what was submitted by then: a submission an old backend takes afterwards has no review, and its task can then not be completed. Reviewers who joined after a task left draft are put on its review roster. Stepping the database back down is refused once a review was sent; restore the pre-upgrade backup instead. Steps in `docs/development/workflow/local-development.mdx`
- **Upgrade (both tiers): the backend has to be stopped before this migration as well**, because on SQLite it rebuilds the table of the history. Update the backend first and the frontend after it
- The database cannot be stepped back down past this version once a review was sent or an arbiter has ruled on a unit; `alembic downgrade` refuses and changes nothing. Going back to the programs before this version is only a stopgap: units that were ruled on still say that they are in dispute, sending their review again fails with `500` and stores nothing, nobody can arbitrate, and a card settled by a ruling does not say its result. Nothing is lost, and everything is there again after returning to this version
- The database cannot be stepped back down past the exception pool once an item was resolved; `alembic downgrade` refuses and changes nothing. The programs of the version before read such data and cannot write anything that contradicts it, but they count resolved items as still pending, leave out which items were left out of the dataset, and nobody can open the exception pool
- The database cannot be stepped back down past the project leader's rulings once one was made; `alembic downgrade` refuses and changes nothing. The programs of the version before read such data, and the answers and states they show are right, but they say that an arbiter ruled, nobody can rule on a dispute that no arbiter can take, and the exception pool has no list: its pages only open by their address. Everything is there again after returning to this version
- Rounds published with the stand-in dataset source are removed by the upgrade (Lite tier) and their tasks return to draft; the upgrade stops without changing anything if a round is not recognisable as a stand-in's, or if the production tier has any round
- Tasks created without a dataset before the upgrade cannot be published until a project leader adds one under Basic info; sample tasks that already exist have to be deleted before `pnpm run sample-tasks` makes them again
- Answers are prefilled only from datasets imported after this upgrade; for an earlier one, upload its files again under Basic info while the task is a draft
- Every change of a draft's source files stores another copy of the records it keeps until the version before is deleted; on the Lite tier the change also needs room for one more copy while it runs
- **Changing the source files of a draft deletes the version before when no round ever used it**: its records, answers, stored files and supporting documents. What stays is that it existed, who imported it and when it was deleted. A version that a round used is never deleted, also after the round has ended
- **Upgrade: back up the database and the `label-suite-uploads` volume first.** The first daily run after the upgrade also deletes the unused versions that earlier changes left behind. That cannot be undone, except by restoring the backup
- Once the first version has been deleted, the database can no longer be downgraded past this release; `alembic downgrade` refuses and changes nothing
- Deleting makes room for new data inside the database file, but the file does not get smaller, and old bytes may stay in it, in its write-ahead log and in backups until they are overwritten. To clear them, stop the service and run `VACUUM` (SQLite) or `VACUUM FULL` (PostgreSQL), which needs free space for another copy of the database. A restored backup brings deleted versions back until the next daily run
- **Upgrade: the search of the annotation list needs texts that are prepared once for every task already published.** The `migrate` container does it after the migration and before the backend starts. Stop the old service first (`docker compose down`). It takes one to two minutes for every 400 MB of data, so with several large datasets it may outlast `--wait-timeout 300`: run `docker compose build` and then `docker compose run --rm migrate` alone, and start the service when it has ended (production tier: add `-f docker-compose.prod.yml` to each). If it was interrupted, run it again; it goes on with what is missing. A deployment without the `migrate` container runs `alembic upgrade head` and then `python -m app.scripts.fill_search_texts` itself. If the second command was forgotten, the lists still open but every search of a task published before the upgrade fails with `500`, and the backend log has a line with `searchTexts=missing` that names the command; run it at any time, also while the service is in use. See `docs/development/workflow/local-development.mdx`

### Removed

- `DATASET_SOURCE_STAND_IN_ENABLED` and the stand-in dataset source behind it

### Internal

- Agent rules for Claude Code and Codex in `AGENTS.md` and `CLAUDE.md`
- Commit message checker shared by the local commit-msg hook and the `commit-messages` CI job; enable the hook with `scripts/setup.sh`
