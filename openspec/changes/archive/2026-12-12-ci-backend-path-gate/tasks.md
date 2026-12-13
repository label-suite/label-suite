# Tasks

## 1. 主規格同步

- [x] 1.1 以 spec delta 改寫 `ci-quality-gates` 的兩條需求，並確認與 `.github/workflows/ci.yml`、`scripts/ci-changed-paths.mjs`、`scripts/tests/ci-workflow.test.mjs`、`scripts/tests/ci-changed-paths.test.mjs` 一致 [@technical-writer]
- [x] 1.2 `pnpm exec openspec validate ci-backend-path-gate --strict` 通過後歸檔，主規格同步 [@technical-writer]
