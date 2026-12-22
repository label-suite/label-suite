# Changelog

All notable changes to Label Suite are documented in this file.

The format follows [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/),
and versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).
The release process is described in [docs/development/workflow/commit-and-release.md](docs/development/workflow/commit-and-release.md).

## [Unreleased]

### Added

- Apache-2.0 `LICENSE`, `NOTICE`, and `CITATION.cff` citation metadata
- Commit and release conventions in `docs/development/workflow/commit-and-release.md`

### Changed

- **Upgrade (production tier): do this first.** Back up the database, `.env` and the `label-suite-uploads` volume; generate a `DATASET_DIGEST_KEY` of at least 32 characters, put it in `.env` and keep it in the backup; make sure the disk has room (about 900 MB kept per near-limit dataset, about 1.2 GB temporary during import); raise the proxy limit for `/api/v1/tasks` to 1,010 MB if one sits in front; update the frontend image together with the backend. Without the key `docker-compose.prod.yml` refuses to start. The only way back is restoring the pre-upgrade backup. Steps in `docs/development/workflow/local-development.mdx`
- Rounds published with the stand-in dataset source are removed by the upgrade (Lite tier) and their tasks return to draft; the upgrade stops without changing anything if a round is not recognisable as a stand-in's, or if the production tier has any round
- Tasks created on the screen before #1200 have no dataset and cannot be published

### Removed

- `DATASET_SOURCE_STAND_IN_ENABLED` and the stand-in dataset source behind it

### Internal

- Agent rules for Claude Code and Codex in `AGENTS.md` and `CLAUDE.md`
- Commit message checker shared by the local commit-msg hook and the `commit-messages` CI job; enable the hook with `scripts/setup.sh`
